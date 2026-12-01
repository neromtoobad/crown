// The counter in a tavern, a smithy or a shop: what the keeper sells, for practice $CROWN, and what you already have.
import { useState } from 'react';
import { openPanel, usePlay } from './realm/play.ts';
import { fmt, ledger } from './realm/ledger.ts';
import { BED, DRINK, GOODS, ROUND, buy, canSleep, drink, goods, round, shops, sleep, townOf } from './realm/shops.ts';
import { watch } from './realm/watch.ts';
import { clockText } from './realm/sky.ts';

const left = (h: number) => (h >= 1 ? `${Math.floor(h)} h left` : `${Math.max(1, Math.round(h * 60))} min left`);

export function ShopPanel() {
  usePlay();
  const s = shops.at;
  const [msg, setMsg] = useState('');
  if (!s) return null;
  const close = () => openPanel(undefined);
  const short = (n: number) => ledger.crown < n;
  return (
    <>
      <div className="eyebrow">{s.name} · {townOf(s)}</div>
      <h2>{s.kind === 'tavern' ? `${s.keeper} pours` : s.kind === 'smithy' ? `${s.keeper}, the smith` : `${s.keeper}’s counter`}</h2>
      {s.kind === 'tavern' ? (
        <>
          <p className="lede">What’ll it be, my lord? Ale, the talk of the town, and beds upstairs.</p>
          <div className="wares">
            <Ware name="A drink, and the talk" does="Hear what’s being said: a lord, some work, the Watch." price={DRINK} short={short(DRINK)} onBuy={() => { if (drink(s)) close(); }} />
            <Ware name="Stand the room a round" does={watch.level ? 'Everyone drinks on you, and nobody here saw a thing: the Watch loses you.' : 'Everyone drinks on you, and the room cheers your name. (When the Watch is after you, they lose you too.)'} price={ROUND} short={short(ROUND)} onBuy={() => { if (round(s)) close(); }} />
            <Ware name="A bed till morning" does={canSleep() ? 'Sleep till seven. The Watch forgets you by morning.' : `Beds from six in the evening. It’s ${clockText()}.`} price={BED} short={short(BED)} off={!canSleep()} onBuy={() => { sleep(s); }} />
          </div>
        </>
      ) : (
        <>
          <p className="lede">{s.kind === 'smithy' ? 'Horses shod and wheels rimmed while you wait.' : 'Everything a lord on the road might want, and a few things they shouldn’t.'} Each lasts a day of play (24 minutes).</p>
          <div className="wares">
            {GOODS.filter((g) => g.kind === s.kind).map((g) => (
              <Ware key={g.id} name={g.name} does={g.does} price={g.price} short={short(g.price)} have={goods[g.id] > 0 ? left(goods[g.id]) : undefined} onBuy={() => setMsg(buy(g, s))} />
            ))}
          </div>
        </>
      )}
      {msg && <p className="slip">{msg}</p>}
      <dl className="stats"><div><dt>You hold</dt><dd>{fmt(ledger.crown)} practice $CROWN</dd></div></dl>
      <p className="honest">Paid from your practice purse in this browser, never on chain.</p>
    </>
  );
}

function Ware({ name, does, price, short, off, have, onBuy }: { name: string; does: string; price: number; short: boolean; off?: boolean; have?: string; onBuy: () => void }) {
  return (
    <div className="ware">
      <div><b>{name}</b><span>{does}</span>{have && <em>Yours · {have}</em>}</div>
      <button type="button" className="go" disabled={short || off} onClick={onBuy}>{have ? 'Again' : 'Buy'} · {price}</button>
    </div>
  );
}
