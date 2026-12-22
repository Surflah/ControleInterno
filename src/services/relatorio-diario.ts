import crypto from 'node:crypto';
import {
  atualizarStatusRelatorioDiario,
  coletarAtividadesReaisDoDia,
  gravarAuditLog,
  limparNotasDiaRelatorio,
  obterRelatorioDiarioPorData,
  obterRelatorioDiarioPorId,
  obterSegredoInterno,
  salvarSegredoInterno,
  upsertRelatorioDiario,
  type AtividadeColetadaDia,
} from '@/services/db';
import { obterChaveGeminiConfigurada } from '@/services/arquivo-geral-classifier';
import { enviarPushParaTodosDispositivos } from '@/services/web-push';
import type { ModalidadeJornada, RelatorioDiarioRegistro } from '@/core/types';

export const GOOGLE_FORMS_URL =
  'https://docs.google.com/forms/d/e/1FAIpQLScXyNV-g5trV1WmgX5ajWnADQCbuaBLnOTT_2zNDLdisxpymQ/viewform';
export const GOOGLE_FORMS_RESPONSE_URL =
  'https://docs.google.com/forms/d/e/1FAIpQLScXyNV-g5trV1WmgX5ajWnADQCbuaBLnOTT_2zNDLdisxpymQ/formResponse';

const SETTING_RECESSO_GERAL = 'MODO_RECESSO_GERAL';
const SETTING_RECESSO_PARLAMENTAR = 'MODO_RECESSO_PARLAMENTAR';
const SETTING_FORMS_COOKIE = 'GOOGLE_FORMS_COOKIE_SECRET';
const SETTING_FORMS_SESSION_STATUS = 'GOOGLE_FORMS_SESSION_STATUS';
const SETTING_FORMS_SESSION_ERROR = 'GOOGLE_FORMS_SESSION_ERROR';
const SETTING_FORMS_SCHEMA_CACHE = 'GOOGLE_FORMS_SCHEMA_CACHE';
const SETTING_EXTENSAO_TOKEN = 'EXTENSAO_FORMS_TOKEN';
const SETTING_EXTENSAO_ULTIMO_PING = 'EXTENSAO_CHROME_ULTIMO_PING';
const SETTING_EXTENSAO_EMAIL = 'EXTENSAO_CHROME_EMAIL';
const MODELOS_RELATORIO = ['gemini-flash-latest', 'gemini-flash-lite-latest'] as const;

export type StatusSessaoForms = 'OK' | 'EXPIRADA' | 'NAO_CONFIGURADA';

export interface SchemaGoogleFormsCache {
  entryData: string;
  entryModalidade: string;
  entryChefia: string;
  entryRelatorio: string;
  entryAceite: string;
  opcoesChefia: string[];
  opcoesModalidade: string[];
  opcaoAceite: string;
  atualizadoEm: string;
}

/**
 * Síntese oficial das atribuições conforme Resolução nº 7, de 01/07/2014 (Câmara Municipal de Itapoá-SC):
 * - Anexo I (págs. 13–14): Analista de Controle Interno
 * - Anexo IV (pág. 21): Função Gratificada — Responsável pelo Setor de Arquivo Geral
 */
const ATRIBUICOES_RESOLUCAO_7 = `
Analista de Controle Interno (Resolução nº 7/2014, Anexo I):
- Planejamento, organização, assessoramento, coordenação e execução de atividades de Controle Interno;
- Análise e emissão de pareceres, relatórios e instruções normativas sobre processos administrativos, RH, diárias, licitações e contratos;
- Acompanhamento dos limites de gastos e LRF (LC nº 101/2000), execução orçamentária, financeira e contábil;
- Acompanhamento dos processos legislativo e administrativo digitais, validade de certificados digitais, publicações no Diário Oficial e site institucional;
- Acompanhamento das transmissões ao vivo e gravações das reuniões legislativas;
- Acompanhamento das reuniões ordinárias, extraordinárias, comissões permanentes e audiências públicas;
- Inspeção do acervo documental digital e preservação/backup das informações.

Função Gratificada — Responsável pelo Setor de Arquivo Geral (Resolução nº 7/2014, Anexo IV):
- Recebimento, controle, classificação e organização de documentos correntes, intermediários e permanentes;
- Manutenção do arquivo digital em formatos PDF assinado digitalmente e ODF editável;
- Gerenciamento da conta oficial arquivo@camaraitapoa.sc.gov.br e arquivamento dos documentos eletrônicos oficiais;
- Controle, conservação e pronta localização de processos, projetos e expedientes.
`.trim();

const MAPA_DIA: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function obterDataAtualSP(data = new Date()): {
  dataIso: string;
  diaSemana: number;
  hora: number;
  minuto: number;
} {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = fmt.formatToParts(data);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return {
    dataIso: `${get('year')}-${get('month')}-${get('day')}`,
    diaSemana: MAPA_DIA[get('weekday')] ?? 0,
    hora: Number(get('hour') || '0'),
    minuto: Number(get('minute') || '0'),
  };
}

export function obterDiaSemanaDeDataIso(dataIso: string): number {
  const d = new Date(`${dataIso}T12:00:00-03:00`);
  return d.getUTCDay();
}

// ======================= MODO RECESSO =======================

export function isModoRecessoGeralAtivo(): boolean {
  return obterSegredoInterno(SETTING_RECESSO_GERAL) === '1';
}

export function isModoRecessoParlamentarAtivo(): boolean {
  // Padrão inicial: desligado? Usuário pediu botão para desativar durante recesso de fim de ano e volta em fev.
  return obterSegredoInterno(SETTING_RECESSO_PARLAMENTAR) === '1';
}

export function definirFlagsRecesso(params: {
  recessoGeral?: boolean;
  recessoParlamentar?: boolean;
}): { recessoGeral: boolean; recessoParlamentar: boolean } {
  if (typeof params.recessoGeral === 'boolean') {
    salvarSegredoInterno(SETTING_RECESSO_GERAL, params.recessoGeral ? '1' : '0');
  }
  if (typeof params.recessoParlamentar === 'boolean') {
    salvarSegredoInterno(
      SETTING_RECESSO_PARLAMENTAR,
      params.recessoParlamentar ? '1' : '0'
    );
  }
  return {
    recessoGeral: isModoRecessoGeralAtivo(),
    recessoParlamentar: isModoRecessoParlamentarAtivo(),
  };
}

export function isSessaoFormsConfigurada(): boolean {
  return Boolean((obterSegredoInterno(SETTING_FORMS_COOKIE) || '').trim());
}

export function marcarStatusSessaoForms(
  status: StatusSessaoForms,
  erro: string | null = null
): void {
  salvarSegredoInterno(SETTING_FORMS_SESSION_STATUS, status);
  salvarSegredoInterno(SETTING_FORMS_SESSION_ERROR, erro || '');
}

export function obterStatusSessaoForms(): {
  configurada: boolean;
  status: StatusSessaoForms;
  ultimoErro: string | null;
} {
  const configurada = isSessaoFormsConfigurada();
  if (!configurada) {
    return {
      configurada: false,
      status: 'NAO_CONFIGURADA',
      ultimoErro: null,
    };
  }
  const raw = obterSegredoInterno(SETTING_FORMS_SESSION_STATUS);
  const status: StatusSessaoForms =
    raw === 'EXPIRADA' ? 'EXPIRADA' : raw === 'OK' ? 'OK' : 'OK';
  const errRaw = (obterSegredoInterno(SETTING_FORMS_SESSION_ERROR) || '').trim();
  return {
    configurada: true,
    status,
    ultimoErro: status === 'EXPIRADA' ? errRaw || 'Sessão Google expirada. Atualize o Cookie/cURL.' : null,
  };
}

export function obterSchemaGoogleFormsCache(): SchemaGoogleFormsCache | null {
  const raw = (obterSegredoInterno(SETTING_FORMS_SCHEMA_CACHE) || '').trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as SchemaGoogleFormsCache;
    if (
      parsed &&
      parsed.entryData &&
      parsed.entryModalidade &&
      parsed.entryChefia &&
      parsed.entryRelatorio &&
      parsed.entryAceite
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function salvarSchemaGoogleFormsCache(schema: SchemaGoogleFormsCache): void {
  salvarSegredoInterno(SETTING_FORMS_SCHEMA_CACHE, JSON.stringify(schema));
}

// ======================= BRIDGE EXTENSÃO CHROME (MV3) =======================

export function obterOuCriarTokenExtensaoForms(): string {
  const existente = (obterSegredoInterno(SETTING_EXTENSAO_TOKEN) || '').trim();
  if (existente.length >= 32) return existente;
  const novo = crypto.randomBytes(32).toString('hex');
  salvarSegredoInterno(SETTING_EXTENSAO_TOKEN, novo);
  return novo;
}

export function regenerarTokenExtensaoForms(): string {
  const novo = crypto.randomBytes(32).toString('hex');
  salvarSegredoInterno(SETTING_EXTENSAO_TOKEN, novo);
  return novo;
}

export function validarTokenExtensaoForms(tokenRecebido: string): boolean {
  const salvo = (obterSegredoInterno(SETTING_EXTENSAO_TOKEN) || '').trim();
  const recebido = (tokenRecebido || '').trim();
  if (salvo.length < 32 || recebido.length !== salvo.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(salvo, 'utf8'), Buffer.from(recebido, 'utf8'));
  } catch {
    return false;
  }
}

export function registrarHeartbeatExtensaoChrome(emailGoogle?: string | null): void {
  salvarSegredoInterno(SETTING_EXTENSAO_ULTIMO_PING, new Date().toISOString());
  if (emailGoogle && emailGoogle.includes('@')) {
    salvarSegredoInterno(SETTING_EXTENSAO_EMAIL, emailGoogle.trim());
  }
}

export function obterStatusExtensaoChrome(): {
  online: boolean;
  ultimoPingEm: string | null;
  emailDetectado: string | null;
} {
  const ultimoPingEm = (obterSegredoInterno(SETTING_EXTENSAO_ULTIMO_PING) || '').trim() || null;
  const emailDetectado = (obterSegredoInterno(SETTING_EXTENSAO_EMAIL) || '').trim() || null;
  if (!ultimoPingEm) {
    return { online: false, ultimoPingEm: null, emailDetectado };
  }
  const ms = Date.parse(ultimoPingEm);
  const online = !Number.isNaN(ms) && Date.now() - ms <= 5 * 60_000;
  return { online, ultimoPingEm, emailDetectado };
}

export function salvarSchemaDeExtensao(
  schema: SchemaGoogleFormsCache,
  emailDetectado?: string | null
): void {
  salvarSchemaGoogleFormsCache(schema);
  registrarHeartbeatExtensaoChrome(emailDetectado);
}

export async function confirmarEnvioRelatorioPelaExtensao(
  relatorioId: number,
  emailUsado?: string | null
): Promise<RelatorioDiarioRegistro> {
  const rel = obterRelatorioDiarioPorId(relatorioId);
  if (!rel) throw new Error('Relatório diário não encontrado.');

  registrarHeartbeatExtensaoChrome(emailUsado);

  const atualizado = atualizarStatusRelatorioDiario({
    id: rel.id,
    status: 'ENVIADO',
    enviadoEm: new Date().toISOString(),
    erroEnvio: null,
  })!;

  limparNotasDiaRelatorio(rel.dataIso);

  gravarAuditLog({
    usuario: 'extensao-chrome',
    modulo: 'RELATORIO_DIARIO',
    acao: 'RELATORIO_ENVIADO_EXTENSAO_CHROME',
    detalhes: `${rel.dataIso} (${rel.modalidade}) enviado via extensão do Chrome (${emailUsado || 'flavio@camaraitapoa.sc.gov.br'}).`,
    ip: null,
  });

  await enviarPushParaTodosDispositivos({
    title: 'Relatório Diário enviado!',
    body: `Registrado no Google Forms pelo Chrome (${rel.dataIso.split('-').reverse().join('/')}, ${rel.modalidade}).`,
    url: '/?modulo=relatorio-diario',
    tag: `relatorio-ok-${rel.dataIso}`,
  });

  return atualizado;
}

export async function registrarErroEnvioPelaExtensao(
  relatorioId: number,
  erro: string
): Promise<void> {
  const rel = obterRelatorioDiarioPorId(relatorioId);
  if (!rel) return;

  registrarHeartbeatExtensaoChrome();

  atualizarStatusRelatorioDiario({
    id: rel.id,
    status: 'ERRO_ENVIO',
    erroEnvio: erro,
  });

  await enviarPushParaTodosDispositivos({
    title: 'Erro ao enviar Relatório pelo Chrome',
    body: erro,
    url: '/?modulo=relatorio-diario',
    tag: `relatorio-err-${rel.dataIso}`,
  });
}

function resolverOpcaoDropdown(
  valorDesejado: string,
  opcoes: string[]
): string {
  const alvo = (valorDesejado || '').trim();
  if (!opcoes.length) return alvo || 'Presidente';
  const exata = opcoes.find(
    (o) => o.trim().toLowerCase() === alvo.toLowerCase()
  );
  if (exata) return exata;
  if (/presiden/i.test(alvo)) {
    const pres = opcoes.find((o) => /presiden/i.test(o));
    if (pres) return pres;
  }
  return alvo || opcoes[0];
}

export function montarUrlFormularioPreenchido(params: {
  dataIso: string;
  modalidade: ModalidadeJornada;
  chefiaImediata: string;
  textoRelatorio: string;
}): string | null {
  const schema = obterSchemaGoogleFormsCache();
  if (!schema) return null;

  const url = new URL(GOOGLE_FORMS_URL);
  url.searchParams.set('usp', 'pp_url');
  url.searchParams.set(schema.entryData, params.dataIso);
  url.searchParams.set(schema.entryModalidade, params.modalidade);
  url.searchParams.set(
    schema.entryChefia,
    resolverOpcaoDropdown(params.chefiaImediata || 'Presidente', schema.opcoesChefia)
  );
  if (params.textoRelatorio.trim()) {
    url.searchParams.set(schema.entryRelatorio, params.textoRelatorio.trim());
  }
  url.searchParams.set(schema.entryAceite, schema.opcaoAceite || 'Concordo.');
  return url.toString();
}

export function extrairCookieDeEntradaUsuario(raw: string): string {
  const texto = (raw || '').trim();
  if (!texto) return '';

  // 1) Formato "Copiar como cURL": -b '...' / -b "..." / --cookie '...'
  const mFlagB =
    texto.match(/(?:^|\s)(?:-b|--cookie)\s+'([^']+)'/s) ||
    texto.match(/(?:^|\s)(?:-b|--cookie)\s+"([^"]+)"/s);
  if (mFlagB?.[1]) {
    return mFlagB[1].trim();
  }

  // 2) Formato "Copiar como cURL": -H 'cookie: ...' / -H "Cookie: ..." (POSIX ou CMD ^)
  const mHeaderCurl =
    texto.match(/(?:^|\s)-H\s+'[cC]ookie:\s*([^']+)'/s) ||
    texto.match(/(?:^|\s)-H\s+"[cC]ookie:\s*([^"]+)"/s);
  if (mHeaderCurl?.[1]) {
    return mHeaderCurl[1].trim();
  }

  // 3) Formato cURL PowerShell / Windows: -b "..." ou bloco Request Headers com linha Cookie:
  const mLinhaHeader = texto.match(/^[cC]ookie:\s*(.+)$/m);
  if (mLinhaHeader?.[1]) {
    return mLinhaHeader[1].trim();
  }

  // 4) Valor bruto colado diretamente (ex.: SID=...; __Secure-1PSID=...)
  return texto.replace(/^Cookie:\s*/i, '').replace(/[\r\n]+/g, ' ').trim();
}

export function salvarCookieSessaoForms(cookieRaw: string): void {
  const limpo = extrairCookieDeEntradaUsuario(cookieRaw);
  if (limpo.length < 20) {
    throw new Error(
      'Cole o comando "Copiar como cURL" do viewform ou o valor completo do cabeçalho Cookie da sessão Google.'
    );
  }
  salvarSegredoInterno(SETTING_FORMS_COOKIE, limpo);
  marcarStatusSessaoForms('OK', null);
}

// ======================= HORÁRIO QUEBRADO =======================

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function sortearHorarioQuebradoDia(
  dataIso: string,
  diaSemana: number,
  recessoParlamentar: boolean
): string {
  // Segunda-feira normal (sem recesso parlamentar): próximo às 21h (20:42–21:22)
  // Terça a sexta (ou segunda durante recesso parlamentar): entre 16:14 e 19:53
  let hora: number;
  let minuto: number;
  if (diaSemana === 1 && !recessoParlamentar) {
    const totalMin = randInt(20 * 60 + 42, 21 * 60 + 22);
    hora = Math.floor(totalMin / 60);
    minuto = totalMin % 60;
  } else {
    const totalMin = randInt(16 * 60 + 14, 19 * 60 + 53);
    hora = Math.floor(totalMin / 60);
    minuto = totalMin % 60;
  }
  const segundo = randInt(7, 54);
  const hh = String(hora).padStart(2, '0');
  const mm = String(minuto).padStart(2, '0');
  const ss = String(segundo).padStart(2, '0');
  return `${dataIso}T${hh}:${mm}:${ss}-03:00`;
}

export function modalidadePadraoPorDia(diaSemana: number): ModalidadeJornada {
  // Segunda (1) e Terça (2) = Presencial; Quarta (3) a Sexta (5) = Remota
  return diaSemana === 1 || diaSemana === 2 ? 'Presencial' : 'Remota';
}

// ======================= GERAÇÃO DE TEXTO COM IA =======================

function montarTextoFallback(params: {
  atividades: AtividadeColetadaDia[];
  notasManuais: string;
  incluirTransmissaoSessao: boolean;
  incluirComissoes: boolean;
}): string {
  const linhas: string[] = [];
  for (const a of params.atividades) {
    linhas.push(a.descricao);
  }
  if (params.notasManuais.trim()) {
    linhas.push(params.notasManuais.trim());
  }
  if (params.incluirTransmissaoSessao) {
    linhas.push(
      'Operação da transmissão ao vivo e acompanhamento presencial da Sessão Ordinária da Câmara Municipal de Itapoá, com verificação da disponibilidade e gravação.'
    );
  }
  if (params.incluirComissoes) {
    linhas.push(
      'Acompanhamento presencial da reunião das Comissões Permanentes, auxiliando no monitoramento dos processos legislativos e controle de prazos.'
    );
  }
  if (linhas.length <= 1) {
    linhas.push(
      'Organização, conferência e manutenção do acervo digital e físico do Setor de Arquivo Geral (documentos em PDF assinado e ODF), assegurando preservação, classificação e pronta localização conforme Resolução nº 7/2014.'
    );
  }
  return linhas.join(' ');
}

async function redigirRelatorioComGemini(params: {
  dataIso: string;
  modalidade: ModalidadeJornada;
  incluirTransmissaoSessao: boolean;
  incluirComissoes: boolean;
  atividades: AtividadeColetadaDia[];
  notasManuais: string;
}): Promise<string> {
  const apiKey = obterChaveGeminiConfigurada();
  if (!apiKey) {
    return montarTextoFallback(params);
  }

  const listaAtiv =
    params.atividades.length > 0
      ? params.atividades.map((a) => `- [${a.fonte}] ${a.descricao}`).join('\n')
      : '(Nenhuma movimentação registrada automaticamente no sistema hoje.)';

  const extras: string[] = [];
  if (params.incluirTransmissaoSessao) {
    extras.push(
      'Incluir obrigatoriamente: operação da transmissão ao vivo da Sessão Ordinária e acompanhamento presencial da sessão (verificação da gravação/publicidade).'
    );
  }
  if (params.incluirComissoes) {
    extras.push(
      'Incluir obrigatoriamente: acompanhamento presencial da reunião das Comissões Permanentes.'
    );
  }

  const prompt = `Você é Flavio de Souza Ferreira, Analista de Controle Interno (com função gratificada de Responsável pelo Setor de Arquivo Geral) da Câmara Municipal de Itapoá-SC.
Redija o texto final para o campo "Relatório das atividades ordinárias e estratégicas executadas no respectivo dia" do Formulário Oficial (Resolução Legislativa nº 01/21).

BASE LEGAL DAS ATRIBUIÇÕES (use terminologia coerente, sem citar literalmente "Anexo I/IV" de forma robótica):
${ATRIBUICOES_RESOLUCAO_7}

DATA: ${params.dataIso} | MODALIDADE: ${params.modalidade}
ATIVIDADES REAIS REGISTRADAS NO SISTEMA HOJE:
${listaAtiv}
ANOTAÇÕES ADICIONAIS DO SERVIDOR:
${params.notasManuais.trim() || '(nenhuma)'}
${extras.length ? `ITEMS OBRIGATÓRIOS DO DIA:\n${extras.join('\n')}` : ''}

REGRAS DE REDAÇÃO:
- Escreva em português formal, objetivo, claro e direto, em 1 parágrafo único coeso (ou no máximo 2 frases curtas bem conectadas), entre 35 e 120 palavras, pronto para colar no Google Forms.
- NÃO invente números de pareceres, pessoas ou processos que não estejam listados acima.
- Se houver pouca ou nenhuma atividade registrada no dia (0 ou 1 item), inclua explicitamente atividades de organização, conferência e manutenção do Arquivo Geral (PDFs assinados, arquivos ODF e gerenciamento da conta arquivo@camaraitapoa.sc.gov.br).
- NÃO coloque título, saudação, assinatura ou data no texto (o formulário já tem campo de data). Retorne apenas o texto final.`;

  const payload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.25 },
  };

  for (const modelo of MODELOS_RELATORIO) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(25_000),
        }
      );
      if (!res.ok) continue;
      const data = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts;
      if (!Array.isArray(parts)) continue;
      const texto = parts
        .filter((p: { thought?: boolean; text?: string }) => p && !p.thought && typeof p.text === 'string')
        .map((p: { text: string }) => p.text)
        .join('')
        .trim();
      if (texto.length >= 25) {
        return texto;
      }
    } catch {
      // fallback para próximo modelo
    }
  }

  return montarTextoFallback(params);
}

export async function gerarOuAtualizarRascunhoRelatorioDiario(params?: {
  dataIso?: string;
  modalidade?: ModalidadeJornada;
  chefiaImediata?: string;
  incluirTransmissaoSessao?: boolean;
  incluirComissoes?: boolean;
  notasManuais?: string;
  notificarPush?: boolean;
}): Promise<RelatorioDiarioRegistro> {
  const hoje = obterDataAtualSP();
  const dataIso = params?.dataIso || hoje.dataIso;
  const diaSemana = obterDiaSemanaDeDataIso(dataIso);
  const recessoParlamentar = isModoRecessoParlamentarAtivo();
  const existente = obterRelatorioDiarioPorData(dataIso);

  const modalidade =
    params?.modalidade || existente?.modalidade || modalidadePadraoPorDia(diaSemana);
  const chefiaImediata =
    params?.chefiaImediata || existente?.chefiaImediata || 'Presidente';
  const incluirTransmissaoSessao =
    typeof params?.incluirTransmissaoSessao === 'boolean'
      ? params.incluirTransmissaoSessao
      : existente
        ? existente.incluirTransmissaoSessao
        : diaSemana === 1 && !recessoParlamentar;
  const incluirComissoes =
    typeof params?.incluirComissoes === 'boolean'
      ? params.incluirComissoes
      : existente
        ? existente.incluirComissoes
        : diaSemana === 2 && !recessoParlamentar;
  const notasManuais =
    typeof params?.notasManuais === 'string'
      ? params.notasManuais
      : existente?.notasManuais || '';

  const atividades = coletarAtividadesReaisDoDia(dataIso);
  const textoRelatorio = await redigirRelatorioComGemini({
    dataIso,
    modalidade,
    incluirTransmissaoSessao,
    incluirComissoes,
    atividades,
    notasManuais,
  });

  const horarioAgendadoIso =
    existente?.horarioAgendadoIso ||
    sortearHorarioQuebradoDia(dataIso, diaSemana, recessoParlamentar);

  const saved = upsertRelatorioDiario({
    dataIso,
    diaSemana,
    modalidade,
    chefiaImediata,
    incluirTransmissaoSessao,
    incluirComissoes,
    atividadesColetadasJson: JSON.stringify(atividades),
    notasManuais,
    textoRelatorio,
    status: existente?.status === 'ENVIADO' ? 'ENVIADO' : 'RASCUNHO',
    horarioAgendadoIso,
    aprovadoEm: existente?.status === 'ENVIADO' ? existente.aprovadoEm : null,
    enviadoEm: existente?.enviadoEm ?? null,
    erroEnvio: null,
  });

  if (params?.notificarPush) {
    const horaFmt = new Date(horarioAgendadoIso).toLocaleTimeString('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      hour: '2-digit',
      minute: '2-digit',
    });
    await enviarPushParaTodosDispositivos({
      title: 'Relatório Diário pronto para aprovação',
      body: `Revise o texto de ${dataIso.split('-').reverse().join('/')} (${modalidade}) e aprove para envio às ${horaFmt}.`,
      url: '/?modulo=relatorio-diario',
      tag: `relatorio-${dataIso}`,
    });
  }

  return saved;
}

// ======================= INTEGRAÇÃO GOOGLE FORMS =======================

interface CampoFormParseado {
  label: string;
  entryId: string;
  type: number; // 9=date, 2=radio, 3=dropdown, 0/1=text, 4=checkbox
  options?: string[];
}

interface EstruturaFormParseada {
  fbzx: string;
  dlut: string;
  emailVerificado: string | null;
  entryData: string | null;
  entryModalidade: string | null;
  entryChefia: string | null;
  entryRelatorio: string | null;
  entryAceite: string | null;
  opcoesChefia: string[];
  opcoesModalidade: string[];
  opcaoAceite: string;
  campos: CampoFormParseado[];
}

function extrairEstruturaDeHtml(html: string): EstruturaFormParseada {
  const fbzxMatch = html.match(/name="fbzx"\s+value="([^"]+)"/);
  const dlutMatch = html.match(/name="dlut"\s+value="([^"]+)"/);
  const emailMatch = html.match(/([a-zA-Z0-9._%+-]+@camaraitapoa\.sc\.gov\.br)/);

  const campos: CampoFormParseado[] = [];
  const dataMatch = html.match(/FB_PUBLIC_LOAD_DATA_\s*=\s*(\[[\s\S]*?\]);\s*<\/script>/);
  if (dataMatch) {
    try {
      const parsed = JSON.parse(dataMatch[1]);
      const items = parsed?.[1]?.[1];
      if (Array.isArray(items)) {
        for (const item of items) {
          const label = String(item?.[1] || '').trim();
          const type = Number(item?.[3] ?? -1);
          const entryNum = item?.[4]?.[0]?.[0];
          const rawOpts = item?.[4]?.[0]?.[1];
          const options = Array.isArray(rawOpts)
            ? rawOpts
                .map((o: unknown) => (Array.isArray(o) ? String(o[0] || '').trim() : ''))
                .filter(Boolean)
            : [];
          if (entryNum) {
            campos.push({
              label,
              entryId: `entry.${entryNum}`,
              type,
              options,
            });
          }
        }
      }
    } catch {
      // fallback abaixo
    }
  }

  const acharCampo = (regex: RegExp) => campos.find((c) => regex.test(c.label)) || null;
  const campoData = acharCampo(/data\s+do\s+relat/i) || campos.find((c) => c.type === 9) || null;
  const campoModalidade = acharCampo(/modalidade/i);
  const campoChefia = acharCampo(/chefia/i);
  const campoRelatorio = acharCampo(/relat[oó]rio\s+das\s+atividades/i);
  const campoAceite = acharCampo(/termo\s+de\s+aceite/i);

  const est: EstruturaFormParseada = {
    fbzx: fbzxMatch?.[1] || '',
    dlut: dlutMatch?.[1] || String(Date.now()),
    emailVerificado: emailMatch?.[1] || 'flavio@camaraitapoa.sc.gov.br',
    entryData: campoData?.entryId || null,
    entryModalidade: campoModalidade?.entryId || null,
    entryChefia: campoChefia?.entryId || null,
    entryRelatorio: campoRelatorio?.entryId || null,
    entryAceite: campoAceite?.entryId || null,
    opcoesChefia: campoChefia?.options || [],
    opcoesModalidade: campoModalidade?.options || [],
    opcaoAceite: campoAceite?.options?.[0] || 'Concordo.',
    campos,
  };

  if (
    est.entryData &&
    est.entryModalidade &&
    est.entryChefia &&
    est.entryRelatorio &&
    est.entryAceite
  ) {
    salvarSchemaGoogleFormsCache({
      entryData: est.entryData,
      entryModalidade: est.entryModalidade,
      entryChefia: est.entryChefia,
      entryRelatorio: est.entryRelatorio,
      entryAceite: est.entryAceite,
      opcoesChefia: est.opcoesChefia,
      opcoesModalidade: est.opcoesModalidade,
      opcaoAceite: est.opcaoAceite,
      atualizadoEm: new Date().toISOString(),
    });
  }

  return est;
}

function mesclarSetCookiesNoCookieSalvo(
  res: Response,
  cookieAtual: string,
  persistir: boolean
): string {
  const hdrs = res.headers as Headers & { getSetCookie?: () => string[] };
  const setCookies = typeof hdrs.getSetCookie === 'function' ? hdrs.getSetCookie() : [];
  if (!setCookies.length) return cookieAtual;

  const mapa = new Map<string, string>();
  for (const parte of cookieAtual.split(';')) {
    const trimmed = parte.trim();
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      mapa.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim());
    }
  }

  let mudou = false;
  for (const sc of setCookies) {
    const par = sc.split(';')[0]?.trim() || '';
    const eq = par.indexOf('=');
    if (eq <= 0) continue;
    const nome = par.slice(0, eq).trim();
    const valor = par.slice(eq + 1).trim();
    if (!nome || valor === 'EXPIRED' || valor === 'deleted') continue;
    if (mapa.get(nome) !== valor) {
      mapa.set(nome, valor);
      mudou = true;
    }
  }

  if (!mudou) return cookieAtual;
  const atualizado = Array.from(mapa.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
  if (persistir) {
    salvarSegredoInterno(SETTING_FORMS_COOKIE, atualizado);
  }
  return atualizado;
}

function isHtmlTelaLoginGoogle(html: string): boolean {
  if (html.includes('FB_PUBLIC_LOAD_DATA_')) return false;
  return (
    html.includes('ServiceLogin') ||
    /Acesse a sua conta do Google/i.test(html) ||
    /Permita que o Google Formul[aá]rios acesse os cookies necess[aá]rios/i.test(html) ||
    /Sign in - Google Accounts/i.test(html)
  );
}

async function buscarViewFormAutenticado(
  cookieInicial: string,
  atualizarCookieSalvo: boolean
): Promise<
  | { ok: true; cookieAtualizado: string; estrutura: EstruturaFormParseada }
  | { ok: false; expirada: boolean; erro: string }
> {
  const res = await fetch(GOOGLE_FORMS_URL, {
    method: 'GET',
    redirect: 'manual',
    headers: {
      Cookie: cookieInicial,
      'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'pt-BR,pt;q=0.9',
    },
    signal: AbortSignal.timeout(15_000),
  });

  const cookieAtualizado = mesclarSetCookiesNoCookieSalvo(
    res,
    cookieInicial,
    atualizarCookieSalvo
  );

  const loc = res.headers.get('location') || '';
  if (res.status >= 300 && res.status < 400 && loc.includes('accounts.google.com')) {
    const erro =
      'Sessão Google expirada (redirecionou para login). Renove o Cookie/cURL de flavio@camaraitapoa.sc.gov.br.';
    if (atualizarCookieSalvo) marcarStatusSessaoForms('EXPIRADA', erro);
    return { ok: false, expirada: true, erro };
  }

  if (res.status === 401 || res.status === 403) {
    const erro = `Sessão Google expirada (HTTP ${res.status} — Google pediu login novamente). Renove o Cookie/cURL de flavio@camaraitapoa.sc.gov.br ou use o link pré-preenchido.`;
    if (atualizarCookieSalvo) marcarStatusSessaoForms('EXPIRADA', erro);
    return { ok: false, expirada: true, erro };
  }

  if (!res.ok) {
    return {
      ok: false,
      expirada: false,
      erro: `Google Forms retornou HTTP ${res.status}.`,
    };
  }

  const html = await res.text();
  if (isHtmlTelaLoginGoogle(html)) {
    const erro =
      'Sessão Google expirada (Google exibiu a tela de login/cookies). Renove o Cookie/cURL de flavio@camaraitapoa.sc.gov.br.';
    if (atualizarCookieSalvo) marcarStatusSessaoForms('EXPIRADA', erro);
    return { ok: false, expirada: true, erro };
  }

  const estrutura = extrairEstruturaDeHtml(html);
  if (estrutura.campos.length === 0) {
    return {
      ok: false,
      expirada: false,
      erro: 'Página carregada, mas não foi possível mapear os campos do formulário.',
    };
  }

  if (atualizarCookieSalvo) {
    marcarStatusSessaoForms('OK', null);
  }
  return { ok: true, cookieAtualizado, estrutura };
}

export async function testarSessaoGoogleForms(cookieOpcional?: string): Promise<{
  ok: boolean;
  emailDetectado?: string | null;
  camposEncontrados?: CampoFormParseado[];
  erro?: string;
}> {
  const usandoSalvo = cookieOpcional === undefined;
  const cookie = usandoSalvo
    ? (obterSegredoInterno(SETTING_FORMS_COOKIE) || '').trim()
    : extrairCookieDeEntradaUsuario(cookieOpcional);
  if (!cookie) {
    return {
      ok: false,
      erro: 'Sessão Google Forms ainda não configurada. Cole o Cookie autenticado de flavio@camaraitapoa.sc.gov.br.',
    };
  }

  try {
    const resultado = await buscarViewFormAutenticado(cookie, usandoSalvo);
    if (!resultado.ok) {
      return { ok: false, erro: resultado.erro };
    }
    return {
      ok: true,
      emailDetectado: resultado.estrutura.emailVerificado,
      camposEncontrados: resultado.estrutura.campos,
    };
  } catch (err) {
    return {
      ok: false,
      erro: err instanceof Error ? err.message : 'Erro ao acessar Google Forms.',
    };
  }
}

export async function verificarEManterSessaoGoogleForms(): Promise<void> {
  const statusAtual = obterStatusSessaoForms();
  if (!statusAtual.configurada || statusAtual.status !== 'OK') return;
  const cookie = (obterSegredoInterno(SETTING_FORMS_COOKIE) || '').trim();
  if (!cookie) return;

  const resultado = await buscarViewFormAutenticado(cookie, true);
  if (!resultado.ok && resultado.expirada) {
    await enviarPushParaTodosDispositivos({
      title: 'Sessão do Google Forms expirou',
      body: 'Renove o cURL do Forms no painel ou envie hoje pelo link pré-preenchido em 2 cliques.',
      url: '/?modulo=relatorio-diario',
      tag: 'forms-sessao-expirada',
    });
  }
}

export async function enviarRelatorioAoGoogleForms(
  relatorioId: number
): Promise<RelatorioDiarioRegistro> {
  const rel = obterRelatorioDiarioPorId(relatorioId);
  if (!rel) throw new Error('Relatório diário não encontrado.');
  if (!rel.textoRelatorio.trim()) {
    throw new Error('O texto do relatório está vazio.');
  }

  const cookieSalvo = (obterSegredoInterno(SETTING_FORMS_COOKIE) || '').trim();
  if (!cookieSalvo) {
    const msg =
      'Cookie da sessão Google (flavio@camaraitapoa.sc.gov.br) não configurado. Configure na seção "Sessão Google Forms" ou use o botão de envio manual.';
    atualizarStatusRelatorioDiario({
      id: rel.id,
      status: 'ERRO_ENVIO',
      erroEnvio: msg,
    });
    await enviarPushParaTodosDispositivos({
      title: 'Relatório Diário pendente de envio',
      body: 'Configure a sessão Google Forms ou envie com 1 clique no painel.',
      url: '/?modulo=relatorio-diario',
      tag: `relatorio-erro-${rel.dataIso}`,
    });
    throw new Error(msg);
  }

  try {
    const view = await buscarViewFormAutenticado(cookieSalvo, true);
    if (!view.ok) {
      throw new Error(view.erro);
    }

    const est = view.estrutura;
    if (!est.entryData || !est.entryModalidade || !est.entryChefia || !est.entryRelatorio || !est.entryAceite) {
      throw new Error(
        `Campos do formulário não mapeados completamente (encontrados: ${est.campos.map((c) => c.label).join(', ') || 'nenhum'}).`
      );
    }

    const [yyyy, mm, dd] = rel.dataIso.split('-');
    const chefiaValor = resolverOpcaoDropdown(
      rel.chefiaImediata || 'Presidente',
      est.opcoesChefia
    );
    const aceiteValor = est.opcaoAceite || 'Concordo.';

    const body = new URLSearchParams();
    // E-mail verificado obrigatório da organização — SEM marcar "Enviar cópia das respostas para o meu e-mail" (emailReceipt omitido!)
    body.append('emailAddress', est.emailVerificado || 'flavio@camaraitapoa.sc.gov.br');
    body.append(`${est.entryData}_year`, yyyy);
    body.append(`${est.entryData}_month`, String(Number(mm)));
    body.append(`${est.entryData}_day`, String(Number(dd)));
    body.append(est.entryModalidade, rel.modalidade);
    body.append(`${est.entryModalidade}_sentinel`, '');
    body.append(est.entryChefia, chefiaValor);
    body.append(est.entryRelatorio, rel.textoRelatorio.trim());
    body.append(est.entryAceite, aceiteValor);
    body.append(`${est.entryAceite}_sentinel`, '');
    body.append('fvv', '1');
    body.append('pageHistory', '0');
    if (est.fbzx) body.append('fbzx', est.fbzx);
    if (est.dlut) body.append('dlut', est.dlut);

    const postRes = await fetch(GOOGLE_FORMS_RESPONSE_URL, {
      method: 'POST',
      headers: {
        Cookie: view.cookieAtualizado,
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: GOOGLE_FORMS_URL,
        Origin: 'https://docs.google.com',
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept-Language': 'pt-BR,pt;q=0.9',
      },
      body: body.toString(),
      signal: AbortSignal.timeout(20_000),
    });

    mesclarSetCookiesNoCookieSalvo(postRes, view.cookieAtualizado, true);

    if (postRes.status === 401 || postRes.status === 403) {
      const msgExp = `Sessão Google expirada ao enviar (HTTP ${postRes.status}). Renove o Cookie/cURL de flavio@camaraitapoa.sc.gov.br.`;
      marcarStatusSessaoForms('EXPIRADA', msgExp);
      throw new Error(msgExp);
    }

    const respHtml = await postRes.text();
    const sucesso =
      postRes.ok &&
      /(resposta\s+foi\s+registrada|response\s+has\s+been\s+recorded|freebirdFormviewerViewResponseConfirmationMessage|Sua\s+resposta)/i.test(
        respHtml
      );

    if (!sucesso) {
      throw new Error(
        `Google Forms não confirmou o registro da resposta (HTTP ${postRes.status}).`
      );
    }

    marcarStatusSessaoForms('OK', null);

    const atualizado = atualizarStatusRelatorioDiario({
      id: rel.id,
      status: 'ENVIADO',
      enviadoEm: new Date().toISOString(),
      erroEnvio: null,
    })!;

    // Limpa automaticamente as anotações temporárias do expediente após envio confirmado
    limparNotasDiaRelatorio(rel.dataIso);

    await enviarPushParaTodosDispositivos({
      title: 'Relatório Diário enviado com sucesso',
      body: `Registrado no Google Forms (${rel.dataIso.split('-').reverse().join('/')}, ${rel.modalidade}).`,
      url: '/?modulo=relatorio-diario',
      tag: `relatorio-ok-${rel.dataIso}`,
    });

    return atualizado;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro desconhecido ao enviar ao Google Forms.';
    atualizarStatusRelatorioDiario({
      id: rel.id,
      status: 'ERRO_ENVIO',
      erroEnvio: msg,
    });
    await enviarPushParaTodosDispositivos({
      title: 'Falha ao enviar Relatório Diário',
      body: msg,
      url: '/?modulo=relatorio-diario',
      tag: `relatorio-err-${rel.dataIso}`,
    });
    throw err;
  }
}
