// Crown on Robinhood Chain testnet: the Realm and Races contracts, $CROWN, and a game key kept in this browser.
//
// Signing in (Google, or just a name; see SignIn.tsx and api/lord.ts) leaves the player's own key in this browser.
// Every transaction is signed here with it: no wallet, no popups. The sign-in server sends a little ETH for gas and
// some test $CROWN. Everything that costs $CROWN (hall entries, the Gate's toll, Library stakes, bets, whips) is pulled
// by the contract with transferFrom, so before the first paid action the Realm and the Races are approved once.
//
// Contract calls return nothing to us, so `call` waits for the receipt and decodes its events: the game reads its
// results (a round id, a seed, a Library result, a whip's tick) from those.
import { useSyncExternalStore } from 'react';
import {
  BaseError, ContractFunctionRevertedError, nonceManager, InsufficientFundsError, createPublicClient, createWalletClient, decodeErrorResult,
  decodeEventLog, defineChain, formatEther, http, maxUint256, parseEther, type Abi, type Address, type Hex, type Log,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';
import { crownAbi, faucetAbi, racesAbi, realmAbi } from './abi.ts';
import dep from './deployments.json' with { type: 'json' };

const ENV = ((import.meta as { env?: Record<string, unknown> }).env ?? {}) as { DEV?: boolean; VITE_RPC?: string };
export const RPC = ENV.VITE_RPC || 'https://rpc.testnet.chain.robinhood.com';
export const EXPLORER = 'https://explorer.testnet.chain.robinhood.com';
export const robinhoodTestnet = defineChain({
  id: 46630,
  name: 'Robinhood Chain Testnet',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
  blockExplorers: { default: { name: 'Explorer', url: EXPLORER } },
  testnet: true,
});
export const ADDR = {
  realm: dep.Realm as Address,
  races: dep.Races as Address,
  token: dep.CrownToken as Address,
  faucet: dep.CrownFaucet as Address,
};
/** The Realm contract: the explorer link the HUD shows. */
export const CONTRACT = ADDR.realm;
/** The L2 block the contracts were deployed in: where event scans start. */
export const FROM_BLOCK = BigInt(dep.fromBlock);
export const pub = createPublicClient({ chain: robinhoodTestnet, transport: http(RPC, { batch: { wait: 16 }, retryCount: 6, retryDelay: 1000, timeout: 20_000 }) });

// ---------- What the HUD shows ----------

export interface ChainHouse { id: number; favour: bigint; rounds: number; wins: number; entry: bigint; members: number }
export interface ChainRealm { season: number; seasonEnds: number; seasonSecs: number; pot: bigint; libraryBank: bigint; races: number; gateToll: bigint; houses: ChainHouse[] }
export const SEAL_NAMES = ['Gate', 'Mint', 'Bridge', 'Lighthouse', 'Library', 'Hippodrome', 'Throne'];
export interface ChainMe {
  name: string;
  /** The house joined this season (undefined: none yet). */
  house: number | undefined;
  /** Your favour this season, all of it for `house`. */
  favour: bigint;
  /** The seals you hold, by name. */
  seals: string[];
  /** The halls you have won a round in (8 is the Library). */
  halls_won: number[];
  plays: number; wins: number; raced: boolean; joinedEver: boolean;
  /** When the faucet will give you more test $CROWN (ms since the epoch; 0: now). */
  faucetAt: number;
}

export type Via = 'google' | 'name' | 'dev';
export const chain = {
  /** Your address, once signed in. */
  account: undefined as Address | undefined,
  via: undefined as Via | undefined,
  /** The sign-in dialog is open, and the name to suggest in it. */
  signingIn: false,
  signInHint: '',
  realm: undefined as ChainRealm | undefined,
  me: undefined as ChainMe | undefined,
  /** Your $CROWN. */
  balance: 0,
  /** Your ETH, for gas. */
  eth: 0,
  /** What is being signed or sent right now, for the HUD. */
  busy: '',
  error: '',
  /** The last transaction, for a link to the explorer. */
  lastTx: undefined as { what: string; hash?: Hex; t: number } | undefined,
  version: 0,
};
const subs = new Set<() => void>();
export function emitChain() { chain.version++; subs.forEach((f) => f()); }
export function useChain() {
  useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => chain.version);
  return chain;
}
/** On chain: signed in. Otherwise the game runs on the practice purse. */
export const onChain = () => !!chain.account;
export function openSignIn(hint = '') { chain.error = ''; chain.signingIn = true; chain.signInHint = hint; emitChain(); }
export function closeSignIn() { chain.signingIn = false; emitChain(); }
/** Every call signs in this browser now: there is no wallet popup. */
export const signsHere = () => true;

/** wei (18 decimals) → a JS number, for display. */
export const units = (x: bigint | string | number | undefined) => (x === undefined ? 0 : Number(formatEther(BigInt(x))));
export const wei = (n: number) => parseEther(String(n));
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

// ---------- Reading ----------

let refreshing: Promise<void> | undefined;
export async function readRealm(): Promise<ChainRealm> {
  const v = await pub.readContract({ address: ADDR.realm, abi: realmAbi, functionName: 'getRealm' });
  return {
    season: v.season, seasonEnds: Number(v.seasonEnds), seasonSecs: Number(v.seasonSecs), pot: v.pot, libraryBank: v.libraryBank,
    races: v.races, gateToll: v.gateToll,
    houses: v.houses.map((h, id) => ({ id, favour: h.favour, rounds: Number(h.rounds), wins: Number(h.wins), entry: h.entry, members: h.members })),
  };
}
export async function readMe(who: Address): Promise<ChainMe> {
  const [p, next] = await Promise.all([
    pub.readContract({ address: ADDR.realm, abi: realmAbi, functionName: 'getPlayer', args: [who] }),
    pub.readContract({ address: ADDR.faucet, abi: faucetAbi, functionName: 'nextClaimAt', args: [who] }),
  ]);
  return {
    name: p.name, house: p.house === 255 ? undefined : p.house, favour: p.favour,
    seals: SEAL_NAMES.filter((_, i) => p.seals & (1 << i)),
    halls_won: Array.from({ length: 9 }, (_, i) => i).filter((i) => p.hallsWon & (1 << i)),
    plays: p.plays, wins: p.wins, raced: p.raced, joinedEver: p.joinedEver, faucetAt: Number(next) * 1000,
  };
}
export function refresh() {
  refreshing ??= (async () => {
    try {
      const a = chain.account;
      const [realm, me, crown, eth] = await Promise.all([
        readRealm(),
        a ? readMe(a) : Promise.resolve(undefined),
        a ? pub.readContract({ address: ADDR.token, abi: crownAbi, functionName: 'balanceOf', args: [a] }) : Promise.resolve(undefined),
        a ? pub.getBalance({ address: a }) : Promise.resolve(undefined),
      ]);
      chain.realm = realm;
      // Signed out while this was in flight: don't put the old player back.
      if (a === chain.account) {
        chain.me = me;
        if (crown !== undefined) chain.balance = units(crown);
        if (eth !== undefined) chain.eth = units(eth);
      }
    } catch (e) { console.warn('[chain] refresh', e); }
    refreshing = undefined;
    emitChain();
  })();
  return refreshing;
}

// ---------- Keys: kept in this browser, one per address ----------

const LORD = 'crown.lord.46630', LORDS = 'crown.lords.46630';
const keyName = (a: string) => `crown.key.46630.${a.toLowerCase()}`;
export interface Lord { account: Address; via: Via; name?: string }
const store = {
  get(k: string) { try { return globalThis.localStorage?.getItem(k) ?? null; } catch { return null; } },
  set(k: string, v: string) { try { globalThis.localStorage?.setItem(k, v); } catch { /* private window: works until the tab closes */ } },
  del(k: string) { try { globalThis.localStorage?.removeItem(k); } catch { /* fine */ } },
};
const storedKey = (a: string) => store.get(keyName(a)) as Hex | null;
function activeLord(): Lord | undefined { try { return JSON.parse(store.get(LORD) ?? 'null') ?? undefined; } catch { return undefined; } }
/** Players who signed in on this browser and whose keys are still here. */
export function knownLords(): Lord[] {
  try { return (JSON.parse(store.get(LORDS) ?? '[]') as Lord[]).filter((l) => storedKey(l.account)); } catch { return []; }
}
/** A fresh key for a new player, made here. It never leaves this browser. */
export function newKey() { const key = generatePrivateKey(); return { key, address: privateKeyToAccount(key).address }; }

let account: PrivateKeyAccount | undefined;
let wallet: ReturnType<typeof makeWallet> | undefined;
const makeWallet = (acct: PrivateKeyAccount) => createWalletClient({ account: acct, chain: robinhoodTestnet, transport: http(RPC, { retryCount: 5, retryDelay: 1000, timeout: 20_000 }) });

/** Sign in with a key: kept here, and every call is signed with it. */
export async function signInLord(address: string, key: Hex, via: Via, name?: string) {
  const acct = privateKeyToAccount(key, { nonceManager }); // nonces counted here after the first: one less round trip per call
  if (acct.address.toLowerCase() !== address.toLowerCase()) throw new Error('that key is not for this address');
  store.set(keyName(acct.address), key);
  store.set(LORD, JSON.stringify({ account: acct.address, via }));
  if (via !== 'dev') {
    const prev = knownLords().find((l) => l.account === acct.address);
    store.set(LORDS, JSON.stringify([{ account: acct.address, via, name: name ?? prev?.name }, ...knownLords().filter((l) => l.account !== acct.address)].slice(0, 6)));
  }
  account = acct; wallet = makeWallet(acct); approved.clear();
  chain.account = acct.address; chain.via = via; chain.signingIn = false; chain.error = '';
  chain.me = undefined; chain.balance = 0; chain.eth = 0;
  emitChain();
  await refresh();
}
/** Remember the on-chain name next to the key, for the "Continue as" list. */
export function rememberName(address: string, name: string) {
  const ls = knownLords();
  store.set(LORDS, JSON.stringify(ls.map((l) => (l.account.toLowerCase() === address.toLowerCase() ? { ...l, name } : l))));
}
export const continueAs = (l: Lord) => signInLord(l.account, storedKey(l.account)!, l.via, l.name);
export async function disconnect() {
  store.del(LORD);
  account = undefined; wallet = undefined; approved.clear();
  chain.account = undefined; chain.via = undefined; chain.me = undefined; chain.balance = 0; chain.eth = 0; chain.busy = ''; chain.error = '';
  emitChain();
}
/** Whoever signed in on an earlier visit comes back on their own. */
export async function restore() {
  const l = activeLord();
  const k = l && storedKey(l.account);
  if (l && k) { try { await signInLord(l.account, k, l.via); return; } catch { /* a bad key: stay signed out */ } }
  void refresh();
}

// ---------- Errors in plain words ----------

const ALL = [...realmAbi, ...racesAbi, ...crownAbi, ...faucetAbi] as unknown as Abi;
const ERRORS: Record<string, string | ((args: readonly unknown[]) => string)> = {
  // Realm
  NoSuchHouse: 'There is no such house.',
  AlreadyJoined: 'You have already joined a house this season.',
  JoinFirst: 'Join a house at the Mint first: everything you pay in counts as favour for it.',
  BadName: 'A name is 2 to 24 small letters, numbers or dashes.',
  NoRound: 'That round is already closed.',
  NotYourRound: 'That round is not yours.',
  NotTheLibrary: 'That is not a Library round.',
  TooManyMoves: 'Too many moves for one round.',
  StakeOutOfRange: 'That stake is outside the Library’s limits.',
  BankCantCover: 'The Library’s bank can\'t cover that bid. Bid lower.',
  BadBid: 'That bid isn’t allowed: bid more than you hold, and at most five more.',
  LaterBlock: 'Too quick: Hobb rolls from a later block than your stake. Bid again.',
  NoSuchSeal: 'There is no such seal.',
  HaveSeal: 'You already hold that seal.',
  SealLocked: 'The chain doesn’t see what that seal needs yet.',
  NotRaces: 'Only the Hippodrome can do that.',
  SeasonNotOver: 'The season isn’t over yet.',
  NoSuchSeason: 'That season hasn’t ended yet.',
  ClaimsClosed: 'Claims for that season have closed.',
  NobodyCrowned: 'Nobody was crowned that season.',
  AlreadyClaimed: 'You have already taken that.',
  NoFavour: 'You earned no favour for the crowned house that season.',
  ZeroAmount: 'The amount must be more than nothing.',
  // Races
  LastNotSettled: 'The last race hasn’t been settled yet.',
  BetTooSmall: 'That bet is under the smallest bet.',
  BettingClosed: 'Betting has closed for this race.',
  BettingOpen: 'Betting is still open.',
  AlreadyStarted: 'The race has already started.',
  TooLateToWhip: 'Too late to whip: the whip window has closed.',
  NoTicket: 'Back a team in this race before you whip.',
  WhipsUsed: 'You have used your three whips in this race.',
  WhipRackEmpty: 'The whip rack is empty for this race.',
  StillRunning: 'The race is still running.',
  AlreadySettled: 'The race is already settled.',
  NotSettled: 'The race isn’t settled yet.',
  NotAWinner: 'Your ticket didn’t win anything.',
  RaceClosed: 'That race is closed: its winnings went to the season pot.',
  SimOutOfGas: 'Settling ran out of gas. Try again.',
  NoSuchRace: 'There is no such race.',
  // Faucet and token
  TooSoon: (a) => `The faucet gives once a day. Come back at ${new Date(Number(a[0]) * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`,
  ERC20InsufficientBalance: 'Not enough $CROWN. Claim some at the Mint.',
  ERC20InsufficientAllowance: 'The contract isn’t approved to take $CROWN yet. Try again.',
};
/** A plain-English reason for a failed call. */
export function plain(e: unknown): string {
  if (e instanceof BaseError) {
    if (e.walk((x) => x instanceof InsufficientFundsError)) return 'Not enough ETH for gas. Sign in again to get a top-up.';
    const rev = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    if (rev) {
      let name = rev.data?.errorName, args: readonly unknown[] = rev.data?.args ?? [];
      if (!name && rev.raw) {
        try { const d = decodeErrorResult({ abi: ALL, data: rev.raw }); name = d.errorName; args = d.args ?? []; } catch { /* unknown */ }
      }
      const m = name ? ERRORS[name] : undefined;
      if (m) return typeof m === 'string' ? m : m(args);
      if (name) return `The contract refused it (${name}).`;
      if (rev.reason) return rev.reason;
    }
    if (/insufficient funds/i.test(e.message)) return 'Not enough ETH for gas. Sign in again to get a top-up.';
    return (e.shortMessage || e.message).split('\n')[0].slice(0, 160);
  }
  return (e instanceof Error ? e.message : String(e)).slice(0, 160);
}

// ---------- Sending ----------

export interface Ev { address: Address; eventName: string; args: Record<string, unknown> }
export interface Sent { hash: Hex; events: Ev[]; gasUsed: bigint }
const ABI_AT: Record<string, Abi> = {
  [ADDR.realm.toLowerCase()]: realmAbi as unknown as Abi,
  [ADDR.races.toLowerCase()]: racesAbi as unknown as Abi,
  [ADDR.token.toLowerCase()]: crownAbi as unknown as Abi,
  [ADDR.faucet.toLowerCase()]: faucetAbi as unknown as Abi,
};
/** Decode a receipt's logs with the contracts' ABIs. */
export function decodeLogs(logs: readonly Log[]): Ev[] {
  const out: Ev[] = [];
  for (const l of logs) {
    const abi = ABI_AT[l.address.toLowerCase()];
    if (!abi) continue;
    try {
      const d = decodeEventLog({ abi, data: l.data, topics: l.topics });
      out.push({ address: l.address, eventName: String(d.eventName), args: (d.args ?? {}) as Record<string, unknown> });
    } catch { /* not one of ours */ }
  }
  return out;
}
/** The first event of a name, from a call's events. */
export const ev = <T = Record<string, unknown>>(s: Sent, name: string) => s.events.find((e) => e.eventName === name)?.args as T | undefined;

type Target = 'realm' | 'races' | 'token' | 'faucet';
const ABIS: Record<Target, Abi> = { realm: realmAbi as unknown as Abi, races: racesAbi as unknown as Abi, token: crownAbi as unknown as Abi, faucet: faucetAbi as unknown as Abi };
/** Calls that pull $CROWN, by contract: they need the approval first. */
const PAID: Record<string, string[]> = { realm: ['enter', 'stake', 'seal', 'fundLibrary', 'addToPot'], races: ['bet', 'whip'] };

// One transaction at a time from this browser, so nonces never collide (a background race chore and a hall entry).
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(f: () => Promise<T>): Promise<T> => { const p = queue.then(f, f); queue = p.catch(() => {}); return p; };

// Gas price, fetched at most every 30 s instead of before every call (each RPC round trip is ~0.35 s from here).
let fees: { at: number; maxFeePerGas: bigint; maxPriorityFeePerGas: bigint } | undefined;
async function feesNow() {
  if (!fees || Date.now() - fees.at > 30_000) {
    const f = await pub.estimateFeesPerGas();
    fees = { at: Date.now(), maxFeePerGas: f.maxFeePerGas, maxPriorityFeePerGas: f.maxPriorityFeePerGas };
  }
  return { maxFeePerGas: fees.maxFeePerGas, maxPriorityFeePerGas: fees.maxPriorityFeePerGas };
}

/** Wait for a receipt, riding out the public RPC's slow or rate-limited moments: the transaction is already sent, so a
 *  timed-out poll must never read as a failed transaction. */
async function receipt(hash: Hex) {
  const until = Date.now() + 120_000;
  for (;;) {
    try {
      return await pub.waitForTransactionReceipt({ hash, pollingInterval: 500, timeout: 30_000 });
    } catch (e) {
      if (Date.now() > until) throw e;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

async function send(to: Target, functionName: string, args: readonly unknown[]): Promise<Sent> {
  if (!account || !wallet) throw new Error('Sign in first.');
  const address = ADDR[to], abi = [...ABIS[to], ...(ALL as readonly unknown[])] as Abi;
  // Estimating gas also runs the call: a revert comes back here with the contract's reason, before anything is sent.
  const [gas, fee] = await Promise.all([pub.estimateContractGas({ address, abi, functionName, args, account }), feesNow()]);
  let hash: Hex;
  try {
    hash = await wallet.writeContract({ address, abi, functionName, args, gas: (gas * 13n) / 10n + 20_000n, ...fee, chain: robinhoodTestnet, account });
  } catch (e) {
    nonceManager.reset({ address: account.address, chainId: robinhoodTestnet.id }); // a failed send may have taken a nonce
    fees = undefined;
    throw e;
  }
  const r = await receipt(hash);
  if (r.status !== 'success') throw Object.assign(new Error('The transaction failed on chain.'), { hash });
  return { hash, events: decodeLogs(r.logs), gasUsed: r.gasUsed };
}

/** The Realm and the Races may take $CROWN from this player: approved once, for a large allowance, quietly. */
const approved = new Set<Address>();
export async function ensureApproved(spender: Address) {
  const who = account?.address;
  if (!who || approved.has(spender)) return;
  const have = await pub.readContract({ address: ADDR.token, abi: crownAbi, functionName: 'allowance', args: [who, spender] });
  if (have < 10n ** 30n) await send('token', 'approve', [spender, maxUint256]);
  approved.add(spender);
}

/** Sign and send a contract call, wait for it, and decode its events. `quiet` leaves the HUD's "busy" line alone. */
export function call(what: string, to: Target, functionName: string, args: readonly unknown[] = [], quiet = false): Promise<Sent> {
  return serial(async () => {
    if (!chain.account) throw new Error('Sign in first.');
    if (!quiet) { chain.busy = what; chain.error = ''; emitChain(); }
    try {
      if (PAID[to]?.includes(functionName)) {
        if (!quiet) { chain.busy = `${what} (approving $CROWN, once)`; emitChain(); }
        await ensureApproved(ADDR.realm);
        await ensureApproved(ADDR.races);
        if (!quiet) { chain.busy = what; emitChain(); }
      }
      const s = await send(to, functionName, args);
      chain.lastTx = { what, hash: s.hash, t: Date.now() };
      void refresh();
      return s;
    } catch (e) {
      const m = plain(e);
      if (!quiet) chain.error = m;
      throw new Error(m);
    } finally { if (!quiet) chain.busy = ''; emitChain(); }
  });
}

// ---------- Events, for the leaderboard and the other lords ----------

/** Logs from the deployment block to now, in pages the RPC accepts. */
export async function scan(address: Address, event: Abi[number], args?: Record<string, unknown>, from = FROM_BLOCK) {
  const to = await pub.getBlockNumber();
  const STEP = 5_000_000n;
  const out: Log[] = [];
  for (let a = from; a <= to; a += STEP) {
    const b = a + STEP - 1n < to ? a + STEP - 1n : to;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    out.push(...(await pub.getLogs({ address, event: event as any, args: args as any, fromBlock: a, toBlock: b, strict: false })));
  }
  return { logs: out as (Log & { args: Record<string, unknown> })[], to };
}
export const eventAbi = (abi: readonly unknown[], name: string) => (abi as Abi).find((x) => x.type === 'event' && x.name === name)!;

if (ENV.DEV && typeof window !== 'undefined') {
  const devLogin = (key: Hex) => signInLord(privateKeyToAccount(key).address, key, 'dev');
  Object.assign(window, { __chain: { chain, pub, refresh, call, devLogin, ADDR } });
}
