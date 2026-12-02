import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import { obterSegredoInterno, salvarSegredoInterno } from '@/services/db';

/**
 * Integração direta (em memória, zero arquivo em disco) com o sistema de assinatura digital
 * Itapoá Sign (SGAD) hospedado na mesma VPS (http://127.0.0.1:8001 / itapoasign.camaraitapoa.sc.gov.br).
 *
 * Autenticação em 2 camadas:
 * 1) Sem senha (preferencial na VPS): gera token JWT SimpleJWT interno assinado com SGAD_INTERNAL_SIGNING_KEY,
 *    funcionando continuamente mesmo que o usuário troque sua senha pessoal no Itapoá Sign.
 * 2) Fallback com senha + modal interativo: caso a chave interna não esteja presente ou seja recusada (401),
 *    tenta a senha salva e, se inválida, lança SgadAuthRequiredError para abrir o modal pedindo a nova senha.
 */

export class SgadAuthRequiredError extends Error {
  constructor(
    message = 'A autenticação no Itapoá Sign falhou (a senha pode ter sido alterada). Informe sua senha atual do Itapoá Sign para continuar.'
  ) {
    super(message);
    this.name = 'SgadAuthRequiredError';
  }
}

interface TokenCache {
  access: string;
  refresh?: string;
  expiresAtMs: number;
  mode: 'internal_jwt' | 'password';
}

let cachedJwt: TokenCache | null = null;

function getSgadBaseUrl(): string {
  return (process.env.SGAD_API_URL || 'http://127.0.0.1:8001').replace(/\/+$/, '');
}

function getSgadPublicUrl(): string {
  return (
    process.env.SGAD_PUBLIC_URL || 'https://itapoasign.camaraitapoa.sc.gov.br'
  ).replace(/\/+$/, '');
}

function getSgadHeaders(extra?: Record<string, string>): Record<string, string> {
  const hostHeader =
    process.env.SGAD_HOST_HEADER || 'itapoasign.camaraitapoa.sc.gov.br';
  const base = getSgadBaseUrl();
  const headers: Record<string, string> = { ...(extra || {}) };
  if (base.includes('127.0.0.1') || base.includes('localhost')) {
    headers['Host'] = hostHeader;
  }
  return headers;
}

async function gerarTokenInternoSemSenha(): Promise<string | null> {
  const signingKey = process.env.SGAD_INTERNAL_SIGNING_KEY;
  if (!signingKey) return null;

  const djangoUserId = String(process.env.SGAD_DJANGO_USER_ID || '2');
  const secretBytes = new TextEncoder().encode(signingKey);

  return new SignJWT({
    token_type: 'access',
    jti: randomUUID().replace(/-/g, ''),
    user_id: djangoUserId,
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuedAt()
    .setExpirationTime('2h')
    .sign(secretBytes);
}

async function autenticarComSenhaSGAD(passwordToUse: string): Promise<TokenCache> {
  const baseUrl = getSgadBaseUrl();
  const username =
    process.env.SGAD_USERNAME || 'flavio@camaraitapoa.sc.gov.br';

  const res = await fetch(`${baseUrl}/api/token/`, {
    method: 'POST',
    headers: getSgadHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ username, password: passwordToUse }),
  });

  if (res.status === 401 || res.status === 400) {
    throw new SgadAuthRequiredError();
  }

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(
      `Falha ao comunicar com Itapoá Sign (HTTP ${res.status}): ${txt.slice(0, 200)}`
    );
  }

  const data = (await res.json()) as { access: string; refresh?: string };
  return {
    access: data.access,
    refresh: data.refresh,
    expiresAtMs: Date.now() + 50 * 60 * 1000,
    mode: 'password',
  };
}

export async function validarESalvarNovaSenhaSGAD(novaSenha: string): Promise<void> {
  const limpa = novaSenha.trim();
  if (!limpa) {
    throw new SgadAuthRequiredError('Digite a senha atual do Itapoá Sign.');
  }
  const tokenData = await autenticarComSenhaSGAD(limpa);
  salvarSegredoInterno('SGAD_SAVED_PASSWORD', limpa);
  cachedJwt = tokenData;
}

async function obterAccessTokenSGAD(
  forcePasswordFallback = false
): Promise<string> {
  const now = Date.now();
  if (
    !forcePasswordFallback &&
    cachedJwt &&
    cachedJwt.expiresAtMs > now + 60_000
  ) {
    return cachedJwt.access;
  }

  // Camada 1: Token interno assinado sem depender da senha pessoal do usuário
  if (!forcePasswordFallback) {
    const internalToken = await gerarTokenInternoSemSenha();
    if (internalToken) {
      cachedJwt = {
        access: internalToken,
        expiresAtMs: now + 90 * 60 * 1000,
        mode: 'internal_jwt',
      };
      return internalToken;
    }
  }

  // Camada 2: Senha salva no banco (se informada anteriormente no modal) ou senha inicial do .env
  const savedPass = obterSegredoInterno('SGAD_SAVED_PASSWORD');
  const envPass = process.env.SGAD_PASSWORD || '';
  const candidates = [savedPass, envPass].filter(
    (v): v is string => Boolean(v && v.length > 0)
  );

  for (const pass of candidates) {
    try {
      const tk = await autenticarComSenhaSGAD(pass);
      cachedJwt = tk;
      return tk.access;
    } catch (err) {
      if (!(err instanceof SgadAuthRequiredError)) {
        throw err;
      }
    }
  }

  throw new SgadAuthRequiredError();
}

async function sgadFetch(
  pathUrl: string,
  init: RequestInit = {}
): Promise<Response> {
  const baseUrl = getSgadBaseUrl();
  const fullUrl = pathUrl.startsWith('http') ? pathUrl : `${baseUrl}${pathUrl}`;

  let token = await obterAccessTokenSGAD(false);
  let res = await fetch(fullUrl, {
    ...init,
    headers: getSgadHeaders({
      ...(init.headers as Record<string, string>),
      Authorization: `Bearer ${token}`,
    }),
  });

  if (res.status === 401) {
    // Se o token em cache ou a chave interna foi recusado (401), tenta fallback de senha ou solicita no modal
    cachedJwt = null;
    token = await obterAccessTokenSGAD(true);
    res = await fetch(fullUrl, {
      ...init,
      headers: getSgadHeaders({
        ...(init.headers as Record<string, string>),
        Authorization: `Bearer ${token}`,
      }),
    });

    if (res.status === 401) {
      cachedJwt = null;
      throw new SgadAuthRequiredError();
    }
  }

  return res;
}

async function resolverDestinatarioFlavioEArea(): Promise<{
  assinanteId: number;
  areaId: number;
  empresaId: number | null;
}> {
  const envSigner = Number(process.env.SGAD_SIGNER_ID || 0);
  const envArea = Number(process.env.SGAD_AREA_ID || 0);
  const envEmpresa = Number(process.env.SGAD_EMPRESA_ID || 1);

  if (envSigner > 0 && envArea > 0) {
    return {
      assinanteId: envSigner,
      areaId: envArea,
      empresaId: envEmpresa > 0 ? envEmpresa : null,
    };
  }

  const [usersRes, areasRes] = await Promise.all([
    sgadFetch('/api/usuarios/?search=Flavio'),
    sgadFetch('/api/areas/'),
  ]);

  if (!usersRes.ok) {
    throw new Error('Não foi possível consultar o assinante Flavio no Itapoá Sign.');
  }

  const usersJson = await usersRes.json();
  const usersList: Array<{
    id: number;
    nome_completo: string;
    email: string;
    empresa?: { id: number } | null;
  }> = Array.isArray(usersJson) ? usersJson : usersJson.results || [];

  const flavio =
    usersList.find((u) =>
      u.nome_completo.toUpperCase().includes('FLAVIO DE SOUZA FERREIRA')
    ) ||
    usersList.find((u) =>
      u.email.toLowerCase().startsWith('flavio@camaraitapoa')
    ) ||
    usersList[0];

  if (!flavio) {
    throw new Error(
      'Assinante "Flavio de Souza Ferreira" não encontrado no Itapoá Sign.'
    );
  }

  const areasJson = areasRes.ok ? await areasRes.json() : [];
  const areasList: Array<{ id: number; nome: string }> = Array.isArray(areasJson)
    ? areasJson
    : areasJson.results || [];

  const areaControle =
    areasList.find((a) => a.nome.toLowerCase().includes('controle interno')) ||
    areasList[0];

  if (!areaControle) {
    throw new Error('Nenhuma área de envio encontrada no Itapoá Sign.');
  }

  return {
    assinanteId: flavio.id,
    areaId: areaControle.id,
    empresaId: flavio.empresa?.id || 1,
  };
}

export async function criarPedidoAssinaturaFlavioSGAD(params: {
  descricao: string;
  nomeArquivoPdf: string;
  pdfBuffer: Buffer;
}): Promise<{
  sgadDocId: number;
  sgadWebUrl: string;
}> {
  const { assinanteId, areaId, empresaId } =
    await resolverDestinatarioFlavioEArea();

  const montarFormData = () => {
    const formData = new FormData();
    formData.append('descricao', params.descricao);
    formData.append('data_recebido', new Date().toISOString());
    formData.append('area_envio', String(areaId));
    formData.append(
      'pedidos_assinatura',
      JSON.stringify([{ assinante_id: assinanteId }])
    );
    if (empresaId) {
      formData.append('empresa', String(empresaId));
    }
    const pdfBlob = new Blob([new Uint8Array(params.pdfBuffer)], {
      type: 'application/pdf',
    });
    formData.append('caminho_pdf_original', pdfBlob, params.nomeArquivoPdf);
    return formData;
  };

  let token = await obterAccessTokenSGAD(false);
  let res = await fetch(`${getSgadBaseUrl()}/api/documentos/`, {
    method: 'POST',
    headers: getSgadHeaders({ Authorization: `Bearer ${token}` }),
    body: montarFormData(),
  });

  if (res.status === 401) {
    cachedJwt = null;
    token = await obterAccessTokenSGAD(true);
    res = await fetch(`${getSgadBaseUrl()}/api/documentos/`, {
      method: 'POST',
      headers: getSgadHeaders({ Authorization: `Bearer ${token}` }),
      body: montarFormData(),
    });
    if (res.status === 401) {
      cachedJwt = null;
      throw new SgadAuthRequiredError();
    }
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      `Erro ao criar pedido de assinatura no Itapoá Sign (HTTP ${res.status}): ${errText.slice(0, 300)}`
    );
  }

  const criado = (await res.json()) as { id: number };
  const publicBase = getSgadPublicUrl();

  return {
    sgadDocId: criado.id,
    sgadWebUrl: `${publicBase}/documentos/${criado.id}`,
  };
}

export interface StatusDocumentoSGAD {
  sgadDocId: number;
  status: 'AGUARDANDO' | 'ASSINADO' | 'RECUSADO';
  caminhoPdfAtual: string | null;
  sgadWebUrl: string;
}

export async function consultarDocumentoSGAD(
  sgadDocId: number
): Promise<StatusDocumentoSGAD> {
  const res = await sgadFetch(`/api/documentos/${sgadDocId}/`);
  if (!res.ok) {
    throw new Error(
      `Não foi possível consultar o documento #${sgadDocId} no Itapoá Sign (HTTP ${res.status}).`
    );
  }

  const doc = (await res.json()) as {
    id: number;
    status: string;
    caminho_pdf_atual: string | null;
    pedidos_assinatura?: Array<{ status: string }>;
  };

  const pedidos = doc.pedidos_assinatura || [];
  const algumRecusado =
    doc.status === 'RECUSADO' || pedidos.some((p) => p.status === 'RECUSADO');
  const todosAssinados =
    doc.status === 'CONCLUIDO' ||
    doc.status === 'ARQUIVADO' ||
    (pedidos.length > 0 && pedidos.every((p) => p.status === 'ASSINADO'));

  const publicBase = getSgadPublicUrl();

  return {
    sgadDocId: doc.id,
    status: algumRecusado
      ? 'RECUSADO'
      : todosAssinados
        ? 'ASSINADO'
        : 'AGUARDANDO',
    caminhoPdfAtual: doc.caminho_pdf_atual || null,
    sgadWebUrl: `${publicBase}/documentos/${doc.id}`,
  };
}

export async function baixarPdfAssinadoDoSGAD(
  caminhoPdfAtual: string
): Promise<Buffer> {
  let mediaUrl = caminhoPdfAtual;
  const publicBase = getSgadPublicUrl();

  if (mediaUrl.startsWith('/')) {
    mediaUrl = `${publicBase}${mediaUrl}`;
  } else if (
    mediaUrl.includes('127.0.0.1:8001/media/') ||
    mediaUrl.includes('localhost:8001/media/')
  ) {
    const idx = mediaUrl.indexOf('/media/');
    mediaUrl = `${publicBase}${mediaUrl.slice(idx)}`;
  } else if (mediaUrl.startsWith('http://itapoasign.camaraitapoa.sc.gov.br')) {
    mediaUrl = mediaUrl.replace('http://', 'https://');
  }

  const res = await fetch(mediaUrl);
  if (!res.ok) {
    throw new Error(
      `Falha ao baixar PDF assinado do Itapoá Sign (HTTP ${res.status}).`
    );
  }

  const ab = await res.arrayBuffer();
  return Buffer.from(ab);
}

export function obterUrlPublicaDocumentoSGAD(sgadDocId: number): string {
  return `${getSgadPublicUrl()}/documentos/${sgadDocId}`;
}
