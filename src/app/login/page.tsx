'use client';

import React, { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

function LoginFormInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const voltar = searchParams.get('voltar') || '/';

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErro(null);
    setCarregando(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErro(data.error || 'Usuário ou senha inválidos.');
        setCarregando(false);
        return;
      }
      router.replace(voltar);
      router.refresh();
    } catch {
      setErro('Não foi possível conectar ao servidor. Tente novamente.');
      setCarregando(false);
    }
  }

  return (
    <div
      style={{
        minHeight: '100dvh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px 16px',
        background:
          'radial-gradient(circle at 15% 15%, rgba(16, 185, 129, 0.18) 0%, transparent 42%), radial-gradient(circle at 85% 82%, rgba(14, 165, 233, 0.18) 0%, transparent 45%), #040b18',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '430px',
          background: '#ffffff',
          borderRadius: '22px',
          padding: '34px 30px',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.45)',
          border: '1px solid rgba(56, 189, 248, 0.25)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
            marginBottom: '22px',
            paddingBottom: '18px',
            borderBottom: '1px solid #e2e8f0',
          }}
        >
          <img
            src="/brasao-camara.png"
            alt="Brasão Oficial da Câmara Municipal de Itapoá"
            width={52}
            height={52}
            style={{ objectFit: 'contain', flexShrink: 0 }}
          />
          <div>
            <span
              style={{
                display: 'inline-block',
                fontSize: '0.7rem',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                color: '#047857',
                background: '#ecfdf5',
                border: '1px solid #a7f3d0',
                padding: '2px 9px',
                borderRadius: '999px',
                marginBottom: '4px',
              }}
            >
              UCI • Controle Interno
            </span>
            <h1 style={{ fontSize: '1.22rem', fontWeight: 800, color: '#0f172a', lineHeight: 1.25 }}>
              Câmara Municipal de Itapoá
            </h1>
          </div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div className="field">
            <label htmlFor="login-username">Usuário</label>
            <input
              id="login-username"
              name="username"
              type="text"
              className="input"
              placeholder="Ex: flavio"
              autoComplete="username"
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              enterKeyHint="next"
              required
              autoFocus
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
            <div className="field-error">Informe seu nome de usuário.</div>
          </div>

          <div className="field">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label htmlFor="login-password">Senha</label>
              <button
                type="button"
                onClick={() => setMostrarSenha((v) => !v)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#0284c7',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {mostrarSenha ? 'Ocultar senha' : 'Mostrar senha'}
              </button>
            </div>
            <input
              id="login-password"
              name="password"
              type={mostrarSenha ? 'text' : 'password'}
              className="input"
              placeholder="Digite sua senha"
              autoComplete="current-password"
              enterKeyHint="done"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <div className="field-error">Informe sua senha de acesso.</div>
          </div>

          {erro && (
            <div
              role="alert"
              style={{
                padding: '11px 13px',
                borderRadius: '10px',
                background: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#b91c1c',
                fontSize: '0.85rem',
                fontWeight: 600,
              }}
            >
              Erro: {erro}
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary"
            disabled={carregando}
            style={{ width: '100%', padding: '12px 18px', fontSize: '0.96rem', marginTop: '4px' }}
          >
            {carregando ? 'Autenticando...' : 'Entrar no Controle Interno'}
          </button>
        </form>

        <div
          style={{
            marginTop: '20px',
            paddingTop: '14px',
            borderTop: '1px solid #f1f5f9',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '0.78rem',
            color: '#64748b',
          }}
        >
          <span>Acesso restrito • UCI</span>
          <a
            href="https://sistemas.camaraitapoa.sc.gov.br"
            style={{ color: '#0284c7', textDecoration: 'none', fontWeight: 600 }}
          >
            ← Portal de Sistemas
          </a>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginFormInner />
    </Suspense>
  );
}
