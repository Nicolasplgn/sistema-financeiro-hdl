// Canais e rateio: o "PAINEL DE RATEIO" da planilha. Uma coluna por canal, o
// rateio por modelo e os parâmetros gerais.
import React, { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { EllipsisVertical, Pencil, Plus, Trash2 } from 'lucide-react';
import http from '../../services/http';
import { Alert, Button, CanEdit, EmptyState, Field, Input, Modal, Section, SheetLegend, Toggle } from '../../components/ui';
import { useReadOnly } from '../../components/ui/readOnly';
import Menu, { MenuItem } from '../../components/ui/Menu';
import { useConfirm } from '../../components/ui/useConfirm';
import { CalcCell, NumberCell, SheetFrame } from '../../components/ui/sheet';
import { Swatch } from '../../components/money';
import { calmCase, channelLabel, modelLabel, money, pct } from '../../utils/format';

const GROUPS = [
  {
    label: 'Quanto vende e quanto da estrutura paga',
    nature: 'cost',
    rows: [
      { field: 'sales_target', label: 'Meta de venda por mês', format: 'money', sum: true },
      { field: 'fixed_cost_share_percent', label: 'Parte do custo fixo', sum: true, must: true },
      { field: 'payroll_share_percent', label: 'Parte da folha', sum: true, must: true },
      { field: 'prolabore_share_percent', label: 'Parte do pró-labore', sum: true, must: true },
    ],
  },
  {
    label: 'Impostos da venda',
    nature: 'tax',
    rows: [
      { field: 'icms_out_percent', label: 'ICMS' }, { field: 'difal_out_percent', label: 'DIFAL' }, { field: 'pis_out_percent', label: 'PIS' },
      { field: 'cofins_out_percent', label: 'COFINS' }, { field: 'ir_csll_percent', label: 'IR e CSLL' },
      { field: 'ipi_tier1_percent', label: 'IPI, faixa 1' }, { field: 'ipi_tier2_percent', label: 'IPI, faixa 2' },
    ],
  },
  {
    label: 'Despesas de venda',
    nature: 'sell',
    rows: [
      { field: 'commission_percent', label: 'Comissão' }, { field: 'marketing_percent', label: 'Propaganda' }, { field: 'freight_percent', label: 'Frete da entrega' },
      { field: 'default_rate_percent', label: 'Inadimplência' }, { field: 'financial_cost_percent', label: 'Custo financeiro' }, { field: 'cash_discount_percent', label: 'Desconto à vista, por dentro' },
    ],
  },
  { label: 'Lucro', nature: 'profit', rows: [{ field: 'profit_margin_percent', label: 'Lucro desejado' }] },
];

const PARAMS = [
  { field: 'pis_credit_percent', label: 'Crédito de PIS na compra', where: 'Ficha técnica' },
  { field: 'cofins_credit_percent', label: 'Crédito de COFINS na compra', where: 'Ficha técnica' },
  { field: 'icms_credit_imported_percent', label: 'Crédito de ICMS, componente importado', where: 'Ficha técnica' },
  { field: 'icms_credit_national_percent', label: 'Crédito de ICMS, componente nacional', where: 'Ficha técnica' },
  { field: 'ir_percent', label: 'IR sobre o lucro', where: 'Preço e impostos' },
  { field: 'csll_percent', label: 'CSLL sobre o lucro', where: 'Preço e impostos' },
  { field: 'outside_discount_percent', label: 'Desconto por fora', where: 'Preço de tabela' },
  { field: 'attendance_bonus_percent', label: 'Adicional de assiduidade', where: 'Folha' },
  { field: 'fgts_percent', label: 'FGTS', where: 'Folha' },
  { field: 'fgts_fine_percent', label: 'Multa do FGTS', where: 'Folha' },
];

const NameModal = ({ open, title, description, label, placeholder, initial = '', confirmLabel, onClose, onSave }) => {
  const [name, setName] = useState(initial);
  const submit = (e) => { e.preventDefault(); if (name.trim()) onSave(name.trim()); };
  return (
    <Modal open={open} onClose={onClose} title={title} description={description} size="sm" footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" form="nome-canal" disabled={!name.trim()}>{confirmLabel}</Button></>}>
      <form id="nome-canal" onSubmit={submit}><Field label={label}><Input value={name} onChange={(e) => setName(e.target.value)} placeholder={placeholder} /></Field></form>
    </Modal>
  );
};

const CanaisPage = () => {
  const readOnly = useReadOnly();
  const ctx = useOutletContext();
  const { painel, savePainel, run, companyId } = ctx;
  const [confirm, confirmDialog] = useConfirm();
  const [editing, setEditing] = useState(null); // 'novo' ou o canal que muda de nome
  const { canais, produtos, somas, parametros, totais_mensais: totais } = painel;
  const rateioTotal = Boolean(parametros.rateio_total);

  const setChannel = (id, field, value) => savePainel({ canais: [{ id, [field]: value }] });
  const removeChannel = async (c) => {
    if (await confirm({ title: `Excluir o canal ${channelLabel(c)}?`, description: 'A meta, os impostos e o rateio dele são apagados, e os preços deste canal somem.', confirmLabel: 'Excluir canal', danger: true })) {
      run(() => http.delete(`/sales-channels/${c.id}`), ['painel'], `${channelLabel(c)} excluído.`);
    }
  };
  const saveName = async (name) => {
    const target = editing;
    setEditing(null);
    if (target === 'novo') await run(() => http.post('/sales-channels', { company_id: companyId, name }), ['painel'], `${name} criado. Preencha a coluna dele.`);
    else await savePainel({ canais: [{ id: target.id, name }] }, 'Nome trocado.');
  };

  return (
    <div className="space-y-12">
      {confirmDialog}
      <NameModal
        key={editing?.id ?? editing ?? 'fechado'}
        open={Boolean(editing)}
        initial={editing && editing !== 'novo' ? calmCase(editing.name) : ''}
        title={editing === 'novo' ? 'Novo canal de venda' : 'Trocar o nome do canal'}
        description={editing === 'novo' ? 'Um canal tem meta, impostos e despesas próprias. Ex.: Loja física, B2B fora do PR.' : undefined}
        label="Nome do canal"
        placeholder="B2B fora do PR"
        confirmLabel={editing === 'novo' ? 'Criar canal' : 'Salvar nome'}
        onClose={() => setEditing(null)}
        onSave={saveName}
      />

      <Section title="Canais de venda" description={readOnly ? 'Uma coluna por canal.' : 'Uma coluna por canal. Tudo o que muda aqui é gravado na hora e recalcula os preços.'} actions={<><SheetLegend /><Button edits icon={Plus} size="sm" onClick={() => setEditing('novo')}>Novo canal</Button></>}>
        {canais.length === 0 ? (
          <EmptyState title="Nenhum canal ainda" description="Crie um para cada jeito de vender: online, B2B dentro do estado, B2B fora, exportação." action={<Button edits variant="primary" onClick={() => setEditing('novo')}>Criar o primeiro canal</Button>} />
        ) : (
          <SheetFrame>
            <table className="sheet" style={{ minWidth: 380 + canais.length * 150 }}>
              <thead>
                <tr>
                  <th className="text-left sticky-col min-w-[230px]"><span className="sr-only">Campo</span></th>
                  {canais.map((c) => (
                    <th key={c.id} className="!pr-1 min-w-[150px]">
                      <span className="flex items-center justify-end gap-0.5">
                        <span className="text-ink !whitespace-normal text-right">{channelLabel(c)}</span>
                        <CanEdit><Menu align="right" className="!min-w-[180px] font-normal" trigger={({ toggle, props }) => <button type="button" onClick={toggle} aria-label={`Opções de ${channelLabel(c)}`} className="w-7 h-7 rounded-[5px] inline-flex items-center justify-center hover:bg-surface-3" {...props}><EllipsisVertical size={15} /></button>}>
                          {(close) => (
                            <>
                              <MenuItem icon={Pencil} onClick={() => { close(); setEditing(c); }}>Trocar o nome</MenuItem>
                              <MenuItem icon={Trash2} onClick={() => { close(); removeChannel(c); }}>Excluir canal</MenuItem>
                            </>
                          )}
                        </Menu></CanEdit>
                      </span>
                    </th>
                  ))}
                  <th className="text-right w-[150px]">Soma</th>
                </tr>
              </thead>
              <tbody>
                {GROUPS.map((g) => (
                  <React.Fragment key={g.label}>
                    <tr className="group"><td colSpan={canais.length + 2}><span className="inline-flex items-center gap-2"><Swatch nature={g.nature} />{g.label}</span></td></tr>
                    {g.rows.map((row) => {
                      const sum = row.sum ? somas[row.field] : null;
                      const wrong = row.must && Math.abs(sum - 100) > 0.005;
                      return (
                        <tr key={row.field}>
                          <td className="cell sticky-col">{row.label}</td>
                          {canais.map((c) => (
                            <NumberCell key={c.id} value={Number(c[row.field] || 0)} format={row.format ?? 'percent'} label={`${row.label}, ${channelLabel(c)}`} min={0} onCommit={(v) => setChannel(c.id, row.field, v)} />
                          ))}
                          <CalcCell strong={wrong || row.sum}>{row.sum ? (wrong ? <span className="text-neg">{pct(sum)}, falta fechar 100%</span> : row.format === 'money' ? money(sum) : pct(sum)) : ''}</CalcCell>
                        </tr>
                      );
                    })}
                    {g.nature === 'cost' && (
                      <tr>
                        <td className="cell sticky-col">Estrutura que o canal paga por mês</td>
                        {canais.map((c) => {
                          const value = c.apropriacao.custo_fixo + c.apropriacao.pro_labore + c.apropriacao.salarios;
                          const target = Number(c.sales_target);
                          return (
                            <CalcCell key={c.id} strong title={`Custo fixo ${money(c.apropriacao.custo_fixo)}, folha ${money(c.apropriacao.salarios)}, pró-labore ${money(c.apropriacao.pro_labore)}`}>
                              {money(value)}{target > 0 && value > 0 && <span className="block text-xs font-normal text-ink-2">{pct((value / target) * 100, 1)} da meta</span>}
                            </CalcCell>
                          );
                        })}
                        <CalcCell value={totais.fixed + totais.payroll + totais.prolabore} strong />
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </SheetFrame>
        )}
      </Section>

      <Section
        title="Rateio por modelo"
        description="Quanto da meta de cada canal vem de cada modelo. O modelo que vende mais paga uma parte maior da estrutura."
        actions={<Toggle disabled={readOnly} checked={rateioTotal} onChange={(v) => savePainel({ parametros: { rateio_total: v } }, v ? 'Rateio total ligado: cada modelo é calculado como se vendesse a meta inteira.' : 'Rateio total desligado.')} label="Rateio total" description="Calcula cada modelo como se ele vendesse a meta inteira" />}
      >
        {produtos.length === 0 ? <Alert>Nenhum modelo cadastrado. Crie os modelos em Fichas técnicas.</Alert> : (
          <SheetFrame>
            <table className="sheet" style={{ minWidth: 500 + canais.length * 150 }}>
              <thead>
                <tr>
                  <th className="text-left sticky-col min-w-[230px]">Modelo</th>
                  <th className="text-right w-[120px]">Rateio</th>
                  {canais.map((c) => <th key={c.id} className="text-right">{channelLabel(c)}, venda atribuída</th>)}
                </tr>
              </thead>
              <tbody>
                {produtos.map((p) => (
                  <tr key={p.id}>
                    <td className="cell sticky-col"><span className="font-semibold">{modelLabel(p)}</span></td>
                    <NumberCell value={rateioTotal ? 100 : p.allocation_percent} format="percent" min={0} disabled={rateioTotal} label={`Rateio do ${modelLabel(p)}`} onCommit={(v) => savePainel({ produtos: [{ id: p.id, allocation_percent: v }] })} />
                    {canais.map((c) => <CalcCell key={c.id} value={(Number(c.sales_target || 0) * (rateioTotal ? 100 : p.allocation_percent)) / 100} />)}
                  </tr>
                ))}
                <tr className="total">
                  <td className="cell sticky-col">Soma</td>
                  <td className="cell text-right num">{rateioTotal ? '100% cada' : <span className={Math.abs(somas.allocation_percent - 100) > 0.005 ? 'text-neg' : ''}>{pct(somas.allocation_percent)}</span>}</td>
                  {canais.map((c) => <td key={c.id} className="cell text-right num">{rateioTotal ? '—' : money((Number(c.sales_target || 0) * somas.allocation_percent) / 100)}</td>)}
                </tr>
              </tbody>
            </table>
          </SheetFrame>
        )}
        {!rateioTotal && produtos.length > 0 && Math.abs(somas.allocation_percent - 100) > 0.005 && <Alert tone="warning" className="mt-3">O rateio soma {pct(somas.allocation_percent)}. Para a estrutura inteira entrar nos preços, ele precisa fechar em 100%.</Alert>}
      </Section>

      <Section title="Percentuais gerais" description="Valem para todos os modelos e canais. Normalmente só mudam quando a lei muda.">
        <SheetFrame className="max-w-[720px]">
          <table className="sheet">
            <thead><tr><th className="text-left">Percentual</th><th className="text-left">Usado em</th><th className="text-right w-[130px]">Valor</th></tr></thead>
            <tbody>
              {PARAMS.map((p) => (
                <tr key={p.field}>
                  <td className="cell">{p.label}</td>
                  <td className="cell text-ink-2">{p.where}</td>
                  <NumberCell value={Number(parametros[p.field])} format="percent" min={0} label={p.label} onCommit={(v) => savePainel({ parametros: { [p.field]: v } })} />
                </tr>
              ))}
            </tbody>
          </table>
        </SheetFrame>
      </Section>
    </div>
  );
};

export default CanaisPage;
