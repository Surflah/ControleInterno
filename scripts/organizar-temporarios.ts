/**
 * Organiza arquivos legados da pasta "Temporários para arquivar" do Google Drive,
 * usando o mesmo motor do Arquivo Geral (regras oficiais + Memória IA + Gemini).
 *
 * Uso (na VPS, dentro de /var/www/controleinterno):
 *   npx tsx scripts/organizar-temporarios.ts plano     -> classifica e grava data/plano-temporarios.json (NÃO move nada)
 *   npx tsx scripts/organizar-temporarios.ts aplicar   -> move os itens de alta confiança do plano
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  baixarArquivoDriveBuffer,
  getDriveClient,
  moverArquivoEntrePastasNoDrive,
} from '@/services/google-drive';
import {
  classificarDocumentoArquivoGeral,
  resolverOuCriarCaminhoNoDrive,
} from '@/services/arquivo-geral-classifier';
import { registrarItemArquivoGeral } from '@/services/db';

const PASTA_TEMP_ID = '1P4pBygsD8i7dhg_ma8RyBIrUAIYm_rrD';
const PLANO_PATH = path.join(process.cwd(), 'data', 'plano-temporarios.json');
const CONFIANCA_MINIMA = 0.85;

interface ItemPlano {
  fileId: string;
  nome: string;
  mimeType: string;
  categoria: string;
  metodo: string;
  confianca: number;
  baseFolderId: string;
  caminhoBase: string;
  subpastas: string[];
  justificativa: string;
  revisar: boolean;
  motivoRevisar?: string;
  status?: 'MOVIDO' | 'ERRO' | 'PENDENTE';
  destinoFinal?: string;
  erro?: string;
}

function baseSemExtensao(nome: string): string {
  return nome.replace(/\.[a-z0-9]{2,5}$/i, '').trim().toLowerCase();
}

async function listarArquivos() {
  const drive = await getDriveClient();
  const out: Array<{ id: string; name: string; mimeType: string; size: number }> = [];
  let pageToken: string | undefined;
  do {
    const r = await drive.files.list({
      q: `'${PASTA_TEMP_ID}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`,
      fields: 'nextPageToken, files(id, name, mimeType, size)',
      pageSize: 200,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    for (const f of r.data.files || []) {
      if (f.id && f.name) {
        out.push({
          id: f.id,
          name: f.name,
          mimeType: f.mimeType || 'application/octet-stream',
          size: Number(f.size || 0),
        });
      }
    }
    pageToken = r.data.nextPageToken || undefined;
  } while (pageToken);
  return out;
}

async function gerarPlano() {
  const arquivos = await listarArquivos();
  console.log(`Arquivos na pasta temporária: ${arquivos.length}`);
  const plano: ItemPlano[] = [];

  for (let i = 0; i < arquivos.length; i++) {
    const a = arquivos[i];
    const irmaos = arquivos
      .filter((o) => o.id !== a.id && baseSemExtensao(o.name) === baseSemExtensao(a.name))
      .map((o) => o.name);

    try {
      const buffer = await baixarArquivoDriveBuffer(a.id);
      const d = await classificarDocumentoArquivoGeral({
        nomeArquivo: a.name,
        mimeType: a.mimeType,
        buffer,
        assuntoEmail: '',
        remetenteEmail: '',
        corpoEmailResumo: '',
        anoPadrao: 2026,
        nomesAnexosIrmaos: irmaos,
      });

      let revisar = false;
      let motivo: string | undefined;
      if (d.confianca < CONFIANCA_MINIMA) {
        revisar = true;
        motivo = `confiança baixa (${d.confianca})`;
      } else if (d.categoria === 'ADMINISTRATIVO_GERAL') {
        revisar = true;
        motivo = 'sem pasta específica (cairia em Administrativo/Outros)';
      } else if (a.mimeType.startsWith('image/')) {
        revisar = true;
        motivo = 'imagem avulsa sem contexto';
      }

      plano.push({
        fileId: a.id,
        nome: a.name,
        mimeType: a.mimeType,
        categoria: d.categoria,
        metodo: d.metodo,
        confianca: d.confianca,
        baseFolderId: d.baseFolderId,
        caminhoBase: d.caminhoBase,
        subpastas: d.subpastas,
        justificativa: d.justificativa,
        revisar,
        motivoRevisar: motivo,
        status: 'PENDENTE',
      });
      console.log(
        `[${i + 1}/${arquivos.length}] ${revisar ? 'REVISAR' : 'OK     '} ${a.name} -> ${[d.caminhoBase, ...d.subpastas].join('/')}`
      );
    } catch (err) {
      plano.push({
        fileId: a.id,
        nome: a.name,
        mimeType: a.mimeType,
        categoria: 'ERRO',
        metodo: 'N/A',
        confianca: 0,
        baseFolderId: '',
        caminhoBase: '',
        subpastas: [],
        justificativa: '',
        revisar: true,
        motivoRevisar: `erro ao classificar: ${(err as Error).message}`,
        status: 'PENDENTE',
      });
      console.log(`[${i + 1}/${arquivos.length}] ERRO ${a.name}: ${(err as Error).message}`);
    }
    fs.writeFileSync(PLANO_PATH, JSON.stringify(plano, null, 2));
  }
  const ok = plano.filter((p) => !p.revisar).length;
  console.log(`\nPLANO PRONTO: ${ok} a mover, ${plano.length - ok} para revisão. Arquivo: ${PLANO_PATH}`);
}

async function aplicarPlano() {
  const plano: ItemPlano[] = JSON.parse(fs.readFileSync(PLANO_PATH, 'utf-8'));
  let movidos = 0;
  let erros = 0;

  for (const p of plano) {
    if (p.revisar || p.status === 'MOVIDO') continue;
    try {
      const destino = await resolverOuCriarCaminhoNoDrive({
        baseFolderId: p.baseFolderId,
        caminhoBase: p.caminhoBase,
        subpastas: p.subpastas,
        motivoArquivo: p.nome,
        categoria: p.categoria,
      });
      await moverArquivoEntrePastasNoDrive({
        fileId: p.fileId,
        antigoFolderId: PASTA_TEMP_ID,
        novoFolderId: destino.folderIdFinal,
      });
      registrarItemArquivoGeral({
        gmailMessageId: `TEMPORARIOS-${p.fileId}`,
        gmailThreadId: null,
        attachmentKey: `TEMP::${p.fileId}`,
        assuntoEmail: '(Organização da pasta Temporários para arquivar)',
        remetenteEmail: '',
        dataEmail: new Date().toISOString(),
        nomeArquivo: p.nome,
        mimeType: p.mimeType,
        categoria: p.categoria,
        metodoClassificacao: p.metodo as never,
        justificativa: p.justificativa,
        caminhoPastaDrive: destino.caminhoCompletoFinal,
        folderIdDrive: destino.folderIdFinal,
        fileIdDrive: p.fileId,
        fileUrlDrive: `https://drive.google.com/file/d/${p.fileId}/view`,
        pastaNovaCriada: destino.criouAlgumaPasta,
      });
      p.status = 'MOVIDO';
      p.destinoFinal = destino.caminhoCompletoFinal;
      movidos++;
      console.log(`MOVIDO  ${p.nome} -> ${destino.caminhoCompletoFinal}`);
    } catch (err) {
      p.status = 'ERRO';
      p.erro = (err as Error).message;
      erros++;
      console.log(`ERRO    ${p.nome}: ${p.erro}`);
    }
    fs.writeFileSync(PLANO_PATH, JSON.stringify(plano, null, 2));
  }
  console.log(`\nCONCLUÍDO: ${movidos} movidos, ${erros} erros, ${plano.filter((p) => p.revisar).length} mantidos para revisão.`);
}

const modo = process.argv[2];
(modo === 'aplicar' ? aplicarPlano() : gerarPlano()).catch((e) => {
  console.error(e);
  process.exit(1);
});
