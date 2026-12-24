// Peças que mostram para onde vai o dinheiro. Cor sempre pela natureza (utils/money).
import React from 'react';
import { NATURE } from '../../utils/money';
import { brl, pct } from '../../utils/format';
import { cx } from '../../utils/cx';

export const Swatch = ({ nature, className = '' }) => (
  <span aria-hidden="true" className={cx('inline-block w-3 h-3 rounded-[3px] shrink-0', className)} style={{ background: NATURE[nature].color }} />
);

/**
 * Barra única dividida nas partes de um total. Partes negativas não cabem na
 * barra e aparecem só na lista que a acompanha.
 * parts: [{ id, label, nature, value }]
 */
export const SplitBar = ({ parts, height = 40, format = brl, className = '' }) => {
  const shown = parts.filter((p) => p.value > 0);
  const total = shown.reduce((a, p) => a + p.value, 0);
  if (total <= 0) return <div className={cx('rounded-[4px] bg-surface-3', className)} style={{ height }} />;
  return (
    <div className={cx('flex gap-[2px]', className)} style={{ height }} role="img" aria-label={shown.map((p) => `${p.label} ${pct((p.value / total) * 100, 1)}`).join(', ')}>
      {shown.map((p) => (
        <span
          key={p.id}
          title={`${p.label}: ${format(p.value)} (${pct((p.value / total) * 100, 1)})`}
          className="h-full min-w-[3px] first:rounded-l-[4px] last:rounded-r-[4px] transition-[flex-grow] duration-150"
          style={{ flexGrow: p.value / total, flexBasis: 0, background: NATURE[p.nature].color }}
        />
      ))}
    </div>
  );
};

/** A mesma divisão em pé, com a primeira parte no topo. */
export const SplitColumn = ({ parts, width = 52, className = '' }) => {
  const shown = parts.filter((p) => p.value > 0);
  const total = shown.reduce((a, p) => a + p.value, 0);
  return (
    <div aria-hidden="true" className={cx('flex flex-col gap-[2px]', className)} style={{ width }}>
      {total > 0 ? shown.map((p) => (
        <span key={p.id} title={`${p.label}: ${pct((p.value / total) * 100, 1)}`} className="w-full min-h-[3px] first:rounded-t-[4px] last:rounded-b-[4px] transition-[flex-grow] duration-150" style={{ flexGrow: p.value / total, flexBasis: 0, background: NATURE[p.nature].color }} />
      )) : <span className="flex-1 rounded-[4px] bg-surface-3" />}
    </div>
  );
};
