import React, { useState } from 'react';
import { toast } from 'sonner';
import http, { errorMessage } from '../services/http';
import { saveToken } from './session';
import { Alert, Button, Field, Input, Modal } from '../components/ui';

const EMPTY = { current: '', next: '', repeat: '' };

const ChangePassword = ({ open, onClose }) => {
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const close = () => { setForm(EMPTY); setError(null); onClose(); };

  const submit = async (e) => {
    e.preventDefault();
    if (form.next.length < 8) { setError('A senha nova precisa ter pelo menos 8 caracteres.'); return; }
    if (form.next !== form.repeat) { setError('As duas senhas novas não são iguais.'); return; }
    setSaving(true);
    try {
      const res = await http.post('/auth/change-password', { current: form.current, next: form.next });
      saveToken(res.data.token);
      toast.success('Senha trocada. Os outros aparelhos vão pedir a senha nova.');
      close();
    } catch (err) { setError(errorMessage(err)); } finally { setSaving(false); }
  };

  return (
    <Modal open={open} onClose={close} title="Trocar minha senha" size="sm" footer={<><Button onClick={close}>Cancelar</Button><Button variant="primary" type="submit" form="change-password" loading={saving}>Trocar senha</Button></>}>
      <form id="change-password" onSubmit={submit} className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Senha atual"><Input type="password" autoComplete="current-password" required value={form.current} onChange={set('current')} /></Field>
        <Field label="Senha nova" hint="Pelo menos 8 caracteres."><Input type="password" autoComplete="new-password" required value={form.next} onChange={set('next')} /></Field>
        <Field label="Repita a senha nova"><Input type="password" autoComplete="new-password" required value={form.repeat} onChange={set('repeat')} /></Field>
      </form>
    </Modal>
  );
};

export default ChangePassword;
