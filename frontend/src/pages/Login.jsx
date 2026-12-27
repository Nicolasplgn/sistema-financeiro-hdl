import React, { useState } from 'react';
import http, { errorMessage } from '../services/http';
import { Alert, Button, Field, Input } from '../components/ui';
import AuthFrame from './AuthFrame';

const Login = ({ onLogin }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [forgot, setForgot] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await http.post('/auth/login', { email, password });
      onLogin(res.data);
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível entrar.'));
      setLoading(false);
    }
  };

  return (
    <AuthFrame>
      <form onSubmit={submit} className="space-y-5">
        <h2 className="text-2xl font-heavy">Entrar</h2>
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="E-mail"><Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></Field>
        <Field label="Senha"><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
        <Button type="submit" variant="primary" size="lg" className="w-full" loading={loading}>Entrar</Button>
        <button type="button" className="text-sm font-semibold underline underline-offset-4" aria-expanded={forgot} onClick={() => setForgot(!forgot)}>Esqueci a senha</button>
        {forgot && <p className="text-sm text-ink-2 !mt-2">Peça um link de senha nova a quem te deu o acesso: a sua contabilidade ou o administrador do sistema. Você abre o link e cria outra senha.</p>}
      </form>
    </AuthFrame>
  );
};

export default Login;
