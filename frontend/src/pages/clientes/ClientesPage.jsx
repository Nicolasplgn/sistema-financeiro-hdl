// Todos os clientes de uma vez: solta os balancetes, vê quem está pronto, quem falta e quem pediu.
import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useSession } from '../../app/SessionContext';
import { useLoad } from '../../hooks/useLoad';
import { Badge, Button, ButtonLink, EmptyState, IconButton, Input, Loading, LoadError, Page, PageHeader, Panel, Segmented } from '../../components/ui';
import ImportInbox from '../../components/import/ImportInbox';
import { cx } from '../../utils/cx';
import { brl0, currentMonth, monthName, MONTHS_SHORT, pct, plural, REGIME_LABEL, shiftMonth } from '../../utils/format';

const nameOf = (c) => c.trade_name || c.name;
const day = (v) => new Date(v).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

const FILTERS = [
  { id: 'todos', label: 'Todos', test: () => true },
  { id: 'falta', label: 'Falta lançar', test: (c) => !c.no_mes },
  { id: 'conferir', label: 'A conferir', test: (c) => Boolean(c.conferir) },
  { id: 'pediu', label: 'Pediram', test: (c) => c.pedidos.length > 0 },
];

const DOT = { pronto: 'bg-done border-transparent', contas: 'bg-surface border-done-ink', falta: 'bg-warn-soft border-dashed border-warn', vazio: 'border-line', futuro: 'border-line' };
const STATE = { pronto: 'lançado', contas: 'somado das contas do Caixa', falta: 'falta lançar', vazio: 'sem dados', futuro: 'ainda não chegou' };

/** O ano inteiro do cliente numa linha: dá para ver o buraco sem abrir nada. */
const YearDots = ({ company, meses, current, onOpen }) => (
  <div className="flex gap-[3px]" role="group" aria-label={`Meses de ${nameOf(company)}`}>
    {meses.map((m, i) => {
      const text = `${monthName(m.mes, { capital: true })}: ${STATE[m.estado]}${m.lucro !== null ? `, ${m.lucro >= 0 ? 'lucro' : 'prejuízo'} de ${brl0(Math.abs(m.lucro))}` : ''}`;
      const has = m.estado === 'pronto' || m.estado === 'contas';
      return (
        <button key={m.mes} type="button" title={text} aria-label={text} disabled={!has} onClick={() => onOpen(company, m.mes)} className={cx('w-[22px] h-7 rounded-[4px] border text-[10px] leading-none font-semibold', DOT[m.estado], has ? 'text-done-ink hover:ring-1 hover:ring-ink' : 'text-ink-2 cursor-default', m.mes === current && 'ring-1 ring-ink')}>
          {MONTHS_SHORT[i][0].toUpperCase()}
        </button>
      );
    })}
  </div>
);

const Status = ({ c, month }) => {
  const asked = c.pedidos.find((p) => p.mes === month);
  const other = c.pedidos.filter((p) => p.mes !== month);
  const short = (m) => monthName(m, { year: m.slice(0, 4) !== month.slice(0, 4) });
  const files = c.conferir ?? [];
  const here = files.some((f) => f.mes === month);
  // Arquivo de outro mês não responde se este está pronto: o nome do mês aparece junto.
  const where = (list) => {
    const months = [...new Set(list.map((f) => f.mes).filter(Boolean))].sort();
    if (months.length === 0 || (months.length === 1 && months[0] === month)) return '';
    return ` em ${months.length > 2 ? plural(months.length, 'mês', 'meses') : months.map(short).join(' e ')}`;
  };
  const doubtful = files.filter((f) => f.contas > 0);
  const waiting = files.filter((f) => f.contas === 0);
  return (
    <div className="flex flex-col items-start gap-1">
      {c.no_mes ? <Badge tone="pos">{c.no_mes.origem === 'contas' ? 'Soma do Caixa' : 'Pronto'}</Badge> : here ? null : asked ? <Badge tone="warn">Cliente pediu em {day(asked.desde)}</Badge> : <Badge>Falta lançar</Badge>}
      {doubtful.length > 0 && <Badge tone="warn">{plural(doubtful.reduce((a, f) => a + f.contas, 0), 'conta a conferir', 'contas a conferir')}{where(doubtful)}</Badge>}
      {waiting.length > 0 && <Badge tone="warn">{plural(waiting.length, 'arquivo para gravar', 'arquivos para gravar')}{where(waiting)}</Badge>}
      {asked?.nota && !c.no_mes && <span className="text-xs text-ink-2 max-w-[220px]">“{asked.nota}”</span>}
      {other.length > 0 && <Badge tone="warn">Pediu {other.slice(0, 2).map((p) => short(p.mes)).join(' e ')}{other.length > 2 && ` e mais ${other.length - 2}`}</Badge>}
      {other.length === 1 && other[0].nota && <span className="text-xs text-ink-2 max-w-[220px]">“{other[0].nota}”</span>}
    </div>
  );
};

const ClientesPage = () => {
  const { companies, setScope, isStaff, isAdmin, loadingScopes } = useSession();
  const [params, setParams] = useSearchParams();
  const month = /^20\d{2}-(0[1-9]|1[0-2])$/.test(params.get('mes') ?? '') ? params.get('mes') : null;
  const { data, error, reload } = useLoad('/clients', month ? { month } : {});
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('todos');
  const navigate = useNavigate();
  const writable = useMemo(() => companies.filter((c) => c.can_write), [companies]);

  if (error && !data) return <Page><LoadError onRetry={reload}>{error}</LoadError></Page>;
  if (!data || loadingScopes) return <Loading label="Abrindo os clientes…" />;

  const list = data.empresas;
  const title = isStaff || isAdmin ? 'Clientes' : 'Empresas';
  const go = (mes) => setParams((p) => { p.set('mes', mes); return p; }, { replace: true });
  const open = (c, mes) => { setScope({ type: 'company', id: c.id }); navigate(`/dre?ano=${mes.slice(0, 4)}&ver=mes&p=${Number(mes.slice(5))}`); };
  const send = (c) => { setScope({ type: 'company', id: c.id }); navigate('/planilhas'); };
  const review = () => document.getElementById('arquivos')?.scrollIntoView({ block: 'start' });

  if (list.length === 0) {
    return (
      <Page>
        <PageHeader title={title} />
        <EmptyState title="Nenhum cliente cadastrado" description="Cadastre um por vez, pelo CNPJ, ou todos de uma vez pela planilha. Depois é só soltar os balancetes aqui." action={<><ButtonLink to="/cadastros/empresas?nova=1" variant="primary" icon={Plus}>Cadastrar cliente</ButtonLink><ButtonLink to="/planilhas">Cadastrar por planilha</ButtonLink></>} />
      </Page>
    );
  }

  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, '');
  const matches = list.filter((c) => !q || `${c.trade_name ?? ''} ${c.name}`.toLowerCase().includes(q) || (digits.length > 2 && String(c.tax_id ?? '').replace(/\D/g, '').includes(digits)));
  const items = FILTERS.map((f) => ({ ...f, count: matches.filter(f.test).length }));
  const shown = matches.filter(items.find((f) => f.id === filter).test);
  const ready = list.filter((c) => c.no_mes).length;

  return (
    <Page wide>
      <PageHeader title={title} actions={<ButtonLink to="/cadastros/empresas?nova=1" icon={Plus}>{isStaff || isAdmin ? 'Cadastrar cliente' : 'Cadastrar empresa'}</ButtonLink>} />
      {writable.length > 0 && (
        <div id="arquivos" className="scroll-mt-6">
          <ImportInbox
            companies={writable} onSaved={reload}
            title="Solte aqui os balancetes de todos os clientes, de um ou vários meses"
            hint="Também serve a DRE pronta. O CNPJ do arquivo diz de quem é cada um; se não vier, o sistema pergunta."
          />
        </div>
      )}

      <section className="space-y-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="flex items-center gap-1">
            <IconButton icon={ChevronLeft} label="Mês anterior" onClick={() => go(shiftMonth(data.mes, -1))} />
            <h2 className="text-lg font-heavy min-w-[170px] text-center">{monthName(data.mes, { capital: true })}</h2>
            <IconButton icon={ChevronRight} label="Próximo mês" disabled={data.mes >= currentMonth()} onClick={() => go(shiftMonth(data.mes, 1))} />
          </div>
          <p className="text-ink-2"><strong className="text-ink num">{ready} de {list.length}</strong> com o mês pronto</p>
          <Input type="search" aria-label="Procurar cliente" placeholder="Procurar por nome ou CNPJ" value={query} onChange={(e) => setQuery(e.target.value)} className="!w-[260px] max-w-full sm:ml-auto" />
        </div>
        <Segmented label="Mostrar" value={filter} onChange={setFilter} items={items.map((f) => ({ id: f.id, label: `${f.label} (${f.count})` }))} />
        {shown.length === 0 ? <p className="text-ink-2 py-6">Nenhum cliente nesta lista.</p> : (
          <Panel padded={false} className="overflow-x-auto scroll-thin">
            <table className="list pinned min-w-[1000px]">
              <thead><tr><th>Cliente</th><th>{data.ano}</th><th>{monthName(data.mes, { capital: true, year: false })}</th><th className="r">Receita líquida</th><th className="r">Lucro</th><th className="r">Lucro em {data.ano}</th><th aria-label="Ações" /></tr></thead>
              <tbody>
                {shown.map((c) => (
                  <tr key={c.id}>
                    <td className="min-w-[170px]"><button type="button" className="text-left font-semibold hover:underline underline-offset-4" onClick={() => open(c, data.mes)}>{nameOf(c)}</button><span className="block text-xs text-ink-2">{REGIME_LABEL[c.tax_regime] ?? 'Regime não informado'}{c.accounting_system ? `, usa ${c.accounting_system}` : ''}</span>{isStaff && c.acessos === 0 && <span className="block text-xs text-ink-2">Cliente sem acesso</span>}</td>
                    <td><YearDots company={c} meses={c.meses} current={data.mes} onOpen={open} /></td>
                    <td><Status c={c} month={data.mes} /></td>
                    <td className="r num">{c.no_mes ? brl0(c.no_mes.receita_liquida) : '–'}</td>
                    <td className={cx('r num whitespace-nowrap', c.no_mes?.lucro_liquido < 0 && 'text-neg')}>{c.no_mes ? brl0(c.no_mes.lucro_liquido) : '–'}{c.no_mes?.margem_liquida ? <span className="block text-xs text-ink-2">{pct(c.no_mes.margem_liquida, 1)}</span> : null}</td>
                    <td className={cx('r num whitespace-nowrap', c.no_ano?.lucro_liquido < 0 && 'text-neg')}>{c.no_ano ? brl0(c.no_ano.lucro_liquido) : '–'}{c.no_ano && <span className="block text-xs text-ink-2">{plural(c.no_ano.meses, 'mês', 'meses')}</span>}</td>
                    <td className="text-right">{c.conferir && c.can_write ? <Button size="sm" variant="primary" onClick={review}>Conferir</Button> : c.no_mes || !c.can_write ? <Button size="sm" className="whitespace-nowrap" onClick={() => open(c, data.mes)}>Abrir a DRE</Button> : <Button size="sm" className="whitespace-nowrap" onClick={() => send(c)}>Enviar arquivo</Button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        )}
      </section>
    </Page>
  );
};

export default ClientesPage;
