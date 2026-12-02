import { NextRequest, NextResponse } from 'next/server';
import { auditarAcao, exigirSessaoServidor } from '@/lib/auth-server';
import { extrairIdPastaDrive } from '@/lib/text-utils';
import { resolverPastaItemLote } from '@/services/pdf-splitter';

export async function POST(req: NextRequest) {
  try {
    const sessao = await exigirSessaoServidor();
    const body = await req.json();

    const batchId = String(body.batchId || '');
    const itemId = String(body.itemId || '');
    const modo = body.modo === 'VINCULAR' ? 'VINCULAR' : 'CRIAR';
    const destinoCriacao =
      body.destinoCriacao === 'VEREADORES'
        ? 'VEREADORES'
        : body.destinoCriacao === 'CUSTOM'
          ? 'CUSTOM'
          : 'SERVIDORES';

    const rawLink = body.pastaLinkOuId ? String(body.pastaLinkOuId).trim() : '';
    const extractedId = rawLink ? extrairIdPastaDrive(rawLink) : undefined;

    if ((modo === 'VINCULAR' || destinoCriacao === 'CUSTOM') && !extractedId) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Informe um link ou ID válido de pasta do Google Drive.',
        },
        { status: 400 }
      );
    }

    const lote = await resolverPastaItemLote({
      batchId,
      itemId,
      modo,
      destinoCriacao,
      pastaLinkOuId: extractedId || undefined,
      nomePersonalizado: body.nomePersonalizado
        ? String(body.nomePersonalizado)
        : undefined,
    });

    const item = lote.itens.find((i) => i.itemId === itemId);
    await auditarAcao({
      usuario: sessao.username,
      modulo: lote.tipo,
      acao: modo === 'CRIAR' ? 'PASTA_FUNCIONARIO_CRIADA' : 'PASTA_FUNCIONARIO_VINCULADA',
      detalhes: `${item?.nomeSemAcento || itemId} -> ${item?.folderIdEncontrado}`,
    });

    return NextResponse.json({ ok: true, lote });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao configurar pasta.';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: msg === 'NAO_AUTENTICADO' ? 401 : 400 }
    );
  }
}
