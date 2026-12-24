// Lista com barra: compara partes de um mesmo total sem precisar de pizza.
import React from 'react';
import { NATURE } from '../../utils/money';
import { brl, pct } from '../../utils/format';

/** items: [{ id, label, value, detail?, nature? }]; a natureza do item vale sobre a da lista. */
const RankBars = ({ items, nature, total, empty = 'Nada no período.' }) => {
  if (items.length === 0) return <p className="text-ink-2">{empty}</p>;
  const max = Math.max(...items.map((i) => i.value), 1);
  const base = total ?? items.reduce((a, i) => a + i.value, 0);
  return (
    <ul className="space-y-3">
      {items.map((i) => (
        <li key={i.id ?? i.label}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 break-words">{i.label}{i.detail && <span className="block text-xs text-ink-2">{i.detail}</span>}</span>
            <span className="shrink-0 num"><strong className="font-semibold">{brl(i.value)}</strong><span className="inline-block w-[52px] text-right text-sm text-ink-2">{pct(base > 0 ? (i.value / base) * 100 : 0, 1)}</span></span>
          </div>
          <div className="mt-1 h-2 rounded-[4px] bg-line"><span className="block h-full rounded-[4px]" style={{ width: `${Math.max((i.value / max) * 100, 0.5)}%`, background: NATURE[i.nature ?? nature].color }} /></div>
        </li>
      ))}
    </ul>
  );
};

export default RankBars;
