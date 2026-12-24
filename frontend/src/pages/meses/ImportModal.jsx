// Importar de arquivo: balancetes (um por mês, conferidos antes de gravar) ou a DRE do ano inteiro.
import React, { useMemo, useState } from 'react';
import { CheckCircle2, FileUp, X, XCircle } from 'lucide-react';
import http, { errorMessage } from '../../services/http';
import { useLoad } from '../../hooks/useLoad';
import { Alert, Button, IconButton, Loading, Modal, Segmented } from '../../components/ui';
import { useConfirm } from '../../components/ui/useConfirm';
import { cx } from '../../utils/cx';
import { brl, brl0, monthName, plural } from '../../utils/format';
import BalanceteReview from './BalanceteReview';
import { accountKey, lineIn, linesById, summarize } from './balancete';

const KINDS = {
  balancete: { label: 'Balancetes', accept: '.csv,.txt,.xlsx,.xls', multiple: true, drop: 'Solte aqui os balancetes, em Excel ou CSV' },
  dre: { label: 'DRE do ano', accept: '.xlsx,.xls,.csv', multiple: false, drop: 'Solte aqui a DRE, em Excel ou CSV' },
};

const Result = ({ r }) => (
  <div className="mt-1 text-sm text-ink-2 space-y-0.5">
    {r.meses.length <= 2
      ? r.meses.map((m) => <p key={m.mes} className="num"><strong className="text-ink">{monthName(m.mes, { capital: true })}</strong>: {brl0(m.faturamento)} vendidos, {m.operacao >= 0 ? `sobraram ${brl0(m.operacao)}` : `faltaram ${brl0(-m.operacao)}`} na operação.</p>)
      : <p className="num"><strong className="text-ink">{plural(r.meses.length, 'mês', 'meses')} de {r.ano}</strong>: {brl0(r.meses.reduce((a, m) => a + m.faturamento, 0))} vendidos.</p>}
    {r.tipo === 'balancete' && r.meses[0].saidas_capital > 0 && <p>Fora do resultado (empréstimos e capital): {brl(r.meses[0].saidas_capital)}.</p>}
    {r.ignoradas?.length > 0 && <p>Linhas que não reconheci: {r.ignoradas.slice(0, 6).map((i) => (typeof i === 'string' ? i : i.conta ?? i.label ?? i.descricao)).filter(Boolean).join(', ')}{r.ignoradas.length > 6 ? '…' : ''}.</p>}
  </div>
);

/** O que gravar vai trocar, se o mês já tem valores. */
const replaceWarning = (m) => {
  if (!m?.origem) return null;
  const name = monthName(m.mes, { capital: true });
  return m.origem === 'contas'
    ? { title: `${name} hoje é a soma das contas do Caixa`, text: 'Ao gravar, o mês passa a usar os totais do arquivo. As contas continuam no Caixa.' }
    : { title: `${name} já tem valores`, text: `Hoje são ${brl0(m.faturamento)} vendidos e ${brl0(m.operacao)} de sobra na operação. Ao gravar, tudo é trocado pelo arquivo.` };
};

const ImportModal = ({ open, initialKind = 'balancete', companyId, onClose, onDone, onFinish }) => {
  const [kind, setKind] = useState(KINDS[initialKind] ? initialKind : 'balancete');
  const [files, setFiles] = useState([]); // { id, file, status, error, result, reading?, mes? }
  const [currentId, setCurrentId] = useState(null);
  const [choices, setChoices] = useState({}); // conta → linha; vale para todos os arquivos abertos
  const [over, setOver] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const { data: lines, error: linesError, reload: reloadLines } = useLoad(open ? '/dre-lines' : null);
  const byId = useMemo(() => linesById(lines ?? []), [lines]);
  const k = KINDS[kind];

  const current = files.find((f) => f.id === currentId && f.reading && f.status !== 'pronto') ?? files.find((f) => f.status === 'conferir' || f.status === 'gravando');
  const summary = useMemo(() => (current ? summarize(current.reading.contas, choices, byId) : null), [current, choices, byId]);
  const year = current?.mes?.slice(0, 4);
  const saved = files.filter((f) => f.status === 'pronto').length;
  const { data: months } = useLoad(year ? '/months' : null, { companyId, year, depois: saved });
  const filled = replaceWarning(months?.meses.find((m) => m.mes === current?.mes));

  const patch = (id, p) => setFiles((old) => old.map((f) => (f.id === id ? { ...f, ...p } : f)));
  const post = (url, item, fields = {}) => {
    const body = new FormData();
    body.append('companyId', companyId);
    Object.entries(fields).forEach(([name, value]) => body.append(name, value));
    body.append('file', item.file);
    return http.post(url, body).then((r) => r.data);
  };

  const read = async (item) => {
    try {
      const reading = await post('/import/balancete/ler', item);
      patch(item.id, { status: 'conferir', reading, mes: reading.mes ?? '' });
    } catch (e) { patch(item.id, { status: 'erro', error: errorMessage(e, 'Não consegui ler o arquivo.') }); }
  };
  const add = async (list) => {
    const next = [...list].map((file, i) => ({ id: `${Date.now()}-${i}`, file, status: kind === 'balancete' ? 'lendo' : 'espera' }));
    if (next.length === 0) return;
    setFiles((old) => (k.multiple ? [...old, ...next] : next.slice(0, 1)));
    if (kind === 'balancete') for (const item of next) await read(item);
  };

  const saveBalancete = async () => {
    const item = current;
    patch(item.id, { status: 'gravando', error: null });
    const escolhas = Object.fromEntries(item.reading.contas.filter((c) => lineIn(c, choices) !== c.linha).map((c) => [c.id, lineIn(c, choices)]));
    try {
      const result = await post('/import/balancete', item, { period: item.mes, escolhas: JSON.stringify(escolhas), ...(filled ? { confirm: 'true' } : {}) });
      patch(item.id, { status: 'pronto', result });
      setCurrentId(null);
      onDone(item.mes);
    } catch (e) { patch(item.id, { status: 'conferir', error: errorMessage(e, 'Não consegui gravar o mês.') }); }
  };

  const sendDre = async (item, confirmed = false) => {
    patch(item.id, { status: 'enviando', error: null });
    try {
      const result = await post('/import/dre', item, confirmed ? { confirm: 'true' } : {});
      patch(item.id, { status: 'pronto', result });
      onDone(result.meses[result.meses.length - 1]?.mes);
    } catch (e) {
      patch(item.id, { status: e.response?.data?.code === 'MES_PREENCHIDO' ? 'confirmar' : 'erro', error: errorMessage(e, 'Não consegui ler o arquivo.') });
    }
  };

  const chosen = files.some((f) => f.status === 'conferir' && f.reading.contas.some((c) => choices[accountKey(c)]));
  const close = async () => {
    if (chosen && !await confirm({ title: 'Fechar sem gravar?', description: 'O que você escolheu para as contas se perde.', confirmLabel: 'Fechar sem gravar', cancelLabel: 'Continuar conferindo' })) return;
    onClose();
  };
  const finished = files.length > 0 && files.every((f) => f.status === 'pronto');
  const last = files.filter((f) => f.result).map((f) => f.result.meses[f.result.meses.length - 1].mes).sort().pop();
  const dre = kind === 'dre' ? files[0] : null;

  const footer = () => {
    if (finished) return <Button variant="primary" onClick={() => onFinish(last)}>Ver {monthName(last)}</Button>;
    if (kind === 'dre') return <><Button onClick={close}>Fechar</Button><Button variant="primary" loading={dre?.status === 'enviando'} disabled={!dre || dre.status === 'confirmar'} onClick={() => sendDre(dre)}>Importar</Button></>;
    return (
      <>
        {summary?.pendentes > 0 && <p className="mr-auto self-center text-sm text-warn">Falta escolher onde {summary.pendentes === 1 ? 'entra 1 conta' : `entram ${summary.pendentes} contas`}.</p>}
        <Button onClick={close}>Fechar</Button>
        {current && <Button variant="primary" loading={current.status === 'gravando'} disabled={!lines || !current.mes || summary.pendentes > 0} onClick={saveBalancete}>{!current.mes ? 'Gravar' : filled ? `Trocar os valores de ${monthName(current.mes)}` : `Gravar ${monthName(current.mes)}`}</Button>}
      </>
    );
  };

  return (
    <>
      <Modal
        open={open} onClose={close} size={current ? 'xl' : 'lg'} title={current ? 'Conferir antes de gravar' : finished ? 'Tudo gravado' : 'Importar arquivo'}
        description={current ? 'Nada foi gravado ainda. Veja onde cada conta entra e troque o que precisar.' : finished ? undefined : 'Os valores do mês entram prontos, já separados por conta.'}
        footer={footer()}
      >
        <div className="space-y-5">
          {files.length === 0 && <Segmented label="O que importar" value={kind} onChange={(v) => { setKind(v); setFiles([]); }} items={Object.entries(KINDS).map(([id, x]) => ({ id, label: x.label }))} />}
          {!current && !finished && (
            <label
              onDragOver={(e) => { e.preventDefault(); setOver(true); }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}
              className={cx('flex flex-col items-center justify-center text-center gap-1 min-h-[132px] rounded-[10px] border-2 border-dashed cursor-pointer transition-colors px-4 focus-within:border-ink', over ? 'border-ink bg-surface-3' : 'border-line-strong hover:border-ink')}
            >
              <FileUp size={22} aria-hidden="true" />
              <span className="font-semibold mt-1">{k.drop}</span>
              <span className="text-sm text-ink-2">ou clique para escolher{k.multiple ? '. Pode ser vários de uma vez, um por mês' : ''}</span>
              <input type="file" className="sr-only" accept={k.accept} multiple={k.multiple} onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
            </label>
          )}

          {files.length > 0 && (
            <ul className="border border-line rounded-[10px] divide-y divide-line overflow-hidden">
              {files.map((f) => {
                const active = f.id === current?.id;
                return (
                  <li key={f.id} className={cx('px-4 py-3', active && files.length > 1 && 'bg-surface-3')}>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      {f.status === 'pronto' && <CheckCircle2 size={18} className="text-pos shrink-0" aria-label="Gravado" />}
                      {f.status === 'erro' && <XCircle size={18} className="text-neg shrink-0" aria-label="Com erro" />}
                      <span className="flex-1 min-w-[180px] font-semibold break-all">{f.file.name}</span>
                      {(f.status === 'lendo' || f.status === 'enviando') && <span className="text-sm text-ink-2">Lendo…</span>}
                      {f.status === 'conferir' && active && files.length > 1 && <span className="text-sm text-ink-2">Conferindo agora</span>}
                      {f.status === 'conferir' && !active && <Button size="sm" onClick={() => setCurrentId(f.id)}>Conferir {monthName(f.mes, { year: false }) || 'este'}</Button>}
                      {f.status === 'confirmar' && <Button size="sm" onClick={() => sendDre(f, true)}>Trocar os valores</Button>}
                      {['erro', 'conferir', 'espera', 'confirmar'].includes(f.status) && <IconButton size="sm" icon={X} label={`Tirar ${f.file.name}`} onClick={() => setFiles((old) => old.filter((x) => x.id !== f.id))} />}
                    </div>
                    {f.error && <p role="alert" className={cx('mt-1 text-sm', f.status === 'confirmar' ? 'text-ink' : 'text-neg')}>{f.error}</p>}
                    {f.result && <Result r={f.result} />}
                  </li>
                );
              })}
            </ul>
          )}

          {current && (linesError ? <Alert tone="error" action={<Button size="sm" onClick={reloadLines}>Tentar de novo</Button>}>{linesError}</Alert>
            : !lines ? <Loading className="!py-10" />
              : <BalanceteReview key={current.id} item={current} choices={choices} byId={byId} summary={summary} filled={filled} onMonth={(mes) => patch(current.id, { mes })} onChoose={(c, line) => setChoices((old) => ({ ...old, [accountKey(c)]: line }))} />)}

          {kind === 'balancete' && !current && !finished && (
            <Alert title="Serve o balancete de qualquer empresa">
              O arquivo precisa ter código, nome, débito e crédito de cada conta, de um mês só. A numeração das contas não importa: o sistema lê pelos nomes dos grupos e mostra tudo para você conferir antes de gravar.
            </Alert>
          )}
          {kind === 'dre' && !finished && <Alert title="Como o arquivo precisa estar">Uma linha por conta e os meses nas colunas. Os 12 meses entram de uma vez.</Alert>}
        </div>
      </Modal>
      {confirmDialog}
    </>
  );
};

export default ImportModal;
