// proof.html: Crown's public proof page. It reads the contracts on Robinhood Chain testnet in this browser and rebuilds
// every $CROWN number from their state and events (read.ts). Nothing on it is typed in by hand.
import { StrictMode, useCallback, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { formatEther, type Hex } from 'viem';
import dep from '../chain/deployments.json' with { type: 'json' };
import { ADDR, EXPLORER, FROM_BLOCK, RPC } from '../chain/evm.ts';
import { readChain, type Check, type Proof, type Sum } from './read.ts';
import './proof.css';

// Names only, for labels (they mirror realm/layout.ts and realm/rooms.ts, which pull in three.js). The colours are the
// houses' banner colours, picking the one of each pair that shows on a dark page.
const HOUSES = ['Ashveil', 'Corrin', 'Velmont', 'Thorne', 'Halloway', 'Draven', 'Marrow', 'Sorrel'];
const COLORS = ['#c9cdd4', '#b3302c', '#c99a2e', '#4f8a55', '#e9e7e1', '#c07a2a', '#a9d3ee', '#d9584f'];
const HALLS = ['Lantern Signals', 'Axe Throw', 'The Vintner’s Cups', 'The Asp’s Basket', 'Pinewatch Archery', 'The Forge', 'Ice Stones', 'Falconry'];
const FEE_KINDS = ['Hall entries', 'The Gate’s toll', 'Race takeout (5% of bets)', 'Library edge (5% of stakes)', 'Whips'];
const REPO = 'https://github.com/neromtoobad/crown/tree/main/contracts/src';

// ---------- Small pieces ----------

/** $CROWN, rounded for reading; the exact amount (18 decimals) on hover. */
function C({ v, d = 2 }: { v: bigint; d?: number }) {
  const n = Number(formatEther(v));
  return <span className="num" title={`${formatEther(v)} $CROWN exactly`}>{n.toLocaleString('en-US', { maximumFractionDigits: d })}</span>;
}
/** Exact, with thousands separators. */
const exact = (v: bigint) => {
  const [i, f] = formatEther(v).split('.');
  return BigInt(i).toLocaleString('en-US') + (f ? `.${f}` : '');
};
const addrUrl = (a: string, tab = '') => `${EXPLORER}/address/${a}${tab ? `?tab=${tab}` : ''}`;
const txUrl = (h: Hex) => `${EXPLORER}/tx/${h}`;
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
function A({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noreferrer">{children}</a>;
}
const Tx = ({ h, label = 'tx' }: { h?: Hex; label?: string }) => (h ? <A href={txUrl(h)}>{label}</A> : <span className="dim">none yet</span>);
const Logs = ({ c, label = 'events' }: { c: keyof typeof ADDR; label?: string }) => <A href={addrUrl(ADDR[c], 'logs')}>{label}</A>;
const House = ({ h }: { h: number }) =>
  h === 255 ? <span className="dim">nobody</span> : <span className="house"><i style={{ background: COLORS[h] }} />{HOUSES[h]}</span>;

function Verdict({ c }: { c: Check }) {
  const d = c.chain - c.rebuilt;
  return d === 0n
    ? <span className="ok">Matches to the wei</span>
    : <span className="bad">Off by <C v={d < 0n ? -d : d} d={6} /> $CROWN</span>;
}

function Section({ id, title, lead, children }: { id: string; title: string; lead?: ReactNode; children: ReactNode }) {
  return (
    <section id={id}>
      <h2>{title}</h2>
      {lead && <p className="lead">{lead}</p>}
      {children}
    </section>
  );
}

function SumRow({ label, s, how, unit = 'times' }: { label: ReactNode; s: Sum; how: ReactNode; unit?: string }) {
  return (
    <tr>
      <th>{label}</th>
      <td className="r"><C v={s.amount} /></td>
      <td className="r dim">{s.count.toLocaleString()} {s.count === 1 ? unit.replace(/s$/, '') : unit}</td>
      <td className="how">{how}{s.last && <> · <Tx h={s.last} label="latest" /></>}</td>
    </tr>
  );
}

// ---------- The page ----------

function Page() {
  const [p, setP] = useState<Proof>();
  const [step, setStep] = useState('Connecting to Robinhood Chain testnet');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setBusy(true); setErr('');
    readChain(setStep).then((x) => { setP(x); setStep(''); }, (e: Error) => setErr(e.message.split('\n')[0]))
      .finally(() => setBusy(false));
  }, []);
  useEffect(load, [load]);

  return (
    <main>
      <header>
        <div className="brand-row">
          <a className="mark" href="/">Crown</a>
          {/* The official Robinhood Chain logo, as provided: white on black, 22px, with clear space. */}
          <a className="rhc" href={`${EXPLORER}/address/${ADDR.realm}`} target="_blank" rel="noreferrer"><img src="/brand/robinhood-chain-white.svg" alt="Robinhood Chain" height={22} width={168} /></a>
          <span className="net">testnet</span>
        </div>
        <h1>The proof page</h1>
        <p className="first">This page reads Crown’s contracts on Robinhood Chain testnet and rebuilds every $CROWN number from them, live, in your browser.</p>
        <p className="sub">Nothing here is typed in by hand or kept on a server. Each figure comes from a contract read or from the contracts’ own event logs, and links to where you can see it on the explorer.</p>
        <div className="status">
          {p && <span>Read at block <A href={`${EXPLORER}/block/${p.reads.block}`}>{p.reads.block.toLocaleString()}</A> ({new Date(p.reads.time * 1000).toLocaleString()}), {p.events.toLocaleString()} events since block {p.firstBlock.toLocaleString()}.</span>}
          {(busy || step) && !err && <span className="dim">{step}…</span>}
          {err && <span className="bad">Couldn’t read the chain: {err}. The public RPC may be busy; try again in a minute.</span>}
          <button onClick={load} disabled={busy}>{busy ? 'Reading…' : 'Read again'}</button>
        </div>
        <nav>
          {[['score', 'Scoreboard'], ['supply', 'Supply'], ['fees', 'Fees'], ['inout', 'In and out'], ['held', 'Where it sits'], ['season', 'Season'], ['races', 'Races'], ['faucet', 'Faucet'], ['check', 'Check it yourself'], ['limits', 'Limits']]
            .map(([id, t]) => <a key={id} href={`#${id}`}>{t}</a>)}
        </nav>
      </header>
      {p ? <Body p={p} /> : !err && <div className="loading">Reading the chain…</div>}
      <Limits />
      <footer>
        Contracts: <A href={addrUrl(ADDR.token, 'contract')}>$CROWN</A> · <A href={addrUrl(ADDR.realm, 'contract')}>Realm</A> · <A href={addrUrl(ADDR.races, 'contract')}>Races</A> · <A href={addrUrl(ADDR.faucet, 'contract')}>Faucet</A> · <A href={REPO}>source</A> · RPC <span className="mono">{RPC}</span>
      </footer>
    </main>
  );
}

function Body({ p }: { p: Proof }) {
  const r = p.reads;
  const feeTotal = p.fees.reduce((s, f) => ({ gross: s.gross + f.gross, pot: s.pot + f.pot, treasury: s.treasury + f.treasury, burned: s.burned + f.burned, count: s.count + f.count }),
    { gross: 0n, pot: 0n, treasury: 0n, burned: 0n, count: 0 });
  const ranked = [...r.houses].sort((a, b) => (b.favour > a.favour ? 1 : b.favour < a.favour ? -1 : a.id - b.id));
  const now = r.time;
  return (
    <>
      <Section id="score" title="Scoreboard" lead="All time, since the contracts were deployed. Test $CROWN on testnet.">
        <div className="tiles">
          <div className="tile"><b><C v={p.spent.total} d={0} /></b><span>players spent</span><small>hall entries, Library stakes, bets, whips and tolls</small></div>
          <div className="tile"><b><C v={p.paid.total} d={0} /></b><span>the game paid out</span><small>Library wins, race payouts and refunds, season pots</small></div>
          <div className="tile"><b><C v={p.supply.dropped} d={2} /></b><span>burned</span><small>the drop in total supply</small></div>
          <div className="tile"><b>{p.players.count.toLocaleString()}</b><span>players</span><small>addresses that played (see note)</small></div>
        </div>
        <div className="checks">
          <h3>Rebuilt from events, checked against the contracts</h3>
          <ul>
            {p.checks.map((c) => (
              <li key={c.label}><span>{c.label}</span><span className="r"><C v={c.chain} d={4} /> vs <C v={c.rebuilt} d={4} /></span><Verdict c={c} /></li>
            ))}
            <li>
              <span>Every settled race re-run here in your browser from its seed and whips</span>
              <span className="r">{p.races.filter((x) => x.replay === 'match').length} of {p.races.filter((x) => x.replay).length}</span>
              {p.races.some((x) => x.replay === 'differs') ? <span className="bad">Some differ</span> : <span className="ok">Same result as the chain</span>}
            </li>
          </ul>
        </div>
      </Section>

      <Section id="supply" title="Supply" lead={<>1,000,000,000 $CROWN was minted once, at deploy. The token has no mint function and no owner, so supply can only go down. <A href={addrUrl(ADDR.token, 'contract')}>Token contract</A></>}>
        <div className="scroll"><table>
          <tbody>
            <tr><th>Minted</th><td className="r num" title="CrownToken.SUPPLY">{exact(r.cap)}</td><td className="how">{p.supply.minted.count} mint event{p.supply.minted.count === 1 ? '' : 's'} (Transfer from the zero address) · <Tx h={p.supply.minted.last} label="the mint" /></td></tr>
            <tr><th>Total supply now</th><td className="r num">{exact(r.totalSupply)}</td><td className="how"><span className="mono">totalSupply()</span> at block {r.block.toLocaleString()}</td></tr>
            <tr><th>Burned</th><td className="r num">{exact(p.supply.dropped)}</td><td className="how">minted less supply now; {p.supply.burnedEvents.count} burn events (Transfer to the zero address) add up to {exact(p.supply.burnedEvents.amount)} · <A href={`${EXPLORER}/token/${ADDR.token}`}>token on the explorer</A></td></tr>
            <tr><th>…burned by game fees</th><td className="r num">{exact(p.supply.burnedByFees)}</td><td className="how">the 5% of every fee, from the contracts’ Fee events</td></tr>
            <tr><th>…burned by holders directly</th><td className="r num">{exact(p.supply.otherBurns)}</td><td className="how">anyone may burn their own $CROWN; this is burn events less fee burns</td></tr>
          </tbody>
        </table></div>
      </Section>

      <Section id="fees" title="Every fee, split" lead="The money rule: every fee goes 85% to the season pot or the Library’s bank, 10% to the treasury, 5% burned. Each row adds up the contracts’ Fee events.">
        <div className="scroll">
          <table className="grid">
            <thead><tr><th>Fee</th><th className="r">Count</th><th className="r">Total</th><th className="r">85% pot / bank</th><th className="r">10% treasury</th><th className="r">5% burned</th><th>From</th></tr></thead>
            <tbody>
              {p.fees.map((f) => (
                <tr key={`${f.c}${f.kind}`}>
                  <th>{FEE_KINDS[f.kind] ?? `Kind ${f.kind}`}</th><td className="r">{f.count}</td><td className="r"><C v={f.gross} /></td>
                  <td className="r"><C v={f.pot} /></td><td className="r"><C v={f.treasury} /></td><td className="r"><C v={f.burned} /></td>
                  <td><Logs c={f.c === 'races' ? 'races' : 'realm'} label={f.c === 'races' ? 'Races' : 'Realm'} /></td>
                </tr>
              ))}
              {p.fees.length === 0 && <tr><td colSpan={7} className="dim">No fees taken yet.</td></tr>}
            </tbody>
            <tfoot><tr><th>All fees</th><td className="r">{feeTotal.count}</td><td className="r"><C v={feeTotal.gross} /></td><td className="r"><C v={feeTotal.pot} /></td><td className="r"><C v={feeTotal.treasury} /></td><td className="r"><C v={feeTotal.burned} /></td><td /></tr></tfoot>
          </table>
        </div>
        <p className="note">The treasury (<A href={addrUrl(r.treasury)}>{short(r.treasury)}</A>) has received <C v={p.treasuryGot} /> $CROWN in fees. On testnet it is the deployer’s address, so its own balance also holds the undistributed supply and isn’t shown as a fee figure.</p>
      </Section>

      <Section id="inout" title="What players paid in, and what the game paid out" lead="Paid in counts the whole amount a player sent; the fees above are part of it.">
        <h3>Paid in by players</h3>
        <div className="scroll">
          <table>
            <tbody>
              <SumRow label="Hall entries" s={p.spent.entries} unit="rounds" how={<>Entered events on the <Logs c="realm" label="Realm" /></>} />
              <SumRow label="Library stakes" s={p.spent.stakes} unit="stakes" how={<>Staked events on the <Logs c="realm" label="Realm" /></>} />
              <SumRow label="Race bets" s={p.spent.bets} unit="bets" how={<>Bet events on the <Logs c="races" label="Races" /></>} />
              <SumRow label="Whips" s={p.spent.whips} unit="whips" how="a Whip event has no amount, so this is the whips’ Fee events (85 + 10 + 5)" />
              <SumRow label="Seal tolls (the Gate)" s={p.spent.tolls} unit="tolls" how="from the toll’s Fee events; the other six seals are free" />
              <tr className="total"><th>Total paid in</th><td className="r"><C v={p.spent.total} /></td><td /><td /></tr>
            </tbody>
          </table>
        </div>
        <h3>Paid out by the game</h3>
        <div className="scroll">
          <table>
            <tbody>
              <tr><th>Hall wins</th><td className="r">0</td><td className="r dim">{p.halls.wins} wins</td><td className="how">Halls pay no $CROWN by design: a win earns favour (only in the two halls the chain judges), seals and tallies. {p.halls.judgedWins} of the wins were judged by the contract.</td></tr>
              <SumRow label="Library wins" s={p.paid.library} unit="wins" how={<>LibraryResult events with won = true (stake back plus winnings); {p.paid.libraryLost} lost, {p.paid.walkedOut} walked out or closed late</>} />
              <SumRow label="Race winnings claimed" s={p.paid.raceWins} unit="claims" how={<>RaceClaimed events on the <Logs c="races" label="Races" /></>} />
              <SumRow label="Void-race refunds" s={p.paid.raceRefunds} unit="refunds" how="RaceClaimed on races the simulator couldn’t run (bets back, no takeout)" />
              <SumRow label="Season pots claimed" s={p.paid.crowns} unit="claims" how="CrownClaimed events: the crowned house’s players taking their share" />
              <tr className="total"><th>Total paid out</th><td className="r"><C v={p.paid.total} /></td><td /><td /></tr>
              <tr><th>Race winnings owed, not yet claimed</th><td className="r"><C v={p.paid.raceOwed} /></td><td /><td className="how">settled payouts less claims; after 100 races they go to the season pot</td></tr>
            </tbody>
          </table>
        </div>
        <h3>Put in by others</h3>
        <div className="scroll">
          <table>
            <tbody>
              <SumRow label="Library bank funding" s={p.otherIn.libraryFunded} unit="deposits" how="LibraryFunded events: the bank Library wins are paid from" />
              <SumRow label="Gifts to the season pot" s={p.otherIn.gifts} unit="gifts" how="PotAdded events not sent by the Races contract" />
            </tbody>
          </table>
        </div>
      </Section>

      <Section id="held" title="Where the $CROWN sits now" lead="What the game contracts hold, rebuilt from events, next to their real token balances.">
        <div className="scroll">
          <table>
            <tbody>
              <tr className="sub"><th colSpan={2}><A href={addrUrl(ADDR.realm, 'token_transfers')}>Realm</A></th><td /></tr>
              <tr><th>Season pot</th><td className="r"><C v={p.held.realm.pot} /></td><td className="how">Realm.pot() reads <C v={r.pot} /></td></tr>
              <tr><th>Library bank</th><td className="r"><C v={p.held.realm.bank} /></td><td className="how">Realm.libraryBank() reads <C v={r.libraryBank} /></td></tr>
              <tr><th>Open Library stakes</th><td className="r"><C v={p.held.realm.openWagers} /></td><td className="how">{p.bank.openRounds} staked, not yet bid</td></tr>
              <tr><th>Crowned pots not yet claimed</th><td className="r"><C v={p.held.realm.unclaimedCrowns} /></td><td className="how">roll into the pot when the next season ends</td></tr>
              <tr className="total"><th>Should hold</th><td className="r"><C v={p.held.realm.expected} /></td><td className="how">balanceOf(Realm) is <C v={r.balRealm} /></td></tr>
              <tr className="sub"><th colSpan={2}><A href={addrUrl(ADDR.races, 'token_transfers')}>Races</A></th><td /></tr>
              <tr><th>Bets in races not yet settled</th><td className="r"><C v={p.held.races.openBets} /></td><td /></tr>
              <tr><th>Winnings owed</th><td className="r"><C v={p.held.races.owed} /></td><td /></tr>
              <tr className="total"><th>Should hold</th><td className="r"><C v={p.held.races.expected} /></td><td className="how">balanceOf(Races) is <C v={r.balRaces} /></td></tr>
            </tbody>
          </table>
        </div>
        <h3>The season pot, rebuilt</h3>
        <div className="scroll">
          <table>
            <tbody>
              <tr><th>85% of hall entries</th><td className="r"><C v={p.pot.fromEntries} /></td></tr>
              <tr><th>85% of the Gate’s tolls</th><td className="r"><C v={p.pot.fromTolls} /></td></tr>
              <tr><th>85% of whips</th><td className="r"><C v={p.pot.fromWhips} /></td></tr>
              <tr><th>85% of race takeouts</th><td className="r"><C v={p.pot.fromTakeout} /></td></tr>
              <tr><th>Races nobody backed the winner of</th><td className="r"><C v={p.pot.unbacked} /></td></tr>
              <tr><th>Unclaimed race winnings swept</th><td className="r"><C v={p.pot.swept} /></td></tr>
              <tr><th>Gifts</th><td className="r"><C v={p.pot.gifts} /></td></tr>
              <tr><th>Rolled on from closed seasons</th><td className="r"><C v={p.pot.rolled} /></td></tr>
              <tr><th>Less pots set aside for crowned houses</th><td className="r">−<C v={p.pot.crowned} /></td></tr>
              <tr className="total"><th>Pot now</th><td className="r"><C v={p.pot.rebuilt} /></td></tr>
            </tbody>
          </table>
        </div>
      </Section>

      <Section id="season" title={`Season ${r.season}`} lead={<>The house with the most favour when the season ends is crowned, and its players split the pot by their favour. {now < r.seasonEnds ? <>This season ends {new Date(r.seasonEnds * 1000).toLocaleString()}.</> : <>This season was due to end {new Date(r.seasonEnds * 1000).toLocaleString()}; anyone may now call endSeason.</>}</>}>
        <div className="tiles two">
          <div className="tile"><b><C v={r.pot} /></b><span>in the season pot</span><small>Realm.pot()</small></div>
          <div className="tile"><b>{p.players.joinedThisSeason}</b><span>joined a house this season</span><small>Joined events for season {r.season}</small></div>
        </div>
        <div className="scroll">
          <table className="grid">
            <thead><tr><th>#</th><th>House</th><th className="r">Favour</th><th className="r">Players</th><th>Hall</th><th className="r">Rounds</th><th className="r">Wins</th></tr></thead>
            <tbody>
              {ranked.map((h, i) => (
                <tr key={h.id}>
                  <td className="dim">{i + 1}</td><td><House h={h.id} /></td>
                  <td className="r"><C v={h.favour} />{h.favour !== p.houseFavourRebuilt[h.id] && <span className="bad"> (events: <C v={p.houseFavourRebuilt[h.id]} />)</span>}</td>
                  <td className="r">{h.members}</td><td className="dim small nowrap">{HALLS[h.id]}</td><td className="r">{h.rounds}</td><td className="r">{h.wins}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="note">Favour and players from Realm.getRealm(); favour is also rebuilt from FavourEarned events (a mismatch would show in red). Rounds and wins are all time. Favour is what a house’s players paid into halls and whips this season, plus extra for wins the chain judged.</p>
        <h3>Seasons crowned</h3>
        {p.seasons.length === 0 ? <p className="dim">No season has ended yet.</p> : (
          <div className="scroll">
            <table className="grid">
              <thead><tr><th>Season</th><th>Crowned</th><th className="r">Pot</th><th className="r">Claimed</th><th>Then</th><th /></tr></thead>
              <tbody>
                {p.seasons.map((s) => (
                  <tr key={s.season}>
                    <td>{s.season}</td><td><House h={s.house} /></td><td className="r"><C v={s.pot} /></td><td className="r"><C v={s.claimed} /> <span className="dim">({s.claims})</span></td>
                    <td className="dim">{s.rolled !== undefined ? <>claims closed, <C v={s.rolled} /> rolled on</> : s.house === 255 ? 'pot carried on' : 'claims open'}</td>
                    <td><Tx h={s.tx} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section id="races" title="Races" lead={<>{r.raceCount} race{r.raceCount === 1 ? '' : 's'} called at the Hippodrome. Each settled race shows the seed it was run from and the finishing order the contract’s simulator produced. This page re-runs each one with the same whole-number simulator the game uses, from the seed and the whips in the events, and says whether it lands the same.</>}>
        <div className="scroll">
          <table className="grid races">
            <thead><tr><th>Race</th><th>Laps</th><th className="r">Seed</th><th>Result</th><th className="r">Bets</th><th className="r">Paid out</th><th>Whips</th><th>Re-run here</th><th /></tr></thead>
            <tbody>
              {p.races.map((x) => (
                <tr key={x.n}>
                  <td>#{x.n}</td><td>{x.laps}</td><td className="r mono">{x.seed ?? <span className="dim">not drawn</span>}</td>
                  <td>
                    {x.status === 'settled' && x.order ? <span className="order">{x.order.map((h, i) => <span key={h} title={`${i + 1}. ${HOUSES[h]}${x.finishMs?.[h] ? ` ${(x.finishMs[h] / 1000).toFixed(1)} s` : ''}`}><i style={{ background: COLORS[h] }} />{i === 0 ? <b>{HOUSES[h]}</b> : null}</span>)}</span>
                      : x.status === 'void' ? <span className="bad">Void: bets refunded</span>
                      : x.status === 'running' ? <span className="dim">Running, not settled</span>
                      : x.offAt && now >= x.offAt ? <span className="dim">Betting closed, not started</span> : <span className="dim">Betting open</span>}
                  </td>
                  <td className="r"><C v={x.bets} /> <span className="dim">({x.bettors})</span></td>
                  <td className="r">{x.status === 'settled' || x.status === 'void' ? <C v={x.payout} /> : '—'}</td>
                  <td>{x.whips.length}</td>
                  <td>{x.replay === 'match' ? <span className="ok">Same</span> : x.replay === 'differs' ? <span className="bad">Differs</span> : <span className="dim">—</span>}</td>
                  <td><Tx h={x.settledTx ?? x.calledTx} /></td>
                </tr>
              ))}
              {p.races.length === 0 && <tr><td colSpan={9} className="dim">No races yet.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="note">Result: the winner, then the rest in finishing order (hover a colour for the house and its time). Bets: total staked, with the number of bettors. Paid out is what the winners share (or, for a void race, the refunds); if nobody backed the winner it is 0 and the bets went to the season pot.</p>
      </Section>

      <Section id="faucet" title="The test faucet" lead={<>Testnet only: anyone can claim test $CROWN once a day, and the sign-in server drips some to new players. <A href={addrUrl(ADDR.faucet, 'logs')}>Faucet events</A></>}>
        <div className="scroll">
          <table>
            <tbody>
              <SumRow label="Daily claims" s={p.faucet.claims} unit="claims" how="Claimed events" />
              <SumRow label="Drips to new players" s={p.faucet.drips} unit="drips" how="Dripped events, sent by the sign-in server" />
              <tr><th>Addresses given test $CROWN</th><td className="r">{p.faucet.recipients}</td><td /><td className="how">{p.players.faucetOnly} of them haven’t played yet</td></tr>
              <SumRow label="Stocked with" s={p.faucet.stocked} unit="transfers" how="token transfers into the faucet" />
              <tr><th>Holds now</th><td className="r"><C v={r.balFaucet} /></td><td /><td className="how">balanceOf(Faucet)</td></tr>
            </tbody>
          </table>
        </div>
      </Section>

      <Section id="players" title="Players" lead={<>{p.players.count} addresses have played: joined a house, entered a hall, staked, bet, whipped, taken a seal or set a name. This counts addresses, not people: the AI rival lords play with their own keys and count too, and the chain can’t tell them apart.</>}>
        {null}
      </Section>
    </>
  );
}

function Limits() {
  const rpc = RPC;
  return (
    <>
      <Section id="check" title="Check it yourself" lead="You don’t have to trust this page. Everything on it can be read straight from the chain.">
        <ol className="steps">
          <li>Open the contracts on the explorer. Their source is verified there, and their events are under the Logs tab: <A href={addrUrl(ADDR.token, 'contract')}>$CROWN</A>, <A href={addrUrl(ADDR.realm, 'logs')}>Realm</A>, <A href={addrUrl(ADDR.races, 'logs')}>Races</A>, <A href={addrUrl(ADDR.faucet, 'logs')}>Faucet</A>. The same source is in the <A href={REPO}>public repo</A>.</li>
          <li>With <A href="https://getfoundry.sh">Foundry</A>’s <span className="mono">cast</span>, read the supply and the pot yourself:
            <pre>{`cast call ${ADDR.token} "totalSupply()(uint256)" --rpc-url ${rpc}
cast call ${ADDR.realm} "pot()(uint256)" --rpc-url ${rpc}
cast call ${ADDR.realm} "libraryBank()(uint256)" --rpc-url ${rpc}`}</pre>
          </li>
          <li>List every fee the Realm took (the Races contract has the same event):
            <pre>{`cast logs --from-block ${FROM_BLOCK} --address ${ADDR.realm} \\
  "Fee(uint8 indexed kind, uint256 pot, uint256 treasury, uint256 burned)" --rpc-url ${rpc}`}</pre>
          </li>
          <li>Re-run a race: take its seed and whips from its RaceSettled and Whip events and run them through <span className="mono">RaceSim.run</span> (<A href={addrUrl(dep.RaceSim, 'read_contract')}>on the explorer</A>) or <span className="mono">web/src/realm/raceSim.ts</span>. This page already does the second for every settled race.</li>
          <li>This page’s own code is <span className="mono">web/src/proof/read.ts</span> in the repo: one batch of contract reads and one log query per block range, then plain sums.</li>
        </ol>
      </Section>
      <Section id="limits" title="Honest limits" lead="What this testnet build can’t prove yet.">
        <ul className="limits">
          <li><b>Seeds can be predicted on testnet.</b> Arbitrum’s <span className="mono">prevrandao</span> is a constant, so hall, Library and race seeds come from the previous block’s hash. The sequencer, or anyone simulating the next block, could predict them. Mainnet needs a VRF or commit-reveal.</li>
          <li><b>Most halls trust the browser.</b> Only the Vintner’s Cups and Lantern Signals are replayed by the contract. In the other six, “I won” is the player’s word, so those wins earn no favour and pay nothing: they only count for seals and tallies. Even in the judged halls the chain can’t see how long a move took, so a script could play perfectly.</li>
          <li><b>Players are addresses.</b> One person can hold many keys, and the AI rival lords are players too.</li>
          <li><b>It’s test $CROWN.</b> It has no market value; the faucet hands it out free.</li>
          <li><b>Not derivable from events:</b> the treasury’s spending (it is a plain address, not a contract), and anything that happened off chain, like a hall round played in the browser but never entered.</li>
        </ul>
      </Section>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><Page /></StrictMode>);
