// Quem recebeu um convite ou um link de senha nova cria a senha aqui e já entra.
import React, { useEffect, useState } from 'react';
import http, { errorMessage } from '../services/http';
import { Alert, Button, Field, Input, Loading } from '../components/ui';
import AuthFrame from './AuthFrame';

const LinkPage = ({ token, onDone }) => {
  const [who, setWho] = useState(null);
  const [error, setError] = useState(null);
  const [gone, setGone] = useState(false);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    http.post('/auth/link', { token }).then((r) => { if (alive) setWho(r.data); }).catch((e) => { if (alive) { setGone(true); setError(errorMessage(e, 'Não consegui abrir este link.')); } });
    return () => { alive = false; };
  }, [token]);

  const submit = async (e) => {
    e.preventDefault();
    if (password !== again) { setError('As duas senhas não são iguais.'); return; }
    setBusy(true);
    setError(null);
    try { onDone((await http.post('/auth/link/senha', { token, password })).data); } catch (err) {
      setError(errorMessage(err, 'Não consegui criar a senha.'));
      setGone(err.response?.status === 410);
      setBusy(false);
    }
  };

  return (
    <AuthFrame>
      {gone ? (
        <div className="space-y-5"><h2 className="text-2xl font-heavy">Link sem validade</h2><Alert tone="error">{error}</Alert><Button className="w-full" size="lg" onClick={() => window.location.replace('/')}>Ir para a entrada</Button></div>
      ) : !who ? <Loading label="Abrindo o seu acesso…" /> : (
        <form onSubmit={submit} className="space-y-5">
          <div><h2 className="text-2xl font-heavy">{who.tipo === 'CONVITE' ? `Oi, ${who.nome.split(' ')[0]}` : 'Senha nova'}</h2><p className="mt-1 text-ink-2">{who.tipo === 'CONVITE' ? 'Crie a sua senha para entrar no Razão Clara.' : 'Crie a sua nova senha para entrar.'}</p></div>
          {error && <Alert tone="error">{error}</Alert>}
          <Field label="O seu e-mail de entrada"><Input type="email" autoComplete="username" readOnly value={who.email} /></Field>
          <Field label="Senha" hint="Pelo menos 8 caracteres."><Input type="password" autoComplete="new-password" minLength={8} required autoFocus value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <Field label="A mesma senha de novo"><Input type="password" autoComplete="new-password" minLength={8} required value={again} onChange={(e) => setAgain(e.target.value)} /></Field>
          <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy}>Criar senha e entrar</Button>
        </form>
      )}
    </AuthFrame>
  );
};

export default LinkPage;
