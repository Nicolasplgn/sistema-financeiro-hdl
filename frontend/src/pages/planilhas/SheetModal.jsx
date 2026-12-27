// Envio de uma planilha de cadastro: mostra linha por linha o que muda e só então grava.
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import http, { errorCode, errorMessage, fileForm } from '../../services/http';
import { Alert, Badge, Button, Figures, Loading, Modal, Panel } from '../../components/ui';
import { money, plural, qty } from '../../utils/format';

const TONE = { erro: ['neg', 'Corrigir'], novo: ['pos', 'Novo'], muda: ['warn', 'Muda'] };
const ORDER = { erro: 0, muda: 1, novo: 2 };
const show = (v, type) => (v === null ? 'vazio' : type === 'valor' ? money(v) : type === 'percentual' ? `${qty(v, 2)}%` : type === 'quantidade' ? qty(v, 4) : String(v));
const PAGE = 60;

const Aba = ({ aba }) => {
  const [limit, setLimit] = useState(PAGE);
  const rows = [...aba.linhas].sort((a, b) => ORDER[a.situacao] - ORDER[b.situacao] || a.linha - b.linha);
  if (rows.length === 0) return aba.iguais > 0 ? <p className="text-ink-2"><strong className="text-ink">{aba.nome}:</strong> {plural(aba.iguais, 'linha igual', 'linhas iguais')} ao que já está no sistema.</p> : null;
  return (
    <section>
      <h3 className="font-heavy mb-2">{aba.nome}</h3>
      <Panel padded={false} className="overflow-x-auto">
        <table className="list min-w-[620px]">
          <thead><tr><th className="r w-16">Linha</th><th className="w-24">Situação</th><th>Cadastro</th><th>O que acontece</th></tr></thead>
          <tbody>
            {rows.slice(0, limit).map((l) => (
              <tr key={l.linha}>
                <td className="r num text-ink-2">{l.linha}</td>
                <td><Badge tone={TONE[l.situacao][0]}>{TONE[l.situacao][1]}</Badge></td>
                <td className="font-semibold">{l.nome || 'Sem nome'}</td>
                <td className="text-sm">
                  {l.erros.map((e) => <span key={e} className="block text-neg">{e}</span>)}
                  {l.situacao !== 'erro' && l.mudancas.map((m) => <span key={m.campo} className="block">{m.campo}: <span className="text-ink-2">{show(m.de, m.tipo)}</span> passa a <strong className="font-semibold">{show(m.para, m.tipo)}</strong></span>)}
                  {l.situacao === 'novo' && <span className="text-ink-2">Será cadastrado.</span>}
                  {l.avisos.map((a) => <span key={a} className="block text-warn">{a}</span>)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
      {rows.length > limit && <Button size="sm" className="mt-2" onClick={() => setLimit(rows.length)}>Mostrar as outras {rows.length - limit}</Button>}
      {aba.novos + aba.mudam + aba.erros > aba.linhas.length && <p className="mt-2 text-sm text-ink-2">A lista mostra só as primeiras {aba.linhas.length} linhas. Ao gravar, valem todas.</p>}
    </section>
  );
};

const SheetModal = ({ kind, file, companyId, onClose, onSaved }) => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const fields = { companyId: kind.scope === 'company' ? companyId : undefined };

  const read = () => http.post(`/sheets/${kind.id}/read`, fileForm(file, fields)).then((r) => { setData(r.data); setError(null); }).catch((e) => setError(errorMessage(e, 'Não consegui ler a planilha.')));
  // Um arquivo por janela: a página monta outra quando o arquivo muda.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { read(); }, []);

  const sum = (key) => (data ? data.abas.reduce((a, x) => a + x[key], 0) : 0);
  const [novos, mudam, iguais, erros] = ['novos', 'mudam', 'iguais', 'erros'].map(sum);
  const save = async () => {
    setSaving(true);
    try {
      const { data: r } = await http.post(`/sheets/${kind.id}/apply`, fileForm(file, { ...fields, assinatura: data.assinatura, so_certas: erros > 0 ? '1' : '' }));
      onSaved(`${kind.label}: ${plural(r.novos, 'novo', 'novos')} e ${plural(r.mudados, 'alterado', 'alterados')}.${r.fora > 0 ? ` ${plural(r.fora, 'linha ficou', 'linhas ficaram')} de fora por erro.` : ''}`);
    } catch (e) {
      toast.error(errorMessage(e, 'Não consegui gravar.'));
      if (errorCode(e) === 'PLANILHA_MUDOU') await read();
      setSaving(false);
    }
  };

  return (
    <Modal
      open size="xl" onClose={onClose} title={kind.label} description={`${file.name}. Nada foi gravado ainda.`}
      footer={data && <><Button onClick={onClose}>Cancelar</Button><Button variant="primary" loading={saving} disabled={novos + mudam === 0} onClick={save}>{novos + mudam === 0 ? 'Nada para gravar' : erros > 0 ? `Gravar só as ${novos + mudam} certas` : `Gravar ${plural(novos + mudam, 'linha', 'linhas')}`}</Button></>}
    >
      {error ? <Alert tone="error">{error}</Alert> : !data ? <Loading label="Lendo a planilha…" className="!py-10" /> : (
        <div className="space-y-6">
          <Figures items={[{ label: 'Novos', value: novos }, { label: 'Mudam', value: mudam }, { label: 'Iguais, nada a fazer', value: iguais }, { label: 'Com erro', value: erros, tone: erros > 0 ? 'neg' : undefined }]} />
          {erros > 0 && <Alert tone="warning">Corrija as linhas com erro no arquivo e envie de novo, ou grave só as certas agora.</Alert>}
          {data.abas.map((a) => <Aba key={a.id} aba={a} />)}
        </div>
      )}
    </Modal>
  );
};

export default SheetModal;
