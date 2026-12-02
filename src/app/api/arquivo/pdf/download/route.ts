import fs from 'node:fs';
import JSZip from 'jszip';
import { NextRequest, NextResponse } from 'next/server';
import { exigirSessaoServidor } from '@/lib/auth-server';
import { obterLotePDF } from '@/services/db';
import { getBatchItemPdfPath } from '@/services/pdf-splitter';

export async function GET(req: NextRequest) {
  try {
    await exigirSessaoServidor();
    const batchId = req.nextUrl.searchParams.get('batchId') || '';
    const itemId = req.nextUrl.searchParams.get('itemId') || '';
    const zip = req.nextUrl.searchParams.get('zip') === '1';

    const lote = obterLotePDF(batchId);
    if (!lote) {
      return NextResponse.json({ ok: false, error: 'Lote não encontrado.' }, { status: 404 });
    }

    if (zip) {
      const archive = new JSZip();
      for (const item of lote.itens) {
        if (item.isResumoGeral) continue;
        const p = getBatchItemPdfPath(lote.batchId, item.itemId);
        if (fs.existsSync(p)) {
          archive.file(item.nomeArquivoSugerido, fs.readFileSync(p));
        }
      }
      const zipBuffer = await archive.generateAsync({ type: 'nodebuffer' });
      const zipName = `${lote.tipo === 'HOLERITE' ? 'Holerites' : 'Espelhos_Ponto'}_${lote.competencia}.zip`;
      return new NextResponse(new Uint8Array(zipBuffer), {
        status: 200,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${zipName}"`,
        },
      });
    }

    const item = lote.itens.find((i) => i.itemId === itemId);
    if (!item) {
      return NextResponse.json({ ok: false, error: 'Item não encontrado.' }, { status: 404 });
    }

    const pdfPath = getBatchItemPdfPath(lote.batchId, item.itemId);
    if (!fs.existsSync(pdfPath)) {
      return NextResponse.json({ ok: false, error: 'Arquivo PDF não encontrado.' }, { status: 404 });
    }

    const bytes = fs.readFileSync(pdfPath);
    const inline = req.nextUrl.searchParams.get('inline') === '1';
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(item.nomeArquivoSugerido)}"`,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro no download.';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: msg === 'NAO_AUTENTICADO' ? 401 : 500 }
    );
  }
}
