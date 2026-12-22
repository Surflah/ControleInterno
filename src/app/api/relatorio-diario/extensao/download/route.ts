import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { auditarAcao, exigirSessaoServidor } from '@/lib/auth-server';
import { criarZipStore } from '@/lib/zip-store';
import { obterOuCriarTokenExtensaoForms } from '@/services/relatorio-diario';

const ARQUIVOS_EXTENSAO = [
  'manifest.json',
  'service-worker.js',
  'popup.html',
  'popup.css',
  'popup.js',
  'icons/icon-16.png',
  'icons/icon-48.png',
  'icons/icon-128.png',
];

export async function GET() {
  try {
    const sessao = await exigirSessaoServidor();
    const baseDir = path.join(process.cwd(), 'chrome-extension');
    const token = obterOuCriarTokenExtensaoForms();

    const arquivosZip: Array<{ nome: string; conteudo: Buffer }> = [];
    for (const rel of ARQUIVOS_EXTENSAO) {
      const fullPath = path.join(baseDir, rel);
      arquivosZip.push({
        nome: `controle-interno-extensao/${rel}`,
        conteudo: fs.readFileSync(fullPath),
      });
    }

    const configPreConfig = {
      serverUrl: 'https://controleinterno.camaraitapoa.sc.gov.br',
      token,
    };
    arquivosZip.push({
      nome: 'controle-interno-extensao/config.json',
      conteudo: Buffer.from(JSON.stringify(configPreConfig, null, 2), 'utf8'),
    });

    const zipBuffer = criarZipStore(arquivosZip);

    await auditarAcao({
      usuario: sessao.username,
      modulo: 'RELATORIO_DIARIO',
      acao: 'EXTENSAO_CHROME_BAIXADA',
      detalhes: 'Pacote .zip pré-configurado baixado para instalação no Chrome.',
    });

    return new NextResponse(new Uint8Array(zipBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition':
          'attachment; filename="extensao-controle-interno-chrome.zip"',
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao empacotar extensão.';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: msg === 'NAO_AUTENTICADO' ? 401 : 500 }
    );
  }
}
