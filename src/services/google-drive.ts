import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { google, drive_v3, docs_v1, gmail_v1 } from 'googleapis';
import type { OAuth2Client } from 'google-auth-library';
import { normalizarNomeChave, obterDataAtualPartesSP } from '@/lib/text-utils';
import {
  obterSetting,
  obterStatusCompetenciasDB,
  salvarStatusCompetenciasDB,
} from '@/services/db';
import type { CompetenciaEnvioStatus } from '@/core/types';

function resolveDataFile(envVar: string | undefined, fallbackRel: string): string {
  const target = envVar || fallbackRel;
  return path.isAbsolute(target) ? target : path.join(process.cwd(), target);
}

function getCredentialsPath(): string {
  return resolveDataFile(
    process.env.GOOGLE_CREDENTIALS_PATH,
    './data/google/credentials.json'
  );
}

function getTokenPath(): string {
  return resolveDataFile(process.env.GOOGLE_TOKEN_PATH, './data/google/token.json');
}

let cachedOAuthClient: OAuth2Client | null = null;

export async function getGoogleOAuthClient(): Promise<OAuth2Client> {
  if (cachedOAuthClient) {
    return cachedOAuthClient;
  }

  const credsPath = getCredentialsPath();
  const tokenPath = getTokenPath();

  if (!fs.existsSync(credsPath)) {
    throw new Error(
      `Arquivo de credenciais Google não encontrado em ${credsPath}.`
    );
  }
  if (!fs.existsSync(tokenPath)) {
    throw new Error(`Arquivo de token Google não encontrado em ${tokenPath}.`);
  }

  const rawCreds = JSON.parse(fs.readFileSync(credsPath, 'utf-8'));
  const rawToken = JSON.parse(fs.readFileSync(tokenPath, 'utf-8'));

  const cfg = rawCreds.installed || rawCreds.web || rawCreds;
  const clientId = cfg.client_id || rawToken.client_id;
  const clientSecret = cfg.client_secret || rawToken.client_secret;
  const redirectUri =
    (Array.isArray(cfg.redirect_uris) ? cfg.redirect_uris[0] : undefined) ||
    'http://localhost';

  const oauth2Client = new google.auth.OAuth2(clientId, clientSecret, redirectUri);

  // Suporta tanto o formato Python (google-auth: token / expiry ISO) quanto Node (access_token / expiry_date ms)
  const accessToken = rawToken.access_token || rawToken.token;
  const refreshToken = rawToken.refresh_token;
  const expiryDate =
    typeof rawToken.expiry_date === 'number'
      ? rawToken.expiry_date
      : rawToken.expiry
        ? Date.parse(rawToken.expiry)
        : undefined;

  oauth2Client.setCredentials({
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: rawToken.token_type || 'Bearer',
    expiry_date: expiryDate,
  });

  oauth2Client.on('tokens', (newTokens) => {
    try {
      const current = fs.existsSync(tokenPath)
        ? JSON.parse(fs.readFileSync(tokenPath, 'utf-8'))
        : {};
      const merged = {
        ...current,
        access_token: newTokens.access_token || current.access_token || current.token,
        token: newTokens.access_token || current.token || current.access_token,
        refresh_token: newTokens.refresh_token || current.refresh_token,
        expiry_date: newTokens.expiry_date || current.expiry_date,
        expiry: newTokens.expiry_date
          ? new Date(newTokens.expiry_date).toISOString()
          : current.expiry,
      };
      fs.writeFileSync(tokenPath, JSON.stringify(merged, null, 2), { mode: 0o600 });
    } catch (err) {
      console.error('Aviso: falha ao persistir token Google renovado:', err);
    }
  });

  cachedOAuthClient = oauth2Client;
  return oauth2Client;
}

export async function getDriveClient(): Promise<drive_v3.Drive> {
  const auth = await getGoogleOAuthClient();
  return google.drive({ version: 'v3', auth });
}

export async function getDocsClient(): Promise<docs_v1.Docs> {
  const auth = await getGoogleOAuthClient();
  return google.docs({ version: 'v1', auth });
}

export async function getGmailClient(): Promise<gmail_v1.Gmail> {
  const auth = await getGoogleOAuthClient();
  return google.gmail({ version: 'v1', auth });
}

const FULL_GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/spreadsheets.readonly',
  'https://www.googleapis.com/auth/gmail.modify',
];

export function resetGoogleOAuthCache(): void {
  cachedOAuthClient = null;
}

export function gerarUrlAutorizacaoGmailEDrive(): string {
  const credsPath = getCredentialsPath();
  if (!fs.existsSync(credsPath)) {
    throw new Error('Arquivo credentials.json não encontrado no servidor.');
  }
  const rawCreds = JSON.parse(fs.readFileSync(credsPath, 'utf-8'));
  const cfg = rawCreds.installed || rawCreds.web || rawCreds;
  const redirectUri =
    (Array.isArray(cfg.redirect_uris) ? cfg.redirect_uris[0] : undefined) ||
    'http://localhost';

  const client = new google.auth.OAuth2(
    cfg.client_id,
    cfg.client_secret,
    redirectUri
  );

  return client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: FULL_GOOGLE_SCOPES,
    login_hint: 'arquivo@camaraitapoa.sc.gov.br',
  });
}

export async function concluirAutorizacaoOAuthComCodigoOuUrl(
  urlOuCodigo: string
): Promise<{ email?: string; scopes: string[] }> {
  const limpo = (urlOuCodigo || '').trim();
  if (!limpo) {
    throw new Error('Cole a URL http://localhost/?code=... ou o código gerado pelo Google.');
  }

  let code = limpo;
  if (limpo.includes('code=')) {
    try {
      const parsed = new URL(
        limpo.startsWith('http') ? limpo : `http://localhost/${limpo}`
      );
      const paramCode = parsed.searchParams.get('code');
      if (paramCode) code = paramCode;
    } catch {
      const m = limpo.match(/[?&]code=([^&#]+)/);
      if (m) code = decodeURIComponent(m[1]);
    }
  }

  const credsPath = getCredentialsPath();
  const tokenPath = getTokenPath();
  const rawCreds = JSON.parse(fs.readFileSync(credsPath, 'utf-8'));
  const existingToken = fs.existsSync(tokenPath)
    ? JSON.parse(fs.readFileSync(tokenPath, 'utf-8'))
    : {};

  const cfg = rawCreds.installed || rawCreds.web || rawCreds;
  const redirectUri =
    (Array.isArray(cfg.redirect_uris) ? cfg.redirect_uris[0] : undefined) ||
    'http://localhost';

  const client = new google.auth.OAuth2(
    cfg.client_id,
    cfg.client_secret,
    redirectUri
  );

  const { tokens } = await client.getToken(code);
  const scopesList = tokens.scope
    ? tokens.scope.split(/\s+/).filter(Boolean)
    : FULL_GOOGLE_SCOPES;

  const merged = {
    ...existingToken,
    access_token: tokens.access_token,
    token: tokens.access_token,
    refresh_token: tokens.refresh_token || existingToken.refresh_token,
    token_type: tokens.token_type || 'Bearer',
    expiry_date: tokens.expiry_date,
    expiry: tokens.expiry_date
      ? new Date(tokens.expiry_date).toISOString()
      : existingToken.expiry,
    scopes: scopesList,
  };

  fs.mkdirSync(path.dirname(tokenPath), { recursive: true });
  fs.writeFileSync(tokenPath, JSON.stringify(merged, null, 2), { mode: 0o600 });
  resetGoogleOAuthCache();

  const status = await verificarConexaoGmail();
  return {
    email: status.email,
    scopes: scopesList,
  };
}

export async function verificarConexaoGmail(): Promise<{
  autorizado: boolean;
  email?: string;
  mensagensTotal?: number;
  erro?: string;
}> {
  try {
    const tokenPath = getTokenPath();
    if (fs.existsSync(tokenPath)) {
      const raw = JSON.parse(fs.readFileSync(tokenPath, 'utf-8'));
      const scopes: string[] = Array.isArray(raw.scopes) ? raw.scopes : [];
      if (
        scopes.length > 0 &&
        !scopes.some((s) => s.includes('gmail'))
      ) {
        return {
          autorizado: false,
          erro: 'Falta autorizar a permissão de leitura do Gmail para arquivo@camaraitapoa.sc.gov.br.',
        };
      }
    }

    const gmail = await getGmailClient();
    const profile = await gmail.users.getProfile({ userId: 'me' });
    return {
      autorizado: true,
      email: profile.data.emailAddress || undefined,
      mensagensTotal: profile.data.messagesTotal || 0,
    };
  } catch (err) {
    return {
      autorizado: false,
      erro:
        err instanceof Error
          ? err.message
          : 'Permissão Gmail ainda não autorizada.',
    };
  }
}

// ======================= GMAIL SOMENTE LEITURA MULTI-CONTA (FLAVIO / CONTROLE INTERNO) =======================

export type ContaGmailLeitura = 'flavio' | 'controleinterno';

const GMAIL_READONLY_SCOPES = ['https://www.googleapis.com/auth/gmail.readonly'];

const CONTAS_GMAIL_EMAIL: Record<ContaGmailLeitura, string> = {
  flavio: 'flavio@camaraitapoa.sc.gov.br',
  controleinterno: 'controleinterno@camaraitapoa.sc.gov.br',
};

const cachedReadOnlyClients = new Map<ContaGmailLeitura, OAuth2Client>();

function getReadOnlyTokenPath(conta: ContaGmailLeitura): string {
  const baseDir = path.dirname(getTokenPath());
  return path.join(baseDir, `token-${conta}.json`);
}

export function obterEmailContaLeitura(conta: ContaGmailLeitura): string {
  return CONTAS_GMAIL_EMAIL[conta];
}

export function gerarUrlAutorizacaoGmailLeitura(conta: ContaGmailLeitura): string {
  const credsPath = getCredentialsPath();
  if (!fs.existsSync(credsPath)) {
    throw new Error('Arquivo credentials.json não encontrado no servidor.');
  }
  const rawCreds = JSON.parse(fs.readFileSync(credsPath, 'utf-8'));
  const cfg = rawCreds.installed || rawCreds.web || rawCreds;
  const redirectUri =
    (Array.isArray(cfg.redirect_uris) ? cfg.redirect_uris[0] : undefined) ||
    'http://localhost';

  const client = new google.auth.OAuth2(cfg.client_id, cfg.client_secret, redirectUri);
  return client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: GMAIL_READONLY_SCOPES,
    login_hint: CONTAS_GMAIL_EMAIL[conta],
  });
}

export async function concluirAutorizacaoGmailLeitura(
  conta: ContaGmailLeitura,
  urlOuCodigo: string
): Promise<{ email?: string; scopes: string[] }> {
  const limpo = (urlOuCodigo || '').trim();
  if (!limpo) {
    throw new Error('Cole a URL http://localhost/?code=... ou o código gerado pelo Google.');
  }

  let code = limpo;
  if (limpo.includes('code=')) {
    try {
      const parsed = new URL(
        limpo.startsWith('http') ? limpo : `http://localhost/${limpo}`
      );
      const paramCode = parsed.searchParams.get('code');
      if (paramCode) code = paramCode;
    } catch {
      const m = limpo.match(/[?&]code=([^&#]+)/);
      if (m) code = decodeURIComponent(m[1]);
    }
  }

  const credsPath = getCredentialsPath();
  const tokenPath = getReadOnlyTokenPath(conta);
  const rawCreds = JSON.parse(fs.readFileSync(credsPath, 'utf-8'));
  const existingToken = fs.existsSync(tokenPath)
    ? JSON.parse(fs.readFileSync(tokenPath, 'utf-8'))
    : {};

  const cfg = rawCreds.installed || rawCreds.web || rawCreds;
  const redirectUri =
    (Array.isArray(cfg.redirect_uris) ? cfg.redirect_uris[0] : undefined) ||
    'http://localhost';

  const client = new google.auth.OAuth2(cfg.client_id, cfg.client_secret, redirectUri);
  const { tokens } = await client.getToken(code);
  const scopesList = tokens.scope
    ? tokens.scope.split(/\s+/).filter(Boolean)
    : GMAIL_READONLY_SCOPES;

  const merged = {
    ...existingToken,
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token || existingToken.refresh_token,
    token_type: tokens.token_type || 'Bearer',
    expiry_date: tokens.expiry_date,
    expiry: tokens.expiry_date ? new Date(tokens.expiry_date).toISOString() : existingToken.expiry,
    scopes: scopesList,
  };

  fs.mkdirSync(path.dirname(tokenPath), { recursive: true });
  fs.writeFileSync(tokenPath, JSON.stringify(merged, null, 2), { mode: 0o600 });
  cachedReadOnlyClients.delete(conta);

  const status = await verificarConexaoGmailLeitura(conta);
  return { email: status.email, scopes: scopesList };
}

export async function getGmailReadOnlyClient(
  conta: ContaGmailLeitura
): Promise<gmail_v1.Gmail> {
  const existing = cachedReadOnlyClients.get(conta);
  if (existing) {
    return google.gmail({ version: 'v1', auth: existing });
  }

  const credsPath = getCredentialsPath();
  const tokenPath = getReadOnlyTokenPath(conta);
  if (!fs.existsSync(credsPath)) {
    throw new Error('Arquivo credentials.json não encontrado no servidor.');
  }
  if (!fs.existsSync(tokenPath)) {
    throw new Error(`Conta ${CONTAS_GMAIL_EMAIL[conta]} ainda não autorizada para leitura.`);
  }

  const rawCreds = JSON.parse(fs.readFileSync(credsPath, 'utf-8'));
  const rawToken = JSON.parse(fs.readFileSync(tokenPath, 'utf-8'));
  const cfg = rawCreds.installed || rawCreds.web || rawCreds;
  const redirectUri =
    (Array.isArray(cfg.redirect_uris) ? cfg.redirect_uris[0] : undefined) ||
    'http://localhost';

  const oauth2Client = new google.auth.OAuth2(cfg.client_id, cfg.client_secret, redirectUri);
  oauth2Client.setCredentials({
    access_token: rawToken.access_token,
    refresh_token: rawToken.refresh_token,
    token_type: rawToken.token_type || 'Bearer',
    expiry_date: rawToken.expiry_date,
  });

  oauth2Client.on('tokens', (newTokens) => {
    try {
      const current = fs.existsSync(tokenPath)
        ? JSON.parse(fs.readFileSync(tokenPath, 'utf-8'))
        : {};
      const merged = {
        ...current,
        access_token: newTokens.access_token || current.access_token,
        refresh_token: newTokens.refresh_token || current.refresh_token,
        expiry_date: newTokens.expiry_date || current.expiry_date,
        expiry: newTokens.expiry_date
          ? new Date(newTokens.expiry_date).toISOString()
          : current.expiry,
      };
      fs.writeFileSync(tokenPath, JSON.stringify(merged, null, 2), { mode: 0o600 });
    } catch (err) {
      console.error(`Aviso: falha ao renovar token readonly (${conta}):`, err);
    }
  });

  cachedReadOnlyClients.set(conta, oauth2Client);
  return google.gmail({ version: 'v1', auth: oauth2Client });
}

export async function verificarConexaoGmailLeitura(
  conta: ContaGmailLeitura
): Promise<{
  conta: ContaGmailLeitura;
  emailEsperado: string;
  autorizado: boolean;
  email?: string;
  mensagensTotal?: number;
  erro?: string;
}> {
  const emailEsperado = CONTAS_GMAIL_EMAIL[conta];
  try {
    const tokenPath = getReadOnlyTokenPath(conta);
    if (!fs.existsSync(tokenPath)) {
      return {
        conta,
        emailEsperado,
        autorizado: false,
        erro: 'Aguardando autorização somente leitura.',
      };
    }
    const gmail = await getGmailReadOnlyClient(conta);
    const profile = await gmail.users.getProfile({ userId: 'me' });
    return {
      conta,
      emailEsperado,
      autorizado: true,
      email: profile.data.emailAddress || emailEsperado,
      mensagensTotal: profile.data.messagesTotal || 0,
    };
  } catch (err) {
    return {
      conta,
      emailEsperado,
      autorizado: false,
      erro: err instanceof Error ? err.message : 'Falha ao consultar Gmail.',
    };
  }
}

export async function salvarArquivoGenericoNaPastaDoDrive(params: {
  folderId: string;
  nomeArquivo: string;
  mimeType: string;
  fileBuffer: Buffer;
}): Promise<{ fileId: string; fileUrl: string; jaExistia: boolean }> {
  const drive = await getDriveClient();
  const escaped = params.nomeArquivo.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

  const existing = await drive.files.list({
    q: `name = '${escaped}' and '${params.folderId}' in parents and trashed = false`,
    fields: 'files(id, webViewLink)',
    pageSize: 3,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  });

  if (
    existing.data.files &&
    existing.data.files.length > 0 &&
    existing.data.files[0].id
  ) {
    const id = existing.data.files[0].id;
    return {
      fileId: id,
      fileUrl:
        existing.data.files[0].webViewLink ||
        `https://drive.google.com/file/d/${id}/view`,
      jaExistia: true,
    };
  }

  const created = await executeWithBackoff(() =>
    drive.files.create({
      supportsAllDrives: true,
      fields: 'id, webViewLink',
      requestBody: {
        name: params.nomeArquivo,
        parents: [params.folderId],
      },
      media: {
        mimeType: params.mimeType || 'application/octet-stream',
        body: Readable.from(params.fileBuffer),
      },
    })
  );

  const id = created.data.id!;
  return {
    fileId: id,
    fileUrl:
      created.data.webViewLink || `https://drive.google.com/file/d/${id}/view`,
    jaExistia: false,
  };
}

export async function moverArquivoEntrePastasNoDrive(params: {
  fileId: string;
  antigoFolderId: string;
  novoFolderId: string;
}): Promise<void> {
  if (params.antigoFolderId === params.novoFolderId) return;
  const drive = await getDriveClient();
  await executeWithBackoff(() =>
    drive.files.update({
      fileId: params.fileId,
      addParents: params.novoFolderId,
      removeParents: params.antigoFolderId,
      supportsAllDrives: true,
      fields: 'id, parents',
    })
  );
}

function isRateLimitError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const anyErr = err as { code?: number; status?: number; message?: string };
  const status = anyErr.code || anyErr.status;
  if (status === 429) return true;
  if (status === 403) {
    const msg = (anyErr.message || '').toLowerCase();
    return msg.includes('ratelimit') || msg.includes('quota');
  }
  return false;
}

export async function executeWithBackoff<T>(
  fn: () => Promise<T>,
  maxRetries = 4,
  baseDelayMs = 1200
): Promise<T> {
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (isRateLimitError(err) && attempt < maxRetries - 1) {
        const delay = baseDelayMs * Math.pow(2, attempt) + Math.random() * 600;
        await new Promise((r) => setTimeout(r, delay));
      } else {
        throw err;
      }
    }
  }
  return fn();
}

export async function verificarConexaoGoogle(): Promise<{
  conectado: boolean;
  email?: string;
  nome?: string;
  erro?: string;
}> {
  try {
    const drive = await getDriveClient();
    const about = await drive.about.get({
      fields: 'user(displayName,emailAddress)',
    });
    return {
      conectado: true,
      email: about.data.user?.emailAddress || undefined,
      nome: about.data.user?.displayName || undefined,
    };
  } catch (err) {
    return {
      conectado: false,
      erro: err instanceof Error ? err.message : 'Falha na conexão Google',
    };
  }
}

export async function validarPastaDrive(folderId: string): Promise<{
  id: string;
  name: string;
  webViewLink: string;
}> {
  const drive = await getDriveClient();
  const res = await drive.files.get({
    fileId: folderId,
    fields: 'id, name, mimeType, webViewLink, trashed',
    supportsAllDrives: true,
  });

  if (res.data.trashed) {
    throw new Error('A pasta informada está na lixeira do Google Drive.');
  }
  if (res.data.mimeType !== 'application/vnd.google-apps.folder') {
    throw new Error('O ID informado não corresponde a uma pasta do Google Drive.');
  }

  return {
    id: res.data.id || folderId,
    name: res.data.name || folderId,
    webViewLink:
      res.data.webViewLink || `https://drive.google.com/drive/folders/${folderId}`,
  };
}

export async function copiarModeloGoogleDocComFallback(params: {
  templateDocId: string;
  titulo: string;
  folderId: string;
}): Promise<{ docId: string; docUrl: string }> {
  const drive = await getDriveClient();

  try {
    const copied = await executeWithBackoff(() =>
      drive.files.copy({
        fileId: params.templateDocId,
        supportsAllDrives: true,
        fields: 'id, webViewLink',
        requestBody: {
          name: params.titulo,
          parents: [params.folderId],
        },
      })
    );
    const id = copied.data.id!;
    return {
      docId: id,
      docUrl:
        copied.data.webViewLink || `https://docs.google.com/document/d/${id}/edit`,
    };
  } catch (err) {
    if (!isRateLimitError(err)) throw err;

    // Fallback idêntico ao sistema legado: exporta DOCX e cria Google Doc convertido
    const exported = await executeWithBackoff(() =>
      drive.files.export(
        {
          fileId: params.templateDocId,
          mimeType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        },
        { responseType: 'arraybuffer' }
      )
    );

    const buffer = Buffer.from(exported.data as ArrayBuffer);
    const created = await executeWithBackoff(() =>
      drive.files.create({
        supportsAllDrives: true,
        fields: 'id, webViewLink',
        requestBody: {
          name: params.titulo,
          mimeType: 'application/vnd.google-apps.document',
          parents: [params.folderId],
        },
        media: {
          mimeType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          body: Readable.from(buffer),
        },
      })
    );
    const id = created.data.id!;
    return {
      docId: id,
      docUrl:
        created.data.webViewLink || `https://docs.google.com/document/d/${id}/edit`,
    };
  }
}

export interface PastaDriveItem {
  id: string;
  name: string;
  nomeNormalizado: string;
  origem: string;
}

export async function listarSubpastasDePasta(
  parentFolderId: string,
  origemLabel: string
): Promise<PastaDriveItem[]> {
  const drive = await getDriveClient();
  const pastas: PastaDriveItem[] = [];
  let pageToken: string | undefined = undefined;

  do {
    const res: { data: drive_v3.Schema$FileList } = await drive.files.list({
      q: `'${parentFolderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
      fields: 'nextPageToken, files(id, name)',
      pageSize: 200,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });

    for (const f of res.data.files || []) {
      if (f.id && f.name) {
        pastas.push({
          id: f.id,
          name: f.name,
          nomeNormalizado: normalizarNomeChave(f.name),
          origem: origemLabel,
        });
      }
    }
    pageToken = res.data.nextPageToken || undefined;
  } while (pageToken);

  return pastas;
}

export async function carregarIndicePastasFuncionariosDrive(params: {
  incluirVereadores: boolean;
  vinculosSalvos: Array<{
    nomeNormalizado: string;
    nomeExibicao: string;
    folderId: string;
    origem: string;
  }>;
}): Promise<Map<string, PastaDriveItem>> {
  const mapa = new Map<string, PastaDriveItem>();

  // 1) Pastas em Servidores
  const idServidores = obterSetting('DRIVE_SERVIDORES_FOLDER_ID');
  if (idServidores) {
    const subServidores = await listarSubpastasDePasta(idServidores, 'Servidores');
    for (const p of subServidores) {
      mapa.set(p.nomeNormalizado, p);
    }
  }

  // 2) Pastas em Vereadores (sempre consultado em Holerites e também disponível como fallback em Ponto)
  const idVereadores = obterSetting('DRIVE_VEREADORES_FOLDER_ID');
  if (params.incluirVereadores && idVereadores) {
    const subVereadores = await listarSubpastasDePasta(idVereadores, 'Vereadores');
    for (const p of subVereadores) {
      if (!mapa.has(p.nomeNormalizado)) {
        mapa.set(p.nomeNormalizado, p);
      }
    }
  }

  // 3) Vínculos salvos manualmente têm prioridade máxima
  for (const v of params.vinculosSalvos) {
    mapa.set(v.nomeNormalizado, {
      id: v.folderId,
      name: v.nomeExibicao,
      nomeNormalizado: v.nomeNormalizado,
      origem: v.origem || 'Vínculo Salvo',
    });
  }

  return mapa;
}

export async function encontrarOuCriarSubpasta(
  nomePasta: string,
  parentFolderId: string
): Promise<string> {
  const drive = await getDriveClient();
  const escapedName = nomePasta.replace(/'/g, "\\'");
  const list = await drive.files.list({
    q: `name = '${escapedName}' and '${parentFolderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    fields: 'files(id, name)',
    pageSize: 5,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  });

  if (list.data.files && list.data.files.length > 0 && list.data.files[0].id) {
    return list.data.files[0].id;
  }

  const created = await executeWithBackoff(() =>
    drive.files.create({
      supportsAllDrives: true,
      fields: 'id',
      requestBody: {
        name: nomePasta,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentFolderId],
      },
    })
  );

  if (!created.data.id) {
    throw new Error(`Falha ao criar a pasta "${nomePasta}" no Google Drive.`);
  }
  return created.data.id;
}

export async function criarPastaFuncionarioNoDrive(params: {
  nomePasta: string;
  destinoBase: 'SERVIDORES' | 'VEREADORES' | 'CUSTOM';
  customParentId?: string;
}): Promise<{ folderId: string; folderUrl: string; origemLabel: string }> {
  let parentId = '';
  let origemLabel = 'Servidores';

  if (params.destinoBase === 'SERVIDORES') {
    parentId = obterSetting('DRIVE_SERVIDORES_FOLDER_ID');
    origemLabel = 'Servidores';
  } else if (params.destinoBase === 'VEREADORES') {
    parentId = obterSetting('DRIVE_VEREADORES_FOLDER_ID');
    origemLabel = 'Vereadores';
  } else {
    if (!params.customParentId) {
      throw new Error('Informe o ID ou link da pasta-pai onde deseja criar a pasta.');
    }
    parentId = params.customParentId;
    origemLabel = 'Pasta Personalizada';
  }

  const folderId = await encontrarOuCriarSubpasta(params.nomePasta, parentId);
  return {
    folderId,
    folderUrl: `https://drive.google.com/drive/folders/${folderId}`,
    origemLabel,
  };
}

export async function arquivarPdfFuncionarioNoDrive(params: {
  pastaFuncionarioId: string;
  nomeFuncionarioExibicao: string;
  ano: string;
  competencia: string; // MM-YYYY
  nomeArquivo: string;
  pdfBuffer: Buffer;
}): Promise<{
  fileId: string;
  fileUrl: string;
  pastaMesId: string;
  pastaMesUrl: string;
  caminhoCompleto: string;
}> {
  const drive = await getDriveClient();

  const pastaHolerites = await encontrarOuCriarSubpasta(
    'Holerites e Espelhos Ponto',
    params.pastaFuncionarioId
  );
  const pastaAno = await encontrarOuCriarSubpasta(params.ano, pastaHolerites);
  const pastaMes = await encontrarOuCriarSubpasta(params.competencia, pastaAno);

  // Verifica se já existe arquivo com o mesmo nome na pasta do mês para evitar duplicatas acidentais
  const escapedFile = params.nomeArquivo.replace(/'/g, "\\'");
  const existing = await drive.files.list({
    q: `name = '${escapedFile}' and '${pastaMes}' in parents and trashed = false`,
    fields: 'files(id, webViewLink)',
    pageSize: 3,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  });

  let fileId: string;
  let fileUrl: string;

  if (existing.data.files && existing.data.files.length > 0 && existing.data.files[0].id) {
    const existingId = existing.data.files[0].id;
    const updated = await executeWithBackoff(() =>
      drive.files.update({
        fileId: existingId,
        supportsAllDrives: true,
        fields: 'id, webViewLink',
        media: {
          mimeType: 'application/pdf',
          body: Readable.from(params.pdfBuffer),
        },
      })
    );
    fileId = updated.data.id || existingId;
    fileUrl =
      updated.data.webViewLink || `https://drive.google.com/file/d/${fileId}/view`;
  } else {
    const uploaded = await executeWithBackoff(() =>
      drive.files.create({
        supportsAllDrives: true,
        fields: 'id, webViewLink',
        requestBody: {
          name: params.nomeArquivo,
          parents: [pastaMes],
        },
        media: {
          mimeType: 'application/pdf',
          body: Readable.from(params.pdfBuffer),
        },
      })
    );
    fileId = uploaded.data.id!;
    fileUrl =
      uploaded.data.webViewLink || `https://drive.google.com/file/d/${fileId}/view`;
  }

  return {
    fileId,
    fileUrl,
    pastaMesId: pastaMes,
    pastaMesUrl: `https://drive.google.com/drive/folders/${pastaMes}`,
    caminhoCompleto: `${params.nomeFuncionarioExibicao} / Holerites e Espelhos Ponto / ${params.ano} / ${params.competencia}`,
  };
}

export async function descobrirMaiorNumeroParecerNaPastaDrive(
  folderId: string,
  ano: number
): Promise<number> {
  try {
    const drive = await getDriveClient();
    const res = await drive.files.list({
      q: `'${folderId}' in parents and trashed = false`,
      fields: 'files(name)',
      pageSize: 200,
      orderBy: 'createdTime desc',
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });

    let maior = 0;
    const regex = new RegExp(`\\b(\\d{1,4})[-_/]${ano}\\b`);
    for (const f of res.data.files || []) {
      const m = (f.name || '').match(regex);
      if (m) {
        const seq = Number(m[1]);
        if (!Number.isNaN(seq) && seq > maior) {
          maior = seq;
        }
      }
    }
    return maior;
  } catch {
    return 0;
  }
}

export async function exportarGoogleDocComoPdfBuffer(docId: string): Promise<Buffer> {
  const drive = await getDriveClient();
  const res = await executeWithBackoff(() =>
    drive.files.export(
      {
        fileId: docId,
        mimeType: 'application/pdf',
      },
      { responseType: 'arraybuffer' }
    )
  );
  return Buffer.from(res.data as ArrayBuffer);
}

export async function salvarPdfNaPastaDoDrive(params: {
  folderId: string;
  nomeArquivo: string;
  pdfBuffer: Buffer;
}): Promise<{ fileId: string; fileUrl: string }> {
  const drive = await getDriveClient();
  const escaped = params.nomeArquivo.replace(/'/g, "\\'");

  const existing = await drive.files.list({
    q: `name = '${escaped}' and '${params.folderId}' in parents and trashed = false`,
    fields: 'files(id, webViewLink)',
    pageSize: 3,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  });

  if (existing.data.files && existing.data.files.length > 0 && existing.data.files[0].id) {
    const existingId = existing.data.files[0].id;
    const updated = await executeWithBackoff(() =>
      drive.files.update({
        fileId: existingId,
        supportsAllDrives: true,
        fields: 'id, webViewLink',
        media: {
          mimeType: 'application/pdf',
          body: Readable.from(params.pdfBuffer),
        },
      })
    );
    const id = updated.data.id || existingId;
    return {
      fileId: id,
      fileUrl: updated.data.webViewLink || `https://drive.google.com/file/d/${id}/view`,
    };
  }

  const created = await executeWithBackoff(() =>
    drive.files.create({
      supportsAllDrives: true,
      fields: 'id, webViewLink',
      requestBody: {
        name: params.nomeArquivo,
        parents: [params.folderId],
      },
      media: {
        mimeType: 'application/pdf',
        body: Readable.from(params.pdfBuffer),
      },
    })
  );

  const id = created.data.id!;
  return {
    fileId: id,
    fileUrl: created.data.webViewLink || `https://drive.google.com/file/d/${id}/view`,
  };
}

export async function baixarArquivoDriveBuffer(fileId: string): Promise<Buffer> {
  const drive = await getDriveClient();
  const res = await executeWithBackoff(() =>
    drive.files.get(
      {
        fileId,
        alt: 'media',
        supportsAllDrives: true,
      },
      { responseType: 'arraybuffer' }
    )
  );
  return Buffer.from(res.data as ArrayBuffer);
}

const NOMES_MESES_CURTOS = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

const NOMES_MESES_LONGOS = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

export function gerarUltimasCompetencias(qtdMeses = 7): Array<{
  competencia: string;
  mesAnoExibicao: string;
  nomeMesAno: string;
  isMesAtual: boolean;
}> {
  const hoje = obterDataAtualPartesSP();
  const lista: Array<{
    competencia: string;
    mesAnoExibicao: string;
    nomeMesAno: string;
    isMesAtual: boolean;
  }> = [];

  for (let offset = qtdMeses - 1; offset >= 0; offset--) {
    let m = hoje.mes - offset;
    let a = hoje.ano;
    while (m <= 0) {
      m += 12;
      a -= 1;
    }
    const mm = String(m).padStart(2, '0');
    lista.push({
      competencia: `${mm}-${a}`,
      mesAnoExibicao: `${NOMES_MESES_CURTOS[m - 1]}/${a}`,
      nomeMesAno: `${NOMES_MESES_LONGOS[m - 1]}/${a}`,
      isMesAtual: offset === 0,
    });
  }
  return lista;
}

let refreshCompetenciasEmAndamento = false;

export async function escanearCompetenciasNoDrive(
  competencias: string[]
): Promise<void> {
  if (competencias.length === 0) return;
  const drive = await getDriveClient();

  const nameFilter = competencias
    .map((c) => `name = '${c.replace(/'/g, '')}'`)
    .join(' or ');

  const pastasMes: Array<{ id: string; name: string }> = [];
  let pageTokenFolders: string | undefined = undefined;
  do {
    const fRes: { data: drive_v3.Schema$FileList } = await drive.files.list({
      q: `mimeType = 'application/vnd.google-apps.folder' and trashed = false and (${nameFilter})`,
      fields: 'nextPageToken, files(id, name)',
      pageSize: 1000,
      pageToken: pageTokenFolders,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    for (const f of fRes.data.files || []) {
      if (f.id && f.name) {
        pastasMes.push({ id: f.id, name: f.name });
      }
    }
    pageTokenFolders = fRes.data.nextPageToken || undefined;
  } while (pageTokenFolders);

  const folderToComp = new Map<string, string>();
  for (const p of pastasMes) {
    folderToComp.set(p.id, p.name);
  }

  const contagem = new Map<string, { hol: number; esp: number }>();
  for (const c of competencias) {
    contagem.set(c, { hol: 0, esp: 0 });
  }

  const allFolderIds = pastasMes.map((p) => p.id);
  for (let i = 0; i < allFolderIds.length; i += 45) {
    const chunk = allFolderIds.slice(i, i + 45);
    const parentQuery = chunk.map((id) => `'${id}' in parents`).join(' or ');
    let pt: string | undefined = undefined;
    do {
      const r: { data: drive_v3.Schema$FileList } = await drive.files.list({
        q: `(${parentQuery}) and mimeType = 'application/pdf' and trashed = false`,
        fields: 'nextPageToken, files(name, parents)',
        pageSize: 1000,
        pageToken: pt,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      });
      for (const file of r.data.files || []) {
        const pid = file.parents?.[0];
        const comp = pid ? folderToComp.get(pid) : undefined;
        if (!comp || !contagem.has(comp)) continue;
        const nomeLower = (file.name || '').toLowerCase();
        if (nomeLower.includes('espelho ponto')) {
          contagem.get(comp)!.esp += 1;
        } else {
          contagem.get(comp)!.hol += 1;
        }
      }
      pt = r.data.nextPageToken || undefined;
    } while (pt);
  }

  salvarStatusCompetenciasDB(
    competencias.map((c) => ({
      competencia: c,
      qtdHolerites: contagem.get(c)?.hol || 0,
      qtdEspelhos: contagem.get(c)?.esp || 0,
    }))
  );
}

export async function obterResumoCompetenciasDrive(params?: {
  qtdMeses?: number;
  forcarRefresh?: boolean;
}): Promise<CompetenciaEnvioStatus[]> {
  const metas = gerarUltimasCompetencias(params?.qtdMeses || 7);
  const codigos = metas.map((m) => m.competencia);

  let cache = obterStatusCompetenciasDB(codigos);
  const faltandoAlgum = codigos.some((c) => !cache.has(c));

  if (params?.forcarRefresh || faltandoAlgum) {
    try {
      await escanearCompetenciasNoDrive(codigos);
      cache = obterStatusCompetenciasDB(codigos);
    } catch (err) {
      console.error('Aviso ao escanear competências no Google Drive:', err);
    }
  } else {
    // Se o cache tiver mais de 10 minutos, atualiza em segundo plano sem travar a tela
    const maisAntigoMs = Math.min(
      ...Array.from(cache.values()).map((v) => Date.parse(v.verificadoEm) || 0)
    );
    if (
      Date.now() - maisAntigoMs > 10 * 60 * 1000 &&
      !refreshCompetenciasEmAndamento
    ) {
      refreshCompetenciasEmAndamento = true;
      escanearCompetenciasNoDrive(codigos)
        .catch(() => {})
        .finally(() => {
          refreshCompetenciasEmAndamento = false;
        });
    }
  }

  return metas.map((m) => {
    const row = cache.get(m.competencia);
    const qtdHolerites = row?.qtdHolerites || 0;
    const qtdEspelhos = row?.qtdEspelhos || 0;
    return {
      competencia: m.competencia,
      mesAnoExibicao: m.mesAnoExibicao,
      nomeMesAno: m.nomeMesAno,
      isMesAtual: m.isMesAtual,
      qtdHolerites,
      qtdEspelhos,
      holeritesEnviados: qtdHolerites > 0,
      espelhosEnviados: qtdEspelhos > 0,
      verificadoEm: row?.verificadoEm || null,
    };
  });
}

export async function executarSalvarAnexosGmail(): Promise<{
  statusHttp: number;
  respostaTexto: string;
  ultimoRelatorio?: { id: string; name: string; webViewLink: string } | null;
}> {
  const oauth = await getGoogleOAuthClient();
  const accessTokenRes = await oauth.getAccessToken();
  const token = accessTokenRes.token;
  if (!token) {
    throw new Error('Não foi possível obter access_token OAuth2 válido do Google.');
  }

  const scriptUrl = obterSetting('GMAIL_APPS_SCRIPT_URL');
  const response = await fetch(scriptUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  });

  const respostaTexto = await response.text();
  const drive = await getDriveClient();
  const relatorios = await drive.files.list({
    q: "mimeType='application/vnd.google-apps.document' and trashed=false",
    orderBy: 'createdTime desc',
    pageSize: 1,
    fields: 'files(id, name, webViewLink)',
  });

  const item = relatorios.data.files?.[0];

  return {
    statusHttp: response.status,
    respostaTexto: respostaTexto.slice(0, 1500),
    ultimoRelatorio: item?.id
      ? {
          id: item.id,
          name: item.name || 'Relatório Recente',
          webViewLink:
            item.webViewLink || `https://docs.google.com/document/d/${item.id}/edit`,
        }
      : null,
  };
}
