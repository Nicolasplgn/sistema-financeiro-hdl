// Os 12 meses do ano: o que já foi lançado, o que falta e o que ainda não chegou.
import React from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { cx } from '../../utils/cx';
import { brlShort, monthName } from '../../utils/format';

const LABEL = { pendente: 'Falta', aberto: 'Mês atual', futuro: '', antes: 'Sem dados' };

const MonthStrip = ({ meses, current, linkTo = (m) => `/resultado/meses/${m.mes}`, label = 'Meses do ano' }) => (
  <nav aria-label={label}>
    <ol className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-12 gap-1.5">
      {meses.map((m) => {
        const done = m.situacao === 'lancado';
        const running = done && m.parcial; // somado das contas e ainda sem fechar
        const missing = m.situacao === 'pendente';
        return (
          <li key={m.mes}>
            <Link
              to={linkTo(m)}
              aria-current={current === m.mes ? 'page' : undefined}
              title={`${monthName(m.mes, { capital: true })}${running ? ': em andamento' : done ? '' : `: ${LABEL[m.situacao] || 'ainda não chegou'}`}`}
              className={cx(
                'block h-full min-h-[66px] rounded-[8px] px-3 py-2.5 border transition-colors',
                running ? 'bg-surface border-done-ink text-ink' : done ? 'bg-done text-done-ink border-transparent' : missing ? 'bg-surface border-dashed border-ink-3' : 'border-line text-ink-2',
                current === m.mes ? '!border-ink !border-solid ring-1 ring-ink' : 'hover:border-ink',
              )}
            >
              <span className="flex items-center justify-between gap-1 font-semibold">{monthName(m.mes, { capital: true, year: false }).slice(0, 3)}{done && !running && <Check size={14} aria-hidden="true" />}</span>
              <span className="block mt-1 text-xs num">{done ? brlShort(m.faturamento).replace('R$ ', '') : LABEL[m.situacao]}</span>
              {running && <span className="block text-xs text-ink-2">Em andamento</span>}
            </Link>
          </li>
        );
      })}
    </ol>
  </nav>
);

export default MonthStrip;
