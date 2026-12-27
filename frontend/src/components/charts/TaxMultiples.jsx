// Um gráfico pequeno para cada imposto, mês a mês. Cada um tem a sua escala:
// o PIS não some ao lado do ICMS. Passe o mouse em um mês para ver o valor.
// `off` num mês deixa a barra cinza: está fora do período escolhido.
import React, { useState } from 'react';
import { brl, monthName, pct } from '../../utils/format';

const TaxChart = ({ tax, total, inIt }) => {
  const [active, setActive] = useState(null);
  const max = Math.max(...tax.values.map((v) => v.value), 0);
  const shown = active === null ? null : tax.values[active];
  return (
    <figure className="bg-surface border border-line rounded-[10px] px-4 pt-3.5 pb-3 min-w-0">
      <figcaption>
        <span className="flex items-baseline justify-between gap-2"><span className="font-semibold">{tax.label}</span><span className="text-xs text-ink-2 num">{pct(total > 0 ? (tax.total / total) * 100 : 0, 1)} dos impostos</span></span>
        <span className="block num" aria-live="polite">
          <span className="text-lg font-heavy">{brl(shown ? shown.value : tax.total)}</span>
          <span className="text-sm text-ink-2"> {shown ? `em ${monthName(shown.mes, { year: false })}` : inIt}</span>
        </span>
      </figcaption>
      <div className="mt-3 flex items-end gap-1 h-[84px] print:h-[52px] border-b border-line-strong" onMouseLeave={() => setActive(null)}>
        {tax.values.map((v, i) => (
          <div key={v.mes} className="flex-1 h-full flex items-end justify-center" onMouseEnter={() => setActive(i)}>
            <span className="block w-full max-w-[34px] rounded-t-[4px] transition-opacity" style={{ height: v.value > 0 && max > 0 ? `max(2px, ${(v.value / max) * 100}%)` : 0, background: v.off ? 'var(--line-strong)' : 'var(--m-tax)', opacity: active === null || active === i ? 1 : 0.4 }} />
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="flex gap-1 pt-1 text-xs text-ink-2">
        {tax.values.map((v) => <span key={v.mes} className="flex-1 text-center">{monthName(v.mes, { year: false }).slice(0, tax.values.length > 8 ? 1 : 3)}</span>)}
      </div>
    </figure>
  );
};

/** taxes: [{ id, label, total, values: [{ mes, value, off? }] }] já sem os zerados. */
const TaxMultiples = ({ taxes, inIt = 'no período' }) => {
  const total = taxes.reduce((a, t) => a + t.total, 0);
  return <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-3 print:gap-2">{[...taxes].sort((a, b) => b.total - a.total).map((t) => <TaxChart key={t.id} tax={t} total={total} inIt={inIt} />)}</div>;
};

export default TaxMultiples;
