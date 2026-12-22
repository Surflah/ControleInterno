import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE, verificarTokenSessao } from '@/lib/session-token';

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  if (
    pathname.startsWith('/login') ||
    pathname.startsWith('/api/auth') ||
    pathname === '/api/relatorio-diario/extensao' ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/brasao') ||
    pathname.startsWith('/icon-') ||
    pathname === '/manifest.webmanifest' ||
    pathname === '/sw.js' ||
    pathname === '/favicon.ico'
  ) {
    return NextResponse.next();
  }

  const token = req.cookies.get(SESSION_COOKIE)?.value;
  const sessao = await verificarTokenSessao(token);

  if (!sessao) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { ok: false, error: 'Sessão expirada ou não autenticada. Faça login novamente.' },
        { status: 401 }
      );
    }
    const loginUrl = new URL('/login', req.url);
    const voltar = pathname + (search || '');
    if (voltar && voltar !== '/') {
      loginUrl.searchParams.set('voltar', voltar);
    }
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
