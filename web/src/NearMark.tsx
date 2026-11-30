import { NEAR_MARK } from './realm/near.ts';
import { OFFLINE } from './realm/offline.ts';
import { CONTRACT, EXPLORER } from './chain/evm.ts';

/** The realm's crown mark, in the current text colour. */
export function NearMark({ size = 14 }: { size?: number }) {
  return <svg className="near-mark" width={size} height={size} viewBox="0 0 90 90" aria-hidden="true"><path d={NEAR_MARK} fill="currentColor" /></svg>;
}

/** Where the realm's contracts live, for the header. */
export function NearPill() {
  if (OFFLINE) return null;
  return (
    <a className="near-pill" href={`${EXPLORER}/address/${CONTRACT}`} target="_blank" rel="noreferrer">
      <NearMark size={15} /><span>On <b>Robinhood Chain</b> testnet</span>
    </a>
  );
}
