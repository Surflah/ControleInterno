import { NextResponse } from 'next/server';
import { auditarAcao, exigirSessaoServidor } from '@/lib/auth-server';
import { executarSalvarAnexosGmail } from '@/services/google-drive';

export async function POST() {
  try {
    const sessao = await exigirSessaoServidor();
    const resultado = await executarSalvarAnexosGmail();

    await auditarAcao({
      usuario: sessao.username,
      modulo: 'ANEXOS_GMAIL',
      acao: 'ROTINA_EXECUTADA',
      detalhes: `HTTP ${resultado.statusHttp} • Relatório: ${resultado.ultimoRelatorio?.name || 'N/A'}`,
    });

    return NextResponse.json({ ok: true, ...resultado });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Erro ao executar rotina de anexos do Gmail.';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: msg === 'NAO_AUTENTICADO' ? 401 : 500 }
    );
  }
}
