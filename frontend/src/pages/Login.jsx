import React, { useState } from 'react';
import Brand from '../components/Brand';
import http, { errorMessage } from '../services/http';
import { Alert, Button, Field, Input } from '../components/ui';

/** Desenho da marca: o dinheiro que entra e se divide, nas cores usadas em todo o sistema. */
const FLOW = [
  { color: 'var(--m-tax)', label: 'Impostos', grow: 14 },
  { color: 'var(--m-buy)', label: 'Compras', grow: 28 },
  { color: 'var(--m-cost)', label: 'Despesas', grow: 32 },
  { color: 'var(--m-profit)', label: 'O que sobra', grow: 26 },
];

const Login = ({ onLogin }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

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
    <div className="min-h-dvh flex flex-col lg:flex-row bg-surface">
      <div className="bg-sidebar text-white px-6 py-8 lg:p-14 lg:w-[54%] flex flex-col justify-between gap-10">
        <Brand className="text-[24px]" />
        <div className="max-w-[560px]">
          <h1 className="text-[28px] leading-[1.15] sm:text-[40px] font-heavy [font-stretch:96%]">Veja para onde vai cada real vendido.</h1>
          <div className="mt-8 hidden sm:block" aria-hidden="true">
            <div className="flex gap-[3px] h-14">
              {FLOW.map((f) => <span key={f.label} className="rounded-[3px]" style={{ flexGrow: f.grow, background: f.color }} />)}
            </div>
            <div className="flex gap-[3px] mt-2.5 text-sm text-sidebar-ink">
              {FLOW.map((f) => <span key={f.label} style={{ flexGrow: f.grow, flexBasis: 0 }}>{f.label}</span>)}
            </div>
          </div>
        </div>
        <p className="hidden lg:block text-sm text-sidebar-ink-2">Meses, resultado e formação de preço no mesmo lugar.</p>
      </div>

      <div className="flex-1 flex items-center justify-center px-6 py-10">
        <form onSubmit={submit} className="w-full max-w-[360px] space-y-5">
          <h2 className="text-2xl font-heavy">Entrar</h2>
          {error && <Alert tone="error">{error}</Alert>}
          <Field label="E-mail"><Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></Field>
          <Field label="Senha"><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
          <Button type="submit" variant="primary" size="lg" className="w-full" loading={loading}>Entrar</Button>
        </form>
      </div>
    </div>
  );
};

export default Login;
