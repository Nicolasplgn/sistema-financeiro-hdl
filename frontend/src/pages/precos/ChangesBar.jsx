// O que mudou no teste, com salvar e desfazer. Só aparece quando há mudança, e
// embaixo de tudo: em cima, empurraria a tabela no meio da digitação.
import React, { useState } from 'react';
import { Button } from '../../components/ui';
import { channelLabel, modelLabel, money, pctShort } from '../../utils/format';
import { FIELD_LABEL } from './composition';

const ChangesBar = ({ sim, product, channel, products, loss, onReset, onSave }) => {
  const [saving, setSaving] = useState(false);
  const changes = Object.entries(sim.channel).map(([field, value]) => {
    const f = field === 'sales_target' ? (v) => `R$ ${money(v)}` : (v) => pctShort(v);
    return `${FIELD_LABEL[field] ?? field} de ${f(Number(channel[field] || 0))} para ${f(value)}`;
  });
  if (sim.allocation_percent !== undefined) changes.push(`Rateio do ${modelLabel(product)} de ${pctShort(product.allocation_percent)} para ${pctShort(sim.allocation_percent)}`);
  if (sim.ipi_tier !== undefined) changes.push(`Faixa do IPI para ${sim.ipi_tier}`);
  if (changes.length === 0) return null;

  const channelWide = Object.keys(sim.channel).length > 0 && products > 1;
  const save = async () => { setSaving(true); await onSave(); setSaving(false); };

  return (
    <div role="status" className="pop sticky bottom-3 sm:bottom-5 z-20 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-[10px] bg-ink text-canvas px-5 py-3.5 shadow-pop">
      <div className="flex-1 min-w-[240px]">
        <p className="font-semibold">{changes.join('; ')}</p>
        <p className="text-sm opacity-80">
          {!onSave ? 'É só um teste: o seu acesso não grava.' : loss ? 'Abaixo do custo: dá para testar, mas não para salvar um lucro negativo.' : channelWide ? `Ao salvar, vale para os ${products} modelos de ${channelLabel(channel)}.` : 'Ainda não foi gravado.'}
        </p>
      </div>
      <div className="flex gap-2">
        <Button onClick={onReset} className="!bg-transparent !text-canvas !border-current">Desfazer</Button>
        {onSave && <Button onClick={save} loading={saving} disabled={loss} className="!bg-canvas !text-ink !border-transparent">Salvar</Button>}
      </div>
    </div>
  );
};

export default ChangesBar;
