// Sign in to play: Google, or just a name. Either way the player gets a key for Robinhood Chain testnet that lives in
// this browser, a little ETH for gas and some test $CROWN (see api/lord.ts). Nothing in the game ever asks a wallet.
import { useEffect, useRef, useState } from 'react';
import type { Hex } from 'viem';
import { NearMark } from '../NearMark.tsx';
import { chain, closeSignIn, continueAs, knownLords, newKey, short, signInLord, useChain } from './evm.ts';
import { nameSlug, setName } from './game.ts';
import { RobinhoodChain } from '../NearMark.tsx';

interface Cfg { google: string | null; open: boolean; chainId: number; pow: number }
let cfgP: Promise<Cfg> | undefined;
const config = () => (cfgP ??= fetch('/api/lord').then((r) => (r.ok ? r.json() : Promise.reject(new Error(`sign-in service ${r.status}`)))).catch((e) => { cfgP = undefined; throw e; }));

async function post(body: Record<string, unknown>) {
  const r = await fetch('/api/lord', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: `sign-in service ${r.status}` }));
  if (!r.ok) throw new Error(j.error ?? `sign-in service ${r.status}`);
  return j as { address: string; key?: Hex; funded?: Record<string, string>; name?: string; note?: string };
}

/** A small proof of work: about a second here, and it keeps a script from draining the drip for new players. */
async function work(address: string, zeros: number) {
  const want = '0'.repeat(zeros), enc = new TextEncoder(), a = address.toLowerCase();
  for (let n = 0; ; n += 256) {
    const batch = await Promise.all(Array.from({ length: 256 }, (_, i) => crypto.subtle.digest('SHA-256', enc.encode(`crown|${a}|${n + i}`))));
    const i = batch.findIndex((d) => [...new Uint8Array(d).slice(0, Math.ceil(zeros / 2))].map((b) => b.toString(16).padStart(2, '0')).join('').startsWith(want));
    if (i >= 0) return String(n + i);
  }
}

declare global { interface Window { google?: { accounts: { id: { initialize(o: object): void; renderButton(el: HTMLElement, o: object): void } } } } }
let gsi: Promise<void> | undefined;
const loadGsi = () => (gsi ??= new Promise<void>((ok, no) => {
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
  s.onload = () => ok(); s.onerror = () => { gsi = undefined; no(new Error('could not load Google sign-in')); };
  document.head.appendChild(s);
}));

/** Put a name on chain for the leaderboard, unless the player already has one. */
async function nameOnChain(name: string) {
  if (chain.me?.name || nameSlug(name).length < 2) return;
  try { await setName(name, true); } catch { /* the leaderboard shows the address instead */ }
}

/** A new player from a name, with a key made in this browser: the name flow below, and the judge seat (JudgeCard.tsx). */
export async function lordByName(name: string, onBusy: (s: string) => void = () => {}) {
  const cfg = await config();
  if (cfg.open === false) throw new Error('The drip for new players is empty right now. Try again later.');
  const { key, address } = newKey();
  onBusy('Sealing your name…');
  const nonce = await work(address, cfg.pow);
  onBusy('Sending you gas and test $CROWN…');
  await post({ via: 'name', address, nonce });
  await signInLord(address, key, 'name', nameSlug(name));
  onBusy('Writing your name on chain…');
  await nameOnChain(name);
  return address;
}

export function SignIn({ suggest = '' }: { suggest?: string }) {
  const c = useChain();
  const [cfg, setCfg] = useState<Cfg>();
  const [name, setNameIn] = useState(() => (/^a nameless lord$/i.test(suggest.trim()) ? '' : nameSlug(suggest.replace(/^(ser|lady|lord|dame)\s+/i, '').split(/\s+of\s+/i)[0] ?? '')));
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const gRef = useRef<HTMLDivElement>(null);
  const lords = knownLords();

  useEffect(() => { config().then(setCfg, (e: Error) => setErr(e.message)); }, []);
  // Google's own button: it opens Google's account chooser and hands back a signed ID token.
  useEffect(() => {
    if (!cfg?.google || !gRef.current) return;
    const el = gRef.current;
    loadGsi().then(() => {
      window.google!.accounts.id.initialize({
        client_id: cfg.google, ux_mode: 'popup', auto_select: false, itp_support: true,
        callback: async (r: { credential: string }) => {
          setErr(''); setBusy('Sending you gas and test $CROWN…');
          try {
            const out = await post({ via: 'google', credential: r.credential });
            await signInLord(out.address, out.key!, 'google');
            if (out.name) { setBusy('Writing your name on chain…'); await nameOnChain(out.name); }
          } catch (e) { setErr((e as Error).message); } finally { setBusy(''); }
        },
      });
      window.google!.accounts.id.renderButton(el, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', width: 300 });
    }, (e: Error) => setErr(e.message));
  }, [cfg?.google]);

  const slug = nameSlug(name);
  const byName = async () => {
    if (slug.length < 2 || !cfg) return;
    setErr('');
    try { await lordByName(name, setBusy); } catch (e) { setErr((e as Error).message); } finally { setBusy(''); }
  };

  return (
    <div className="scrim signin-scrim" onClick={closeSignIn}>
      <div className="panel signin" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Sign in to play">
        <button className="x" onClick={closeSignIn} aria-label="Close">×</button>
        <div className="signin-on"><RobinhoodChain h={22} /><span>testnet</span></div>
        <h2>Sign in to the realm</h2>
        <p className="lede">Sign in and Crown makes you a testnet key with a little gas and some test $CROWN. Hall rounds, seals and bets all sign right here, with no wallet and no popups.</p>

        {lords.length > 0 && (
          <div className="again">{lords.map((l) => (
            <button key={l.account} onClick={() => void continueAs(l)}>
              <NearMark size={13} />Continue as <b>{l.name || short(l.account)}</b>
            </button>
          ))}</div>
        )}

        {cfg?.google ? <div className="gbtn" ref={gRef} /> : cfg && <p className="note">Google sign-in isn't switched on here yet. Use a name below.</p>}

        <div className="or"><span>{cfg?.google ? 'or just pick a name' : 'pick a name'}</span></div>
        <form className="byname" onSubmit={(e) => { e.preventDefault(); void byName(); }}>
          <input value={name} maxLength={24} placeholder="ada" onChange={(e) => setNameIn(e.target.value)} aria-label="Your name" autoComplete="off" spellCheck={false} />
          <button type="submit" className="go" disabled={slug.length < 2 || !!busy || cfg?.open === false}>Make my key</button>
        </form>
        <p className="acct">{slug.length >= 2 ? <>On the leaderboard as <b>{slug}</b>. Your key stays in this browser.</> : 'Small letters, numbers and dashes, two or more.'}</p>

        {busy && <p className="busy"><i />{busy}</p>}
        {!busy && (err || c.error) && <p className="err">{err || c.error}</p>}
        {cfg?.open === false && <p className="err">The drip for new players is empty right now. You can still practise.</p>}
      </div>
    </div>
  );
}
