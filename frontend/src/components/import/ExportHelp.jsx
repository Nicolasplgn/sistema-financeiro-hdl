// "Como tiro o arquivo do meu sistema?": o caminho em cada programa contábil.
import React, { useState } from 'react';
import { Select } from '../ui';
import { SYSTEMS, systemHelp } from './systems';

const ExportHelp = ({ system }) => {
  const [name, setName] = useState(() => systemHelp(system)?.name ?? '');
  const chosen = SYSTEMS.find((s) => s.name === name);
  return (
    <div className="text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex flex-wrap items-center gap-2"><span className="font-semibold">Como tirar o arquivo do sistema contábil</span>
          <Select compact value={name} onChange={(e) => setName(e.target.value)}><option value="">Escolha o sistema</option>{SYSTEMS.map((s) => <option key={s.name}>{s.name}</option>)}</Select>
        </label>
      </div>
      {chosen && (
        <>
          <ol className="mt-3 list-decimal pl-5 space-y-1 text-ink max-w-[80ch]">{chosen.steps.map((s) => <li key={s}>{s}</li>)}</ol>
          <p className="mt-2 text-ink-2 max-w-[80ch]">Um arquivo por mês e sem o encerramento do período: depois dele, as contas do resultado saem zeradas. Os nomes dos menus podem variar com a versão.</p>
        </>
      )}
    </div>
  );
};

export default ExportHelp;
