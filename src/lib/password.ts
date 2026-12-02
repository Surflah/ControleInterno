import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const KEY_LEN = 64;

export function gerarHashSenha(senha: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(senha, salt, KEY_LEN).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verificarSenha(senha: string, hashArmazenado: string): boolean {
  try {
    const partes = hashArmazenado.split('$');
    if (partes.length !== 3 || partes[0] !== 'scrypt') return false;
    const [, salt, hashHex] = partes;
    const derivado = scryptSync(senha, salt, KEY_LEN);
    const original = Buffer.from(hashHex, 'hex');
    if (derivado.length !== original.length) return false;
    return timingSafeEqual(derivado, original);
  } catch {
    return false;
  }
}
