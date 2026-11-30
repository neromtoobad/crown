import { NEAR_MARK } from './realm/near.ts';
import { OFFLINE } from './realm/offline.ts';
import { CONTRACT, EXPLORER } from './chain/evm.ts';

/** The realm's crown mark, in the current text colour. */
export function NearMark({ size = 14 }: { size?: number }) {
  return <svg className="near-mark" width={size} height={size} viewBox="0 0 90 90" aria-hidden="true"><path d={NEAR_MARK} fill="currentColor" /></svg>;
}

/** The official Robinhood Chain logo (public/brand, from Robinhood's brand kit), used exactly as provided: white on
 *  black, never recoloured, at least 20px tall, with clear space around it and nothing drawn on it. */
export function RobinhoodChain({ h = 20, href }: { h?: number; href?: string }) {
  const img = <img src="/brand/robinhood-chain-white.svg" alt="Robinhood Chain" height={h} width={Math.round((h * 1576) / 207)} />;
  return href
    ? <a className="rhc" style={{ ['--h' as string]: `${h}px` }} href={href} target="_blank" rel="noreferrer">{img}</a>
    : <span className="rhc" style={{ ['--h' as string]: `${h}px` }}>{img}</span>;
}

/** Where the realm's contracts live, for the header. */
export function NearPill() {
  if (OFFLINE) return null;
  return (
    <span className="near-pill">
      <RobinhoodChain h={20} href={`${EXPLORER}/address/${CONTRACT}`} />
      <span className="net">testnet</span>
    </span>
  );
}
