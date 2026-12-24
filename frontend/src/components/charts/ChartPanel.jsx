import React from 'react';
import { Panel } from '../ui';

/** Moldura de um gráfico, com título que diz o que ele mostra. */
const ChartPanel = ({ title, description, actions, height = 300, children }) => (
  <Panel className="min-w-0 print:break-inside-avoid">
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 mb-3">
      <div className="min-w-0"><h3 className="font-semibold">{title}</h3>{description && <p className="text-sm text-ink-2 max-w-[60ch]">{description}</p>}</div>
      {actions && <div className="print:hidden">{actions}</div>}
    </div>
    {height ? <div className="relative print:!h-auto" style={{ height }}>{children}</div> : children}
  </Panel>
);

export default ChartPanel;
