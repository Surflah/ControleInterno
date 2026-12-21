import http from 'node:http';
import https from 'node:https';
import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import {
  concluirAlertasDiariaAusentes,
  criarOuAtualizarAlertaUci,
  marcarAlertaNotificadoPush,
  obterSegredoInterno,
  salvarSegredoInterno,
} from '@/services/db';
import { enviarPushParaTodosDispositivos } from '@/services/web-push';

const STATUS_CI_ALVO = new Set([
  'ANALISE_CONTROLE',
  'REANALISE_CONTROLE',
  'PC_EM_ANALISE',
  'PC_REANALISE_CONTROLE',
]);

const STATUS_LABEL_PT: Record<string, string> = {
  ANALISE_CONTROLE: 'Análise do Controle Interno',
  REANALISE_CONTROLE: 'Reanálise do Controle Interno',
  PC_EM_ANALISE: 'Parecer do Controle Interno (PC)',
  PC_REANALISE_CONTROLE: 'Reanálise do Controle Interno (PC)',
};

interface ProcessoDiariaAPI {
  id: number;
  numero?: number | null;
  ano?: number | null;
  status: string;
  status_display?: string;
  solicitante_nome?: string;
  solicitante_email?: string;
  destino?: string;
  objetivo_viagem?: string;
  data_saida?: string;
  data_retorno?: string;
}

function getDiariasBaseUrl(): string {
  return (process.env.DIARIAS_API_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
}

function getDiariasPublicUrl(): string {
  return (
    process.env.DIARIAS_PUBLIC_URL || 'https://diariasapp.camaraitapoa.sc.gov.br'
  ).replace(/\/+$/, '');
}

async function gerarTokenInternoDiarias(): Promise<string> {
  const signingKey = process.env.DIARIAS_INTERNAL_SIGNING_KEY;
  if (!signingKey) {
    throw new Error(
      'Chave interna DIARIAS_INTERNAL_SIGNING_KEY não configurada na VPS.'
    );
  }
  const userId = String(process.env.DIARIAS_DJANGO_USER_ID || '3');
  const secretBytes = new TextEncoder().encode(signingKey);

  return new SignJWT({
    token_type: 'access',
    jti: randomUUID().replace(/-/g, ''),
    user_id: userId,
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(secretBytes);
}

function formatarDataCurta(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

export interface ResultadoSyncDiarias {
  ok: boolean;
  pendentes: number;
  novosAlertas: number;
  concluidosAuto: number;
  erro?: string;
  verificadoEm: string;
}

function requisitarJsonLocalComHost(
  urlStr: string,
  headers: Record<string, string>,
  timeoutMs = 15_000
): Promise<{ status: number; bodyText: string }> {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(
      {
        hostname: u.hostname,
        port: u.port || (u.protocol === 'https:' ? 443 : 80),
        path: `${u.pathname}${u.search}`,
        method: 'GET',
        headers,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.from(c)));
        res.on('end', () => {
          resolve({
            status: res.statusCode || 0,
            bodyText: Buffer.concat(chunks).toString('utf-8'),
          });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('Tempo limite ao consultar Diárias 2.0.'));
    });
    req.on('error', reject);
    req.end();
  });
}

export async function sincronizarAlertasDiarias(): Promise<ResultadoSyncDiarias> {
  const verificadoEm = new Date().toISOString();
  try {
    const token = await gerarTokenInternoDiarias();
    const baseUrl = getDiariasBaseUrl();
    const hostHeader =
      process.env.DIARIAS_HOST_HEADER || 'diariasapp.camaraitapoa.sc.gov.br';

    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      'X-Active-Role': 'controle-interno',
      'X-Forwarded-Proto': 'https',
      Accept: 'application/json',
    };
    if (baseUrl.includes('127.0.0.1') || baseUrl.includes('localhost')) {
      headers['Host'] = hostHeader;
    }

    const res = await requisitarJsonLocalComHost(
      `${baseUrl}/api/processos/?view=action_needed`,
      headers,
      15_000
    );

    if (res.status < 200 || res.status >= 300) {
      throw new Error(`Diárias 2.0 respondeu HTTP ${res.status}.`);
    }

    const raw = JSON.parse(res.bodyText);
    const lista: ProcessoDiariaAPI[] = Array.isArray(raw)
      ? raw
      : Array.isArray(raw?.results)
        ? raw.results
        : [];

    const pendentesCI = lista.filter((p) => STATUS_CI_ALVO.has(p.status));
    const chavesAtivas: string[] = [];
    let novosAlertas = 0;

    for (const p of pendentesCI) {
      const chaveDedup = `DIARIA::${p.id}::${p.status}`;
      chavesAtivas.push(chaveDedup);

      const numFmt =
        p.numero && p.ano ? `${p.numero}/${p.ano}` : `#${p.id}`;
      const labelStatus =
        STATUS_LABEL_PT[p.status] || p.status_display || p.status;
      const solicitante =
        p.solicitante_nome || p.solicitante_email || 'Solicitante';
      const destinoCurto = (p.destino || '').split(',')[0].trim();
      const periodo = p.data_saida
        ? `Saída: ${formatarDataCurta(p.data_saida)}${p.data_retorno ? ` • Retorno: ${formatarDataCurta(p.data_retorno)}` : ''}`
        : '';

      const titulo = `Diária ${numFmt} — ${labelStatus}`;
      const descricao = [
        `Solicitante: ${solicitante}`,
        destinoCurto ? `Destino: ${destinoCurto}` : '',
        periodo,
        p.objetivo_viagem ? `Objetivo: ${p.objetivo_viagem.slice(0, 180)}` : '',
      ]
        .filter(Boolean)
        .join(' | ');

      const { alerta, ehNovo } = criarOuAtualizarAlertaUci({
        chaveDedup,
        origem: 'DIARIA',
        prioridade: 'ALTA',
        titulo,
        descricao,
        acaoSugerida: p.status.startsWith('PC_')
          ? 'Emitir Parecer de Controle Interno sobre a Prestação de Contas'
          : 'Realizar Análise prévia do Controle Interno da diária',
        linkExterno: `${getDiariasPublicUrl()}/processos/${p.id}`,
        referenciaExterna: String(p.id),
      });

      if (ehNovo) {
        novosAlertas++;
        await enviarPushParaTodosDispositivos({
          title: titulo,
          body: `${solicitante}${destinoCurto ? ` (${destinoCurto})` : ''} aguardando sua atuação no Controle Interno.`,
          url: '/?modulo=alertas',
          tag: `diaria-${p.id}-${p.status}`,
        });
        marcarAlertaNotificadoPush(alerta.id);
      }
    }

    const concluidosAuto = concluirAlertasDiariaAusentes(chavesAtivas);
    const statusObj: ResultadoSyncDiarias = {
      ok: true,
      pendentes: pendentesCI.length,
      novosAlertas,
      concluidosAuto,
      verificadoEm,
    };
    salvarSegredoInterno('ULTIMO_STATUS_DIARIAS_JSON', JSON.stringify(statusObj));
    return statusObj;
  } catch (err) {
    const statusObj: ResultadoSyncDiarias = {
      ok: false,
      pendentes: 0,
      novosAlertas: 0,
      concluidosAuto: 0,
      erro: err instanceof Error ? err.message : 'Erro ao consultar Diárias 2.0.',
      verificadoEm,
    };
    salvarSegredoInterno('ULTIMO_STATUS_DIARIAS_JSON', JSON.stringify(statusObj));
    return statusObj;
  }
}

export function obterUltimoStatusDiarias(): ResultadoSyncDiarias | null {
  const raw = obterSegredoInterno('ULTIMO_STATUS_DIARIAS_JSON');
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ResultadoSyncDiarias;
  } catch {
    return null;
  }
}
