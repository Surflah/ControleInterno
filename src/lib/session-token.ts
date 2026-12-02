import { SignJWT, jwtVerify } from 'jose';
import type { SessaoUsuario } from '@/core/types';

export const SESSION_COOKIE = 'uci_camara_itapoa_session';

function getJwtSecret(): Uint8Array {
  const secret =
    process.env.JWT_SECRET ||
    'uci-controle-interno-camara-itapoa-sc-fallback-key-2026';
  return new TextEncoder().encode(secret);
}

export async function criarTokenSessao(payload: SessaoUsuario): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('24h')
    .sign(getJwtSecret());
}

export async function verificarTokenSessao(
  token: string | undefined
): Promise<SessaoUsuario | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    if (!payload.username) return null;
    return {
      uid: Number(payload.uid || 1),
      username: String(payload.username),
      nome: String(payload.nome || 'Controle Interno'),
      cargo: String(payload.cargo || 'Analista de Controle Interno'),
    };
  } catch {
    return null;
  }
}
