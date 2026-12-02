import { NextRequest, NextResponse } from 'next/server';
import { exigirSessaoServidor } from '@/lib/auth-server';
import { obterParecerRHPorId } from '@/services/db';
import { baixarArquivoDriveBuffer } from '@/services/google-drive';

/**
 * Faz o download do PDF assinado diretamente a partir do Google Drive,
 * sem precisar manter cópia do arquivo armazenada na VPS.
 */
export async function GET(req: NextRequest) {
  try {
    await exigirSessaoServidor();
    const id = Number(req.nextUrl.searchParams.get('id') || 0);
    if (!id) {
      return NextResponse.json(
        { ok: false, error: 'Informe o ID do parecer.' },
        { status: 400 }
      );
    }

    const parecer = obterParecerRHPorId(id);
    if (!parecer || !parecer.pdfAssinadoDriveId) {
      return NextResponse.json(
        {
          ok: false,
          error: 'O PDF assinado deste parecer ainda não está disponível no Google Drive.',
        },
        { status: 404 }
      );
    }

    const pdfBytes = await baixarArquivoDriveBuffer(parecer.pdfAssinadoDriveId);
    const filename = parecer.pdfAssinadoNome || `${parecer.docTitle} - Assinado.pdf`;

    return new NextResponse(new Uint8Array(pdfBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Falha ao baixar o PDF assinado do Google Drive.';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: msg === 'NAO_AUTENTICADO' ? 401 : 500 }
    );
  }
}
