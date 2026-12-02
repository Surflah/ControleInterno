import { NextResponse } from 'next/server';
import { obterSessaoServidor } from '@/lib/auth-server';

export async function GET() {
  const sessao = await obterSessaoServidor();
  if (!sessao) {
    return NextResponse.json({ ok: false, authenticated: false }, { status: 401 });
  }
  return NextResponse.json({ ok: true, authenticated: true, user: sessao });
}
