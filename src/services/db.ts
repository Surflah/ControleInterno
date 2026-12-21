import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { gerarHashSenha, verificarSenha } from '@/lib/password';
import { normalizarNomeChave } from '@/lib/text-utils';
import type {
  AlertaOrigem,
  AlertaPrioridade,
  AlertaStatus,
  AlertaUciRegistro,
  ArquivoGeralItemRegistro,
  ArquivoMemoriaIARegistro,
  ArquivoPastaCriadaRegistro,
  AuditLogEntry,
  LoteDivisaoPDF,
  MetodoClassificacaoArquivo,
  ModalidadeJornada,
  NotaDiariaRelatorio,
  ParecerRHRegistro,
  PastaAnualParecer,
  PushSubscriptionRegistro,
  RelatorioDiarioRegistro,
  RelatorioDiarioStatus,
  StatusFluxoParecer,
  TipoParecerRH,
  UsuarioSistema,
  VinculoPastaFuncionario,
} from '@/core/types';

export const DEFAULT_CONFIG = {
  PARECER_TEMPLATE_DOC_ID: '116zIRAfV2SuK9QdqHcly6hv4hJC7mmKUtasXXurL23Y',
  DRIVE_SERVIDORES_FOLDER_ID: '1gJB_h2tmKodV6lKccV_UAVeZxtj09XMB',
  DRIVE_VEREADORES_FOLDER_ID: '1L9fP07LShpsDqf8IvU8PN4lnUrHjzTxI',
  GMAIL_APPS_SCRIPT_URL:
    'https://script.google.com/macros/s/AKfycby8X646hx7Y4CuErRxCmJ6cJ2Wa0VBm3SglVC6hsUwQ/dev',
} as const;

let dbInstance: DatabaseSync | null = null;

function getDatabasePath(): string {
  const rel = process.env.DATABASE_PATH || './data/controle-interno.db';
  return path.isAbsolute(rel) ? rel : path.join(process.cwd(), rel);
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  const dbPath = getDatabasePath();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      nome TEXT NOT NULL,
      cargo TEXT NOT NULL DEFAULT 'Analista de Controle Interno',
      password_hash TEXT NOT NULL,
      ativo INTEGER NOT NULL DEFAULT 1,
      criado_em TEXT NOT NULL DEFAULT (datetime('now')),
      ultimo_login_em TEXT
    );

    CREATE TABLE IF NOT EXISTS settings (
      chave TEXT PRIMARY KEY,
      valor TEXT NOT NULL,
      atualizado_em TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS year_folders (
      ano INTEGER PRIMARY KEY,
      folder_id TEXT NOT NULL,
      folder_name TEXT,
      atualizado_por TEXT NOT NULL DEFAULT 'sistema',
      atualizado_em TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS year_counters (
      ano INTEGER PRIMARY KEY,
      ultimo_sequencial INTEGER NOT NULL DEFAULT 0,
      atualizado_em TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS pareceres_rh (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ano INTEGER NOT NULL,
      sequencial INTEGER NOT NULL,
      numero TEXT NOT NULL,
      tipo TEXT NOT NULL,
      nome_servidor TEXT NOT NULL,
      cpf TEXT NOT NULL,
      cargo TEXT NOT NULL DEFAULT '',
      data_extenso TEXT NOT NULL,
      folder_id TEXT NOT NULL,
      doc_id TEXT NOT NULL,
      doc_title TEXT NOT NULL,
      doc_url TEXT NOT NULL,
      status_fluxo TEXT NOT NULL DEFAULT 'EM_CONFERENCIA',
      sgad_doc_id INTEGER,
      pdf_assinado_drive_id TEXT,
      pdf_assinado_drive_url TEXT,
      pdf_assinado_nome TEXT,
      aprovado_em TEXT,
      assinado_em TEXT,
      emitido_por TEXT NOT NULL,
      criado_em TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_pareceres_ano_seq ON pareceres_rh(ano DESC, sequencial DESC);

    CREATE TABLE IF NOT EXISTS employee_folders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nome_normalizado TEXT NOT NULL UNIQUE,
      nome_exibicao TEXT NOT NULL,
      matricula TEXT,
      folder_id TEXT NOT NULL,
      origem TEXT NOT NULL DEFAULT 'Vínculo Manual',
      atualizado_em TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS archive_batches (
      batch_id TEXT PRIMARY KEY,
      tipo TEXT NOT NULL,
      nome_arquivo_original TEXT NOT NULL,
      competencia TEXT NOT NULL,
      total_paginas_originais INTEGER NOT NULL,
      itens_json TEXT NOT NULL,
      criado_por TEXT NOT NULL,
      criado_em TEXT NOT NULL DEFAULT (datetime('now')),
      arquivado_em TEXT
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      usuario TEXT NOT NULL,
      modulo TEXT NOT NULL,
      acao TEXT NOT NULL,
      detalhes TEXT,
      ip TEXT,
      criado_em TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS competencias_status (
      competencia TEXT PRIMARY KEY,
      qtd_holerites INTEGER NOT NULL DEFAULT 0,
      qtd_espelhos INTEGER NOT NULL DEFAULT 0,
      verificado_em TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS arquivo_geral_itens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      gmail_message_id TEXT NOT NULL,
      gmail_thread_id TEXT,
      attachment_key TEXT NOT NULL UNIQUE,
      assunto_email TEXT NOT NULL DEFAULT '',
      remetente_email TEXT NOT NULL DEFAULT '',
      data_email TEXT NOT NULL DEFAULT '',
      nome_arquivo TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT '',
      categoria TEXT NOT NULL,
      metodo_classificacao TEXT NOT NULL DEFAULT 'REGRA_EXATA',
      justificativa TEXT NOT NULL DEFAULT '',
      caminho_pasta_drive TEXT NOT NULL,
      folder_id_drive TEXT NOT NULL,
      file_id_drive TEXT NOT NULL,
      file_url_drive TEXT NOT NULL,
      pasta_nova_criada INTEGER NOT NULL DEFAULT 0,
      criado_em TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_arq_geral_criado ON arquivo_geral_itens(id DESC);
    CREATE INDEX IF NOT EXISTS idx_arq_geral_msg ON arquivo_geral_itens(gmail_message_id);

    CREATE TABLE IF NOT EXISTS arquivo_pastas_criadas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nome_pasta TEXT NOT NULL,
      caminho_completo TEXT NOT NULL,
      folder_id TEXT NOT NULL,
      parent_folder_id TEXT NOT NULL,
      motivo_arquivo TEXT NOT NULL DEFAULT '',
      categoria TEXT NOT NULL DEFAULT '',
      criado_em TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_arq_pastas_criado ON arquivo_pastas_criadas(id DESC);

    CREATE TABLE IF NOT EXISTS arquivo_ia_memoria (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      assinatura_padrao TEXT NOT NULL UNIQUE,
      palavras_chave TEXT NOT NULL,
      descricao_tipo TEXT NOT NULL,
      exemplo_arquivo TEXT NOT NULL,
      categoria TEXT NOT NULL,
      caminho_destino_template TEXT NOT NULL,
      base_folder_id TEXT NOT NULL,
      subpasta_template TEXT NOT NULL DEFAULT '',
      origem TEXT NOT NULL DEFAULT 'IA_APRENDIDO',
      confianca REAL NOT NULL DEFAULT 0.9,
      vezes_usado INTEGER NOT NULL DEFAULT 1,
      atualizado_em TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS alertas_uci (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chave_dedup TEXT NOT NULL UNIQUE,
      origem TEXT NOT NULL,
      prioridade TEXT NOT NULL DEFAULT 'MEDIA',
      status TEXT NOT NULL DEFAULT 'PENDENTE',
      titulo TEXT NOT NULL,
      descricao TEXT NOT NULL DEFAULT '',
      acao_sugerida TEXT NOT NULL DEFAULT '',
      prazo TEXT,
      link_externo TEXT,
      referencia_externa TEXT,
      conta_email TEXT,
      notificado_push INTEGER NOT NULL DEFAULT 0,
      criado_em TEXT NOT NULL DEFAULT (datetime('now')),
      concluido_em TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_alertas_status ON alertas_uci(status, id DESC);

    CREATE TABLE IF NOT EXISTS emails_triados (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conta_email TEXT NOT NULL,
      gmail_message_id TEXT NOT NULL,
      assunto TEXT NOT NULL DEFAULT '',
      remetente TEXT NOT NULL DEFAULT '',
      precisa_acao INTEGER NOT NULL DEFAULT 0,
      resumo_ia TEXT NOT NULL DEFAULT '',
      analisado_em TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(conta_email, gmail_message_id)
    );

    CREATE INDEX IF NOT EXISTS idx_emails_triados_conta ON emails_triados(conta_email, analisado_em DESC);

    CREATE TABLE IF NOT EXISTS relatorios_diarios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      data_iso TEXT NOT NULL UNIQUE,
      dia_semana INTEGER NOT NULL,
      modalidade TEXT NOT NULL DEFAULT 'Presencial',
      chefia_imediata TEXT NOT NULL DEFAULT 'Presidente',
      incluir_transmissao_sessao INTEGER NOT NULL DEFAULT 0,
      incluir_comissoes INTEGER NOT NULL DEFAULT 0,
      atividades_coletadas_json TEXT NOT NULL DEFAULT '[]',
      notas_manuais TEXT NOT NULL DEFAULT '',
      texto_relatorio TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'RASCUNHO',
      horario_agendado_iso TEXT,
      aprovado_em TEXT,
      enviado_em TEXT,
      erro_envio TEXT,
      criado_em TEXT NOT NULL DEFAULT (datetime('now')),
      atualizado_em TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_relatorios_data ON relatorios_diarios(data_iso DESC);

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      usuario TEXT NOT NULL,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      user_agent TEXT,
      criado_em TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS relatorio_diario_notas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      data_iso TEXT NOT NULL,
      hora_registro TEXT NOT NULL,
      texto TEXT NOT NULL,
      criado_em TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_relatorio_notas_data ON relatorio_diario_notas(data_iso, id ASC);
  `);

  seedInitialData(db);
  dbInstance = db;
  return db;
}

function seedInitialData(db: DatabaseSync) {
  // Migração automática segura de novas colunas em pareceres_rh
  const cols = (
    db.prepare(`PRAGMA table_info(pareceres_rh)`).all() as Array<{ name: string }>
  ).map((c) => c.name);

  const ensureCol = (colName: string, defSql: string) => {
    if (!cols.includes(colName)) {
      db.exec(`ALTER TABLE pareceres_rh ADD COLUMN ${colName} ${defSql}`);
    }
  };

  ensureCol('status_fluxo', "TEXT NOT NULL DEFAULT 'EM_CONFERENCIA'");
  ensureCol('sgad_doc_id', 'INTEGER');
  ensureCol('pdf_assinado_drive_id', 'TEXT');
  ensureCol('pdf_assinado_drive_url', 'TEXT');
  ensureCol('pdf_assinado_nome', 'TEXT');
  ensureCol('aprovado_em', 'TEXT');
  ensureCol('assinado_em', 'TEXT');

  // 1) Usuário inicial (Flavio - Controle Interno)
  const countUsers = db
    .prepare('SELECT COUNT(*) as total FROM users')
    .get() as { total: number };
  if (countUsers.total === 0) {
    const initialUser = (process.env.ADMIN_INITIAL_USER || 'flavio').trim().toLowerCase();
    const initialPass = process.env.ADMIN_INITIAL_PASSWORD || 'Controle@2026';
    db.prepare(
      `INSERT INTO users (username, nome, cargo, password_hash, ativo)
       VALUES (?, ?, ?, ?, 1)`
    ).run(
      initialUser,
      'Flavio de Souza Ferreira',
      'Analista de Controle Interno',
      gerarHashSenha(initialPass)
    );
  }

  // 2) Configurações padrão
  const insertSetting = db.prepare(
    `INSERT OR IGNORE INTO settings (chave, valor) VALUES (?, ?)`
  );
  for (const [chave, valor] of Object.entries(DEFAULT_CONFIG)) {
    insertSetting.run(chave, valor);
  }

  // 3) Pasta 2026 do Controle Interno RH já configurada do legado + contador 2026 em 30 (próximo = 31-2026)
  db.prepare(
    `INSERT OR IGNORE INTO year_folders (ano, folder_id, folder_name, atualizado_por)
     VALUES (2026, '18svWrN8VwC19Rrj6s1IfQv4ard9GPVG4', 'Pareceres RH 2026', 'migração-divPDF')`
  ).run();

  db.prepare(
    `INSERT OR IGNORE INTO year_counters (ano, ultimo_sequencial)
     VALUES (2026, 30)`
  ).run();
}

// ======================= USUÁRIOS & AUTENTICAÇÃO =======================

export function autenticarUsuario(
  login: string,
  senha: string
): UsuarioSistema | null {
  const db = getDb();
  const cleanLogin = login.trim();
  const usernameSemDominio = cleanLogin.includes('@')
    ? cleanLogin.split('@')[0]
    : cleanLogin;

  const row = db
    .prepare(
      `SELECT id, username, nome, cargo, password_hash, ativo, criado_em, ultimo_login_em
       FROM users
       WHERE (username = ? OR username = ?) AND ativo = 1
       LIMIT 1`
    )
    .get(cleanLogin, usernameSemDominio) as
    | {
        id: number;
        username: string;
        nome: string;
        cargo: string;
        password_hash: string;
        ativo: number;
        criado_em: string;
        ultimo_login_em: string | null;
      }
    | undefined;

  if (!row) return null;
  if (!verificarSenha(senha, row.password_hash)) return null;

  db.prepare(`UPDATE users SET ultimo_login_em = datetime('now') WHERE id = ?`).run(
    row.id
  );

  return {
    id: row.id,
    username: row.username,
    nome: row.nome,
    cargo: row.cargo,
    ativo: row.ativo,
    criadoEm: row.criado_em,
    ultimoLoginEm: new Date().toISOString(),
  };
}

export function listarUsuarios(): UsuarioSistema[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, username, nome, cargo, ativo, criado_em, ultimo_login_em
       FROM users ORDER BY id ASC`
    )
    .all() as Array<{
    id: number;
    username: string;
    nome: string;
    cargo: string;
    ativo: number;
    criado_em: string;
    ultimo_login_em: string | null;
  }>;

  return rows.map((r) => ({
    id: r.id,
    username: r.username,
    nome: r.nome,
    cargo: r.cargo,
    ativo: r.ativo,
    criadoEm: r.criado_em,
    ultimoLoginEm: r.ultimo_login_em,
  }));
}

export function criarOuAtualizarUsuario(params: {
  username: string;
  nome: string;
  cargo: string;
  novaSenha?: string;
  ativo?: number;
}): void {
  const db = getDb();
  const u = params.username.trim().toLowerCase();
  const existente = db
    .prepare('SELECT id FROM users WHERE username = ?')
    .get(u) as { id: number } | undefined;

  if (existente) {
    if (params.novaSenha) {
      db.prepare(
        `UPDATE users SET nome = ?, cargo = ?, password_hash = ?, ativo = ? WHERE id = ?`
      ).run(
        params.nome.trim(),
        params.cargo.trim(),
        gerarHashSenha(params.novaSenha),
        params.ativo ?? 1,
        existente.id
      );
    } else {
      db.prepare(`UPDATE users SET nome = ?, cargo = ?, ativo = ? WHERE id = ?`).run(
        params.nome.trim(),
        params.cargo.trim(),
        params.ativo ?? 1,
        existente.id
      );
    }
  } else {
    if (!params.novaSenha) {
      throw new Error('Informe uma senha para o novo usuário.');
    }
    db.prepare(
      `INSERT INTO users (username, nome, cargo, password_hash, ativo)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      u,
      params.nome.trim(),
      params.cargo.trim() || 'Servidor',
      gerarHashSenha(params.novaSenha),
      params.ativo ?? 1
    );
  }
}

export function alterarSenhaUsuario(userId: number, novaSenha: string): void {
  const db = getDb();
  db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(
    gerarHashSenha(novaSenha),
    userId
  );
}

// ======================= SETTINGS & PASTAS =======================

export function obterSetting(chave: keyof typeof DEFAULT_CONFIG): string {
  const db = getDb();
  const row = db
    .prepare('SELECT valor FROM settings WHERE chave = ?')
    .get(chave) as { valor: string } | undefined;
  return row?.valor || DEFAULT_CONFIG[chave];
}

export function salvarSetting(chave: string, valor: string): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO settings (chave, valor, atualizado_em)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, atualizado_em = datetime('now')`
  ).run(chave, valor.trim());
}

export function obterSegredoInterno(chave: string): string | null {
  const db = getDb();
  const row = db
    .prepare('SELECT valor FROM settings WHERE chave = ?')
    .get(chave) as { valor: string } | undefined;
  return row?.valor || null;
}

export function salvarSegredoInterno(chave: string, valor: string): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO settings (chave, valor, atualizado_em)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, atualizado_em = datetime('now')`
  ).run(chave, valor);
}

export function obterTodasSettings(): Record<string, string> {
  const db = getDb();
  const rows = db
    .prepare('SELECT chave, valor FROM settings')
    .all() as Array<{ chave: string; valor: string }>;
  const map: Record<string, string> = { ...DEFAULT_CONFIG };
  for (const r of rows) {
    if (
      r.chave === 'SGAD_SAVED_PASSWORD' ||
      r.chave === 'GEMINI_API_KEY_SECRET' ||
      r.chave === 'VAPID_PRIVATE_KEY_SECRET' ||
      r.chave === 'GOOGLE_FORMS_COOKIE_SECRET'
    )
      continue;
    map[r.chave] = r.valor;
  }
  return map;
}

export function obterPastaAnoParecer(ano: number): PastaAnualParecer | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT ano, folder_id, folder_name, atualizado_por, atualizado_em
       FROM year_folders WHERE ano = ?`
    )
    .get(ano) as
    | {
        ano: number;
        folder_id: string;
        folder_name: string | null;
        atualizado_por: string;
        atualizado_em: string;
      }
    | undefined;

  if (!row) return null;
  return {
    ano: row.ano,
    folderId: row.folder_id,
    folderName: row.folder_name,
    atualizadoPor: row.atualizado_por,
    atualizadoEm: row.atualizado_em,
  };
}

export function listarPastasAnuaisParecer(): PastaAnualParecer[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT ano, folder_id, folder_name, atualizado_por, atualizado_em
       FROM year_folders ORDER BY ano DESC`
    )
    .all() as Array<{
    ano: number;
    folder_id: string;
    folder_name: string | null;
    atualizado_por: string;
    atualizado_em: string;
  }>;

  return rows.map((r) => ({
    ano: r.ano,
    folderId: r.folder_id,
    folderName: r.folder_name,
    atualizadoPor: r.atualizado_por,
    atualizadoEm: r.atualizado_em,
  }));
}

export function salvarPastaAnoParecer(
  ano: number,
  folderId: string,
  folderName: string | null,
  usuario: string
): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO year_folders (ano, folder_id, folder_name, atualizado_por, atualizado_em)
     VALUES (?, ?, ?, ?, datetime('now'))
     ON CONFLICT(ano) DO UPDATE SET
       folder_id = excluded.folder_id,
       folder_name = excluded.folder_name,
       atualizado_por = excluded.atualizado_por,
       atualizado_em = datetime('now')`
  ).run(ano, folderId, folderName, usuario);
}

// ======================= NUMERAÇÃO E PARECERES RH =======================

export function obterUltimoSequencialAno(ano: number): number {
  const db = getDb();
  const counterRow = db
    .prepare('SELECT ultimo_sequencial FROM year_counters WHERE ano = ?')
    .get(ano) as { ultimo_sequencial: number } | undefined;

  const maxParecerRow = db
    .prepare('SELECT MAX(sequencial) as max_seq FROM pareceres_rh WHERE ano = ?')
    .get(ano) as { max_seq: number | null } | undefined;

  return Math.max(counterRow?.ultimo_sequencial || 0, maxParecerRow?.max_seq || 0);
}

export function atualizarSequencialAno(ano: number, sequencial: number): void {
  const db = getDb();
  const atual = obterUltimoSequencialAno(ano);
  const novo = Math.max(atual, sequencial);
  db.prepare(
    `INSERT INTO year_counters (ano, ultimo_sequencial, atualizado_em)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(ano) DO UPDATE SET
       ultimo_sequencial = ?,
       atualizado_em = datetime('now')`
  ).run(ano, novo, novo);
}

export function definirSequencialAnoForcado(ano: number, ultimoSequencial: number): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO year_counters (ano, ultimo_sequencial, atualizado_em)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(ano) DO UPDATE SET
       ultimo_sequencial = excluded.ultimo_sequencial,
       atualizado_em = datetime('now')`
  ).run(ano, Math.max(0, ultimoSequencial));
}

export function registrarParecerRH(dados: {
  ano: number;
  sequencial: number;
  numero: string;
  tipo: TipoParecerRH;
  nomeServidor: string;
  cpf: string;
  cargo: string;
  dataExtenso: string;
  folderId: string;
  docId: string;
  docTitle: string;
  docUrl: string;
  emitidoPor: string;
}): ParecerRHRegistro {
  const db = getDb();
  const result = db
    .prepare(
      `INSERT INTO pareceres_rh
        (ano, sequencial, numero, tipo, nome_servidor, cpf, cargo, data_extenso, folder_id, doc_id, doc_title, doc_url, emitido_por)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      dados.ano,
      dados.sequencial,
      dados.numero,
      dados.tipo,
      dados.nomeServidor,
      dados.cpf,
      dados.cargo,
      dados.dataExtenso,
      dados.folderId,
      dados.docId,
      dados.docTitle,
      dados.docUrl,
      dados.emitidoPor
    );

  atualizarSequencialAno(dados.ano, dados.sequencial);

  return {
    id: Number(result.lastInsertRowid),
    ...dados,
    statusFluxo: 'EM_CONFERENCIA',
    sgadDocId: null,
    pdfAssinadoDriveId: null,
    pdfAssinadoDriveUrl: null,
    pdfAssinadoNome: null,
    aprovadoEm: null,
    assinadoEm: null,
    criadoEm: new Date().toISOString(),
  };
}

interface ParecerRowDB {
  id: number;
  ano: number;
  sequencial: number;
  numero: string;
  tipo: TipoParecerRH;
  nome_servidor: string;
  cpf: string;
  cargo: string;
  data_extenso: string;
  folder_id: string;
  doc_id: string;
  doc_title: string;
  doc_url: string;
  status_fluxo: StatusFluxoParecer | null;
  sgad_doc_id: number | null;
  pdf_assinado_drive_id: string | null;
  pdf_assinado_drive_url: string | null;
  pdf_assinado_nome: string | null;
  aprovado_em: string | null;
  assinado_em: string | null;
  emitido_por: string;
  criado_em: string;
}

function mapParecerRow(r: ParecerRowDB): ParecerRHRegistro {
  return {
    id: r.id,
    ano: r.ano,
    sequencial: r.sequencial,
    numero: r.numero,
    tipo: r.tipo,
    nomeServidor: r.nome_servidor,
    cpf: r.cpf,
    cargo: r.cargo,
    dataExtenso: r.data_extenso,
    folderId: r.folder_id,
    docId: r.doc_id,
    docTitle: r.doc_title,
    docUrl: r.doc_url,
    statusFluxo: r.status_fluxo || 'EM_CONFERENCIA',
    sgadDocId: r.sgad_doc_id ?? null,
    pdfAssinadoDriveId: r.pdf_assinado_drive_id ?? null,
    pdfAssinadoDriveUrl: r.pdf_assinado_drive_url ?? null,
    pdfAssinadoNome: r.pdf_assinado_nome ?? null,
    aprovadoEm: r.aprovado_em ?? null,
    assinadoEm: r.assinado_em ?? null,
    emitidoPor: r.emitido_por,
    criadoEm: r.criado_em,
  };
}

const SELECT_PARECER_COLS = `
  SELECT id, ano, sequencial, numero, tipo, nome_servidor, cpf, cargo, data_extenso,
         folder_id, doc_id, doc_title, doc_url, status_fluxo, sgad_doc_id,
         pdf_assinado_drive_id, pdf_assinado_drive_url, pdf_assinado_nome,
         aprovado_em, assinado_em, emitido_por, criado_em
  FROM pareceres_rh
`;

export function listarPareceresRH(limite = 100): ParecerRHRegistro[] {
  const db = getDb();
  const rows = db
    .prepare(`${SELECT_PARECER_COLS} ORDER BY id DESC LIMIT ?`)
    .all(limite) as unknown as ParecerRowDB[];
  return rows.map(mapParecerRow);
}

export interface PessoaNomeadaParaExoneracao {
  nome: string;
  cpf: string;
  cargo: string;
  numeroParecerNomeacao: string;
}

/**
 * Pessoas cuja última movimentação nos pareceres foi uma NOMEAÇÃO
 * (ou seja, ainda não exoneradas), para facilitar a emissão de exonerações.
 */
export function listarPessoasNomeadasParaExoneracao(): PessoaNomeadaParaExoneracao[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT nome_servidor, cpf, cargo, tipo, numero FROM pareceres_rh ORDER BY id ASC`
    )
    .all() as unknown as Array<{
    nome_servidor: string;
    cpf: string;
    cargo: string;
    tipo: string;
    numero: string;
  }>;

  const ultimoPorCpf = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    const chave = (r.cpf || '').replace(/\D/g, '') || r.nome_servidor.toLowerCase();
    ultimoPorCpf.set(chave, r);
  }

  return Array.from(ultimoPorCpf.values())
    .filter((r) => r.tipo === 'NOMEACAO')
    .map((r) => ({
      nome: r.nome_servidor,
      cpf: r.cpf,
      cargo: r.cargo || '',
      numeroParecerNomeacao: r.numero,
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

export function listarCargosJaUtilizadosParecer(): string[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT DISTINCT TRIM(cargo) AS cargo FROM pareceres_rh WHERE TRIM(cargo) <> '' ORDER BY cargo COLLATE NOCASE`
    )
    .all() as unknown as Array<{ cargo: string }>;
  return rows.map((r) => r.cargo);
}

export function obterParecerRHPorId(id: number): ParecerRHRegistro | null {
  const db = getDb();
  const row = db
    .prepare(`${SELECT_PARECER_COLS} WHERE id = ?`)
    .get(id) as ParecerRowDB | undefined;
  return row ? mapParecerRow(row) : null;
}

export function listarPareceresAguardandoAssinatura(): ParecerRHRegistro[] {
  const db = getDb();
  const rows = db
    .prepare(
      `${SELECT_PARECER_COLS} WHERE status_fluxo = 'AGUARDANDO_ASSINATURA' AND sgad_doc_id IS NOT NULL ORDER BY id ASC`
    )
    .all() as unknown as ParecerRowDB[];
  return rows.map(mapParecerRow);
}

export function marcarParecerAguardandoAssinatura(
  id: number,
  sgadDocId: number
): ParecerRHRegistro | null {
  const db = getDb();
  db.prepare(
    `UPDATE pareceres_rh
     SET status_fluxo = 'AGUARDANDO_ASSINATURA',
         sgad_doc_id = ?,
         aprovado_em = datetime('now')
     WHERE id = ?`
  ).run(sgadDocId, id);
  return obterParecerRHPorId(id);
}

export function marcarParecerAssinadoNoDrive(params: {
  id: number;
  pdfDriveId: string;
  pdfDriveUrl: string;
  pdfNome: string;
}): ParecerRHRegistro | null {
  const db = getDb();
  db.prepare(
    `UPDATE pareceres_rh
     SET status_fluxo = 'ASSINADO',
         pdf_assinado_drive_id = ?,
         pdf_assinado_drive_url = ?,
         pdf_assinado_nome = ?,
         assinado_em = datetime('now')
     WHERE id = ?`
  ).run(params.pdfDriveId, params.pdfDriveUrl, params.pdfNome, params.id);
  return obterParecerRHPorId(params.id);
}

export function marcarParecerAssinaturaRecusada(id: number): ParecerRHRegistro | null {
  const db = getDb();
  db.prepare(
    `UPDATE pareceres_rh SET status_fluxo = 'RECUSADO' WHERE id = ?`
  ).run(id);
  return obterParecerRHPorId(id);
}

// ======================= VÍNCULOS DE PASTAS DE FUNCIONÁRIOS =======================

export function salvarVinculoPastaFuncionario(params: {
  nomeExibicao: string;
  matricula?: string | null;
  folderId: string;
  origem?: string;
}): void {
  const db = getDb();
  const chave = normalizarNomeChave(params.nomeExibicao);
  if (!chave) return;
  db.prepare(
    `INSERT INTO employee_folders (nome_normalizado, nome_exibicao, matricula, folder_id, origem, atualizado_em)
     VALUES (?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(nome_normalizado) DO UPDATE SET
       nome_exibicao = excluded.nome_exibicao,
       matricula = COALESCE(excluded.matricula, employee_folders.matricula),
       folder_id = excluded.folder_id,
       origem = excluded.origem,
       atualizado_em = datetime('now')`
  ).run(
    chave,
    params.nomeExibicao.trim(),
    params.matricula || null,
    params.folderId.trim(),
    params.origem || 'Vínculo Salvo'
  );
}

export function listarVinculosPastasFuncionarios(): VinculoPastaFuncionario[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, nome_normalizado, nome_exibicao, matricula, folder_id, origem, atualizado_em
       FROM employee_folders ORDER BY nome_exibicao ASC`
    )
    .all() as Array<{
    id: number;
    nome_normalizado: string;
    nome_exibicao: string;
    matricula: string | null;
    folder_id: string;
    origem: string;
    atualizado_em: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    nomeNormalizado: r.nome_normalizado,
    nomeExibicao: r.nome_exibicao,
    matricula: r.matricula,
    folderId: r.folder_id,
    origem: r.origem,
    atualizadoEm: r.atualizado_em,
  }));
}

export function removerVinculoPastaFuncionario(id: number): void {
  const db = getDb();
  db.prepare('DELETE FROM employee_folders WHERE id = ?').run(id);
}

// ======================= LOTES DE DIVISÃO PDF =======================

export function salvarLotePDF(lote: LoteDivisaoPDF): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO archive_batches
      (batch_id, tipo, nome_arquivo_original, competencia, total_paginas_originais, itens_json, criado_por, arquivado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(batch_id) DO UPDATE SET
       competencia = excluded.competencia,
       itens_json = excluded.itens_json,
       arquivado_em = excluded.arquivado_em`
  ).run(
    lote.batchId,
    lote.tipo,
    lote.nomeArquivoOriginal,
    lote.competencia,
    lote.totalPaginasOriginais,
    JSON.stringify(lote.itens),
    lote.criadoPor,
    lote.arquivadoEm
  );
}

export function obterLotePDF(batchId: string): LoteDivisaoPDF | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT batch_id, tipo, nome_arquivo_original, competencia, total_paginas_originais, itens_json, criado_por, criado_em, arquivado_em
       FROM archive_batches WHERE batch_id = ?`
    )
    .get(batchId) as
    | {
        batch_id: string;
        tipo: LoteDivisaoPDF['tipo'];
        nome_arquivo_original: string;
        competencia: string;
        total_paginas_originais: number;
        itens_json: string;
        criado_por: string;
        criado_em: string;
        arquivado_em: string | null;
      }
    | undefined;

  if (!row) return null;
  return {
    batchId: row.batch_id,
    tipo: row.tipo,
    nomeArquivoOriginal: row.nome_arquivo_original,
    competencia: row.competencia,
    totalPaginasOriginais: row.total_paginas_originais,
    itens: JSON.parse(row.itens_json),
    criadoPor: row.criado_por,
    criadoEm: row.criado_em,
    arquivadoEm: row.arquivado_em,
  };
}

export function listarLotesPDFRecentes(limite = 25): LoteDivisaoPDF[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT batch_id, tipo, nome_arquivo_original, competencia, total_paginas_originais, itens_json, criado_por, criado_em, arquivado_em
       FROM archive_batches ORDER BY criado_em DESC LIMIT ?`
    )
    .all(limite) as Array<{
    batch_id: string;
    tipo: LoteDivisaoPDF['tipo'];
    nome_arquivo_original: string;
    competencia: string;
    total_paginas_originais: number;
    itens_json: string;
    criado_por: string;
    criado_em: string;
    arquivado_em: string | null;
  }>;

  return rows.map((row) => ({
    batchId: row.batch_id,
    tipo: row.tipo,
    nomeArquivoOriginal: row.nome_arquivo_original,
    competencia: row.competencia,
    totalPaginasOriginais: row.total_paginas_originais,
    itens: JSON.parse(row.itens_json),
    criadoPor: row.criado_por,
    criadoEm: row.criado_em,
    arquivadoEm: row.arquivado_em,
  }));
}

// ======================= AUDITORIA =======================

export function gravarAuditLog(params: {
  usuario: string;
  modulo: string;
  acao: string;
  detalhes?: string | null;
  ip?: string | null;
}): void {
  try {
    const db = getDb();
    db.prepare(
      `INSERT INTO audit_logs (usuario, modulo, acao, detalhes, ip)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      params.usuario,
      params.modulo,
      params.acao,
      params.detalhes ? params.detalhes.slice(0, 2000) : null,
      params.ip || null
    );
  } catch (err) {
    console.error('Erro ao registrar auditoria:', err);
  }
}

export function listarAuditLogs(limite = 60): AuditLogEntry[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, usuario, modulo, acao, detalhes, ip, criado_em
       FROM audit_logs ORDER BY id DESC LIMIT ?`
    )
    .all(limite) as Array<{
    id: number;
    usuario: string;
    modulo: string;
    acao: string;
    detalhes: string | null;
    ip: string | null;
    criado_em: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    usuario: r.usuario,
    modulo: r.modulo,
    acao: r.acao,
    detalhes: r.detalhes,
    ip: r.ip,
    criadoEm: r.criado_em,
  }));
}

// ======================= CONTROLE MENSAL DE ENVIOS (HOLERITE & PONTO) =======================

export interface CompetenciaCacheRow {
  competencia: string;
  qtdHolerites: number;
  qtdEspelhos: number;
  verificadoEm: string;
}

export function obterStatusCompetenciasDB(
  competencias: string[]
): Map<string, CompetenciaCacheRow> {
  const db = getDb();
  const map = new Map<string, CompetenciaCacheRow>();
  if (competencias.length === 0) return map;

  const placeholders = competencias.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT competencia, qtd_holerites, qtd_espelhos, verificado_em
       FROM competencias_status
       WHERE competencia IN (${placeholders})`
    )
    .all(...competencias) as Array<{
    competencia: string;
    qtd_holerites: number;
    qtd_espelhos: number;
    verificado_em: string;
  }>;

  for (const r of rows) {
    map.set(r.competencia, {
      competencia: r.competencia,
      qtdHolerites: r.qtd_holerites,
      qtdEspelhos: r.qtd_espelhos,
      verificadoEm: r.verificado_em,
    });
  }
  return map;
}

export function salvarStatusCompetenciasDB(
  dados: Array<{ competencia: string; qtdHolerites: number; qtdEspelhos: number }>
): void {
  const db = getDb();
  const nowIso = new Date().toISOString();
  const stmt = db.prepare(
    `INSERT INTO competencias_status (competencia, qtd_holerites, qtd_espelhos, verificado_em)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(competencia) DO UPDATE SET
       qtd_holerites = excluded.qtd_holerites,
       qtd_espelhos = excluded.qtd_espelhos,
       verificado_em = excluded.verificado_em`
  );
  for (const item of dados) {
    stmt.run(item.competencia, item.qtdHolerites, item.qtdEspelhos, nowIso);
  }
}

// ======================= ARQUIVO GERAL (ITENS, PASTAS CRIADAS E MEMÓRIA IA) =======================

export function verificarAttachmentJaArquivado(attachmentKey: string): boolean {
  const db = getDb();
  const row = db
    .prepare('SELECT id FROM arquivo_geral_itens WHERE attachment_key = ? LIMIT 1')
    .get(attachmentKey) as { id: number } | undefined;
  return Boolean(row);
}

export function registrarItemArquivoGeral(dados: {
  gmailMessageId: string;
  gmailThreadId?: string | null;
  attachmentKey: string;
  assuntoEmail: string;
  remetenteEmail: string;
  dataEmail: string;
  nomeArquivo: string;
  mimeType: string;
  categoria: string;
  metodoClassificacao: MetodoClassificacaoArquivo;
  justificativa: string;
  caminhoPastaDrive: string;
  folderIdDrive: string;
  fileIdDrive: string;
  fileUrlDrive: string;
  pastaNovaCriada: boolean;
}): ArquivoGeralItemRegistro {
  const db = getDb();
  const res = db
    .prepare(
      `INSERT INTO arquivo_geral_itens
        (gmail_message_id, gmail_thread_id, attachment_key, assunto_email, remetente_email, data_email,
         nome_arquivo, mime_type, categoria, metodo_classificacao, justificativa, caminho_pasta_drive,
         folder_id_drive, file_id_drive, file_url_drive, pasta_nova_criada)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(attachment_key) DO UPDATE SET
         categoria = excluded.categoria,
         metodo_classificacao = excluded.metodo_classificacao,
         justificativa = excluded.justificativa,
         caminho_pasta_drive = excluded.caminho_pasta_drive,
         folder_id_drive = excluded.folder_id_drive,
         file_id_drive = excluded.file_id_drive,
         file_url_drive = excluded.file_url_drive`
    )
    .run(
      dados.gmailMessageId,
      dados.gmailThreadId || null,
      dados.attachmentKey,
      dados.assuntoEmail,
      dados.remetenteEmail,
      dados.dataEmail,
      dados.nomeArquivo,
      dados.mimeType,
      dados.categoria,
      dados.metodoClassificacao,
      dados.justificativa,
      dados.caminhoPastaDrive,
      dados.folderIdDrive,
      dados.fileIdDrive,
      dados.fileUrlDrive,
      dados.pastaNovaCriada ? 1 : 0
    );

  return {
    id: Number(res.lastInsertRowid || 0),
    gmailMessageId: dados.gmailMessageId,
    gmailThreadId: dados.gmailThreadId || null,
    attachmentKey: dados.attachmentKey,
    assuntoEmail: dados.assuntoEmail,
    remetenteEmail: dados.remetenteEmail,
    dataEmail: dados.dataEmail,
    nomeArquivo: dados.nomeArquivo,
    mimeType: dados.mimeType,
    categoria: dados.categoria,
    metodoClassificacao: dados.metodoClassificacao,
    justificativa: dados.justificativa,
    caminhoPastaDrive: dados.caminhoPastaDrive,
    folderIdDrive: dados.folderIdDrive,
    fileIdDrive: dados.fileIdDrive,
    fileUrlDrive: dados.fileUrlDrive,
    pastaNovaCriada: dados.pastaNovaCriada,
    criadoEm: new Date().toISOString(),
  };
}

export function atualizarDestinoItemArquivoGeral(params: {
  id: number;
  categoria: string;
  caminhoPastaDrive: string;
  folderIdDrive: string;
  justificativa: string;
}): void {
  const db = getDb();
  db.prepare(
    `UPDATE arquivo_geral_itens
     SET categoria = ?,
         metodo_classificacao = 'ENSINADO_HUMANO',
         caminho_pasta_drive = ?,
         folder_id_drive = ?,
         justificativa = ?
     WHERE id = ?`
  ).run(
    params.categoria,
    params.caminhoPastaDrive,
    params.folderIdDrive,
    params.justificativa,
    params.id
  );
}

export function obterItemArquivoGeralPorId(
  id: number
): ArquivoGeralItemRegistro | null {
  const db = getDb();
  const r = db
    .prepare(
      `SELECT id, gmail_message_id, gmail_thread_id, attachment_key, assunto_email, remetente_email,
              data_email, nome_arquivo, mime_type, categoria, metodo_classificacao, justificativa,
              caminho_pasta_drive, folder_id_drive, file_id_drive, file_url_drive, pasta_nova_criada, criado_em
       FROM arquivo_geral_itens WHERE id = ?`
    )
    .get(id) as
    | {
        id: number;
        gmail_message_id: string;
        gmail_thread_id: string | null;
        attachment_key: string;
        assunto_email: string;
        remetente_email: string;
        data_email: string;
        nome_arquivo: string;
        mime_type: string;
        categoria: string;
        metodo_classificacao: MetodoClassificacaoArquivo;
        justificativa: string;
        caminho_pasta_drive: string;
        folder_id_drive: string;
        file_id_drive: string;
        file_url_drive: string;
        pasta_nova_criada: number;
        criado_em: string;
      }
    | undefined;

  if (!r) return null;
  return {
    id: r.id,
    gmailMessageId: r.gmail_message_id,
    gmailThreadId: r.gmail_thread_id,
    attachmentKey: r.attachment_key,
    assuntoEmail: r.assunto_email,
    remetenteEmail: r.remetente_email,
    dataEmail: r.data_email,
    nomeArquivo: r.nome_arquivo,
    mimeType: r.mime_type,
    categoria: r.categoria,
    metodoClassificacao: r.metodo_classificacao,
    justificativa: r.justificativa,
    caminhoPastaDrive: r.caminho_pasta_drive,
    folderIdDrive: r.folder_id_drive,
    fileIdDrive: r.file_id_drive,
    fileUrlDrive: r.file_url_drive,
    pastaNovaCriada: r.pasta_nova_criada === 1,
    criadoEm: r.criado_em,
  };
}

export function listarItensArquivoGeral(limite = 150): ArquivoGeralItemRegistro[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, gmail_message_id, gmail_thread_id, attachment_key, assunto_email, remetente_email,
              data_email, nome_arquivo, mime_type, categoria, metodo_classificacao, justificativa,
              caminho_pasta_drive, folder_id_drive, file_id_drive, file_url_drive, pasta_nova_criada, criado_em
       FROM arquivo_geral_itens
       ORDER BY id DESC
       LIMIT ?`
    )
    .all(limite) as Array<{
    id: number;
    gmail_message_id: string;
    gmail_thread_id: string | null;
    attachment_key: string;
    assunto_email: string;
    remetente_email: string;
    data_email: string;
    nome_arquivo: string;
    mime_type: string;
    categoria: string;
    metodo_classificacao: MetodoClassificacaoArquivo;
    justificativa: string;
    caminho_pasta_drive: string;
    folder_id_drive: string;
    file_id_drive: string;
    file_url_drive: string;
    pasta_nova_criada: number;
    criado_em: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    gmailMessageId: r.gmail_message_id,
    gmailThreadId: r.gmail_thread_id,
    attachmentKey: r.attachment_key,
    assuntoEmail: r.assunto_email,
    remetenteEmail: r.remetente_email,
    dataEmail: r.data_email,
    nomeArquivo: r.nome_arquivo,
    mimeType: r.mime_type,
    categoria: r.categoria,
    metodoClassificacao: r.metodo_classificacao,
    justificativa: r.justificativa,
    caminhoPastaDrive: r.caminho_pasta_drive,
    folderIdDrive: r.folder_id_drive,
    fileIdDrive: r.file_id_drive,
    fileUrlDrive: r.file_url_drive,
    pastaNovaCriada: r.pasta_nova_criada === 1,
    criadoEm: r.criado_em,
  }));
}

export function registrarPastaCriadaArquivoGeral(dados: {
  nomePasta: string;
  caminhoCompleto: string;
  folderId: string;
  parentFolderId: string;
  motivoArquivo: string;
  categoria: string;
}): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO arquivo_pastas_criadas
      (nome_pasta, caminho_completo, folder_id, parent_folder_id, motivo_arquivo, categoria)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    dados.nomePasta,
    dados.caminhoCompleto,
    dados.folderId,
    dados.parentFolderId,
    dados.motivoArquivo,
    dados.categoria
  );
}

export function listarPastasCriadasArquivoGeral(
  limite = 100
): ArquivoPastaCriadaRegistro[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, nome_pasta, caminho_completo, folder_id, parent_folder_id, motivo_arquivo, categoria, criado_em
       FROM arquivo_pastas_criadas
       ORDER BY id DESC
       LIMIT ?`
    )
    .all(limite) as Array<{
    id: number;
    nome_pasta: string;
    caminho_completo: string;
    folder_id: string;
    parent_folder_id: string;
    motivo_arquivo: string;
    categoria: string;
    criado_em: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    nomePasta: r.nome_pasta,
    caminhoCompleto: r.caminho_completo,
    folderId: r.folder_id,
    parentFolderId: r.parent_folder_id,
    motivoArquivo: r.motivo_arquivo,
    categoria: r.categoria,
    criadoEm: r.criado_em,
  }));
}

export function salvarMemoriaIAArquivoGeral(dados: {
  assinaturaPadrao: string;
  palavrasChave: string;
  descricaoTipo: string;
  exemploArquivo: string;
  categoria: string;
  caminhoDestinoTemplate: string;
  baseFolderId: string;
  subpastaTemplate?: string;
  origem: 'IA_APRENDIDO' | 'ENSINADO_HUMANO';
  confianca?: number;
}): void {
  const db = getDb();
  const chave = dados.assinaturaPadrao.trim().toUpperCase().slice(0, 140);
  if (!chave) return;

  db.prepare(
    `INSERT INTO arquivo_ia_memoria
      (assinatura_padrao, palavras_chave, descricao_tipo, exemplo_arquivo, categoria,
       caminho_destino_template, base_folder_id, subpasta_template, origem, confianca, vezes_usado, atualizado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now'))
     ON CONFLICT(assinatura_padrao) DO UPDATE SET
       palavras_chave = excluded.palavras_chave,
       descricao_tipo = excluded.descricao_tipo,
       exemplo_arquivo = excluded.exemplo_arquivo,
       categoria = excluded.categoria,
       caminho_destino_template = excluded.caminho_destino_template,
       base_folder_id = excluded.base_folder_id,
       subpasta_template = excluded.subpasta_template,
       origem = CASE
         WHEN arquivo_ia_memoria.origem = 'ENSINADO_HUMANO' AND excluded.origem = 'IA_APRENDIDO'
         THEN 'ENSINADO_HUMANO'
         ELSE excluded.origem
       END,
       confianca = MAX(arquivo_ia_memoria.confianca, excluded.confianca),
       vezes_usado = arquivo_ia_memoria.vezes_usado + 1,
       atualizado_em = datetime('now')`
  ).run(
    chave,
    dados.palavrasChave.trim(),
    dados.descricaoTipo.trim(),
    dados.exemploArquivo.trim(),
    dados.categoria.trim(),
    dados.caminhoDestinoTemplate.trim(),
    dados.baseFolderId.trim(),
    (dados.subpastaTemplate || '').trim(),
    dados.origem,
    dados.confianca ?? (dados.origem === 'ENSINADO_HUMANO' ? 1.0 : 0.9)
  );
}

export function incrementarUsoMemoriaIA(id: number): void {
  const db = getDb();
  db.prepare(
    `UPDATE arquivo_ia_memoria SET vezes_usado = vezes_usado + 1, atualizado_em = datetime('now') WHERE id = ?`
  ).run(id);
}

export function removerMemoriaIAArquivoGeral(id: number): void {
  const db = getDb();
  db.prepare('DELETE FROM arquivo_ia_memoria WHERE id = ?').run(id);
}

export function listarMemoriaIAArquivoGeral(
  limite = 120
): ArquivoMemoriaIARegistro[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, assinatura_padrao, palavras_chave, descricao_tipo, exemplo_arquivo, categoria,
              caminho_destino_template, base_folder_id, subpasta_template, origem, confianca, vezes_usado, atualizado_em
       FROM arquivo_ia_memoria
       ORDER BY CASE WHEN origem = 'ENSINADO_HUMANO' THEN 0 ELSE 1 END, vezes_usado DESC, id DESC
       LIMIT ?`
    )
    .all(limite) as Array<{
    id: number;
    assinatura_padrao: string;
    palavras_chave: string;
    descricao_tipo: string;
    exemplo_arquivo: string;
    categoria: string;
    caminho_destino_template: string;
    base_folder_id: string;
    subpasta_template: string;
    origem: 'IA_APRENDIDO' | 'ENSINADO_HUMANO';
    confianca: number;
    vezes_usado: number;
    atualizado_em: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    assinaturaPadrao: r.assinatura_padrao,
    palavrasChave: r.palavras_chave,
    descricaoTipo: r.descricao_tipo,
    exemploArquivo: r.exemplo_arquivo,
    categoria: r.categoria,
    caminhoDestinoTemplate: r.caminho_destino_template,
    baseFolderId: r.base_folder_id,
    subpastaTemplate: r.subpasta_template,
    origem: r.origem,
    confianca: r.confianca,
    vezesUsado: r.vezes_usado,
    atualizadoEm: r.atualizado_em,
  }));
}

// ======================= ALERTAS & TAREFAS UCI =======================

interface AlertaRowDB {
  id: number;
  chave_dedup: string;
  origem: string;
  prioridade: string;
  status: string;
  titulo: string;
  descricao: string;
  acao_sugerida: string;
  prazo: string | null;
  link_externo: string | null;
  referencia_externa: string | null;
  conta_email: string | null;
  notificado_push: number;
  criado_em: string;
  concluido_em: string | null;
}

function mapAlertaRow(r: AlertaRowDB): AlertaUciRegistro {
  return {
    id: r.id,
    chaveDedup: r.chave_dedup,
    origem: r.origem as AlertaOrigem,
    prioridade: r.prioridade as AlertaPrioridade,
    status: r.status as AlertaStatus,
    titulo: r.titulo,
    descricao: r.descricao,
    acaoSugerida: r.acao_sugerida,
    prazo: r.prazo ?? null,
    linkExterno: r.link_externo ?? null,
    referenciaExterna: r.referencia_externa ?? null,
    contaEmail: r.conta_email ?? null,
    notificadoPush: r.notificado_push === 1,
    criadoEm: r.criado_em,
    concluidoEm: r.concluido_em ?? null,
  };
}

export function criarOuAtualizarAlertaUci(dados: {
  chaveDedup: string;
  origem: AlertaOrigem;
  prioridade: AlertaPrioridade;
  titulo: string;
  descricao?: string;
  acaoSugerida?: string;
  prazo?: string | null;
  linkExterno?: string | null;
  referenciaExterna?: string | null;
  contaEmail?: string | null;
}): { alerta: AlertaUciRegistro; ehNovo: boolean } {
  const db = getDb();
  const existente = db
    .prepare(`SELECT id FROM alertas_uci WHERE chave_dedup = ?`)
    .get(dados.chaveDedup) as { id: number } | undefined;

  if (existente) {
    db.prepare(
      `UPDATE alertas_uci
       SET prioridade = ?, titulo = ?, descricao = ?, acao_sugerida = ?,
           prazo = ?, link_externo = ?, referencia_externa = ?, conta_email = ?
       WHERE id = ?`
    ).run(
      dados.prioridade,
      dados.titulo.trim(),
      (dados.descricao || '').trim(),
      (dados.acaoSugerida || '').trim(),
      dados.prazo ?? null,
      dados.linkExterno ?? null,
      dados.referenciaExterna ?? null,
      dados.contaEmail ?? null,
      existente.id
    );
    const updated = db
      .prepare(`SELECT * FROM alertas_uci WHERE id = ?`)
      .get(existente.id) as unknown as AlertaRowDB;
    return { alerta: mapAlertaRow(updated), ehNovo: false };
  }

  const res = db
    .prepare(
      `INSERT INTO alertas_uci
        (chave_dedup, origem, prioridade, status, titulo, descricao, acao_sugerida,
         prazo, link_externo, referencia_externa, conta_email)
       VALUES (?, ?, ?, 'PENDENTE', ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      dados.chaveDedup,
      dados.origem,
      dados.prioridade,
      dados.titulo.trim(),
      (dados.descricao || '').trim(),
      (dados.acaoSugerida || '').trim(),
      dados.prazo ?? null,
      dados.linkExterno ?? null,
      dados.referenciaExterna ?? null,
      dados.contaEmail ?? null
    );

  const inserted = db
    .prepare(`SELECT * FROM alertas_uci WHERE id = ?`)
    .get(Number(res.lastInsertRowid)) as unknown as AlertaRowDB;
  return { alerta: mapAlertaRow(inserted), ehNovo: true };
}

export function marcarAlertaNotificadoPush(id: number): void {
  const db = getDb();
  db.prepare(`UPDATE alertas_uci SET notificado_push = 1 WHERE id = ?`).run(id);
}

export function atualizarStatusAlertaUci(
  id: number,
  status: AlertaStatus
): AlertaUciRegistro | null {
  const db = getDb();
  if (status === 'CONCLUIDO') {
    db.prepare(
      `UPDATE alertas_uci SET status = 'CONCLUIDO', concluido_em = datetime('now') WHERE id = ?`
    ).run(id);
  } else if (status === 'PENDENTE') {
    db.prepare(
      `UPDATE alertas_uci SET status = 'PENDENTE', concluido_em = NULL WHERE id = ?`
    ).run(id);
  } else {
    db.prepare(`UPDATE alertas_uci SET status = ? WHERE id = ?`).run(status, id);
  }
  const row = db
    .prepare(`SELECT * FROM alertas_uci WHERE id = ?`)
    .get(id) as unknown as AlertaRowDB | undefined;
  return row ? mapAlertaRow(row) : null;
}

export function concluirAlertasDiariaAusentes(chavesAtivas: string[]): number {
  const db = getDb();
  const pendentes = db
    .prepare(
      `SELECT id, chave_dedup FROM alertas_uci WHERE origem = 'DIARIA' AND status = 'PENDENTE'`
    )
    .all() as Array<{ id: number; chave_dedup: string }>;
  const setAtivas = new Set(chavesAtivas);
  let concluidos = 0;
  for (const p of pendentes) {
    if (!setAtivas.has(p.chave_dedup)) {
      db.prepare(
        `UPDATE alertas_uci SET status = 'CONCLUIDO', concluido_em = datetime('now') WHERE id = ?`
      ).run(p.id);
      concluidos++;
    }
  }
  return concluidos;
}

export function listarAlertasUci(params?: {
  status?: AlertaStatus | 'TODOS';
  origem?: AlertaOrigem | 'TODAS';
  limite?: number;
}): AlertaUciRegistro[] {
  const db = getDb();
  const where: string[] = [];
  const args: Array<string | number> = [];

  if (params?.status && params.status !== 'TODOS') {
    where.push('status = ?');
    args.push(params.status);
  }
  if (params?.origem && params.origem !== 'TODAS') {
    where.push('origem = ?');
    args.push(params.origem);
  }

  const sql = `
    SELECT * FROM alertas_uci
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY
      CASE status WHEN 'PENDENTE' THEN 0 WHEN 'CONCLUIDO' THEN 1 ELSE 2 END,
      CASE prioridade WHEN 'ALTA' THEN 0 WHEN 'MEDIA' THEN 1 ELSE 2 END,
      id DESC
    LIMIT ?
  `;
  args.push(params?.limite ?? 150);
  const rows = db.prepare(sql).all(...args) as unknown as AlertaRowDB[];
  return rows.map(mapAlertaRow);
}

export function contarAlertasPendentesUci(): number {
  const db = getDb();
  const row = db
    .prepare(`SELECT COUNT(*) AS total FROM alertas_uci WHERE status = 'PENDENTE'`)
    .get() as { total: number };
  return Number(row?.total || 0);
}

// ======================= E-MAILS TRIADOS (DEDUP) =======================

export function emailJaTriado(contaEmail: string, gmailMessageId: string): boolean {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT 1 FROM emails_triados WHERE conta_email = ? AND gmail_message_id = ?`
    )
    .get(contaEmail, gmailMessageId);
  return Boolean(row);
}

export function registrarEmailTriado(dados: {
  contaEmail: string;
  gmailMessageId: string;
  assunto: string;
  remetente: string;
  precisaAcao: boolean;
  resumoIa: string;
}): void {
  const db = getDb();
  db.prepare(
    `INSERT OR IGNORE INTO emails_triados
      (conta_email, gmail_message_id, assunto, remetente, precisa_acao, resumo_ia)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    dados.contaEmail,
    dados.gmailMessageId,
    dados.assunto.slice(0, 300),
    dados.remetente.slice(0, 200),
    dados.precisaAcao ? 1 : 0,
    dados.resumoIa.slice(0, 500)
  );
}

export function contarEmailsTriadosRecentes(): { total: number; comAcao: number } {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT COUNT(*) AS total, COALESCE(SUM(precisa_acao), 0) AS com_acao FROM emails_triados`
    )
    .get() as { total: number; com_acao: number };
  return {
    total: Number(row?.total || 0),
    comAcao: Number(row?.com_acao || 0),
  };
}

// ======================= RELATÓRIOS DIÁRIOS =======================

interface RelatorioDiarioRowDB {
  id: number;
  data_iso: string;
  dia_semana: number;
  modalidade: string;
  chefia_imediata: string;
  incluir_transmissao_sessao: number;
  incluir_comissoes: number;
  atividades_coletadas_json: string;
  notas_manuais: string;
  texto_relatorio: string;
  status: string;
  horario_agendado_iso: string | null;
  aprovado_em: string | null;
  enviado_em: string | null;
  erro_envio: string | null;
  criado_em: string;
  atualizado_em: string;
}

function mapRelatorioRow(r: RelatorioDiarioRowDB): RelatorioDiarioRegistro {
  return {
    id: r.id,
    dataIso: r.data_iso,
    diaSemana: r.dia_semana,
    modalidade: (r.modalidade === 'Remota' ? 'Remota' : 'Presencial') as ModalidadeJornada,
    chefiaImediata: r.chefia_imediata || 'Presidente',
    incluirTransmissaoSessao: r.incluir_transmissao_sessao === 1,
    incluirComissoes: r.incluir_comissoes === 1,
    atividadesColetadasJson: r.atividades_coletadas_json || '[]',
    notasManuais: r.notas_manuais || '',
    textoRelatorio: r.texto_relatorio || '',
    status: r.status as RelatorioDiarioStatus,
    horarioAgendadoIso: r.horario_agendado_iso ?? null,
    aprovadoEm: r.aprovado_em ?? null,
    enviadoEm: r.enviado_em ?? null,
    erroEnvio: r.erro_envio ?? null,
    criadoEm: r.criado_em,
    atualizadoEm: r.atualizado_em,
  };
}

export function obterRelatorioDiarioPorData(
  dataIso: string
): RelatorioDiarioRegistro | null {
  const db = getDb();
  const row = db
    .prepare(`SELECT * FROM relatorios_diarios WHERE data_iso = ?`)
    .get(dataIso) as unknown as RelatorioDiarioRowDB | undefined;
  return row ? mapRelatorioRow(row) : null;
}

export function obterRelatorioDiarioPorId(
  id: number
): RelatorioDiarioRegistro | null {
  const db = getDb();
  const row = db
    .prepare(`SELECT * FROM relatorios_diarios WHERE id = ?`)
    .get(id) as unknown as RelatorioDiarioRowDB | undefined;
  return row ? mapRelatorioRow(row) : null;
}

export function upsertRelatorioDiario(dados: {
  dataIso: string;
  diaSemana: number;
  modalidade: ModalidadeJornada;
  chefiaImediata: string;
  incluirTransmissaoSessao: boolean;
  incluirComissoes: boolean;
  atividadesColetadasJson: string;
  notasManuais: string;
  textoRelatorio: string;
  status: RelatorioDiarioStatus;
  horarioAgendadoIso: string | null;
  aprovadoEm?: string | null;
  enviadoEm?: string | null;
  erroEnvio?: string | null;
}): RelatorioDiarioRegistro {
  const db = getDb();
  db.prepare(
    `INSERT INTO relatorios_diarios
      (data_iso, dia_semana, modalidade, chefia_imediata, incluir_transmissao_sessao,
       incluir_comissoes, atividades_coletadas_json, notas_manuais, texto_relatorio,
       status, horario_agendado_iso, aprovado_em, enviado_em, erro_envio, atualizado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(data_iso) DO UPDATE SET
       dia_semana = excluded.dia_semana,
       modalidade = excluded.modalidade,
       chefia_imediata = excluded.chefia_imediata,
       incluir_transmissao_sessao = excluded.incluir_transmissao_sessao,
       incluir_comissoes = excluded.incluir_comissoes,
       atividades_coletadas_json = excluded.atividades_coletadas_json,
       notas_manuais = excluded.notas_manuais,
       texto_relatorio = excluded.texto_relatorio,
       status = excluded.status,
       horario_agendado_iso = excluded.horario_agendado_iso,
       aprovado_em = excluded.aprovado_em,
       enviado_em = excluded.enviado_em,
       erro_envio = excluded.erro_envio,
       atualizado_em = datetime('now')`
  ).run(
    dados.dataIso,
    dados.diaSemana,
    dados.modalidade,
    dados.chefiaImediata.trim() || 'Presidente',
    dados.incluirTransmissaoSessao ? 1 : 0,
    dados.incluirComissoes ? 1 : 0,
    dados.atividadesColetadasJson,
    dados.notasManuais,
    dados.textoRelatorio,
    dados.status,
    dados.horarioAgendadoIso,
    dados.aprovadoEm ?? null,
    dados.enviadoEm ?? null,
    dados.erroEnvio ?? null
  );
  return obterRelatorioDiarioPorData(dados.dataIso)!;
}

export function listarRelatoriosDiariosRecentes(
  limite = 30
): RelatorioDiarioRegistro[] {
  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM relatorios_diarios ORDER BY data_iso DESC LIMIT ?`)
    .all(limite) as unknown as RelatorioDiarioRowDB[];
  return rows.map(mapRelatorioRow);
}

export function listarRelatoriosAprovadosAgendados(): RelatorioDiarioRegistro[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM relatorios_diarios WHERE status = 'APROVADO_AGENDADO' ORDER BY horario_agendado_iso ASC`
    )
    .all() as unknown as RelatorioDiarioRowDB[];
  return rows.map(mapRelatorioRow);
}

export function atualizarStatusRelatorioDiario(params: {
  id: number;
  status: RelatorioDiarioStatus;
  enviadoEm?: string | null;
  erroEnvio?: string | null;
  horarioAgendadoIso?: string | null;
}): RelatorioDiarioRegistro | null {
  const db = getDb();
  db.prepare(
    `UPDATE relatorios_diarios
     SET status = ?,
         enviado_em = COALESCE(?, enviado_em),
         erro_envio = ?,
         horario_agendado_iso = COALESCE(?, horario_agendado_iso),
         atualizado_em = datetime('now')
     WHERE id = ?`
  ).run(
    params.status,
    params.enviadoEm ?? null,
    params.erroEnvio ?? null,
    params.horarioAgendadoIso ?? null,
    params.id
  );
  return obterRelatorioDiarioPorId(params.id);
}

export interface AtividadeColetadaDia {
  fonte: string;
  descricao: string;
}

/**
 * Consolida atividades reais executadas pelo Controle Interno na data (YYYY-MM-DD, fuso Brasília UTC-3).
 */
export function coletarAtividadesReaisDoDia(dataIso: string): AtividadeColetadaDia[] {
  const db = getDb();
  const itens: AtividadeColetadaDia[] = [];

  // 1) Pareceres RH emitidos / aprovados / assinados no dia
  const pareceres = db
    .prepare(
      `SELECT numero, tipo, nome_servidor, cargo, status_fluxo
       FROM pareceres_rh
       WHERE date(criado_em, '-3 hours') = ?
          OR date(aprovado_em, '-3 hours') = ?
          OR date(assinado_em, '-3 hours') = ?
       ORDER BY id ASC`
    )
    .all(dataIso, dataIso, dataIso) as Array<{
    numero: string;
    tipo: string;
    nome_servidor: string;
    cargo: string;
    status_fluxo: string;
  }>;

  for (const p of pareceres) {
    const tipoRot = p.tipo === 'NOMEACAO' ? 'nomeação' : 'exoneração';
    const stRot =
      p.status_fluxo === 'ASSINADO'
        ? 'assinado e arquivado no Drive'
        : p.status_fluxo === 'AGUARDANDO_ASSINATURA'
          ? 'aprovado e enviado para assinatura digital'
          : 'emitido para conferência';
    itens.push({
      fonte: 'Parecer RH',
      descricao: `Emissão/tramitação do Parecer de Controle Interno nº ${p.numero} (${tipoRot} — ${p.nome_servidor}${p.cargo ? `, ${p.cargo}` : ''}), ${stRot}.`,
    });
  }

  // 2) Alertas e tarefas concluídas no dia (Diárias, E-mails, Tarefas manuais)
  const alertasConcluidos = db
    .prepare(
      `SELECT origem, titulo, acao_sugerida
       FROM alertas_uci
       WHERE status = 'CONCLUIDO' AND date(concluido_em, '-3 hours') = ?
       ORDER BY id ASC`
    )
    .all(dataIso) as Array<{ origem: string; titulo: string; acao_sugerida: string }>;

  for (const a of alertasConcluidos) {
    const rot =
      a.origem === 'DIARIA'
        ? 'Diárias 2.0'
        : a.origem === 'EMAIL_CONTROLE' || a.origem === 'EMAIL_FLAVIO'
          ? 'Demanda de e-mail'
          : 'Tarefa interna';
    itens.push({
      fonte: rot,
      descricao: `${a.titulo}${a.acao_sugerida ? ` (${a.acao_sugerida})` : ''}.`,
    });
  }

  // 3) Lotes de Holerites / Espelhos Ponto arquivados no dia
  const lotes = db
    .prepare(
      `SELECT tipo, competencia, nome_arquivo_original, arquivado_em
       FROM archive_batches
       WHERE date(criado_em, '-3 hours') = ? OR date(arquivado_em, '-3 hours') = ?`
    )
    .all(dataIso, dataIso) as Array<{
    tipo: string;
    competencia: string;
    nome_arquivo_original: string;
    arquivado_em: string | null;
  }>;

  for (const l of lotes) {
    const nome = l.tipo === 'HOLERITE' ? 'holerites' : 'espelhos de ponto';
    itens.push({
      fonte: 'Arquivo RH',
      descricao: `Conferência, divisão individual e arquivamento digital de ${nome} (competência ${l.competencia}) no Google Drive.`,
    });
  }

  // 4) Volume de documentos classificados/arquivados no Arquivo Geral
  const arqGeral = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN pasta_nova_criada = 1 THEN 1 ELSE 0 END) AS pastas
       FROM arquivo_geral_itens
       WHERE date(criado_em, '-3 hours') = ?`
    )
    .get(dataIso) as { total: number; pastas: number | null };

  if (arqGeral && Number(arqGeral.total) > 0) {
    itens.push({
      fonte: 'Arquivo Geral',
      descricao: `Triagem, classificação e arquivamento digital de ${arqGeral.total} documento(s) oficiais recebidos em arquivo@camaraitapoa.sc.gov.br${Number(arqGeral.pastas || 0) > 0 ? `, com criação de ${arqGeral.pastas} nova(s) subpasta(s)` : ''}.`,
    });
  }

  // 5) Anotações registradas pelo servidor ao longo do expediente
  const notas = listarNotasDiaRelatorio(dataIso);
  for (const n of notas) {
    itens.push({
      fonte: 'Anotação do Dia',
      descricao: `[${n.horaRegistro}] ${n.texto}`,
    });
  }

  return itens;
}

// ======================= PUSH SUBSCRIPTIONS (PWA) =======================

export function salvarPushSubscription(dados: {
  usuario: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string | null;
}): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO push_subscriptions (usuario, endpoint, p256dh, auth, user_agent)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET
       usuario = excluded.usuario,
       p256dh = excluded.p256dh,
       auth = excluded.auth,
       user_agent = excluded.user_agent`
  ).run(
    dados.usuario,
    dados.endpoint,
    dados.p256dh,
    dados.auth,
    dados.userAgent ?? null
  );
}

export function removerPushSubscriptionPorEndpoint(endpoint: string): void {
  const db = getDb();
  db.prepare(`DELETE FROM push_subscriptions WHERE endpoint = ?`).run(endpoint);
}

export function listarPushSubscriptions(): PushSubscriptionRegistro[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, usuario, endpoint, p256dh, auth, user_agent, criado_em FROM push_subscriptions ORDER BY id DESC`
    )
    .all() as Array<{
    id: number;
    usuario: string;
    endpoint: string;
    p256dh: string;
    auth: string;
    user_agent: string | null;
    criado_em: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    usuario: r.usuario,
    endpoint: r.endpoint,
    p256dh: r.p256dh,
    auth: r.auth,
    userAgent: r.user_agent ?? null,
    criadoEm: r.criado_em,
  }));
}

// ======================= ANOTAÇÕES DO EXPEDIENTE (RELATÓRIO DIÁRIO) =======================

export function listarNotasDiaRelatorio(dataIso: string): NotaDiariaRelatorio[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, data_iso, hora_registro, texto, criado_em
       FROM relatorio_diario_notas
       WHERE data_iso = ?
       ORDER BY id ASC`
    )
    .all(dataIso) as Array<{
    id: number;
    data_iso: string;
    hora_registro: string;
    texto: string;
    criado_em: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    dataIso: r.data_iso,
    horaRegistro: r.hora_registro,
    texto: r.texto,
    criadoEm: r.criado_em,
  }));
}

export function adicionarNotaDiaRelatorio(
  dataIso: string,
  horaRegistro: string,
  texto: string
): NotaDiariaRelatorio {
  const db = getDb();
  const res = db
    .prepare(
      `INSERT INTO relatorio_diario_notas (data_iso, hora_registro, texto)
       VALUES (?, ?, ?)`
    )
    .run(dataIso, horaRegistro.trim(), texto.trim());
  const row = db
    .prepare(
      `SELECT id, data_iso, hora_registro, texto, criado_em
       FROM relatorio_diario_notas WHERE id = ?`
    )
    .get(Number(res.lastInsertRowid)) as {
    id: number;
    data_iso: string;
    hora_registro: string;
    texto: string;
    criado_em: string;
  };
  return {
    id: row.id,
    dataIso: row.data_iso,
    horaRegistro: row.hora_registro,
    texto: row.texto,
    criadoEm: row.criado_em,
  };
}

export function removerNotaDiaRelatorio(id: number): void {
  const db = getDb();
  db.prepare(`DELETE FROM relatorio_diario_notas WHERE id = ?`).run(id);
}

export function limparNotasDiaRelatorio(dataIso: string): void {
  const db = getDb();
  db.prepare(`DELETE FROM relatorio_diario_notas WHERE data_iso = ?`).run(dataIso);
  db.prepare(`UPDATE relatorios_diarios SET notas_manuais = '' WHERE data_iso = ?`).run(
    dataIso
  );
}
