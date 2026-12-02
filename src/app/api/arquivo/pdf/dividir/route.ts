import { NextRequest, NextResponse } from 'next/server';
import { auditarAcao, exigirSessaoServidor } from '@/lib/auth-server';
import { processarDivisaoPDF } from '@/services/pdf-splitter';
import type { TipoDocumentoPDF } from '@/core/types';

export async function POST(req: NextRequest) {
  try {
    const sessao = await exigirSessaoServidor();
    const formData = await req.formData();

    const file = formData.get('file');
    const tipoRaw = String(formData.get('tipo') || 'HOLERITE');
    const competencia = String(formData.get('competencia') || '').trim();

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { ok: false, error: 'Selecione um arquivo PDF válido para dividir.' },
        { status: 400 }
      );
    }

    const tipo: TipoDocumentoPDF =
      tipoRaw === 'ESPELHO_PONTO' ? 'ESPELHO_PONTO' : 'HOLERITE';

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const lote = await processarDivisaoPDF({
      pdfBuffer: buffer,
      nomeArquivoOriginal: file.name,
      tipo,
      competenciaInformada: competencia || undefined,
      usuario: sessao.username,
    });

    const encontrados = lote.itens.filter((i) => i.statusPasta === 'ENCONTRADA').length;
    const pendentes = lote.itens.filter((i) => i.statusPasta === 'NAO_ENCONTRADA').length;

    await auditarAcao({
      usuario: sessao.username,
      modulo: tipo,
      acao: 'PDF_DIVIDIDO',
      detalhes: `${file.name} (${lote.totalPaginasOriginais} págs -> ${lote.itens.length} itens | ${encontrados} com pasta, ${pendentes} sem pasta)`,
    });

    return NextResponse.json({ ok: true, lote });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao processar PDF.';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: msg === 'NAO_AUTENTICADO' ? 401 : 400 }
    );
  }
}
