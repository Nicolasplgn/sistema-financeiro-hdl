// As contas que formam uma linha da DRE, mês a mês.
import React, { useState } from 'react';
import { Input, Modal } from '../../components/ui';
import { SheetFrame } from '../../components/ui/sheet';
import { MONTHS_SHORT, pct } from '../../utils/format';
import { acc, plain } from './accounting';

const ALL = MONTHS_SHORT.map((_, i) => i);
const totalIn = (values, idx) => idx.reduce((s, i) => s + (values[i] || 0), 0);

/** `period`: só os meses escolhidos; sem ele, o ano inteiro. */
const AccountsModal = ({ line: source, accounts, year, period, onClose }) => {
  const [q, setQ] = useState('');
  const idx = period?.idx ?? ALL;
  const line = { ...source, total: totalIn(source.values, idx) };
  const own = accounts.filter((a) => a.line === line.id).map((a) => ({ ...a, total: totalIn(a.values, idx) })).filter((a) => !period || Math.abs(a.total) > 0.005).sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
  const list = own.filter((a) => !q || a.description.toLowerCase().includes(q.toLowerCase()));
  const total = list.reduce((s, a) => s + a.total, 0);
  const missing = line.total - own.reduce((s, a) => s + a.total, 0);
  // Só os meses com movimento: doze colunas quase vazias escondiam o total.
  const months = MONTHS_SHORT.map((label, i) => ({ label, i })).filter(({ i }) => idx.includes(i)).filter(({ i }) => Math.abs(line.values[i]) > 0.005 || own.some((a) => Math.abs(a.values[i]) > 0.005));
  const weight = (v) => (line.total ? pct((v / line.total) * 100, 1) : '–');
  return (
    <Modal open onClose={onClose} size="xl" title={`${line.code} ${plain(line.label)}`} description={`Contas ${period?.mode === 'tri' ? 'do' : 'de'} ${period?.name ?? year}, como vieram dos lançamentos. Entre parênteses, o que reduz o resultado.`}>
      <Input type="search" aria-label="Procurar conta" placeholder="Procurar conta" value={q} onChange={(e) => setQ(e.target.value)} className="!max-w-[320px] mb-3" />
      <SheetFrame maxHeight="60vh">
        <table className="sheet" style={{ minWidth: 500 + months.length * 86 }}>
          <thead className="sticky top-0 z-[3]"><tr><th className="text-left sticky-col min-w-[280px]">Conta</th>{months.map((m) => <th key={m.i} className="text-right">{m.label}</th>)}<th className="text-right">Total</th><th className="text-right">% da linha</th></tr></thead>
          <tbody>
            {list.map((a) => <tr key={a.description}><td className="cell sticky-col">{a.description}</td>{months.map(({ i }) => <td key={i} className="cell text-right num">{acc(a.values[i])}</td>)}<td className="cell text-right num font-semibold">{acc(a.total)}</td><td className="cell text-right num">{weight(a.total)}</td></tr>)}
            {Math.abs(missing) > 0.005 && !q && <tr><td className="cell sticky-col text-ink-2">Meses sem conta detalhada</td>{months.map(({ i }) => <td key={i} className="cell" />)}<td className="cell text-right num">{acc(missing)}</td><td className="cell text-right num">{weight(missing)}</td></tr>}
            <tr className="total"><td className="cell sticky-col">{q ? 'Total das contas encontradas' : 'Total da linha'}</td>{months.map(({ i }) => <td key={i} className="cell text-right num">{q ? acc(list.reduce((s, a) => s + a.values[i], 0)) : acc(line.values[i])}</td>)}<td className="cell text-right num">{acc(q ? total : line.total)}</td><td className="cell text-right num">{weight(q ? total : line.total)}</td></tr>
          </tbody>
        </table>
      </SheetFrame>
    </Modal>
  );
};

export default AccountsModal;
