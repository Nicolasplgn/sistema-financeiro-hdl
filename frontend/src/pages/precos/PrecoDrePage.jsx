// "Meu preço paga isso?": o que a empresa gasta por mês na DRE contra o que o preço devolve.
// A DRE só sugere; o preço muda quando a pessoa escolhe usar.
import React, { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { toast } from 'sonner';
import http, { errorMessage } from '../../services/http';
import { useLoad } from '../../hooks/useLoad';
import { Alert, Badge, Button, ButtonLink, EmptyState, Figures, Loading, LoadError, Panel, Section, Select, Toggle } from '../../components/ui';
import { useReadOnly } from '../../components/ui/readOnly';
import { useConfirm } from '../../components/ui/useConfirm';
import { cx } from '../../utils/cx';
import { brl, brl0, monthLabel, pct, plural } from '../../utils/format';

const range = (s) => (s.de === s.ate ? monthLabel(s.de) : `${monthLabel(s.de)} a ${monthLabel(s.ate)}`);

/** Duas barras na mesma régua: o gasto e o quanto dele o preço devolve. */
const Coverage = ({ spent, back }) => {
  const max = Math.max(spent, back, 1);
  const bar = (label, value, color) => (
    <div className="grid sm:grid-cols-[210px_minmax(0,1fr)_120px] gap-x-4 gap-y-1 items-center">
      <span className="text-sm">{label}</span>
      <span className="h-6 rounded-[4px] bg-surface-3 overflow-hidden"><span className="block h-full rounded-r-[4px]" style={{ width: `${(value / max) * 100}%`, background: color }} /></span>
      <span className="num font-semibold sm:text-right">{brl0(value)}</span>
    </div>
  );
  return <div className="space-y-3">{bar('Despesas por mês na DRE', spent, 'var(--m-cost)')}{bar('O preço devolve, no ritmo de hoje', back, 'var(--m-profit)')}</div>;
};

const PrecoDrePage = () => {
  const readOnly = useReadOnly();
  const { companyId, reload: reloadPrices } = useOutletContext();
  const [period, setPeriod] = useState({});
  const { data, error, reload } = useLoad('/pricing/estrutura', { companyId, ...(period.from && period.to ? period : {}) });
  const [include, setInclude] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  if (error && !data) return <LoadError onRetry={reload}>{error}</LoadError>;
  if (!data) return <Loading label="Comparando o preço com a DRE…" />;

  const { sugestao: s, cadastro, preco, disponiveis } = data;
  if (!s && disponiveis.length === 0) return <EmptyState title="Ainda não há DRE para comparar" description="Com pelo menos um mês na DRE, esta tela mostra se o preço cobre o que a empresa gasta." action={<ButtonLink to="/planilhas" variant="primary">Enviar balancete ou DRE</ButtonLink>} />;

  const chosen = include ?? data.dre?.incluir ?? [];
  const extra = s ? (chosen.includes('desp_comerciais') ? s.comerciais : 0) + (chosen.includes('desp_financeiras') ? s.financeiras : 0) : 0;
  const others = s ? s.outras + extra : 0;
  const spent = s ? s.pessoal + others : 0;
  const using = data.fonte === 'dre';
  const same = using && s && Math.abs(data.dre.outras - others) < 0.01 && Math.abs(data.dre.pessoal - s.pessoal) < 0.01 && data.dre.de === s.de && data.dre.ate === s.ate;
  const flip = (id) => setInclude(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);

  const save = async (body, text) => {
    setBusy(true);
    try { await http.put('/pricing/estrutura', { companyId, ...body }); await reloadPrices(); reload(); setInclude(null); toast.success(text); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  const useDre = async () => {
    if (!await confirm({ title: 'Usar as despesas da DRE no preço?', description: `Todos os preços passam a dividir ${brl(spent)} por mês, no lugar de ${brl(data.usado)}. Os custos que você cadastrou continuam guardados, e dá para voltar a eles quando quiser.`, confirmLabel: 'Usar no preço' })) return;
    save({ fonte: 'dre', from: s.de, to: s.ate, incluir: chosen }, 'O preço agora usa as despesas da DRE.');
  };

  const rows = s ? [
    { label: 'Pessoal', note: 'Folha, encargos e pró-labore', cad: cadastro.pessoal, dre: s.pessoal },
    { label: 'Outras despesas', note: extra > 0 ? 'Administrativas, taxas e o que você incluiu abaixo' : 'Administrativas, aluguel, energia e taxas', cad: cadastro.outras, dre: others },
  ] : [];
  const gap = preco.no_ritmo !== null ? preco.no_ritmo - spent : null;

  return (
    <div className="space-y-8">
      {confirmDialog}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <p className="text-ink-2">Média por mês de</p>
        <Select compact aria-label="Primeiro mês" value={period.from ?? s?.de ?? ''} onChange={(e) => setPeriod({ from: e.target.value, to: period.to ?? s?.ate ?? e.target.value })}>{disponiveis.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</Select>
        <span className="text-ink-2">até</span>
        <Select compact aria-label="Último mês" value={period.to ?? s?.ate ?? ''} onChange={(e) => setPeriod({ from: period.from ?? s?.de ?? e.target.value, to: e.target.value })}>{disponiveis.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</Select>
        {s && <span className="text-sm text-ink-2">{plural(s.meses, 'mês com DRE', 'meses com DRE')}</span>}
      </div>
      {!s ? <Alert tone="warning">Não há DRE completa neste período. Escolha outro.</Alert> : (
        <>
          {data.avisos.map((a) => <Alert key={a} tone="warning">{a}</Alert>)}
          <Panel>
            {preco.meta <= 0 ? <p>Para saber se o preço paga as despesas, diga a meta de venda de cada canal em Canais e rateio.</p> : (
              <>
                <h2 className={cx('text-xl font-heavy mb-1', gap < -1 ? 'text-neg' : 'text-pos')}>{gap < -1 ? `Não paga: faltam ${brl0(-gap)} por mês` : 'Paga as despesas da empresa'}</h2>
                <p className="mb-5 text-ink-2 max-w-[90ch]">A empresa vendeu {brl0(s.vendas)} por mês, e a meta dos canais é {brl0(preco.meta)}. O preço divide as despesas pela meta: {s.vendas < preco.meta ? 'vendendo menos, ele devolve menos.' : 'vendendo mais, ele devolve mais.'}</p>
                <Coverage spent={spent} back={preco.no_ritmo} />
              </>
            )}
          </Panel>

          <Section title="Despesas do preço" description="De onde vem o valor que cada venda ajuda a pagar.">
            <Panel padded={false} className="overflow-x-auto">
              <table className="list min-w-[640px]">
                <thead><tr><th>Por mês</th><th className="r">Cadastrado em Custos {!using && <Badge tone="pos">Em uso</Badge>}</th><th className="r">Na DRE, {range(s)} {same && <Badge tone="pos">Em uso</Badge>}</th><th className="r">Diferença</th></tr></thead>
                <tbody>{rows.map((r) => <tr key={r.label}><td>{r.label}<span className="block text-xs text-ink-2">{r.note}</span></td><td className="r num">{brl(r.cad)}</td><td className="r num">{brl(r.dre)}</td><td className="r num">{brl(r.dre - r.cad)}</td></tr>)}</tbody>
                <tfoot><tr><td>Total</td><td className="r num">{brl(cadastro.total)}</td><td className="r num">{brl(spent)}</td><td className="r num">{brl(spent - cadastro.total)}</td></tr></tfoot>
              </table>
            </Panel>
            {!readOnly && (s.comerciais > 0 || s.financeiras > 0) && (
              <div className="mt-5 grid gap-4 md:grid-cols-2">
                {s.comerciais > 0 && <Toggle checked={chosen.includes('desp_comerciais')} onChange={() => flip('desp_comerciais')} label={`Somar as despesas comerciais (${brl0(s.comerciais)})`} description={preco.cobra_venda ? 'Os canais já cobram comissão, marketing ou frete em %. Somar aqui pode contar duas vezes.' : 'Nenhum canal cobra comissão, marketing ou frete em %.'} />}
                {s.financeiras > 0 && <Toggle checked={chosen.includes('desp_financeiras')} onChange={() => flip('desp_financeiras')} label={`Somar as despesas financeiras (${brl0(s.financeiras)})`} description={preco.cobra_financeiro ? 'Os canais já cobram custo financeiro em %. Somar aqui pode contar duas vezes.' : 'Nenhum canal cobra custo financeiro em %.'} />}
              </div>
            )}
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Button edits variant="primary" loading={busy} disabled={same || spent <= 0} onClick={useDre}>{same ? 'O preço já usa estes valores' : using ? 'Atualizar com estes valores' : 'Usar as despesas da DRE no preço'}</Button>
              {using && <Button edits disabled={busy} onClick={() => save({ fonte: 'cadastro' }, 'O preço voltou a usar os custos cadastrados.')}>Voltar aos custos cadastrados</Button>}
              {using && !same && <span className="text-sm text-ink-2">Em uso: {brl(data.usado)} por mês, da DRE de {range(data.dre)}.</span>}
            </div>
          </Section>

          <Section title="Impostos sobre a venda" description="Só para conferir. O preço continua usando os impostos de cada canal.">
            <Figures items={[{ label: 'Nos canais de venda', value: preco.impostos_percentual === null ? 'Sem meta' : pct(preco.impostos_percentual, 1), hint: 'Média pela meta de cada um' }, { label: 'Na DRE do período', value: s.impostos_percentual === null ? '–' : pct(s.impostos_percentual, 1), hint: 'Impostos sobre a receita bruta' }]} />
          </Section>
        </>
      )}
    </div>
  );
};

export default PrecoDrePage;
