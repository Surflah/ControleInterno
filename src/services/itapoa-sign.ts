/**
 * Integração direta (em memória, zero arquivo em disco) com o sistema de assinatura digital
 * Itapoá Sign (SGAD) hospedado na mesma VPS (http://127.0.0.1:8001 / itapoasign.camaraitapoa.sc.gov.br).
 */

interface TokenCache {
  access: string;
  refresh: string;
  expiresAtMs: number;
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
  // Quando acessamos via loopback 127.0.0.1:8001, enviamos Host permitido no ALLOWED_HOSTS do Django
  if (base.includes('127.0.0.1') || base.includes('localhost')) {
    headers['Host'] = hostHeader;
  }
  return headers;
}

async function obterAccessTokenSGAD(forceLogin = false): Promise<string> {
  const now = Date.now();
  if (!forceLogin && cachedJwt && cachedJwt.expiresAtMs > now + 60_000) {
    return cachedJwt.access;
  }

  const baseUrl = getSgadBaseUrl();
  const username =
    process.env.SGAD_USERNAME || 'flavio@camaraitapoa.sc.gov.br';
  const password = process.env.SGAD_PASSWORD || '';

  if (!password) {
    throw new Error(
      'Credencial de integração do Itapoá Sign (SGAD_PASSWORD) não configurada no servidor.'
    );
  }

  // Tenta refresh se existir
  if (!forceLogin && cachedJwt?.refresh) {
    try {
      const refRes = await fetch(`${baseUrl}/api/token/refresh/`, {
        method: 'POST',
        headers: getSgadHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ refresh: cachedJwt.refresh }),
      });
      if (refRes.ok) {
        const refData = (await refRes.json()) as {
          access: string;
          refresh?: string;
        };
        cachedJwt = {
          access: refData.access,
          refresh: refData.refresh || cachedJwt.refresh,
          expiresAtMs: now + 50 * 60 * 1000,
        };
        return cachedJwt.access;
      }
    } catch {
      // prossegue para login completo
    }
  }

  const res = await fetch(`${baseUrl}/api/token/`, {
    method: 'POST',
    headers: getSgadHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ username, password }),
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(
      `Falha ao autenticar no Itapoá Sign (HTTP ${res.status}): ${txt.slice(0, 200)}`
    );
  }

  const data = (await res.json()) as { access: string; refresh: string };
  cachedJwt = {
    access: data.access,
    refresh: data.refresh,
    expiresAtMs: now + 50 * 60 * 1000,
  };
  return cachedJwt.access;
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
    token = await obterAccessTokenSGAD(true);
    res = await fetch(fullUrl, {
      ...init,
      headers: getSgadHeaders({
        ...(init.headers as Record<string, string>),
        Authorization: `Bearer ${token}`,
      }),
    });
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

  // Busca dinâmica de "Flavio de Souza Ferreira" e área "Controle Interno" no SGAD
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

  const res = await sgadFetch('/api/documentos/', {
    method: 'POST',
    body: formData,
  });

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
  // Converte URL de mídia retornada pelo Django para download via Nginx público ou rota local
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
