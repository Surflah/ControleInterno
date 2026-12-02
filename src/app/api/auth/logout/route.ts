import { NextResponse } from 'next/server';
import { SESSION_COOKIE } from '@/lib/session-token';
import { auditarAcao, obterSessaoServidor } from '@/lib/auth-server';

export async function POST() {
  const sessao = await obterSessaoServidor();
  if (sessao) {
    await auditarAcao({
      usuario: sessao.username,
      modulo: 'AUTENTICACAO',
      acao: 'LOGOUT',
      detalhes: 'Sessão encerrada pelo usuário',
    });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return res;
}
