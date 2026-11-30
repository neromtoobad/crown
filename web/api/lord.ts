// Sign in without a wallet popup: a Vercel function that gives a player a funded game wallet on Robinhood Chain.
//
//   GET  /api/lord                                   -> { google, open, chainId, pow }
//   POST /api/lord { via: 'google', credential }     -> { address, key, via, funded }
//   POST /api/lord { via: 'name', address, nonce }   -> { address, via, funded }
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

function clients(env: Env) {
  const transport = http(env.RPC_URL || robinhoodTestnet.rpcUrls.default.http[0]);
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
