import {
  atualizarStatusRelatorioDiario,
  coletarAtividadesReaisDoDia,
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
const MODELOS_RELATORIO = ['gemini-flash-latest', 'gemini-flash-lite-latest'] as const;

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
          if (entryNum) {
            campos.push({
              label,
              entryId: `entry.${entryNum}`,
              type,
            });
          }
        }
      }
    } catch {
      // fallback abaixo via regex
    }
  }

  const achar = (regex: RegExp) =>
    campos.find((c) => regex.test(c.label))?.entryId || null;

  return {
    fbzx: fbzxMatch?.[1] || '',
    dlut: dlutMatch?.[1] || String(Date.now()),
    emailVerificado: emailMatch?.[1] || 'flavio@camaraitapoa.sc.gov.br',
    entryData: achar(/data\s+do\s+relat/i) || campos.find((c) => c.type === 9)?.entryId || null,
    entryModalidade: achar(/modalidade/i),
    entryChefia: achar(/chefia/i),
    entryRelatorio: achar(/relat[oó]rio\s+das\s+atividades/i),
    entryAceite: achar(/termo\s+de\s+aceite/i),
    campos,
  };
}

export async function testarSessaoGoogleForms(cookieOpcional?: string): Promise<{
  ok: boolean;
  emailDetectado?: string | null;
  camposEncontrados?: CampoFormParseado[];
  erro?: string;
}> {
  const cookie =
    cookieOpcional !== undefined
      ? extrairCookieDeEntradaUsuario(cookieOpcional)
      : (obterSegredoInterno(SETTING_FORMS_COOKIE) || '').trim();
  if (!cookie) {
    return {
      ok: false,
      erro: 'Sessão Google Forms ainda não configurada. Cole o Cookie autenticado de flavio@camaraitapoa.sc.gov.br.',
    };
  }

  try {
    const res = await fetch(GOOGLE_FORMS_URL, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        Cookie: cookie,
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(15_000),
    });

    const loc = res.headers.get('location') || '';
    if (res.status >= 300 && res.status < 400 && loc.includes('accounts.google.com')) {
      return {
        ok: false,
        erro: 'Sessão Google expirada ou inválida (redirecionou para login). Atualize o Cookie de flavio@camaraitapoa.sc.gov.br.',
      };
    }

    if (!res.ok) {
      return { ok: false, erro: `Google Forms retornou HTTP ${res.status}.` };
    }

    const html = await res.text();
    if (html.includes('ServiceLogin') && !html.includes('FB_PUBLIC_LOAD_DATA_')) {
      return {
        ok: false,
        erro: 'Google pediu login. Renove o Cookie autenticado de flavio@camaraitapoa.sc.gov.br.',
      };
    }

    const est = extrairEstruturaDeHtml(html);
    if (est.campos.length === 0) {
      return {
        ok: false,
        erro: 'Página carregada, mas não foi possível mapear os campos do formulário.',
      };
    }

    return {
      ok: true,
      emailDetectado: est.emailVerificado,
      camposEncontrados: est.campos,
    };
  } catch (err) {
    return {
      ok: false,
      erro: err instanceof Error ? err.message : 'Erro ao acessar Google Forms.',
    };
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

  const cookie = (obterSegredoInterno(SETTING_FORMS_COOKIE) || '').trim();
  if (!cookie) {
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
    const viewRes = await fetch(GOOGLE_FORMS_URL, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        Cookie: cookie,
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
      signal: AbortSignal.timeout(15_000),
    });

    const loc = viewRes.headers.get('location') || '';
    if (viewRes.status >= 300 && viewRes.status < 400 && loc.includes('accounts.google.com')) {
      throw new Error('Sessão Google expirada (login exigido). Atualize o Cookie.');
    }

    const html = await viewRes.text();
    const est = extrairEstruturaDeHtml(html);

    if (!est.entryData || !est.entryModalidade || !est.entryChefia || !est.entryRelatorio || !est.entryAceite) {
      throw new Error(
        `Campos do formulário não mapeados completamente (encontrados: ${est.campos.map((c) => c.label).join(', ') || 'nenhum'}).`
      );
    }

    const [yyyy, mm, dd] = rel.dataIso.split('-');
    const body = new URLSearchParams();
    // E-mail verificado obrigatório da organização — SEM marcar "Enviar cópia das respostas para o meu e-mail" (emailReceipt omitido!)
    body.append('emailAddress', 'flavio@camaraitapoa.sc.gov.br');
    body.append(`${est.entryData}_year`, yyyy);
    body.append(`${est.entryData}_month`, String(Number(mm)));
    body.append(`${est.entryData}_day`, String(Number(dd)));
    body.append(est.entryModalidade, rel.modalidade);
    body.append(est.entryChefia, rel.chefiaImediata || 'Presidente');
    body.append(est.entryRelatorio, rel.textoRelatorio.trim());
    body.append(est.entryAceite, 'Concordo.');
    body.append('fvv', '1');
    body.append('pageHistory', '0');
    if (est.fbzx) body.append('fbzx', est.fbzx);
    if (est.dlut) body.append('dlut', est.dlut);

    const postRes = await fetch(GOOGLE_FORMS_RESPONSE_URL, {
      method: 'POST',
      headers: {
        Cookie: cookie,
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: GOOGLE_FORMS_URL,
        Origin: 'https://docs.google.com',
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
      body: body.toString(),
      signal: AbortSignal.timeout(20_000),
    });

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
