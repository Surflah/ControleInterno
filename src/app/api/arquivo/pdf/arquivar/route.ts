import { NextRequest, NextResponse } from 'next/server';
import { auditarAcao, exigirSessaoServidor } from '@/lib/auth-server';
import { arquivarLoteNoDrive } from '@/services/pdf-splitter';

export async function POST(req: NextRequest) {
  try {
    const sessao = await exigirSessaoServidor();
    const body = await req.json();

    const batchId = String(body.batchId || '');
    const competencia = body.competencia ? String(body.competencia) : undefined;
    const itemIdsSelecionados = Array.isArray(body.itemIds)
      ? body.itemIds.map(String)
      : undefined;

    const { lote, resultados } = await arquivarLoteNoDrive({
      batchId,
      competencia,
      itemIdsSelecionados,
    });

    const okCount = resultados.filter((r) => r.status === 'ARQUIVADO').length;
    const pendCount = resultados.filter((r) => r.status !== 'ARQUIVADO').length;

    await auditarAcao({
      usuario: sessao.username,
      modulo: lote.tipo,
      acao: 'LOTE_ARQUIVADO_DRIVE',
      detalhes: `Competência ${lote.competencia} • ${okCount} arquivado(s), ${pendCount} pendente(s)/erro(s)`,
    });

    return NextResponse.json({ ok: true, lote, resultados });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao arquivar no Google Drive.';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: msg === 'NAO_AUTENTICADO' ? 401 : 400 }
    );
  }
}
