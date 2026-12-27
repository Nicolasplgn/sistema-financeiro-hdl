// Meses: os 12 meses do ano em cima, o mês aberto embaixo.
import React, { useState } from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { FileUp } from 'lucide-react';
import { useSession } from '../../app/SessionContext';
import { useLoad } from '../../hooks/useLoad';
import { ButtonLink, Loading, LoadError } from '../../components/ui';
import YearPicker from '../../components/YearPicker';
import MonthStrip from '../../components/MonthStrip';
import MonthEditor from './MonthEditor';
import MonthReadOnly from './MonthReadOnly';
import { currentMonth } from '../../utils/format';

const VALID = /^20\d{2}-(0[1-9]|1[0-2])$/;

/** O mês que mais precisa de atenção: o primeiro que falta; senão, o atual; senão, o último lançado. */
const pickMonth = (meses) => (
  meses.find((m) => m.situacao === 'pendente') ?? meses.find((m) => m.situacao === 'aberto') ?? meses.filter((m) => m.situacao === 'lancado').pop() ?? meses[0]
).mes;

const MesesPage = () => {
  const { companyId, company } = useSession();
  const { mes } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [version, setVersion] = useState(0);
  const valid = VALID.test(mes ?? '');
  const year = valid ? Number(mes.slice(0, 4)) : Number(params.get('ano')) || Number(currentMonth().slice(0, 4));
  const { data, error, reload } = useLoad('/months', { companyId, year });

  // Endereço antigo da importação, que agora fica em Planilhas.
  if (params.has('importar')) return <Navigate to="/planilhas" replace />;
  if (error && !data) return <LoadError onRetry={reload}>{error}</LoadError>;
  if (!valid) return data ? <Navigate to={`/dre/meses/${pickMonth(data.meses)}`} replace /> : <Loading label="Abrindo os meses…" />;

  const go = (m) => navigate(`/dre/meses/${m}`);
  const saved = () => { reload(); setVersion((v) => v + 1); };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-ink-2">{company.can_write ? 'Cada mês vem do arquivo da contabilidade, dos totais digitados ou das contas do Caixa, sempre de um só.' : 'Os valores que formam a DRE de cada mês.'}</p>
        <div className="flex flex-wrap items-center gap-2"><YearPicker year={year} years={data?.anos} onChange={(y) => go(`${y}-${mes.slice(5)}`)} />{company.can_write && <ButtonLink to="/planilhas" icon={FileUp}>Enviar arquivo</ButtonLink>}</div>
      </div>
      {data ? <MonthStrip meses={data.meses} current={mes} /> : <div className="h-[66px]" />}
      {!company.can_write ? <MonthReadOnly month={mes} situacao={data?.meses.find((m) => m.mes === mes)?.situacao} company={company} onGo={go} /> : <MonthEditor month={mes} situacao={data?.meses.find((m) => m.mes === mes)?.situacao} version={version} onSaved={saved} onGo={go} />}
    </div>
  );
};

export default MesesPage;
