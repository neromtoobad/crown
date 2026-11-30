// End to end on Robinhood Chain testnet, through the game's own chain layer (src/chain/evm.ts: the same signing,
// approvals, receipt decoding and error messages the browser uses) and the sign-in server's own code (api/lord.ts,
// with the env from .env.local, which is never printed). Run from web/: node tools/e2e.ts [--no-race]
//
// It makes a new player by name (proof of work, gas and test $CROWN from the drip), names them, joins a house, plays a
// judged hall (Cups, winning moves worked out from the seed the contract rolled) and an unjudged one, takes a Library
// stake and bids, pays the Gate's toll for its seal, bets on and whips a race and settles it (checking the browser's
// race sim against the contract's result), and reads the leaderboard from events. Every transaction hash is printed.
import { createHash } from 'node:crypto';
import { loadEnv } from 'vite';
import { lord } from '../api/lord.ts';
import { ADDR, EXPLORER, call, chain, ev, newKey, pub, refresh, signInLord, units, wei, type Sent } from '../src/chain/evm.ts';
import { racesAbi, realmAbi } from '../src/chain/abi.ts';
import { Rng } from '../src/games/seeded.ts';
import { runRace } from '../src/realm/raceSim.ts';
import { loadBoard } from '../src/chain/board.ts';
const SETTLE_ETH = 0.00017; // as in src/chain/races.ts (not imported: it pulls in browser-only modules)
import { createWalletClient, http, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { RPC, decodeLogs, robinhoodTestnet } from '../src/chain/evm.ts';

const RACE = !process.argv.includes('--no-race');
const env = loadEnv('development', new URL('..', import.meta.url).pathname, '');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const txs: [string, string][] = [];
const log = (what: string, s?: Sent) => {
  if (s) txs.push([what, s.hash]);
  console.log(`${s ? '✓' : '·'} ${what}${s ? `  ${s.hash}  (gas ${s.gasUsed})` : ''}`);
};

/** The cups lifted that clear every round: the same shuffle the contract replays (contracts/src/lib/Halls.sol). */
function cupsPlay(seed: number) {
  const r = new Rng(seed), slot = [0, 1, 2], picks: number[] = [];
  for (let round = 1; round <= 5; round++) {
    const swaps = 3 + round * 2;
    for (let i = 0; i < swaps; i++) {
      const a = r.int(3);
      let b = r.int(2);
      if (b >= a) b += 1;
      const feint = round >= 4 && r.chance(28);
      if (!feint) {
        const ca = slot.indexOf(a), cb = slot.indexOf(b);
        slot[ca] = b; slot[cb] = a;
      }
    }
    picks.push(slot[1]);
  }
  return picks;
}

/** Settle a race from the drip wallet (DRIP_KEY in .env.local, never printed): settling is open to anyone. */
async function settleAsDrip(id: number): Promise<Sent> {
  const account = privateKeyToAccount(env.DRIP_KEY as `0x${string}`);
  const wallet = createWalletClient({ chain: robinhoodTestnet, transport: http(RPC), account });
  const gas = await pub.estimateContractGas({ address: ADDR.races, abi: racesAbi, functionName: 'settle', args: [id], account });
  const hash = await wallet.writeContract({ address: ADDR.races, abi: racesAbi, functionName: 'settle', args: [id], gas: (gas * 11n) / 10n });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success') throw new Error(`settle ${id} reverted`);
  return { hash, events: decodeLogs(r.logs), gasUsed: r.gasUsed };
}

/** Settle as this player if their ETH covers it, else from the drip wallet (and say so). */
async function settle(id: number): Promise<Sent> {
  await refresh();
  if (chain.eth >= SETTLE_ETH) return call('settle', 'races', 'settle', [id]);
  console.log(`· this player holds ${chain.eth.toFixed(6)} ETH, under the ${SETTLE_ETH} a settle needs: the realm's keeper (/api/lord via settle) settles race ${id}`);
  const k = await lord('POST', { via: 'settle' }, env);
  const tx = (k.body as { tx?: Hex }).tx;
  if (k.status !== 200 || !tx) { console.log(`· keeper said ${JSON.stringify(k.body)}; settling from the drip wallet directly`); return settleAsDrip(id); }
  const r = await pub.waitForTransactionReceipt({ hash: tx });
  return { hash: tx, events: decodeLogs(r.logs), gasUsed: r.gasUsed };
}

async function main() {
  // ---- Sign in by name: a browser key, a proof of work, and the drip.
  const { key, address } = newKey();
  let nonce = 0;
  while (!createHash('sha256').update(`crown|${address.toLowerCase()}|${nonce}`).digest('hex').startsWith('0000')) nonce++;
  const r = await lord('POST', JSON.stringify({ via: 'name', address, nonce: String(nonce) }), env);
  if (r.status !== 200) throw new Error(`sign-in: ${JSON.stringify(r.body)}`);
  const funded = r.body.funded as Record<string, string>;
  console.log(`player ${address}: drip sent ${funded.eth ?? 0} ETH (${funded.ethTx ?? '-'}) and ${funded.crown ?? 0} $CROWN (${funded.crownTx ?? '-'})`);
  if (funded.ethTx) txs.push(['drip ETH', funded.ethTx]);
  if (funded.crownTx) txs.push(['drip $CROWN', funded.crownTx]);
  await signInLord(address, key, 'name');
  console.log(`balance ${chain.balance} $CROWN, ${chain.eth} ETH`);

  const name = `e2e-${address.slice(2, 8).toLowerCase()}`;
  log(`setName ${name}`, await call('name', 'realm', 'setName', [name]));

  // ---- An error in plain words, before joining.
  try { await call('enter without a house', 'realm', 'enter', [1]); } catch (e) { console.log(`· enter before joining is refused: "${(e as Error).message}"`); }

  // ---- Join a house.
  const house = 2;
  log(`join House ${house}`, await call('join', 'realm', 'join', [house]));

  // ---- A judged hall: Cups (hall 2). The first paid call approves the Realm and the Races first.
  const en = await call('enter Cups', 'realm', 'enter', [2]);
  const e = ev<{ round: bigint; seed: number; judged: boolean; entry: bigint }>(en, 'Entered')!;
  log(`enter Cups: round ${e.round}, seed ${e.seed}, judged ${e.judged}, entry ${units(e.entry)} $CROWN`, en);
  const picks = cupsPlay(Number(e.seed));
  const fin = await call('finish Cups', 'realm', 'finish', [e.round, false, 0, `0x${picks.map((p) => p.toString(16).padStart(2, '0')).join('')}`]);
  const f = ev<{ won: boolean; grade: number; score: number; favour: bigint }>(fin, 'Finished')!;
  log(`finish Cups with picks [${picks}]: won ${f.won}, grade ${f.grade}, score ${f.score}, +${units(f.favour)} favour`, fin);

  // ---- An unjudged hall (1): the player's word, recorded for the seals.
  const en1 = await call('enter hall 1', 'realm', 'enter', [1]);
  const r1 = ev<{ round: bigint }>(en1, 'Entered')!.round;
  log(`enter hall 1: round ${r1}`, en1);
  const fin1 = await call('finish hall 1', 'realm', 'finish', [r1, true, 80, '0x']);
  log(`finish hall 1: won ${ev<{ won: boolean }>(fin1, 'Finished')!.won}`, fin1);

  // ---- The Library: stake, then bid from a later block.
  const st = await call('stake', 'realm', 'stake', [wei(10)]);
  const sk = ev<{ round: bigint; dice: readonly number[]; wager: bigint }>(st, 'Staked')!;
  log(`Library stake 10: round ${sk.round}, dice [${sk.dice}], wager ${units(sk.wager)}`, st);
  const counts = [1, 2, 3, 4, 5, 6].map((fc) => sk.dice.filter((d) => d === fc).length);
  const face = counts.indexOf(Math.max(...counts)) + 1, count = counts[face - 1] + 1;
  for (let i = 0; ; i++) {
    try {
      const b = await call('bid', 'realm', 'bid', [sk.round, count, face]);
      const lr = ev<{ won: boolean; his: readonly number[]; shown: number; paid: bigint }>(b, 'LibraryResult')!;
      log(`Library bid ${count}x${face}: his [${lr.his}], shown ${lr.shown}, won ${lr.won}, paid ${units(lr.paid)}`, b);
      break;
    } catch (err) {
      if (i > 10 || !/later block/.test((err as Error).message)) throw err;
      console.log(`· bid too soon: "${(err as Error).message}" — waiting for the next L1 block`);
      await sleep(5000);
    }
  }

  // ---- The Gate's seal, its toll paid in $CROWN; then a locked seal, refused in plain words.
  log('seal 0 (the Gate, 10 $CROWN toll)', await call('seal', 'realm', 'seal', [0]));
  try { await call('seal 6', 'realm', 'seal', [6]); } catch (err) { console.log(`· the Throne seal is refused: "${(err as Error).message}"`); }

  // ---- The faucet: claimed once, then refused (cooldown) in plain words.
  log('faucet claim', await call('claim', 'faucet', 'claim'));
  try { await call('claim', 'faucet', 'claim'); } catch (err) { console.log(`· second claim refused: "${(err as Error).message}"`); }

  if (RACE) await race(house);

  await refresh();
  const me = chain.me!;
  console.log(`me: name ${me.name}, house ${me.house}, favour ${units(me.favour)}, seals [${me.seals}], halls won [${me.halls_won}], plays ${me.plays}, wins ${me.wins}, raced ${me.raced}`);
  console.log(`balance ${chain.balance} $CROWN, ${chain.eth} ETH left`);

  // ---- The leaderboard, from events.
  const board = await loadBoard();
  console.log(`leaderboard season ${board.season} (to block ${board.block}):`);
  for (const p of board.players.slice(0, 8)) console.log(`  ${p.name || p.address}  house ${p.house}  ${p.favour} favour${p.address === address.toLowerCase() ? '  <- this player' : ''}`);
  console.log(`  houses: ${board.houses.map((h) => `${h.id}:${h.favour}`).join(' ')}`);
  if (!board.players.some((p) => p.address === address.toLowerCase())) throw new Error('this player is missing from the leaderboard');

  console.log('\ntransactions:');
  for (const [w, h] of txs) console.log(`  ${w.padEnd(40)} ${EXPLORER}/tx/${h}`);
}

async function race(house: number) {
  const now = async () => Number((await pub.getBlock()).timestamp) * 1000;
  let n = await pub.readContract({ address: ADDR.races, abi: racesAbi, functionName: 'raceCount' });
  let rv = n > 0 ? await pub.readContract({ address: ADDR.races, abi: racesAbi, functionName: 'getRace', args: [n - 1] }) : undefined;
  // A race that is still taking bets can be joined; otherwise settle the last one if it's due, then call a new one.
  if (!rv || rv.settled || Number(rv.offAt) * 1000 <= (await now())) {
    if (rv && !rv.settled) {
      const wait = Number(rv.started ? rv.startedAt : rv.offAt) * 1000 + 41_000 - (await now());
      if (wait > 0) { console.log(`· race ${rv.n} is running: waiting ${Math.ceil(wait / 1000)} s to settle it`); await sleep(wait); }
      log(`settle race ${rv.n} (someone else's)`, await settle(rv.n));
    }
    const c = await call('callRace', 'races', 'callRace');
    const rc = ev<{ race: number; laps: number; offAt: bigint }>(c, 'RaceCalled')!;
    log(`callRace: race ${rc.race}, ${rc.laps} laps`, c);
    n = rc.race + 1;
  } else console.log(`· joining race ${rv.n}, still taking bets`);
  const id = n - 1;
  log(`bet 10 $CROWN on house ${house} in race ${id}`, await call('bet', 'races', 'bet', [id, house, wei(10)]));
  // Back every other house too, so one ticket always wins and the collect step (claimRace) runs.
  for (let h = 0; h < 8; h++) if (h !== house) log(`bet 10 $CROWN on house ${h}`, await call('bet', 'races', 'bet', [id, h, wei(10)]));
  try { await call('bet', 'races', 'bet', [id, house, wei(1)]); } catch (err) { console.log(`· a 1 $CROWN bet is refused: "${(err as Error).message}"`); }
  rv = await pub.readContract({ address: ADDR.races, abi: racesAbi, functionName: 'getRace', args: [id] });
  const toOff = Number(rv.offAt) * 1000 - (await now()) + 2000;
  console.log(`· betting closes in ${Math.ceil(toOff / 1000)} s`);
  await sleep(Math.max(0, toOff));
  const s = await call('startRace', 'races', 'startRace', [id]);
  log(`startRace ${id}: seed ${ev<{ seed: number }>(s, 'RaceStarted')!.seed}`, s);
  await sleep(4000);
  const w = await call('whip', 'races', 'whip', [id, house]);
  log(`whip house ${house}: tick ${ev<{ tick: number }>(w, 'Whip')!.tick}`, w);
  rv = await pub.readContract({ address: ADDR.races, abi: racesAbi, functionName: 'getRace', args: [id] });
  const wait = Number(rv.startedAt) * 1000 + 41_000 - (await now());
  console.log(`· whip window closes in ${Math.ceil(wait / 1000)} s`);
  await sleep(Math.max(0, wait));
  // Settling runs the whole race (~10M gas, ~0.0001 ETH), more than a name player's drip covers. If this player
  // can't afford it, the drip wallet settles (anyone may), and the log says so.
  const st = await settle(id);
  const rs = ev<{ order: readonly number[]; finishMs: readonly number[]; ticks: number; total: bigint; payout: bigint }>(st, 'RaceSettled');
  log(`settle race ${id}: ${rs ? `order [${rs.order}], ${rs.ticks} ticks, pool ${units(rs.total)}, payout ${units(rs.payout)}` : 'VOID'}`, st);
  rv = await pub.readContract({ address: ADDR.races, abi: racesAbi, functionName: 'getRace', args: [id] });
  const local = runRace(rv.seed, rv.laps, rv.whipTicks.map((t, i) => [t, rv!.whipHouses[i]] as [number, number]));
  const same = local.order.join() === rv.order.join() && local.finishMs.join() === rv.finishMs.join() && local.ticks === rv.ticks;
  console.log(`· browser replay of race ${id} (seed ${rv.seed}, ${rv.laps} laps, ${rv.whipTicks.length} whips): ${same ? 'matches the contract to the bit' : `DIFFERS: browser [${local.order}] ${local.ticks} ticks`}`);
  if (!same) throw new Error('race replay differs from the contract');
  const t = await pub.readContract({ address: ADDR.races, abi: racesAbi, functionName: 'getTicket', args: [id, chain.account!] });
  if (t.owed > 0n) log(`claimRace ${id}: ${units(t.owed)} $CROWN`, await call('claimRace', 'races', 'claimRace', [id]));
  else console.log(`· house ${house} didn't win race ${id}: nothing to claim`);
  // The race's events, as the race card reads them.
  const realm = await pub.readContract({ address: ADDR.realm, abi: realmAbi, functionName: 'getPlayer', args: [chain.account!] });
  console.log(`· raced flag on chain: ${realm.raced}`);
}

main().then(() => process.exit(0), (e) => { console.error('\nFAILED:', e instanceof Error ? e.message : e); console.log(txs); process.exit(1); });
