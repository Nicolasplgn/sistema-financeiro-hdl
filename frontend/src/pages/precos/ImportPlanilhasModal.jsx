import React, { useState } from 'react';
import { Upload } from 'lucide-react';
import http, { errorMessage } from '../../services/http';
import { Alert, Button, Field, Modal } from '../../components/ui';
import { cx } from '../../utils/cx';
import { plural } from '../../utils/format';

const MODES = [
  { id: 'mesclar', title: 'Juntar com o que já existe', text: 'Atualiza o que tem o mesmo nome ou código e acrescenta o resto. Nada é apagado.' },
  { id: 'substituir', title: 'Trocar tudo pelas planilhas', text: 'Apaga antes os canais, modelos, insumos, fichas, custos fixos, folha e pró-labore desta empresa.' },
];

/** Carrega a pasta de planilhas de markup (CSV) no cadastro da empresa. */
const ImportPlanilhasModal = ({ open, onClose, companyId, onDone }) => {
  const [files, setFiles] = useState([]);
  const [mode, setMode] = useState('mesclar');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const close = () => { setError(null); setMode('mesclar'); setFiles([]); onClose(); };

  const run = async () => {
    setLoading(true);
    setError(null);
    try {
      const substituir = mode === 'substituir';
      const form = new FormData();
      form.append('companyId', companyId);
      form.append('substituir', String(substituir));
      files.forEach((f) => form.append('files', f));
      const res = await http.post('/pricing/import-planilhas', form);
      const r = res.data.resumo;
      const n = (x) => x.criados + x.atualizados;
      setFiles([]);
      setMode('mesclar');
      onDone(`Planilhas carregadas: ${n(r.canais)} canais, ${n(r.produtos)} modelos, ${r.itens_ficha} componentes, ${n(r.custos_fixos)} custos fixos, ${n(r.folha)} funcionários e ${n(r.pro_labore)} pró-labores.`);
    } catch (e) {
      setError(errorMessage(e, 'Não foi possível carregar as planilhas.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title="Carregar planilhas de markup"
      description="Lê PAINEL, FICHA TECNICA 1 a 10, CUSTO FIXO, FOLHA e PRO-LABORE."
      footer={(
        <>
          <Button onClick={close}>Cancelar</Button>
          <Button variant={mode === 'substituir' ? 'danger' : 'primary'} icon={Upload} loading={loading} disabled={files.length === 0} onClick={run}>{mode === 'substituir' ? 'Apagar e carregar' : 'Carregar'}</Button>
        </>
      )}
    >
      <div className="space-y-5">
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Arquivos CSV" hint={files.length > 0 ? plural(files.length, 'arquivo escolhido', 'arquivos escolhidos') : 'Escolha todos de uma vez. No Excel: Salvar como, CSV separado por ponto e vírgula, uma aba por arquivo.'}>
          <input type="file" accept=".csv" multiple onChange={(e) => setFiles(Array.from(e.target.files || []))} className="block w-full text-sm file:mr-3 file:h-10 file:px-4 file:rounded-[6px] file:border file:border-solid file:border-line-strong file:bg-surface file:text-ink file:font-semibold file:cursor-pointer" />
        </Field>
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold mb-1.5">O que fazer com o cadastro atual</legend>
          {MODES.map((opt) => (
            <label key={opt.id} className={cx('flex gap-3 p-3.5 rounded-[8px] border cursor-pointer', mode === opt.id ? 'border-ink ring-1 ring-ink' : 'border-line-strong hover:border-ink-3')}>
              <input type="radio" name="modo" className="mt-1 accent-[var(--ink)]" checked={mode === opt.id} onChange={() => setMode(opt.id)} />
              <span><span className="block font-semibold">{opt.title}</span><span className="block text-sm text-ink-2 mt-0.5">{opt.text}</span></span>
            </label>
          ))}
        </fieldset>
        {mode === 'substituir' && <Alert tone="warning">Isso não pode ser desfeito pelo sistema.</Alert>}
      </div>
    </Modal>
  );
};

export default ImportPlanilhasModal;
