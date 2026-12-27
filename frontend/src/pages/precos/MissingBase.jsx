// Preço que ainda não dá para calcular: mostra o que falta e deixa preencher ali mesmo.
import React, { useState } from 'react';
import { Button, ButtonLink, Field, Input, Panel } from '../../components/ui';
import { brl, channelLabel, modelLabel, toInput, toNumber } from '../../utils/format';

const MissingBase = ({ result, product, channel, editor }) => {
  const m = result.markup;
  const target = Number(result.canal.sales_target || 0);
  const [form, setForm] = useState({ target: toInput(target || ''), share: toInput(Number(result.produto.allocation_percent) || '') });
  const name = `${modelLabel(product)} em ${channelLabel(channel)}`;

  if (m.status === 'SEM_CUSTO') {
    return (
      <Panel className="!p-6 sm:!p-8">
        <h2 className="text-lg font-heavy">{name} ainda não tem preço</h2>
        <p className="mt-2 text-ink-2 max-w-[62ch]">Falta a ficha técnica: os componentes do modelo dão o custo de compra, que é o ponto de partida do preço.</p>
        <ButtonLink edits to={`/precos/fichas/${product.id}`} variant="primary" className="mt-5">Preencher a ficha técnica</ButtonLink>
      </Panel>
    );
  }

  const submit = (e) => {
    e.preventDefault();
    editor.setChannelField('sales_target', toNumber(form.target));
    if (!result.parametros.rateio_total) editor.setAllocation(toNumber(form.share));
  };
  const ready = toNumber(form.target) > 0 && (result.parametros.rateio_total || toNumber(form.share) > 0);
  const noTaxes = ['icms_out_percent', 'pis_out_percent', 'cofins_out_percent', 'commission_percent', 'freight_percent'].every((f) => Number(channel[f] || 0) === 0);

  return (
    <Panel className="!p-6 sm:!p-8">
      <h2 className="text-lg font-heavy">{name} ainda não tem preço</h2>
      <p className="mt-2 text-ink-2 max-w-[66ch]">
        O preço carrega uma parte da estrutura da empresa. Para saber quanto cabe a cada peça, o sistema precisa de quanto este canal vende por mês e de quanto dessa venda vem do {modelLabel(product)}.
      </p>
      <form onSubmit={submit} className="mt-6 flex flex-wrap items-end gap-4">
        <Field label={`Meta de venda de ${channelLabel(channel)}`} className="w-full sm:w-[240px]">
          <Input prefix="R$" suffix="por mês" inputMode="decimal" value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} placeholder="0,00" />
        </Field>
        {!result.parametros.rateio_total && (
          <Field label={`Quanto vem do ${modelLabel(product)}`} className="w-full sm:w-[200px]">
            <Input suffix="%" inputMode="decimal" value={form.share} onChange={(e) => setForm({ ...form, share: e.target.value })} placeholder="0" />
          </Field>
        )}
        <Button type="submit" variant="primary" size="lg" className="!h-11" disabled={!ready}>Ver o preço</Button>
      </form>
      <p className="mt-4 text-sm text-ink-2 max-w-[66ch]">
        O custo de compra já está pronto: {brl(m.preco_compra)}.
        {noTaxes && <> Este canal está com impostos e comissão zerados; preencha em “A conta completa” antes de usar o preço.</>}
      </p>
    </Panel>
  );
};

export default MissingBase;
