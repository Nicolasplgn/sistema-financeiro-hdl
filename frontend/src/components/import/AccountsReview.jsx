// Conferir um arquivo antes de gravar: onde cada conta entra e como o mês fica.
import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Alert, Button, Field, Input } from '../ui';
import { CalcCell, SelectCell, SheetFrame } from '../ui/sheet';
import { NATURE } from '../../utils/money';
import { cx } from '../../utils/cx';
import { brl, calmCase, monthName, plural } from '../../utils/format';
import { OUT, lineIn, valueIn } from './accounts';

const PAGE = 60;
const GROUP_NATURE = { Vendas: 'revenue', Impostos: 'tax', Compras: 'buy', Despesas: 'cost' };

const LineChoices = ({ byId }) => {
  const groups = [...new Set([...byId.values()].map((l) => l.group))];
  return (
    <>
      {groups.map((g) => (
        <optgroup key={g} label={g}>
          {[...byId.values()].filter((l) => l.group === g).map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          {g === 'Fora do resultado' && <option value={OUT}>Não entra (banco, clientes, estoque)</option>}
        </optgroup>
      ))}
    </>
  );
};

const AccountRow = ({ conta, choices, byId, explain, onChoose }) => {
  const line = lineIn(conta, choices);
  const changed = line !== conta.sugestao;
  const parent = conta.grupo[conta.grupo.length - 1];
  return (
    <tr>
      <td className="cell !h-auto !py-2">
        <span className="block font-medium break-words">{calmCase(conta.nome)}</span>
        <span className="block text-xs text-ink-2 break-words"><span className="num">{conta.codigo}</span>{parent && `, em ${calmCase(parent)}`}</span>
        {conta.origem === 'memoria' && <span className="block text-xs text-pos">Como você escolheu da outra vez</span>}
        {explain && <span className="block text-xs text-warn break-words">{conta.nota || conta.motivo}</span>}
      </td>
      <SelectCell value={line ?? ''} label={`Onde entra ${conta.nome}`} className={line ? '' : 'shadow-[inset_0_0_0_2px_var(--warn)]'} onChange={(v) => onChoose(conta, v)}>
        {!line && <option value="">Escolher</option>}
        <LineChoices byId={byId} />
      </SelectCell>
      <CalcCell value={conta.debito || null} />
      <CalcCell value={conta.credito || null} />
      <CalcCell strong value={line && line !== OUT ? valueIn(conta, byId.get(line)) : null} title={changed ? 'Você escolheu o lugar desta conta' : conta.motivo} />
    </tr>
  );
};

/** Tabela de contas. Com `grouped`, um título por grupo do resultado, na ordem da DRE. */
const Accounts = ({ contas, grouped, byId, ...row }) => {
  const [limit, setLimit] = useState(PAGE);
  const order = [...byId.values()];
  const rows = grouped ? [...contas].sort((a, b) => order.findIndex((l) => l.id === a.linha) - order.findIndex((l) => l.id === b.linha)) : contas;
  const shown = rows.slice(0, limit);
  return (
    <>
      <SheetFrame>
        <table className="sheet min-w-[720px]">
          <thead><tr><th className="text-left">Conta</th><th className="text-left w-[230px]">Onde entra</th><th className="text-right w-[105px]">Débito</th><th className="text-right w-[105px]">Crédito</th><th className="text-right w-[115px]">Soma no mês</th></tr></thead>
          <tbody>
            {shown.map((c, i) => {
              const group = grouped ? byId.get(c.linha).group : null;
              const first = group && (i === 0 || byId.get(shown[i - 1].linha).group !== group);
              return (
                <React.Fragment key={c.id}>
                  {first && <tr className="group"><td colSpan={5}>{group}</td></tr>}
                  <AccountRow conta={c} byId={byId} {...row} />
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </SheetFrame>
      {rows.length > limit && <Button size="sm" className="mt-3" onClick={() => setLimit(limit + 200)}>Mostrar mais ({(rows.length - limit).toLocaleString('pt-BR')} escondidas)</Button>}
    </>
  );
};

const Block = ({ title, description, action, children }) => (
  <section>
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 mb-2">
      <div className="max-w-[62ch]"><h3 className="font-heavy text-ink">{title}</h3>{description && <p className="text-sm text-ink-2">{description}</p>}</div>
      {action}
    </div>
    {children}
  </section>
);

const Row = ({ label, value, sign, nature, strong, tone }) => (
  <div className={cx('flex items-baseline justify-between gap-3', strong ? 'font-semibold text-ink' : 'text-sm text-ink-2')}>
    <dt className="min-w-0 flex items-baseline gap-2">{nature && <span aria-hidden="true" className="inline-block w-2.5 h-2.5 rounded-[3px] shrink-0" style={{ background: NATURE[nature].color }} />}{label}</dt>
    <dd className={cx('num shrink-0', tone)}>{sign}{brl(value)}</dd>
  </div>
);

/** Como o mês fica com as escolhas de agora. */
const Summary = ({ s, mes, stated }) => {
  const block = (group, label, value, sign) => value !== 0 && (
    <div className="space-y-1">
      <Row strong nature={GROUP_NATURE[group]} label={label} value={value} sign={sign} />
      {s.linhas.filter((l) => l.group === group).length > 1 && s.linhas.filter((l) => l.group === group).map((l) => <div key={l.id} className="pl-[18px]"><Row label={l.label} value={l.valor} /></div>)}
    </div>
  );
  return (
    <aside className="order-first lg:order-none lg:sticky lg:top-0 self-start rounded-[10px] border border-line bg-surface-2 p-5" aria-label="Como o mês fica">
      <h3 className="font-heavy text-ink">{mes ? `Como fica ${monthName(mes)}` : 'Como fica o mês'}</h3>
      <dl className="mt-3 space-y-3">
        {block('Vendas', 'Vendas', s.vendas)}
        {block('Impostos', 'Impostos', s.impostos, '− ')}
        {block('Compras', 'Compras e custos', s.compras, '− ')}
        {block('Despesas', 'Despesas', s.despesas, '− ')}
        <div className="border-t border-line-strong pt-3"><Row strong label={s.operacao >= 0 ? 'Sobrou na operação' : 'Faltou na operação'} value={Math.abs(s.operacao)} tone={s.operacao >= 0 ? 'text-pos' : 'text-neg'} /></div>
        {s.outras !== 0 && <><Row label="Receitas fora da venda" value={s.outras} sign={s.outras > 0 ? '+ ' : ''} /><Row strong label={s.lucro >= 0 ? 'Lucro do mês' : 'Prejuízo do mês'} value={Math.abs(s.lucro)} tone={s.lucro >= 0 ? 'text-pos' : 'text-neg'} /></>}
        {s.capital !== 0 && <Row label="Só mexeu no caixa" value={s.capital} />}
      </dl>
      {stated !== null && s.pendentes === 0 && <p className={cx('mt-3 text-sm', Math.abs(stated - s.lucro) <= 0.05 ? 'text-pos' : 'text-warn')}>{Math.abs(stated - s.lucro) <= 0.05 ? 'O lucro bate com o do arquivo.' : `No arquivo, o lucro é ${brl(stated)}.`}</p>}
      {s.pendentes > 0 && <p className="mt-3 text-sm text-warn">{plural(s.pendentes, 'conta ainda não entrou', 'contas ainda não entraram')} nesta soma.</p>}
    </aside>
  );
};

/** Onde cada conta aparece vem de como o arquivo abriu: a linha não foge do lugar quando a pessoa escolhe. */
const sectionOf = (c) => (!c.linha ? 'choose' : c.conferir ? 'check' : c.linha === OUT ? 'out' : 'ready');

const AccountsReview = ({ item, choices, byId, summary, children, onChoose }) => {
  const [query, setQuery] = useState('');
  const [showOut, setShowOut] = useState(false);
  const [sections] = useState(() => new Map(item.contas.map((c) => [c.id, sectionOf(c)])));
  const q = query.trim().toLowerCase();
  const parts = useMemo(() => {
    const found = q ? item.contas.filter((c) => `${c.codigo} ${c.nome} ${c.grupo.join(' ')}`.toLowerCase().includes(q)) : item.contas;
    return Object.fromEntries(['choose', 'check', 'ready', 'out'].map((id) => [id, found.filter((c) => sections.get(c.id) === id)]));
  }, [item, sections, q]);
  const left = parts.choose.filter((c) => !lineIn(c, choices)).length;
  const table = { choices, byId, onChoose };

  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_290px] gap-6">
      <div className="min-w-0 space-y-6">
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
          {children}
          {item.contas.length > 20 && (
            <span className="relative"><Search size={16} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-2" />
              <Input type="search" aria-label="Procurar conta" placeholder="Procurar conta" value={query} onChange={(e) => setQuery(e.target.value)} className="!w-[240px] !pl-9" /></span>
          )}
        </div>
        {item.avisos.length > 0 && <div className="space-y-2">{item.avisos.map((a) => <Alert key={a} tone="warning">{a}</Alert>)}</div>}

        {parts.choose.length > 0 && (
          <Block title={left > 0 ? `Falta escolher ${plural(left, 'conta', 'contas')}` : 'Contas que você escolheu'} description={left > 0 ? 'Nem o grupo nem o nome dizem o que elas são. Escolha onde cada uma entra para poder gravar.' : 'A escolha vale para os outros arquivos desta empresa e para os próximos meses.'}>
            <Accounts contas={parts.choose} explain {...table} />
          </Block>
        )}
        {parts.check.length > 0 && (
          <Block title={`Vale conferir ${plural(parts.check.length, 'conta', 'contas')}`} description="Já têm lugar, mas tem algo fora do comum.">
            <Accounts contas={parts.check} explain {...table} />
          </Block>
        )}
        {parts.ready.length > 0 && (
          <Block title={`${plural(parts.ready.length, 'conta', 'contas')} no lugar`} description="O lugar veio dos grupos e nomes do plano de contas. Se alguma estiver errada, troque aqui.">
            <Accounts contas={parts.ready} grouped {...table} />
          </Block>
        )}
        {parts.out.length > 0 && (
          <Block
            title={parts.out.length === 1 ? '1 conta ficou de fora' : `${parts.out.length.toLocaleString('pt-BR')} contas ficaram de fora`}
            description="São saldos (banco, clientes, estoque, dívidas), não venda nem gasto do mês. Se alguma devia entrar, escolha o lugar dela."
            action={<Button size="sm" aria-expanded={showOut || Boolean(q)} onClick={() => setShowOut(!showOut)}>{showOut || q ? 'Esconder' : 'Ver contas'}</Button>}
          >
            {(showOut || q) && <Accounts contas={parts.out} {...table} />}
          </Block>
        )}
        {q && Object.values(parts).every((p) => p.length === 0) && <p className="text-ink-2">Nenhuma conta com “{query}” neste arquivo.</p>}
      </div>
      <Summary s={summary} mes={item.mes} stated={item.lucro_arquivo} />
    </div>
  );
};

export default AccountsReview;
