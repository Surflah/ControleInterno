import { NextResponse } from 'next/server';
import { exigirSessaoServidor } from '@/lib/auth-server';
import {
  listarAuditLogs,
  listarLotesPDFRecentes,
  listarPareceresRH,
  obterPastaAnoParecer,
  obterUltimoSequencialAno,
} from '@/services/db';
import {
  obterResumoCompetenciasDrive,
  verificarConexaoGoogle,
} from '@/services/google-drive';
import { formatarNumeroParecer, obterDataAtualPartesSP } from '@/lib/text-utils';

export async function GET() {
  try {
    const sessao = await exigirSessaoServidor();
    const hoje = obterDataAtualPartesSP();
    const ultimoSeq = obterUltimoSequencialAno(hoje.ano);
    const proximoNumeroParecer = formatarNumeroParecer(ultimoSeq + 1, hoje.ano);
    const pastaAno = obterPastaAnoParecer(hoje.ano);

    const [googleStatus, competenciasEnvio] = await Promise.all([
      verificarConexaoGoogle(),
      obterResumoCompetenciasDrive({ forcarRefresh: false }),
    ]);

    return NextResponse.json({
      ok: true,
      sessao,
      hoje,
      anoAtual: hoje.ano,
      ultimoSequencialParecer: ultimoSeq,
      proximoNumeroParecer,
      pastaAnoConfigurada: Boolean(pastaAno?.folderId),
      pastaAno,
      googleStatus,
      competenciasEnvio,
      pareceresRecentes: listarPareceresRH(10),
      lotesRecentes: listarLotesPDFRecentes(10),
      auditoriaRecente: listarAuditLogs(15),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao carregar painel.';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: msg === 'NAO_AUTENTICADO' ? 401 : 500 }
    );
  }
}
