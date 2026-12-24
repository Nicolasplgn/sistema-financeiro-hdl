import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { IconButton } from '../../components/ui';
import { monthName, shiftMonth } from '../../utils/format';

const MonthHeader = ({ month, badge, onGo, children }) => (
  <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
    <div className="flex items-center gap-1">
      <IconButton icon={ChevronLeft} label="Mês anterior" onClick={() => onGo(shiftMonth(month, -1))} />
      <h2 className="text-lg sm:text-xl font-heavy sm:min-w-[210px] text-center">{monthName(month, { capital: true })}</h2>
      <IconButton icon={ChevronRight} label="Próximo mês" onClick={() => onGo(shiftMonth(month, 1))} />
    </div>
    {badge}
    {children}
  </header>
);

export default MonthHeader;
