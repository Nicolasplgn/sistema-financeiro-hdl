// Extrato: o que entrou e saiu de verdade em um mês, com o saldo depois de cada linha.
import React, { useState } from 'react';
import { ArrowLeftRight, ChevronLeft, ChevronRight, Printer, Trash2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import http, { errorMessage } from '../../services/http';
import { useLoad } from '../../hooks/useLoad';
import { Button, ButtonLink, EmptyState, Figures, IconButton, Loading, LoadError, Panel, Select } from '../../components/ui';
import { useConfirm } from '../../components/ui/useConfirm';
import { cx } from '../../utils/cx';
import { brl, currentMonth, money, monthName, shiftMonth } from '../../utils/format';
import { dayText } from '../../utils/dates';
import { useCaixa } from './useCaixa';
import TransferModal from './TransferModal';

const ExtratoPage = () => {
  const { companyId, banks, refresh } = useCaixa();
  const [month, setMonth] = useState(currentMonth);
  const [bankId, setBankId] = useState('');
  const [transfer, setTransfer] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const { data, error, reload } = useLoad('/statement', { companyId, month, ...(bankId ? { bankId } : {}) });

  if (banks.length === 0) return <EmptyState title="O extrato começa com um banco" description="Cadastre o banco com o saldo de hoje. Cada conta que você marcar como paga ou recebida aparece aqui." action={<ButtonLink edits to="/caixa/bancos" variant="primary">Cadastrar banco</ButtonLink>} />;

  const changed = () => { reload(); refresh(); };
  const undo = async (row) => {
    const bill = row.tipo === 'conta';
    if (!await confirm(bill
      ? { title: `Desfazer ${row.valor > 0 ? 'o recebimento' : 'o pagamento'}?`, description: `${row.descricao}, ${brl(Math.abs(row.valor))}, volta para a lista de contas em aberto.`, confirmLabel: 'Desfazer' }
      : { title: `Excluir ${row.descricao.toLowerCase()}?`, description: `Tira do extrato ${brl(row.valor_movido)} de ${dayText(row.dia, { year: true })}, e o saldo volta ao que era.`, confirmLabel: 'Excluir', danger: true })) return;
    try {
      if (bill) await http.post(`/bills/${row.conta_id}/unpay`); else await http.delete(`/transfers/${row.transferencia_id}`);
      toast.success(bill ? `Voltou a ficar em aberto: ${row.descricao}.` : 'Excluído do extrato.');
      changed();
    } catch (e) { toast.error(errorMessage(e)); }
  };

  return (
    <div className="space-y-5">
      {confirmDialog}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex items-center gap-1">
          <IconButton icon={ChevronLeft} label="Mês anterior" className="print:hidden" onClick={() => setMonth((m) => shiftMonth(m, -1))} />
          <h2 className="text-lg font-heavy sm:min-w-[190px] text-center">{monthName(month, { capital: true })}</h2>
          <IconButton icon={ChevronRight} label="Próximo mês" className="print:hidden" disabled={month >= currentMonth()} onClick={() => setMonth((m) => shiftMonth(m, 1))} />
        </div>
        {banks.length > 1 && <Select compact aria-label="Banco" value={bankId} onChange={(e) => setBankId(e.target.value)}><option value="">Todos os bancos</option>{banks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>}
        <div className="ml-auto flex flex-wrap gap-2 print:hidden">
          <Button icon={Printer} onClick={() => window.print()}>Imprimir</Button>
          {banks.filter((b) => b.is_active).length > 1 && <Button edits icon={ArrowLeftRight} onClick={() => setTransfer(true)}>Transferir entre bancos</Button>}
        </div>
      </div>
      {error && !data ? <LoadError onRetry={reload}>{error}</LoadError> : !data ? <Loading label="Abrindo o extrato…" /> : (
        <>
          <Figures items={[
            { label: 'Tinha no começo do mês', value: brl(data.inicial) },
            data.saldos_iniciais !== 0 && { label: 'Saldo de bancos cadastrados', value: brl(data.saldos_iniciais) },
            { label: 'Entrou', value: brl(data.entrou), tone: 'pos' },
            { label: 'Saiu', value: brl(data.saiu) },
            { label: month === currentMonth() ? 'Tem agora' : 'Ficou no fim do mês', value: brl(data.final), tone: data.final < 0 ? 'neg' : undefined },
          ]}
          />
          {data.linhas.length === 0 ? <p className="text-ink-2">Nada entrou nem saiu neste mês.</p> : (
            <Panel padded={false} className="overflow-x-auto">
              <table className="list">
                <thead><tr><th>Dia</th><th>Descrição</th><th className="hidden md:table-cell">Banco</th><th className="r">Valor</th><th className="r hidden sm:table-cell">Saldo</th><th className="w-10 print:hidden"><span className="sr-only">Desfazer</span></th></tr></thead>
                <tbody>
                  {data.linhas.map((l) => (
                    <tr key={l.id}>
                      <td className="num whitespace-nowrap">{dayText(l.dia)}</td>
                      <td>{l.descricao}<span className="block text-xs text-ink-2">{[l.categoria, l.parceiro, l.tipo === 'transferencia' && l.valor === 0 && `${brl(l.valor_movido)} entre bancos`, !l.mexe_no_saldo && 'já estava dentro do saldo inicial'].filter(Boolean).join(', ')}</span></td>
                      <td className="hidden md:table-cell">{l.banco}</td>
                      <td className={cx('r num whitespace-nowrap', !l.mexe_no_saldo ? 'text-ink-3' : l.valor > 0 ? 'text-pos' : '')}>{l.valor === 0 ? '–' : `${l.valor > 0 ? '+' : '−'} ${money(Math.abs(l.valor))}`}</td>
                      <td className={cx('r num whitespace-nowrap hidden sm:table-cell', l.saldo < 0 && 'text-neg')}>{money(l.saldo)}</td>
                      <td className="r print:hidden">{l.tipo !== 'saldo_inicial' && <IconButton edits size="sm" icon={l.tipo === 'conta' ? Undo2 : Trash2} label={l.tipo === 'conta' ? `Desfazer: ${l.descricao}` : `Excluir: ${l.descricao}`} onClick={() => undo(l)} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          )}
        </>
      )}
      {transfer && <TransferModal onClose={() => setTransfer(false)} onDone={() => { setTransfer(false); changed(); }} />}
    </div>
  );
};

export default ExtratoPage;
