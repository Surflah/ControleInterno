import { cookies, headers } from 'next/headers';
import { SESSION_COOKIE, verificarTokenSessao } from '@/lib/session-token';
import type { SessaoUsuario } from '@/core/types';
import { gravarAuditLog } from '@/services/db';

export async function obterSessaoServidor(): Promise<SessaoUsuario | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  return verificarTokenSessao(token);
}

export async function exigirSessaoServidor(): Promise<SessaoUsuario> {
  const sessao = await obterSessaoServidor();
  if (!sessao) {
    throw new Error('NAO_AUTENTICADO');
  }
  return sessao;
}

export async function obterIpRequisicao(): Promise<string | null> {
  try {
    const h = await headers();
    const xff = h.get('x-forwarded-for');
    if (xff) return xff.split(',')[0].trim();
    return h.get('x-real-ip');
  } catch {
    return null;
  }
}

export async function auditarAcao(params: {
  usuario?: string;
  modulo: string;
  acao: string;
  detalhes?: string;
}) {
  const sessao = params.usuario ? null : await obterSessaoServidor();
  const ip = await obterIpRequisicao();
  gravarAuditLog({
    usuario: params.usuario || sessao?.username || 'sistema',
    modulo: params.modulo,
    acao: params.acao,
    detalhes: params.detalhes || null,
    ip,
  });
}
