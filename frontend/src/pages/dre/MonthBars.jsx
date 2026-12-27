// O lucro de cada mês do ano. É também o jeito mais rápido de trocar de período.
import React from 'react';
import { cx } from '../../utils/cx';
import { brl, brlShort, MONTHS_LONG, MONTHS_SHORT } from '../../utils/format';

const HEIGHT = 112;

/** months: [{ value: número|null, future }]; `selected`: índices em destaque. */
const MonthBars = ({ months, selected, onPick, requested }) => {
  const values = months.map((m) => m.value ?? 0);
  const high = Math.max(...values, 0);
  const low = Math.min(...values, 0);
  const span = high - low || 1;
  const zero = (high / span) * HEIGHT;
  return (
    <div className="grid grid-cols-12 gap-0.5 sm:gap-1.5" role="group" aria-label="Escolher o mês">
      {months.map((m, i) => {
        const on = selected.includes(i);
        const empty = m.value === null;
        const size = Math.max((Math.abs(m.value ?? 0) / span) * HEIGHT, 3);
        const status = empty ? (requested.includes(i) ? 'pedido à contabilidade' : m.future ? 'ainda não chegou' : 'sem DRE') : `${m.value < 0 ? 'prejuízo' : 'lucro'} de ${brl(Math.abs(m.value))}`;
        return (
          <button
            key={MONTHS_SHORT[i]}
            type="button"
            aria-pressed={on}
            title={`${MONTHS_LONG[i]}: ${status}`}
            aria-label={`${MONTHS_LONG[i]}: ${status}`}
            onClick={() => onPick(i)}
            className={cx('min-w-0 rounded-[6px] px-0.5 pt-2 pb-1.5 text-center transition-colors hover:bg-surface-3', on && 'bg-surface-3')}
          >
            <span className="relative block" style={{ height: HEIGHT }}>
              <span className="absolute inset-x-0 border-t border-line-strong" style={{ top: zero }} />
              {empty
                ? <span className="absolute left-1/2 -translate-x-1/2 w-[70%] max-w-[34px] h-7 rounded-t-[4px] border border-b-0 border-dashed border-ink-3" style={{ top: Math.max(zero - 28, 0), opacity: m.future ? 0.45 : 1 }} />
                : <span className={cx('absolute left-1/2 -translate-x-1/2 w-[70%] max-w-[34px]', m.value < 0 ? 'rounded-b-[4px]' : 'rounded-t-[4px]')} style={{ height: size, top: m.value < 0 ? zero : zero - size, background: on ? `var(--m-${m.value < 0 ? 'loss' : 'profit'})` : 'var(--line-strong)' }} />}
            </span>
            <span className={cx('block mt-1.5 text-xs', on ? 'font-semibold text-ink' : 'text-ink-2')}>{MONTHS_SHORT[i]}</span>
            <span className={cx('hidden md:block text-xs num truncate', on ? 'text-ink' : 'text-ink-2')}>{empty ? (requested.includes(i) ? 'pedido' : m.future ? '' : 'falta') : brlShort(m.value).replace('R$ ', '')}</span>
          </button>
        );
      })}
    </div>
  );
};

export default MonthBars;
