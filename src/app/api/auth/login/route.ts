import { NextRequest, NextResponse } from 'next/server';
import { autenticarUsuario, gravarAuditLog } from '@/services/db';
import { criarTokenSessao, SESSION_COOKIE } from '@/lib/session-token';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const username = String(body.username || '').trim();
    const password = String(body.password || '');

    if (!username || !password) {
      return NextResponse.json(
        { ok: false, error: 'Informe o usuário e a senha para entrar.' },
        { status: 400 }
      );
    }

    const ip =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      req.headers.get('x-real-ip') ||
      null;

    const user = autenticarUsuario(username, password);
    if (!user) {
      gravarAuditLog({
        usuario: username,
        modulo: 'AUTENTICACAO',
        acao: 'LOGIN_FALHOU',
        detalhes: 'Credenciais inválidas',
        ip,
      });
      return NextResponse.json(
        { ok: false, error: 'Usuário ou senha incorretos.' },
        { status: 401 }
      );
    }

    const token = await criarTokenSessao({
      uid: user.id,
      username: user.username,
      nome: user.nome,
      cargo: user.cargo,
    });

    gravarAuditLog({
      usuario: user.username,
      modulo: 'AUTENTICACAO',
      acao: 'LOGIN_SUCESSO',
      detalhes: `${user.nome} (${user.cargo})`,
      ip,
    });

    const isSecure =
      req.headers.get('x-forwarded-proto') === 'https' ||
      req.nextUrl.protocol === 'https:';

    const res = NextResponse.json({
      ok: true,
      user: {
        uid: user.id,
        username: user.username,
        nome: user.nome,
        cargo: user.cargo,
      },
    });

    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isSecure,
      path: '/',
      maxAge: 60 * 60 * 24,
    });

    return res;
  } catch (err) {
    console.error('Erro no login:', err);
    return NextResponse.json(
      { ok: false, error: 'Erro interno ao processar autenticação.' },
      { status: 500 }
    );
  }
}
