// Saúde e meta: nota do último mês com os motivos, meta do ano e previsão.
import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Line } from 'react-chartjs-2';
import { toast } from 'sonner';
import http, { errorMessage } from '../../services/http';
import { useSession } from '../../app/SessionContext';
import { useLoad } from '../../hooks/useLoad';
import { useYear } from '../../hooks/useYear';
import { useCharts } from '../../utils/charts';
import { Button, ButtonLink, EmptyState, Field, Figures, Input, Loading, LoadError, Modal, Panel, Section } from '../../components/ui';
import ChartPanel from '../../components/charts/ChartPanel';
import YearPicker from '../../components/YearPicker';
import { brl, brl0, monthName, MONTHS_SHORT, pct, plural, toInput, toNumber } from '../../utils/format';

const verdict = (n) => (n >= 80 ? 'Muito boa' : n >= 60 ? 'Boa' : n >= 40 ? 'Pede atenção' : 'Ruim');

const REASONS = {
  margem: (r) => (r.texto ? r.texto : r.valor > 25 ? `Sobraram ${pct(r.valor, 1)} do que foi vendido, acima dos 25% que valem a nota cheia` : r.valor > 10 ? `Sobraram ${pct(r.valor, 1)} do que foi vendido. Acima de 25%, vale 30 pontos` : r.valor < 0 ? `O mês deu prejuízo de ${pct(-r.valor, 1)} do que foi vendido` : `Sobraram só ${pct(r.valor, 1)} do que foi vendido. A partir de 10%, a nota sobe`),
  crescimento: (r) => (r.valor === null ? 'O mês anterior não teve faturamento para comparar' : r.pontos > 0 ? `O faturamento cresceu ${pct(r.valor, 1)} sobre o mês anterior` : `O faturamento caiu ${pct(-r.valor, 1)} em relação ao mês anterior`),
};

const Score = ({ nota }) => (
  <Panel>
    <p className="text-sm text-ink-2">Nota de {monthName(nota.mes)}, o último mês lançado</p>
    <p className="mt-1"><span className="text-[44px] leading-none font-heavy num">{nota.nota}</span><span className="text-ink-2"> de 100</span> <strong className="ml-2 text-lg font-heavy">{verdict(nota.nota)}</strong></p>
    <div className="mt-4 h-3 rounded-[4px] bg-line" role="img" aria-label={`Nota ${nota.nota} de 100`}><span className={`block h-full rounded-[4px] ${nota.nota >= 40 ? 'bg-money-profit' : 'bg-money-loss'}`} style={{ width: `${Math.max(nota.nota, 1)}%` }} /></div>
    <table className="list mt-5">
      <thead><tr><th>De onde vem a nota</th><th className="r">Pontos</th></tr></thead>
      <tbody>
        <tr><td>Todo mês começa com</td><td className="r num font-semibold">50</td></tr>
        {nota.motivos.map((m) => <tr key={m.tipo}><td>{REASONS[m.tipo](m)}</td><td className="r num font-semibold">{m.pontos > 0 ? `+${m.pontos}` : m.pontos < 0 ? `−${-m.pontos}` : '0'}</td></tr>)}
      </tbody>
    </table>
  </Panel>
);

const GoalModal = ({ open, year, current, companyId, onClose, onSaved }) => {
  const [text, setText] = useState(current ? toInput(current) : '');
  const [busy, setBusy] = useState(false);
  const act = async (action, message) => {
    setBusy(true);
    try { await action(); toast.success(message); onSaved(); } catch (e) { toast.error(errorMessage(e)); setBusy(false); }
  };
  const amount = toNumber(text);
  return (
    <Modal
      open={open} onClose={onClose} size="sm" title={`Meta de faturamento de ${year}`}
      footer={(
        <>
          {current && <Button variant="danger-ghost" className="mr-auto" disabled={busy} onClick={() => act(() => http.delete('/goals', { params: { companyId, year } }), 'Meta removida.')}>Remover meta</Button>}
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" form="meta" loading={busy} disabled={amount <= 0}>Salvar meta</Button>
        </>
      )}
    >
      <form id="meta" onSubmit={(e) => { e.preventDefault(); act(() => http.put('/goals', { companyId, year, amount }), `Meta de ${year} salva.`); }}>
        <Field label="Quanto quer vender no ano" hint={amount > 0 ? `São ${brl0(amount / 12)} por mês, em média.` : 'Some o ano inteiro. Ex.: 3.600.000'}><Input prefix="R$" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} /></Field>
      </form>
    </Modal>
  );
};

const GoalChart = ({ meta, meses }) => {
  const charts = useCharts();
  const last = Math.max(0, ...meses.map((m) => Number(m.mes.slice(5))));
  const upTo = (n) => meses.filter((m) => Number(m.mes.slice(5)) <= n).reduce((a, m) => a + m.faturamento, 0);
  const done = MONTHS_SHORT.map((_, i) => (i + 1 <= last ? upTo(i + 1) : null));
  return (
    <ChartPanel title="Vendido até aqui e o ritmo da meta" description="A linha tracejada é a meta dividida por igual nos 12 meses." height={280}>
      <Line
        data={{ labels: MONTHS_SHORT, datasets: [charts.line('Vendido, somado', done, charts.color.revenue, { spanGaps: false }), charts.line('Ritmo da meta', MONTHS_SHORT.map((_, i) => (meta.valor / 12) * (i + 1)), charts.color.profit, { borderDash: [6, 5], pointRadius: 0 })] }}
        options={charts.options()}
      />
    </ChartPanel>
  );
};

const SaudePage = () => {
  const { companyId } = useSession();
  const [params, setParams] = useSearchParams();
  const [year, setYear] = useYear();
  const { data, error, reload } = useLoad('/health', { companyId, year });
  const editing = params.get('meta') === '1';
  const setEditing = (on) => setParams((p) => { if (on) p.set('meta', '1'); else p.delete('meta'); return p; }, { replace: true });

  if (error && !data) return <LoadError onRetry={reload}>{error}</LoadError>;
  if (!data) return <Loading label="Calculando…" />;
  const { nota, meta, previsao, total, meses } = data;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-ink-2 ">Como a empresa está, medido pela operação. Outras receitas não contam na nota.</p><YearPicker year={year} onChange={setYear} /></div>
      {!nota ? <EmptyState title={`Nenhum mês lançado em ${year}`} description="A nota e a previsão saem dos meses lançados." action={<ButtonLink to="/resultado/meses" variant="primary">Lançar um mês</ButtonLink>} /> : (
        <div className="grid gap-4 lg:grid-cols-2 items-start">
          <Score nota={nota} />
          <Figures className="!grid sm:!grid-cols-2" items={[
            { label: `Vendido em ${year}`, value: brl0(total.faturamento), hint: plural(meses.length, 'mês lançado', 'meses lançados') },
            { label: 'Média por mês', value: brl0(total.faturamento / meses.length) },
            { label: 'Previsão do próximo mês', value: brl0(previsao), hint: meses.length > 1 ? 'se a tendência dos meses continuar' : 'repete o único mês lançado' },
            { label: 'Margem da operação no ano', value: pct(total.margem_operacao, 1), tone: total.operacao < 0 ? 'neg' : undefined },
          ]}
          />
        </div>
      )}
      <Section title={`Meta de ${year}`} actions={<Button size="sm" variant={meta ? 'secondary' : 'primary'} onClick={() => setEditing(true)}>{meta ? 'Mudar a meta' : 'Definir meta'}</Button>}>
        {meta ? (
          <div className="space-y-4">
            <Figures items={[
              { label: 'Meta', value: brl0(meta.valor) },
              { label: 'Já vendido', value: pct(meta.percentual, 1), hint: brl(total.faturamento) },
              { label: 'Falta', value: brl0(meta.falta), hint: meta.falta <= 0 ? 'meta batida' : undefined },
              { label: 'Precisa vender por mês', value: meta.por_mes ? brl0(meta.por_mes) : '—', hint: meta.falta <= 0 ? undefined : meta.meses_restantes > 0 ? `nos ${plural(meta.meses_restantes, 'mês que falta', 'meses que faltam')}` : 'o ano acabou' },
            ]}
            />
            <GoalChart meta={meta} meses={meses} />
          </div>
        ) : <p className="text-ink-2">Sem meta definida. Com ela, você vê quanto falta e quanto precisa vender por mês.</p>}
      </Section>
      <GoalModal key={`${year}-${editing}`} open={editing} year={year} current={meta?.valor} companyId={companyId} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />
    </div>
  );
};

export default SaudePage;
