// Início: para onde foi o dinheiro do ano, o que falta fazer e os 12 meses.
import React from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../../app/SessionContext';
import { useLoad } from '../../hooks/useLoad';
import { useYear } from '../../hooks/useYear';
import { ButtonLink, EmptyState, Loading, LoadError, Page, Panel, Section } from '../../components/ui';
import MoneyPath from '../../components/money/MoneyPath';
import YearPicker from '../../components/YearPicker';
import { brl0, currentMonth, MONTHS_LONG, pct, plural } from '../../utils/format';
import CashToday from './CashToday';
import MonthStrip from './MonthStrip';
import Pending from './Pending';

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Janeiro a maio de 2026" ou, com buracos, "3 meses lançados de 2026". */
const periodText = (meses, year) => {
  const nums = meses.filter((m) => m.situacao === 'lancado').map((m) => Number(m.mes.slice(5)));
  if (nums.length === 0) return '';
  const first = nums[0]; const last = nums[nums.length - 1];
  const running = meses.find((m) => m.situacao === 'lancado' && m.parcial);
  const end = running ? `, com ${MONTHS_LONG[Number(running.mes.slice(5)) - 1]} ainda em andamento` : '';
  if (nums.length === 1) return `${cap(MONTHS_LONG[first - 1])} de ${year}${running ? ', ainda em andamento' : ''}`;
  if (last - first + 1 === nums.length) return `${cap(MONTHS_LONG[first - 1])} a ${MONTHS_LONG[last - 1]} de ${year}${end}`;
  return `${plural(nums.length, 'mês lançado', 'meses lançados')} de ${year}${end}`;
};

const headline = (t) => {
  if (t.faturamento <= 0) return `Nada foi vendido e saíram ${brl0(t.impostos + t.compras + t.despesas)}`;
  return t.operacao >= 0
    ? `De ${brl0(t.faturamento)} vendidos, sobraram ${brl0(t.operacao)} na operação`
    : `De ${brl0(t.faturamento)} vendidos, faltaram ${brl0(-t.operacao)} para cobrir a operação`;
};

const Summary = ({ data, year, group }) => {
  const t = data.total;
  const outras = t.outras_receitas;
  return (
    <Panel>
      <h3 className="text-xl sm:text-2xl font-heavy max-w-[34ch]">{headline(t)}</h3>
      <p className="mt-1.5 mb-5 text-ink-2 max-w-[80ch]">
        {periodText(data.meses, year)}{group ? `, soma de ${plural(data.empresas.length, 'empresa', 'empresas')}` : ''}.
        {outras > 0.005 && <> Com {brl0(outras)} de outras receitas, o lucro líquido {t.lucro_liquido >= 0 ? <>vai a <strong className="text-ink">{brl0(t.lucro_liquido)}</strong></> : <>ainda fica negativo em <strong className="text-ink">{brl0(-t.lucro_liquido)}</strong></>}.</>}
        {t.saidas_capital > 0.005 && <> Fora do resultado, saíram {brl0(t.saidas_capital)} em empréstimos e outras saídas de capital.</>}
      </p>
      <MoneyPath total={t} previous={data.anterior && { total: data.anterior.total, label: `Mesmos meses de ${data.anterior.ano}` }} />
      {data.meta && (
        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="font-semibold">Meta de {brl0(data.meta)}</span>
          <span className="flex-1 min-w-[160px] h-2 rounded-full bg-line overflow-hidden" role="img" aria-label={`${pct((t.faturamento / data.meta) * 100, 1)} da meta`}><span className="block h-full rounded-full bg-money-profit" style={{ width: `${Math.min((t.faturamento / data.meta) * 100, 100)}%` }} /></span>
          <span className="num">{pct((t.faturamento / data.meta) * 100, 1)}</span>
        </div>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        {!group && <ButtonLink to="/resultado" size="sm">Abrir a DRE</ButtonLink>}
        <ButtonLink to="/resultado/analise" size="sm">Impostos, contas e gráficos</ButtonLink>
      </div>
    </Panel>
  );
};

const Companies = ({ items }) => {
  const { setScope } = useSession();
  return (
    <Section title="Empresas do grupo" description="Os meses e os preços são lançados em cada empresa.">
      <Panel padded={false} className="overflow-x-auto">
        <table className="list min-w-[640px]">
          <thead><tr><th>Empresa</th><th className="r">Meses lançados</th><th className="r">Faturamento</th><th className="r">Sobra da operação</th><th className="r">Lucro líquido</th><th><span className="sr-only">Abrir</span></th></tr></thead>
          <tbody>
            {items.map((c) => (
              <tr key={c.id}>
                <td className="font-semibold">{c.nome}</td><td className="r num">{c.meses_lancados}</td><td className="r num">{brl0(c.total.faturamento)}</td>
                <td className={`r num ${c.total.operacao < 0 ? 'text-neg' : ''}`}>{brl0(c.total.operacao)}</td><td className={`r num ${c.total.lucro_liquido < 0 ? 'text-neg' : ''}`}>{brl0(c.total.lucro_liquido)}</td>
                <td className="r"><button type="button" className="font-semibold underline underline-offset-4" onClick={() => setScope({ type: 'company', id: c.id })}>Entrar</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </Section>
  );
};

const InicioPage = () => {
  const { user, scopeParams, companyId, groupId } = useSession();
  const [year, setYear] = useYear();
  const { data, error, reload } = useLoad('/overview', { ...scopeParams, year });
  const firstName = String(user.full_name || '').split(' ')[0];

  return (
    <Page>
      <h1 className="text-lg font-heavy">Olá{firstName ? `, ${firstName}` : ''}</h1>
      <CashToday params={scopeParams} group={Boolean(groupId)} />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-lg font-heavy">O ano de {year}</h2>
        <YearPicker year={year} years={data?.anos} onChange={setYear} />
      </div>
      {error && !data ? <LoadError onRetry={reload}>{error}</LoadError> : !data ? <Loading label="Somando os meses…" /> : (
        <>
          {data.meses_lancados > 0 ? <Summary data={data} year={year} group={Boolean(groupId)} /> : (
            <Panel>
              <EmptyState
                className="!py-2"
                title={`Nenhum mês lançado em ${year}`}
                description={groupId ? 'Entre em uma empresa do grupo para lançar.' : 'O resultado se monta sozinho com as contas do Caixa. Também dá para digitar os totais do mês ou importar um arquivo.'}
                action={!groupId && <><ButtonLink to={`/resultado/meses/${year === new Date().getFullYear() ? currentMonth() : `${year}-01`}`} variant="primary">Lançar um mês</ButtonLink><ButtonLink to="/resultado/meses?importar=balancete">Importar arquivo</ButtonLink></>}
              />
            </Panel>
          )}
          {!groupId && <Pending items={data.pendencias} companyId={companyId} onChange={reload} />}
          {groupId ? <Companies items={data.empresas} /> : (
            <Section title={`Meses de ${year}`} description="Faturamento de cada mês, em reais. Clique para abrir." actions={<Link to="/resultado/analise" className="font-semibold underline underline-offset-4">Ver mês a mês</Link>}>
              <MonthStrip meses={data.meses} />
            </Section>
          )}
        </>
      )}
    </Page>
  );
};

export default InicioPage;
