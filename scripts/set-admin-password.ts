import { criarOuAtualizarUsuario, getDb } from '../src/services/db';

const username = (process.env.ADMIN_USER || 'flavio').trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD;
const nome = process.env.ADMIN_NAME || 'Flavio de Souza Ferreira';
const cargo = process.env.ADMIN_ROLE || 'Analista de Controle Interno';

if (!password || password.length < 6) {
  console.error('Uso: ADMIN_PASSWORD="nova_senha_min_6_chars" npm run admin:senha');
  process.exit(1);
}

getDb();
criarOuAtualizarUsuario({
  username,
  nome,
  cargo,
  novaSenha: password,
  ativo: 1,
});

console.log(`Senha do usuário "${username}" atualizada com sucesso.`);
