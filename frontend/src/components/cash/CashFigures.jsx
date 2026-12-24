// Os quatro números do caixa e a frase que diz se vai faltar dinheiro.
import React from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { cx } from '../../utils/cx';
import { brl, brl0, plural } from '../../utils/format';
import { dayText } from '../../utils/dates';

const Tile = ({ label, value, tone, children }) => (
  <div className="flex-1 min-w-[150px] px-5 py-4 -mb-px border-b border-r border-line last:border-r-0">
    <dt className="text-sm text-ink-2">{label}</dt>
    <dd className={cx('mt-0.5 text-lg sm:text-xl font-heavy num', tone)}>{value}</dd>
    {React.Children.toArray(children).map((line, i) => <dd key={i} className="text-sm text-ink-2 num">{line}</dd>)}
  </div>
);

const bills = (n) => plural(n, 'conta', 'contas');

export const CashFigures = ({ cash }) => {
  const late = cash.atrasado.receber.qtd + cash.atrasado.pagar.qtd;
  const days = cash.dias.length - 1;
  const shown = cash.bancos.slice(0, 4);
  return (
    <dl className="grid grid-cols-2 sm:flex sm:flex-wrap bg-surface border border-line rounded-[10px] overflow-hidden">
      <Tile label="Em caixa agora" value={brl0(cash.saldo)} tone={cash.saldo < 0 ? 'text-neg' : 'text-ink'}>
        {shown.map((b) => <span key={b.id}>{b.empresa ? `${b.empresa}, ` : ''}{b.nome}: {brl0(b.saldo)}</span>)}
        {cash.bancos.length > shown.length && <span>e mais {plural(cash.bancos.length - shown.length, 'banco', 'bancos')}</span>}
      </Tile>
      <Tile label={`A receber em ${days} dias`} value={brl0(cash.receber.valor)} tone="text-pos">{bills(cash.receber.qtd)}</Tile>
      <Tile label={`A pagar em ${days} dias`} value={brl0(cash.pagar.valor)} tone="text-ink">{bills(cash.pagar.qtd)}</Tile>
      <Tile label="Atrasado" value={late > 0 ? bills(late) : 'Nada'} tone={late > 0 ? 'text-neg' : 'text-ink'}>
        {cash.atrasado.receber.qtd > 0 && <span>A receber: {brl0(cash.atrasado.receber.valor)}</span>}
        {cash.atrasado.pagar.qtd > 0 && <span>A pagar: {brl0(cash.atrasado.pagar.valor)}</span>}
      </Tile>
    </dl>
  );
};

/** "Em 05/01 vão faltar R$ 11.844,11. Cobrar os R$ 12.600,00 atrasados resolve." */
export const CashAlert = ({ cash }) => {
  const { falta, menor, atrasado } = cash;
  const days = cash.dias.length - 1;
  const text = falta
    ? `${falta.desde !== menor.dia ? `O caixa fica negativo em ${dayText(falta.desde)} e, em ${dayText(menor.dia)}, faltam` : `Em ${dayText(menor.dia)} vão faltar`} ${brl(falta.valor)}.${atrasado.receber.valor > 0 ? ` Cobrar os ${brl(atrasado.receber.valor)} atrasados ${falta.cobrar_resolve ? 'resolve' : 'ajuda, mas não resolve'}.` : ''}`
    : `Dá para pagar tudo nos próximos ${days} dias. O dia mais apertado é ${dayText(menor.dia)}, com ${brl(menor.saldo)}.`;
  const Icon = falta ? AlertTriangle : CheckCircle2;
  return (
    <p aria-live="polite" aria-atomic="true" className={cx('flex items-start gap-2.5 rounded-[8px] px-4 py-3 font-semibold', falta ? 'bg-neg-soft text-neg' : 'bg-pos-soft text-pos')}>
      <Icon size={18} className="shrink-0 mt-px" aria-hidden="true" /><span>{text}</span>
    </p>
  );
};
