// Os três quadros da planilha TRIBUTOS em uma tabela: imposto da venda,
// crédito da compra e o que falta pagar, tributo a tributo.
import React from 'react';
import { Alert, ButtonLink, Figures, Section } from '../../components/ui';
import { SplitBar } from '../../components/money';
import { brl, money, pct } from '../../utils/format';

const PriceTaxes = ({ result }) => {
  const { tributos: t, markup: m, parametros: p } = result;
  if (!t.devido) {
    return (
      <Alert tone="info" action={<ButtonLink edits size="sm" to="/precos/canais">Completar canais e rateio</ButtonLink>}>
        O imposto da venda depende do preço, que ainda não foi calculado. Os créditos da compra já somam {brl(t.compra.total_com_icms)} por peça.
      </Alert>
    );
  }
  const rows = [
    { key: 'icms', label: 'ICMS' }, { key: 'difal', label: 'DIFAL', credit: false }, { key: 'pis', label: 'PIS' }, { key: 'cofins', label: 'COFINS' }, { key: 'ipi', label: 'IPI' },
  ];
  const price = t.venda.preco_venda;
  const total = t.devido.total;

  return (
    <div className="space-y-6">
      <Figures items={[
        { label: 'Impostos da venda', value: brl(t.venda.total) },
        { label: 'Crédito da compra', value: brl(t.compra.total_com_icms), hint: 'já pago pelos fornecedores' },
        { label: 'IR e CSLL', value: brl(t.devido.ir + t.devido.csll), hint: 'sobre o lucro' },
        { label: 'Imposto a pagar por peça', value: brl(total) },
        { label: 'Carga efetiva', value: pct(t.devido.aliquota_efetiva), hint: `de cada peça de ${brl(price)}` },
      ]}
      />
      {total > 0 && total < price && (
        <SplitBar height={28} parts={[{ id: 'i', label: 'Imposto a pagar', nature: 'tax', value: total }, { id: 'r', label: 'Fica na empresa', nature: 'revenue', value: price - total }]} />
      )}
      <Section title="Imposto por imposto" description="Valores por peça vendida.">
        <div className="overflow-x-auto scroll-thin rounded-[10px] border border-line bg-surface">
          <table className="list min-w-[620px]">
            <thead>
              <tr><th>Imposto</th><th className="r">Alíquota na venda</th><th className="r">Na venda</th><th className="r">Crédito da compra</th><th className="r">A pagar</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td className="font-semibold">{r.label}</td>
                  <td className="r num">{pct(t.venda.aliquotas[r.key])}</td>
                  <td className="r num">{money(t.venda[r.key])}</td>
                  <td className="r num">{r.credit === false ? '—' : money(t.compra[r.key])}</td>
                  <td className="r num font-semibold">{money(t.devido[r.key])}</td>
                </tr>
              ))}
              <tr><td className="font-semibold">IR</td><td className="r num">{pct(p.ir_percent)} do lucro</td><td className="r">—</td><td className="r">—</td><td className="r num font-semibold">{money(t.devido.ir)}</td></tr>
              <tr><td className="font-semibold">CSLL</td><td className="r num">{pct(p.csll_percent)} do lucro</td><td className="r">—</td><td className="r">—</td><td className="r num font-semibold">{money(t.devido.csll)}</td></tr>
            </tbody>
            <tfoot>
              <tr><td>Total</td><td /><td className="r num">{money(t.venda.total)}</td><td className="r num">{money(t.compra.total_com_icms)}</td><td className="r num">{money(total)}</td></tr>
            </tfoot>
          </table>
        </div>
        <p className="mt-3 text-sm text-ink-2 max-w-[80ch]">
          Valor negativo é crédito que sobra para usar em outra venda. Na planilha, o “total” do quadro de compra deixa o ICMS de fora: seria {brl(t.compra.total)}.
          {m.lucro.antes_ir_cs === 0 && ' Com lucro zero não há IR nem CSLL.'}
        </p>
      </Section>
    </div>
  );
};

export default PriceTaxes;
