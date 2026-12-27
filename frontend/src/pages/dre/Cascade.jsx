// Do faturamento ao lucro: cada linha tira ou soma a partir de onde a anterior parou.
// Abrir uma linha mostra o que há dentro dela, imposto por imposto, despesa por despesa.
import React, { Fragment, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { NATURE } from '../../utils/money';
import { cx } from '../../utils/cx';
import { brl, money, pct } from '../../utils/format';
import { plain } from './accounting';
import { cascade, change } from './period';

const TONE = { pos: 'text-pos', neg: 'text-neg' };
const shortName = (l) => plain(l.label).replace(/ sobre (as )?vendas$/i, '').replace(/^Despesas (com )?/i, '').replace(/^./, (c) => c.toUpperCase());
const listed = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`);

const Track = ({ from, to, low, high, color, thin }) => {
  const at = (v) => ((v - low) / (high - low || 1)) * 100;
  const left = Math.min(at(from), at(to));
  return (
    <div className={cx('relative min-w-[120px]', thin ? 'h-3' : 'h-[18px]')} aria-hidden="true">
      {low < 0 && <span className="absolute inset-y-[-6px] border-l border-line-strong" style={{ left: `${at(0)}%` }} />}
      <span className="absolute inset-y-0 rounded-[3px] min-w-[2px]" style={{ left: `${left}%`, width: `${Math.abs(at(to) - at(from))}%`, background: color, opacity: thin ? 0.7 : 1 }} />
    </div>
  );
};

const Compared = ({ list, id, ids, isResult }) => list.map((c, i) => {
  const of = (map) => (ids ?? [id]).reduce((a, x) => a + (map.get(x) ?? 0), 0);
  const before = of(c.before);
  const d = change(of(c.now), before, isResult);
  return <td key={c.id} className={cx('r num whitespace-nowrap', i > 0 || list.length === 1 ? 'hidden md:table-cell' : 'hidden lg:table-cell')} title={d ? `Era ${brl(before)}` : undefined}><span className={d ? TONE[d.tone] : 'text-ink-3'}>{d?.text ?? '–'}</span></td>;
});

const Cascade = ({ lines, compare, accountLines, onAccounts }) => {
  const [open, setOpen] = useState({});
  const { rows, low, high } = cascade(lines);
  const net = lines.find((l) => l.id === 'receita_liquida').total;
  const share = (v) => (net ? pct((v / net) * 100, 1) : '–');
  const notes = compare.map((c) => c.note).filter(Boolean);
  return (
    <>
      <div className="overflow-x-auto scroll-thin bg-surface border border-line rounded-[10px]">
        <table className="list cascade">
          <thead>
            <tr>
              <th>Conta</th>
              <th className="hidden sm:table-cell w-[38%]">Do faturamento ao lucro</th>
              <th className="r">Valor em R$</th>
              <th className="r hidden sm:table-cell">% da líquida</th>
              {compare.map((c, i) => <th key={c.id} className={cx('r', i > 0 || compare.length === 1 ? 'hidden md:table-cell' : 'hidden lg:table-cell')}>{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const expandable = r.parts.length > 1 || (r.parts.length === 1 && r.id !== 'custos');
              const single = r.id === 'desp_pessoal' ? 'desp_pessoal' : r.id === 'custos' && r.parts.length === 1 ? r.parts[0].line.id : null;
              const line = single && accountLines.has(single) ? lines.find((l) => l.id === single) : null;
              const names = r.parts.map((p) => shortName(p.line));
              const label = <span className="min-w-0"><span className="block">{r.result && r.value < 0 ? 'Prejuízo' : r.label}</span>{!open[r.id] && !r.total && names.length > 0 && !line && <span className="block text-xs text-ink-2 font-normal">{listed(names)}</span>}</span>;
              return (
                <Fragment key={r.id}>
                  <tr className={cx(r.total && 'total', r.result && 'result')}>
                    <td>
                      {expandable
                        ? <button type="button" className="flex items-start gap-1.5 text-left hover:underline underline-offset-4" aria-expanded={Boolean(open[r.id])} onClick={() => setOpen((o) => ({ ...o, [r.id]: !o[r.id] }))}>{open[r.id] ? <ChevronDown size={15} className="mt-[3px] shrink-0" /> : <ChevronRight size={15} className="mt-[3px] shrink-0" />}{label}</button>
                        : <span className="flex items-start gap-1.5"><span className="w-[15px] shrink-0" />{line ? <button type="button" className="text-left underline decoration-line-strong underline-offset-4 hover:decoration-ink" onClick={() => onAccounts(line)}>{label}</button> : label}</span>}
                    </td>
                    <td className="hidden sm:table-cell"><Track from={r.from} to={r.to} low={low} high={high} color={NATURE[r.nature].color} /></td>
                    <td className={cx('r num whitespace-nowrap', r.total && r.value < 0 && 'text-neg')}>{money(r.value).replace('-', '−')}</td>
                    <td className="r num hidden sm:table-cell">{share(Math.abs(r.value) * (r.total && r.value < 0 ? -1 : 1))}</td>
                    <Compared list={compare} id={r.id} ids={r.id === 'outras_despesas' ? ['desp_comerciais', 'desp_administrativas', 'desp_tributarias', 'desp_nao_detalhadas'] : undefined} isResult={r.total} />
                  </tr>
                  {open[r.id] && r.parts.map(({ line: l, from, to }) => (
                    <tr key={l.id} className="part">
                      <td className="!pl-10">{accountLines.has(l.id) ? <button type="button" className="text-left underline decoration-line-strong underline-offset-4 hover:decoration-ink" title="Ver as contas" onClick={() => onAccounts(l)}>{shortName(l)}</button> : shortName(l)}</td>
                      <td className="hidden sm:table-cell"><Track thin from={from} to={to} low={low} high={high} color={NATURE[r.nature].color} /></td>
                      <td className="r num whitespace-nowrap">{money(l.total).replace('-', '−')}</td>
                      <td className="r num hidden sm:table-cell">{share(Math.abs(l.total))}</td>
                      <Compared list={compare} id={l.id} />
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {notes.map((n) => <p key={n} className="mt-2 text-sm text-ink-2">{n}</p>)}
    </>
  );
};

export default Cascade;
