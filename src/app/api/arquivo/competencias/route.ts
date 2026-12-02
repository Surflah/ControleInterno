import { NextRequest, NextResponse } from 'next/server';
import { exigirSessaoServidor } from '@/lib/auth-server';
import { obterResumoCompetenciasDrive } from '@/services/google-drive';

export async function GET() {
  try {
    await exigirSessaoServidor();
    const competencias = await obterResumoCompetenciasDrive({ forcarRefresh: false });
    return NextResponse.json({ ok: true, competencias });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Erro ao consultar competências.';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: msg === 'NAO_AUTENTICADO' ? 401 : 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    await exigirSessaoServidor();
    const body = await req.json().catch(() => ({}));
    const competencias = await obterResumoCompetenciasDrive({
      forcarRefresh: body.forcarRefresh !== false,
    });
    return NextResponse.json({ ok: true, competencias });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Erro ao sincronizar competências com o Drive.';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: msg === 'NAO_AUTENTICADO' ? 401 : 500 }
    );
  }
}
