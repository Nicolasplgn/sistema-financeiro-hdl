// Ano com setas. `years` são os que têm lançamento, para saber até onde voltar.
import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { IconButton } from './ui';

const YearPicker = ({ year, years = [], onChange }) => {
  const now = new Date().getFullYear();
  const min = Math.min(now - 5, ...years);
  const max = Math.max(now + 1, ...years);
  return (
    <div role="group" aria-label="Ano" className="inline-flex items-center rounded-[6px] border border-line-strong bg-surface">
      <IconButton icon={ChevronLeft} label="Ano anterior" disabled={year <= min} onClick={() => onChange(year - 1)} />
      <span className="px-1 min-w-[3rem] text-center font-semibold num" aria-live="polite">{year}</span>
      <IconButton icon={ChevronRight} label="Próximo ano" disabled={year >= max} onClick={() => onChange(year + 1)} />
    </div>
  );
};

export default YearPicker;
