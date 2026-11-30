// Sign in without a wallet popup: a Vercel function that gives a player a funded game wallet on Robinhood Chain.
//
//   GET  /api/lord                                   -> { google, open, chainId, pow }
//   POST /api/lord { via: 'google', credential }     -> { address, key, via, funded }
//   POST /api/lord { via: 'name', address, nonce }   -> { address, via, funded }
//   POST /api/lord { via: 'settle' }                  -> { race, tx } or { race, waiting }
//
// Google: the ID token is checked with Google, then the player's key is derived from the Google account
// (HMAC of LORD_SECRET and the Google user id). The same Google login finds the same wallet on any device. That makes
// this service a custodian of those keys, the way a hosted wallet is. This is testnet play money, and the README says so.
//
// Name: the browser makes its own key and sends only its address, so the key never leaves the browser. The request
// carries a small proof of work so a script can't drain the drip in a loop.
//
// Either way the server tops the wallet up: a little ETH for gas, plus test $CROWN from the faucet when it runs low.
// One Google account is one person, so Google players get more.
//
// Env:
//   DRIP_KEY: the faucet's dripper key; it also holds the ETH for gas
//   LORD_SECRET
//   GOOGLE_CLIENT_ID
//   CROWN_FAUCET: the faucet contract
//   CROWN_TOKEN
//   CROWN_RACES: the races contract, for the keeper
//   RPC_URL: optional
import { createHash, createHmac } from 'node:crypto';
import { createPublicClient, createWalletClient, defineChain, formatEther, http, parseAbi, parseEther, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

export const robinhoodTestnet = defineChain({
  id: 46630,
  name: 'Robinhood Chain Testnet',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.testnet.chain.robinhood.com'] } },
  blockExplorers: { default: { name: 'Explorer', url: 'https://explorer.testnet.chain.robinhood.com' } },
  testnet: true,
});

const GAS = { google: parseEther('0.0002'), name: parseEther('0.0001') }; // ~100 / ~50 game transactions at 0.01 gwei
const GAS_LOW = parseEther('0.00003');
const CROWN = { google: parseEther('2000'), name: parseEther('1000') };
const CROWN_LOW = parseEther('100');
const FLOOR = parseEther('0.0005'); // keep this much ETH in the drip wallet
const POW = '0000'; // 16 bits: about a second in a browser

type Env = Record<string, string | undefined>;
export interface Reply { status: number; body: Record<string, unknown> }
const fail = (status: number, error: string): Reply => ({ status, body: { error } });

const erc20 = parseAbi(['function balanceOf(address) view returns (uint256)']);
const faucetAbi = parseAbi(['function drip(address to, uint256 amount)']);
const racesAbi = parseAbi([
  'function raceCount() view returns (uint32)',
  'function settle(uint32 race) returns (uint8[8])',
]);
const raceView = parseAbi([
  'struct RaceView { uint32 n; uint32 seed; uint8 laps; bool started; bool settled; bool swept; bool voided; uint64 calledAt; uint64 offAt; uint64 startedAt; uint32 ticks; address sim; uint256[8] pools; uint256 payout; uint256 claimed; uint8[8] order; uint32[8] finishMs; uint32[] whipTicks; uint8[] whipHouses; }',
  'function getRace(uint32 race) view returns (RaceView)',
]);
const WHIP_SECS = 40n;
const SETTLE_FLOOR = parseEther('0.00015'); // settling a 3-lap race burns ~0.0001 ETH of gas

function clients(env: Env) {
  const transport = http(env.RPC_URL || robinhoodTestnet.rpcUrls.default.http[0], { retryCount: 6, retryDelay: 1000 });
  const pub = createPublicClient({ chain: robinhoodTestnet, transport });
  const drip = env.DRIP_KEY ? privateKeyToAccount(env.DRIP_KEY as Hex) : undefined;
  const wallet = drip ? createWalletClient({ chain: robinhoodTestnet, transport, account: drip }) : undefined;
  return { pub, drip, wallet };
}

async function open(env: Env) {
  const { pub, drip } = clients(env);
  if (!drip || !env.CROWN_FAUCET || !env.CROWN_TOKEN) return false;
  const b = await pub.getBalance({ address: drip.address }).catch(() => 0n);
  return b > FLOOR + GAS.google;
}

/** Give `to` gas and test $CROWN if it is low on either. Returns what was sent. */
async function topUp(env: Env, to: Address, via: 'google' | 'name') {
  const { pub, wallet, drip } = clients(env);
  if (!wallet || !drip) throw new Error('the drip is not set up on this server');
  const sent: Record<string, string> = {};
  const [eth, crown] = await Promise.all([
    pub.getBalance({ address: to }),
    pub.readContract({ address: env.CROWN_TOKEN as Address, abi: erc20, functionName: 'balanceOf', args: [to] }),
  ]);
  if (eth < GAS_LOW) {
    const hash = await wallet.sendTransaction({ to, value: GAS[via] });
    await pub.waitForTransactionReceipt({ hash });
    sent.eth = formatEther(GAS[via]); sent.ethTx = hash;
  }
  if (crown < CROWN_LOW) {
    const hash = await wallet.writeContract({ address: env.CROWN_FAUCET as Address, abi: faucetAbi, functionName: 'drip', args: [to, CROWN[via]] });
    await pub.waitForTransactionReceipt({ hash });
    sent.crown = formatEther(CROWN[via]); sent.crownTx = hash;
  }
  return sent;
}

// ---------- the race keeper ----------
// Settling runs the whole race in the contract (~10M gas, ~0.0001 ETH): more than a new player's gas drip. Settling is
// open to anyone, so the server's drip wallet does it for everyone once the whip window has closed. One at a time.
let settlingNow: Promise<Reply> | undefined;
async function keeper(env: Env): Promise<Reply> {
  if (!env.CROWN_RACES) return fail(503, 'the race keeper is not set up on this server');
  const { pub, wallet, drip } = clients(env);
  if (!wallet || !drip) return fail(503, 'the race keeper is not set up on this server');
  const races = env.CROWN_RACES as Address;
  const count = await pub.readContract({ address: races, abi: racesAbi, functionName: 'raceCount' });
  if (count === 0) return { status: 200, body: { waiting: 'no race yet' } };
  const race = count - 1;
  const r = await pub.readContract({ address: races, abi: raceView, functionName: 'getRace', args: [race] });
  if (r.settled) return { status: 200, body: { race, waiting: 'already settled' } };
  const now = BigInt(Math.floor(Date.now() / 1000));
  const from = r.started ? r.startedAt : r.offAt;
  if (now < from + WHIP_SECS + 2n) return { status: 200, body: { race, waiting: 'still running' } };
  if ((await pub.getBalance({ address: drip.address })) < SETTLE_FLOOR) return fail(503, "the realm's gas wallet is empty right now");
  const gas = await pub.estimateContractGas({ address: races, abi: racesAbi, functionName: 'settle', args: [race], account: drip });
  const hash = await wallet.writeContract({ address: races, abi: racesAbi, functionName: 'settle', args: [race], gas: (gas * 11n) / 10n });
  const rc = await pub.waitForTransactionReceipt({ hash });
  if (rc.status !== 'success') return fail(502, `settling race ${race} failed`);
  return { status: 200, body: { race, tx: hash } };
}

// ---------- Google ----------

async function google(env: Env, credential: unknown): Promise<Reply> {
  if (!env.GOOGLE_CLIENT_ID || !env.LORD_SECRET) return fail(503, 'Google sign-in is not set up on this server');
  if (typeof credential !== 'string' || credential.length > 4096) return fail(400, 'no Google credential');
  const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
  const t = await r.json() as { aud?: string; sub?: string; exp?: string; iss?: string; error?: string; given_name?: string; name?: string };
  if (!r.ok || t.error) return fail(401, 'Google did not accept that sign-in');
  if (t.aud !== env.GOOGLE_CLIENT_ID || !t.sub || !/accounts\.google\.com$/.test(t.iss ?? '')) return fail(401, 'that sign-in was not for Crown');
  if (Number(t.exp ?? 0) * 1000 < Date.now()) return fail(401, 'that sign-in has expired, try again');
  const key = `0x${createHmac('sha256', env.LORD_SECRET).update(`crown:google:${t.sub}`).digest('hex')}` as Hex;
  const address = privateKeyToAccount(key).address;
  if (!(await open(env))) return { status: 200, body: { address, key, via: 'google', funded: {}, name: t.given_name ?? t.name ?? '', note: 'the drip is empty right now' } };
  const funded = await topUp(env, address, 'google');
  return { status: 200, body: { address, key, via: 'google', funded, name: t.given_name ?? t.name ?? '' } };
}

// ---------- a name, with the browser's own key ----------

export function powOk(address: string, nonce: string) {
  return createHash('sha256').update(`crown|${address.toLowerCase()}|${nonce}`).digest('hex').startsWith(POW);
}
async function byName(env: Env, b: { address?: unknown; nonce?: unknown }): Promise<Reply> {
  const address = typeof b.address === 'string' ? b.address : '';
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return fail(400, 'bad address');
  if (typeof b.nonce !== 'string' || b.nonce.length > 20 || !powOk(address, b.nonce)) return fail(400, 'bad proof of work');
  if (!(await open(env))) return fail(503, "the realm's drip is empty right now, try again later");
  const funded = await topUp(env, address as Address, 'name');
  return { status: 200, body: { address, via: 'name', funded } };
}

export async function lord(method: string, body: unknown, env: Env): Promise<Reply> {
  try {
    if (method === 'GET') return { status: 200, body: { google: env.GOOGLE_CLIENT_ID ?? null, open: await open(env), chainId: robinhoodTestnet.id, pow: POW.length } };
    if (method !== 'POST') return fail(405, 'GET or POST');
    const b = (typeof body === 'string' ? JSON.parse(body || '{}') : body ?? {}) as Record<string, unknown>;
    if (b.via === 'google') return await google(env, b.credential);
    if (b.via === 'name') return await byName(env, b);
    if (b.via === 'settle') {
      settlingNow ??= keeper(env).finally(() => { settlingNow = undefined; });
      return await settlingNow;
    }
    return fail(400, 'via must be google or name');
  } catch (e) {
    console.error('[lord]', e);
    return fail(502, (e instanceof Error ? e.message : String(e)).slice(0, 160));
  }
}

// Vercel's Node handler.
export default async function handler(req: { method?: string; body?: unknown }, res: { status(n: number): { json(b: unknown): void }; setHeader(k: string, v: string): void }) {
  const r = await lord(req.method ?? 'GET', req.body, process.env);
  res.setHeader('cache-control', 'no-store');
  res.status(r.status).json(r.body);
}
