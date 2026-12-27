// Custos da estrutura: custo fixo, folha e pró-labore do mês, e quanto cada canal paga.
import React, { useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import { Trash2 } from 'lucide-react';
import http from '../../services/http';
import { CanEdit, IconButton, Section, SheetLegend, Toggle } from '../../components/ui';
import { useReadOnly } from '../../components/ui/readOnly';
import { useConfirm } from '../../components/ui/useConfirm';
import { CalcCell, NumberCell, SheetFrame, TextCell } from '../../components/ui/sheet';
import { cx } from '../../utils/cx';
import { brl, channelLabel, money, pct, plural } from '../../utils/format';

const SIMPLE = {
  fixo: {
    title: 'Custo fixo', description: 'O que a empresa paga todo mês, venda ou não venda: aluguel, energia, contador, sistemas.',
    dataKey: 'fixed', endpoint: 'fixed-expenses', nameField: 'name', valueField: 'amount',
    nameLabel: 'Despesa', newLabel: 'Nova despesa fixa', shareField: 'fixed_cost_share_percent',
  },
  prolabore: {
    title: 'Pró-labore', description: 'A retirada mensal de cada sócio.',
    dataKey: 'prolabore', endpoint: 'prolabore', nameField: 'partner_name', valueField: 'total_cost',
    nameLabel: 'Sócio', newLabel: 'Novo sócio', shareField: 'prolabore_share_percent',
  },
};

/** Cabeçalho das colunas "quanto cada canal paga". */
const ChannelHeads = ({ canais, field }) => canais.map((c) => (
  <th key={c.id} className="text-right min-w-[130px]">
    <span className="block">{channelLabel(c)}</span>
    <span className="block font-normal">paga {pct(Number(c[field] || 0), 0)}</span>
  </th>
));

const SimpleCosts = ({ ctx, config }) => {
  const { painel, run, companyId } = ctx;
  const [confirm, confirmDialog] = useConfirm();
  const rows = ctx[config.dataKey];
  const canais = painel.canais;
  const total = rows.reduce((acc, r) => acc + Number(r[config.valueField] || 0), 0);
  const parts = [config.dataKey, 'painel'];
  const url = `/${config.endpoint}`;

  const update = (row, body) => run(() => http.put(`${url}/${row.id}`, body), parts);
  const create = (name) => run(() => http.post(url, { company_id: companyId, [config.nameField]: name, [config.valueField]: 0 }), parts);
  const remove = async (row) => {
    const name = row[config.nameField];
    if (await confirm({ title: `Remover “${name}”?`, description: `Saem ${brl(Number(row[config.valueField]))} por mês da estrutura, e todos os preços se recalculam.`, confirmLabel: 'Remover', danger: true })) {
      run(() => http.delete(`${url}/${row.id}`), parts, `“${name}” removido.`);
    }
  };

  return (
    <Section title={config.title} description={config.description} actions={<SheetLegend />}>
      {confirmDialog}
      <SheetFrame>
        <table className="sheet" style={{ minWidth: 470 + canais.length * 130 }}>
          <thead>
            <tr>
              <th className="text-left sticky-col min-w-[260px]">{config.nameLabel}</th>
              <th className="text-right w-[150px]">Por mês</th>
              <ChannelHeads canais={canais} field={config.shareField} />
              <th className="w-10"><span className="sr-only">Ações</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <TextCell className="sticky-col" value={row[config.nameField]} required label={config.nameLabel} onCommit={(v) => update(row, { [config.nameField]: v })} />
                <NumberCell value={Number(row[config.valueField])} label={`Valor de ${row[config.nameField]}`} min={0} onCommit={(v) => update(row, { [config.valueField]: v })} />
                {canais.map((c) => <CalcCell key={c.id} value={(Number(row[config.valueField]) * Number(c[config.shareField] || 0)) / 100} />)}
                <td className="cell !px-1 text-center"><IconButton edits size="sm" variant="danger" icon={Trash2} label={`Remover ${row[config.nameField]}`} onClick={() => remove(row)} /></td>
              </tr>
            ))}
            <CanEdit>
              <tr>
                <TextCell key={`novo-${rows.length}`} className="sticky-col" value="" placeholder={`${config.newLabel}…`} label={config.newLabel} onCommit={(v) => v && create(v)} />
                <td colSpan={canais.length + 2} className="calc" />
              </tr>
            </CanEdit>
            <tr className="total">
              <td className="cell sticky-col">Total</td>
              <td className="cell text-right num">{money(total)}</td>
              {canais.map((c) => <td key={c.id} className="cell text-right num">{money((total * Number(c[config.shareField] || 0)) / 100)}</td>)}
              <td className="cell" />
            </tr>
          </tbody>
        </table>
      </SheetFrame>
    </Section>
  );
};

const Payroll = ({ ctx }) => {
  const readOnly = useReadOnly();
  const { painel, payroll, run, companyId } = ctx;
  const [confirm, confirmDialog] = useConfirm();
  const [full, setFull] = useState(() => localStorage.getItem('rc_folha_completa') === 'true');
  const canais = painel.canais;
  const p = painel.parametros;
  const parts = ['payroll', 'painel'];
  const total = payroll.reduce((acc, e) => acc + Number(e.total_cost || 0), 0);
  const sum = (fn) => payroll.reduce((acc, e) => acc + Number((e.calculo && fn(e.calculo)) || 0), 0);

  const update = (emp, body) => run(() => http.put(`/payroll/${emp.id}`, body), parts);
  const create = (name) => run(() => http.post('/payroll', { company_id: companyId, employee_name: name, base_salary: 0 }), parts);
  const remove = async (emp) => {
    if (await confirm({ title: `Remover ${emp.employee_name}?`, description: `Saem ${brl(Number(emp.total_cost))} por mês da folha, e todos os preços se recalculam.`, confirmLabel: 'Remover', danger: true })) {
      run(() => http.delete(`/payroll/${emp.id}`), parts, `${emp.employee_name} removido.`);
    }
  };

  // Colunas calculadas da planilha FOLHA; no modo resumido viram uma só, "Encargos e provisões".
  const extras = (c) => c.adicional_assiduidade + c.decimo_terceiro + c.ferias + c.terco_ferias + c.fgts + c.multa_fgts;
  const calc = full
    ? [
      ['Assiduidade', (c) => c.adicional_assiduidade], ['Salário e adicionais', (c) => c.remuneracao], ['13º', (c) => c.decimo_terceiro], ['Férias', (c) => c.ferias],
      ['1/3 de férias', (c) => c.terco_ferias], ['FGTS', (c) => c.fgts], ['Multa do FGTS', (c) => c.multa_fgts],
    ]
    : [['Encargos e provisões', extras]];
  const typed = [
    ['base_salary', 'Salário', (c) => c.salario], ['overtime', 'Horas extras', (c) => c.horas_extras], ['bonus', 'Gratificação', (c) => c.gratificacao], ['commission', 'Comissão', (c) => c.comissao],
    ['transport_voucher', 'Vale transporte', (c) => c.vale_transporte], ['meal_voucher', 'Vale alimentação', (c) => c.vale_alimentacao],
  ];
  // Cargo é opcional: sem nenhum preenchido, só ocupa espaço.
  const roles = full || payroll.some((e) => e.role || e.cost_center);
  const columns = 1 + (roles ? 1 : 0) + (full ? 1 : 0) + typed.length + calc.length + 1 + (full ? canais.length : 0) + 1;

  return (
    <Section
      title="Folha"
      description={readOnly ? 'O custo de cada pessoa por mês, com encargos e provisões.' : `Digite o salário e os adicionais. O sistema soma assiduidade (${pct(p.attendance_bonus_percent, 0)}), 13º, férias com 1/3, FGTS (${pct(p.fgts_percent, 0)}) e a multa de ${pct(p.fgts_fine_percent, 0)}.`}
      actions={<Toggle checked={full} onChange={(v) => { setFull(v); localStorage.setItem('rc_folha_completa', String(v)); }} label="Todas as colunas" />}
    >
      {confirmDialog}
      <SheetFrame maxHeight="72vh">
        <table className="sheet" style={{ minWidth: full ? 1700 + canais.length * 130 : roles ? 1080 : 960 }}>
          <thead className="sticky top-0 z-[3]">
            <tr>
              <th className="text-left sticky-col min-w-[285px]">Nome</th>
              {roles && <th className="text-left min-w-[130px]">Cargo</th>}
              {full && <th className="text-left w-[130px]">Admissão</th>}
              {typed.map(([k, label]) => <th key={k} className="text-right">{label}</th>)}
              {calc.map(([label]) => <th key={label} className="text-right">{label}</th>)}
              <th className="text-right">Custo no mês</th>
              {full && <ChannelHeads canais={canais} field="payroll_share_percent" />}
              <th className="w-10"><span className="sr-only">Ações</span></th>
            </tr>
          </thead>
          <tbody>
            {payroll.map((emp) => {
              const c = emp.calculo;
              const admission = emp.admission_date?.slice(0, 10) || '';
              return (
                <tr key={emp.id}>
                  <TextCell className="sticky-col" value={emp.employee_name} required label="Nome" onCommit={(v) => update(emp, { employee_name: v })} />
                  {roles && <TextCell value={emp.role || emp.cost_center || ''} label={`Cargo de ${emp.employee_name}`} onCommit={(v) => update(emp, { role: v })} />}
                  {full && <td className="input"><input type="date" disabled={readOnly} className="sheet-input" aria-label={`Admissão de ${emp.employee_name}`} defaultValue={admission} key={admission} onBlur={(e) => e.target.value !== admission && update(emp, { admission_date: e.target.value || null })} /></td>}
                  {typed.map(([field, label]) => <NumberCell key={field} value={c || field === 'base_salary' ? Number(emp[field] || 0) || (c ? 0 : null) : null} label={`${label} de ${emp.employee_name}`} min={0} onCommit={(v) => update(emp, { [field]: v })} />)}
                  {calc.map(([label, fn]) => <CalcCell key={label} value={c ? fn(c) : null} />)}
                  {c
                    ? <CalcCell value={emp.total_cost} strong />
                    : <NumberCell value={Number(emp.total_cost)} label={`Custo total de ${emp.employee_name}`} min={0} onCommit={(v) => update(emp, { total_cost: v })} />}
                  {full && canais.map((ch) => <CalcCell key={ch.id} value={(emp.total_cost * Number(ch.payroll_share_percent || 0)) / 100} />)}
                  <td className="cell !px-1 text-center"><IconButton edits size="sm" variant="danger" icon={Trash2} label={`Remover ${emp.employee_name}`} onClick={() => remove(emp)} /></td>
                </tr>
              );
            })}
            <CanEdit>
              <tr>
                <TextCell key={`novo-${payroll.length}`} className="sticky-col" value="" placeholder="Novo funcionário…" label="Novo funcionário" onCommit={(v) => v && create(v)} />
                <td colSpan={columns - 1} className="calc" />
              </tr>
            </CanEdit>
            <tr className="total">
              <td className="cell sticky-col">Total, {plural(payroll.length, 'pessoa', 'pessoas')}</td>
              {roles && <td className="cell" />}{full && <td className="cell" />}
              {[...typed.map((t) => t[2]), ...calc.map((x) => x[1])].map((fn, i) => <td key={i} className="cell text-right num">{money(sum(fn))}</td>)}
              <td className="cell text-right num">{money(total)}</td>
              {full && canais.map((ch) => <td key={ch.id} className="cell text-right num">{money((total * Number(ch.payroll_share_percent || 0)) / 100)}</td>)}
              <td className="cell" />
            </tr>
          </tbody>
        </table>
      </SheetFrame>
      {!readOnly && payroll.some((e) => !e.calculo) && <p className="mt-3 text-sm text-ink-2">Quem está sem salário usa o custo digitado. Ao preencher o salário, a linha passa a ser calculada.</p>}
    </Section>
  );
};

const CustosPage = () => {
  const ctx = useOutletContext();
  const [params, setParams] = useSearchParams();
  const t = ctx.painel.totais_mensais;
  const total = t.fixed + t.payroll + t.prolabore;
  const views = [
    { id: 'fixo', label: 'Custo fixo', value: t.fixed, hint: plural(ctx.fixed.length, 'despesa', 'despesas') },
    { id: 'folha', label: 'Folha', value: t.payroll, hint: plural(ctx.payroll.length, 'pessoa', 'pessoas') },
    { id: 'prolabore', label: 'Pró-labore', value: t.prolabore, hint: plural(ctx.prolabore.length, 'sócio', 'sócios') },
  ];
  const view = views.some((v) => v.id === params.get('ver')) ? params.get('ver') : 'fixo';

  return (
    <div className="space-y-8">
      <div>
        <p className="text-lg max-w-[60ch]">A empresa custa <strong className="font-heavy num">{brl(total)}</strong> por mês antes de vender a primeira peça.</p>
        <div role="tablist" aria-label="Tipo de custo" className="mt-4 grid sm:grid-cols-3 rounded-[10px] border border-line-strong bg-surface overflow-hidden">
          {views.map((v) => (
            <button
              key={v.id}
              type="button"
              role="tab"
              aria-selected={v.id === view}
              onClick={() => setParams(v.id === 'fixo' ? {} : { ver: v.id }, { replace: true })}
              className={cx('flex sm:block items-center justify-between gap-3 text-left px-5 py-3.5 border-b sm:border-b-0 sm:border-r last:border-0 border-line', v.id === view ? 'bg-brand text-brand-ink' : 'hover:bg-surface-3')}
            >
              <span className="block text-sm font-semibold">{v.label}</span>
              <span className="text-right sm:text-left"><span className="block text-lg font-heavy num">{brl(v.value)}</span><span className="block text-xs opacity-80">{v.hint}</span></span>
            </button>
          ))}
        </div>
      </div>
      {view === 'folha' ? <Payroll ctx={ctx} /> : <SimpleCosts key={view} ctx={ctx} config={SIMPLE[view]} />}
    </div>
  );
};

export default CustosPage;
