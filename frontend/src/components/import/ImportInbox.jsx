// Entrada de balancetes e DREs: solta os arquivos, resolve o que faltar e grava.
// Com `company`, tudo é dela; sem, o CNPJ de cada arquivo diz de quem é (escritório).
import React, { useCallback, useRef, useState } from 'react';
import { FileUp, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import http, { errorMessage, fileForm } from '../../services/http';
import { useLoad } from '../../hooks/useLoad';
import { Badge, Button, IconButton, Input, Loader, LoadError, Select } from '../ui';
import { useConfirm } from '../ui/useConfirm';
import { cx } from '../../utils/cx';
import { brl0, monthName, plural } from '../../utils/format';
import ReviewModal from './ReviewModal';

const ACCEPT = '.csv,.txt,.xls,.xlsx,.htm,.html';
const nameOf = (c) => c.trade_name || c.name;

const status = (x) => {
  if (x.falta === 'empresa') return { tone: 'warn', text: 'De que empresa?' };
  if (x.falta === 'mes') return { tone: 'warn', text: x.mes ? 'Confirme o mês' : 'De que mês?' };
  if (x.falta === 'contas') return { tone: 'warn', text: plural(x.conferir, 'conta a conferir', 'contas a conferir') };
  if (x.ocupado) return { tone: 'neutral', text: 'O mês já tem valores' };
  if (x.repetido) return { tone: 'warn', text: 'Dois arquivos do mesmo mês' };
  if (x.avisos.length > 0) return { tone: 'warn', text: 'Tem um aviso' };
  return { tone: 'pos', text: 'Pronto para gravar' };
};

const ImportInbox = ({ company, companies, title, hint, onSaved }) => {
  const { data, error, reload } = useLoad('/imports', company ? { companyId: company.id } : {});
  const [sending, setSending] = useState([]); // { id, name, error? }
  const [over, setOver] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [everyMonth, setEveryMonth] = useState('');
  const [confirm, confirmDialog] = useConfirm();
  const input = useRef(null);
  const items = data ?? [];
  const ready = items.filter((x) => x.pronto);
  const noMonth = items.filter((x) => !x.mes);
  const busy = sending.some((s) => !s.error);

  // Um por vez: 60 balancetes juntos não travam o servidor para os outros.
  const send = useCallback(async (list) => {
    const files = [...list].map((file, i) => ({ id: `${Date.now()}-${i}`, name: file.name, file }));
    if (files.length === 0) return;
    setSending((old) => [...old.filter((s) => s.error), ...files]);
    const added = [];
    for (const f of files) {
      try {
        added.push(...(await http.post('/imports', fileForm(f.file, { companyId: company?.id }))).data.itens);
        setSending((old) => old.filter((s) => s.id !== f.id));
        reload();
      } catch (e) { setSending((old) => old.map((s) => (s.id === f.id ? { ...s, error: errorMessage(e, 'Não consegui ler o arquivo.') } : s))); }
    }
    // Um arquivo só: já abre para conferir, sem um clique a mais.
    if (added.length === 1) setOpenId(added[0].id);
  }, [company, reload]);

  const change = async (x, body) => { try { await http.put(`/imports/${x.id}`, { versao: x.versao, ...body }); } catch (e) { toast.error(errorMessage(e)); } reload(); };
  const remove = async (x) => { try { await http.delete(`/imports/${x.id}`); } catch (e) { toast.error(errorMessage(e)); } reload(); };
  const removeAll = async () => {
    if (!await confirm({ title: `Tirar ${plural(items.length, 'arquivo', 'arquivos')} da lista?`, description: 'Nada do que já foi gravado muda. Para usar estes arquivos, envie de novo.', confirmLabel: 'Tirar da lista', danger: true })) return;
    for (const x of items) { try { await http.delete(`/imports/${x.id}`); } catch { /* outra pessoa já tirou */ } }
    reload();
  };
  const applyMonth = async () => {
    for (const x of noMonth) { try { await http.put(`/imports/${x.id}`, { versao: x.versao, mes: everyMonth }); } catch (e) { toast.error(`${x.arquivo}: ${errorMessage(e)}`); } }
    setEveryMonth('');
    reload();
  };
  const saveReady = async () => {
    setSaving(true);
    try {
      const { data: r } = await http.post('/imports/gravar-prontos', { itens: ready.map((x) => ({ id: x.id, versao: x.versao })) });
      if (r.gravados.length > 0) toast.success(r.gravados.length === 1 ? `${monthName(r.gravados[0].mes, { capital: true })} de ${r.gravados[0].empresa.nome} gravado.` : `${r.gravados.length} meses gravados.`);
      r.recusados.forEach((x) => toast.error(`${x.arquivo ?? 'Um arquivo'}: ${x.motivo}`));
      if (r.gravados.length > 0) onSaved?.(r.gravados.at(-1));
    } catch (e) { toast.error(errorMessage(e)); } finally { setSaving(false); reload(); }
  };

  const waiting = items.filter((x) => !x.pronto && x.id !== openId);
  const saved = (r) => {
    toast.success(`${monthName(r.mes, { capital: true })} de ${r.empresa.nome} gravado: ${r.lucro_liquido >= 0 ? `lucro de ${brl0(r.lucro_liquido)}` : `prejuízo de ${brl0(-r.lucro_liquido)}`}.`);
    setOpenId(waiting[0]?.id ?? null);
    reload();
    onSaved?.(r);
  };

  return (
    <div className="space-y-4">
      {confirmDialog}
      <label
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); send(e.dataTransfer.files); }}
        className={cx('flex flex-col items-center justify-center text-center gap-1 min-h-[124px] rounded-[10px] border-2 border-dashed cursor-pointer transition-colors px-4 py-5 focus-within:border-ink', over ? 'border-ink bg-surface-3' : 'border-line-strong bg-surface hover:border-ink')}
      >
        <FileUp size={22} aria-hidden="true" />
        <span className="font-semibold mt-1">{title}</span>
        <span className="text-sm text-ink-2 max-w-[70ch]">{hint}</span>
        <input ref={input} type="file" className="sr-only" accept={ACCEPT} multiple onChange={(e) => { send(e.target.files); e.target.value = ''; }} />
      </label>

      {sending.length > 0 && (
        <ul className="rounded-[10px] border border-line bg-surface divide-y divide-line" aria-live="polite">
          {busy && <li className="px-4 py-2.5 flex items-center gap-3 text-ink-2"><Loader /> Lendo {plural(sending.filter((s) => !s.error).length, 'arquivo', 'arquivos')}: {sending.find((s) => !s.error).name}</li>}
          {sending.filter((s) => s.error).map((s) => (
            <li key={s.id} className="px-4 py-2.5 flex items-start gap-3"><div className="flex-1 min-w-0"><p className="font-semibold break-all">{s.name}</p><p role="alert" className="text-sm text-neg">{s.error}</p></div><IconButton size="sm" icon={X} label={`Fechar o aviso de ${s.name}`} onClick={() => setSending((old) => old.filter((o) => o.id !== s.id))} /></li>
          ))}
        </ul>
      )}

      {error && !data && <LoadError onRetry={reload}>{error}</LoadError>}
      {items.length > 0 && (
        <div className="rounded-[10px] border border-line bg-surface">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3 border-b border-line">
            <p className="font-semibold mr-auto">{plural(items.length, 'mês para gravar', 'meses para gravar')}</p>
            {noMonth.length > 1 && (
              <span className="flex items-center gap-2 text-sm"><span>{noMonth.length} arquivos não dizem o mês. Usar em todos:</span><Input type="month" aria-label="Mês dos arquivos sem mês" value={everyMonth} onChange={(e) => setEveryMonth(e.target.value)} className="!h-8 !w-[160px] !text-sm" /><Button size="sm" disabled={!everyMonth} onClick={applyMonth}>Usar</Button></span>
            )}
            {items.length > 1 && <Button size="sm" variant="ghost" onClick={removeAll}>Tirar todos</Button>}
            {ready.length > 0 && <Button size="sm" variant="primary" loading={saving} disabled={busy} onClick={saveReady}>{ready.length === 1 ? 'Gravar o que está pronto' : `Gravar os ${ready.length} prontos`}</Button>}
          </div>
          <div className="overflow-x-auto scroll-thin">
            <table className="list min-w-[760px]">
              <thead><tr>{!company && <th>Empresa</th>}<th>Mês</th><th>Arquivo</th><th className="r">Receita líquida</th><th className="r">Lucro</th><th>Situação</th><th aria-label="Ações" /></tr></thead>
              <tbody>
                {items.map((x) => {
                  const s = status(x);
                  return (
                    <tr key={x.id}>
                      {!company && (
                        <td>
                          {x.empresa_certa ? <strong className="font-semibold">{x.empresa.nome}</strong> : (
                            <span className="block">
                              <span className="flex gap-1.5"><Select compact aria-label={`Empresa de ${x.arquivo}`} value={x.empresa?.id ?? ''} onChange={(e) => e.target.value && change(x, { companyId: e.target.value })} className="!h-8 !w-[200px]"><option value="">Escolha</option>{companies.map((c) => <option key={c.id} value={c.id}>{nameOf(c)}</option>)}</Select>{x.empresa && <Button size="sm" onClick={() => change(x, { companyId: x.empresa.id })}>É esta</Button>}</span>
                              <span className="block mt-1 text-xs text-warn max-w-[300px]">{x.empresa_nota}{x.cnpj ? ` CNPJ ${x.cnpj}.` : ''}</span>
                            </span>
                          )}
                        </td>
                      )}
                      <td className="whitespace-nowrap">
                        {x.mes_certo ? monthName(x.mes, { capital: true }) : <span className="flex gap-1.5"><Input type="month" aria-label={`Mês de ${x.arquivo}`} value={x.mes ?? ''} onChange={(e) => /^20\d{2}-\d{2}$/.test(e.target.value) && change(x, { mes: e.target.value })} className="!h-8 !w-[150px] !text-sm" />{x.mes && <Button size="sm" onClick={() => change(x, { mes: x.mes })}>É este</Button>}</span>}
                      </td>
                      <td className="text-sm text-ink-2 max-w-[240px]"><span className="block truncate" title={x.arquivo}>{x.arquivo}</span>{x.tipo === 'dre' ? 'DRE' : 'Balancete'}, {plural(x.contas_total, 'conta', 'contas')}{x.lembradas > 0 && `, ${x.lembradas} como da outra vez`}</td>
                      <td className="r num">{x.totais ? brl0(x.totais.receita_liquida) : '–'}</td>
                      <td className={cx('r num', x.totais?.lucro_liquido < 0 && 'text-neg')}>{x.totais ? brl0(x.totais.lucro_liquido) : '–'}</td>
                      <td><Badge tone={s.tone}>{s.text}</Badge></td>
                      <td><div className="flex justify-end gap-1"><Button size="sm" onClick={() => setOpenId(x.id)}>Conferir</Button><IconButton size="sm" variant="danger" icon={Trash2} label={`Tirar ${x.arquivo} da lista`} onClick={() => remove(x)} /></div></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {openId && <ReviewModal key={openId} id={openId} companies={company ? null : companies} position={waiting.length > 0 ? `Depois deste, ${plural(waiting.length, 'arquivo espera', 'arquivos esperam')} conferência.` : null} onClose={() => { setOpenId(null); reload(); }} onSaved={saved} onRemoved={() => { setOpenId(null); reload(); }} />}
    </div>
  );
};

export default ImportInbox;
