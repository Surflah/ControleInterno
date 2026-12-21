import { gmail_v1 } from 'googleapis';
import {
  getGmailClient,
  moverArquivoEntrePastasNoDrive,
  salvarArquivoGenericoNaPastaDoDrive,
  validarPastaDrive,
  verificarConexaoGmail,
} from '@/services/google-drive';
import {
  classificarDocumentoArquivoGeral,
  extrairTokensAssinaturaDocumento,
  obterAnoAtualSP,
  obterCatalogoPastasDrive,
  obterChaveGeminiConfigurada,
  resolverOuCriarCaminhoNoDrive,
} from '@/services/arquivo-geral-classifier';
import {
  atualizarDestinoItemArquivoGeral,
  gravarAuditLog,
  listarItensArquivoGeral,
  listarMemoriaIAArquivoGeral,
  listarPastasCriadasArquivoGeral,
  obterItemArquivoGeralPorId,
  obterSegredoInterno,
  registrarItemArquivoGeral,
  salvarMemoriaIAArquivoGeral,
  salvarSegredoInterno,
  verificarAttachmentJaArquivado,
} from '@/services/db';
import { extrairIdPastaDrive } from '@/lib/text-utils';

const GMAIL_LABEL_ARQUIVADO = 'Arquivado-UCI';
const INTERVALO_MINUTOS_COMERCIAL = 60; // 1 em 1 hora (Seg-Sex, 08:00 às 17:00)
const DESCRICAO_AGENDA_COMERCIAL = 'Seg a Sex, das 08h às 17h (a cada 1h)';

const MAPA_DIA_SEMANA: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const fmtHoraSP = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function obterDiaHoraSP(data = new Date()): {
  diaSemana: number;
  hora: number;
  minuto: number;
} {
  const partes = fmtHoraSP.formatToParts(data);
  const wk = partes.find((p) => p.type === 'weekday')?.value || 'Sun';
  const hr = Number(partes.find((p) => p.type === 'hour')?.value || '0');
  const mn = Number(partes.find((p) => p.type === 'minute')?.value || '0');
  return {
    diaSemana: MAPA_DIA_SEMANA[wk] ?? 0,
    hora: hr,
    minuto: mn,
  };
}

export function estaEmHorarioComercialSP(data = new Date()): boolean {
  const { diaSemana, hora, minuto } = obterDiaHoraSP(data);
  if (diaSemana < 1 || diaSemana > 5) return false;
  if (hora < 8 || hora > 17) return false;
  if (hora === 17 && minuto > 10) return false;
  return true;
}

export function calcularProximaExecucaoComercial(agora = new Date()): Date {
  const candidato = new Date(agora.getTime());
  candidato.setUTCMinutes(0, 5, 0);
  while (candidato.getTime() <= agora.getTime() + 1000) {
    candidato.setTime(candidato.getTime() + 3600_000);
  }

  for (let i = 0; i < 120; i++) {
    const { diaSemana, hora } = obterDiaHoraSP(candidato);
    if (diaSemana >= 1 && diaSemana <= 5 && hora >= 8 && hora <= 17) {
      return candidato;
    }
    candidato.setTime(candidato.getTime() + 3600_000);
  }
  return candidato;
}

interface DaemonState {
  timer: ReturnType<typeof setTimeout> | null;
  iniciado: boolean;
  proximaVerificacaoEm: string | null;
  emExecucao: boolean;
  ultimaVerificacaoEm: string | null;
  ultimoErro: string | null;
  totalCiclos: number;
}

const g = globalThis as unknown as { __uciArquivoDaemon?: DaemonState };
if (!g.__uciArquivoDaemon) {
  g.__uciArquivoDaemon = {
    timer: null,
    iniciado: false,
    proximaVerificacaoEm: null,
    emExecucao: false,
    ultimaVerificacaoEm: null,
    ultimoErro: null,
    totalCiclos: 0,
  };
}

function getDaemonState(): DaemonState {
  return g.__uciArquivoDaemon!;
}

export function isAutomacaoArquivoGeralHabilitada(): boolean {
  const val = obterSegredoInterno('ARQUIVO_GERAL_ATIVO');
  return val !== '0'; // Ativo por padrão assim que o Gmail estiver autorizado!
}

export function definirAutomacaoArquivoGeralAtiva(ativa: boolean): void {
  salvarSegredoInterno('ARQUIVO_GERAL_ATIVO', ativa ? '1' : '0');
  const st = getDaemonState();
  if (!ativa) {
    if (st.timer) {
      clearTimeout(st.timer);
      st.timer = null;
    }
    st.iniciado = false;
    st.proximaVerificacaoEm = null;
    return;
  }
  agendarProximoCicloComercial();
}

export function obterStartEpochArquivoGeral(): number {
  const salvo = obterSegredoInterno('ARQUIVO_GERAL_START_EPOCH');
  if (salvo && /^\d+$/.test(salvo)) {
    return Number(salvo);
  }
  // Inicializa com 2 horas atrás no primeiro uso para não reprocessar anos antigos
  const inicial = Math.floor(Date.now() / 1000) - 2 * 3600;
  salvarSegredoInterno('ARQUIVO_GERAL_START_EPOCH', String(inicial));
  return inicial;
}

export function definirDataCorteInicialArquivoGeral(dataIsoOuEpoch: string): void {
  if (/^\d{9,12}$/.test(dataIsoOuEpoch.trim())) {
    salvarSegredoInterno('ARQUIVO_GERAL_START_EPOCH', dataIsoOuEpoch.trim());
    return;
  }
  const ms = Date.parse(dataIsoOuEpoch);
  if (!Number.isNaN(ms)) {
    salvarSegredoInterno(
      'ARQUIVO_GERAL_START_EPOCH',
      String(Math.floor(ms / 1000))
    );
  }
}

function agendarProximoCicloComercial(): void {
  const st = getDaemonState();
  if (st.timer) {
    clearTimeout(st.timer);
    st.timer = null;
  }

  if (!isAutomacaoArquivoGeralHabilitada()) {
    st.proximaVerificacaoEm = null;
    return;
  }

  const proxima = calcularProximaExecucaoComercial(new Date());
  st.proximaVerificacaoEm = proxima.toISOString();
  const restanteMs = Math.max(5_000, proxima.getTime() - Date.now());
  // Dorme até o horário alvo (limitado a blocos de 6h para tolerar ajustes de relógio do SO)
  const esperaMs = Math.min(restanteMs, 6 * 3600_000);

  st.timer = setTimeout(async () => {
    st.timer = null;
    if (!isAutomacaoArquivoGeralHabilitada()) {
      st.proximaVerificacaoEm = null;
      return;
    }

    if (Date.now() < proxima.getTime() - 2_000) {
      agendarProximoCicloComercial();
      return;
    }

    if (estaEmHorarioComercialSP(new Date())) {
      try {
        await executarCicloArquivamentoAutomaticoGmail({
          origem: 'HORARIO_COMERCIAL_1H',
        });
      } catch (err) {
        console.error('Erro no ciclo horário comercial Arquivo Geral:', err);
      }
    }

    agendarProximoCicloComercial();
  }, esperaMs);
}

export function iniciarDaemonArquivoGeral(): void {
  const st = getDaemonState();
  if (st.iniciado) return;
  st.iniciado = true;

  agendarProximoCicloComercial();
}

async function obterOuCriarLabelGmail(gmail: gmail_v1.Gmail): Promise<string> {
  const list = await gmail.users.labels.list({ userId: 'me' });
  const existente = (list.data.labels || []).find(
    (l) => (l.name || '').toLowerCase() === GMAIL_LABEL_ARQUIVADO.toLowerCase()
  );
  if (existente?.id) return existente.id;

  const criado = await gmail.users.labels.create({
    userId: 'me',
    requestBody: {
      name: GMAIL_LABEL_ARQUIVADO,
      labelListVisibility: 'labelShow',
      messageListVisibility: 'show',
    },
  });
  return criado.data.id!;
}

interface AnexoExtraidoMeta {
  partId: string;
  attachmentId: string;
  filename: string;
  mimeType: string;
  size: number;
  isInlineImage: boolean;
}

const EXTENSOES_VALIDAS = /\.(pdf|odt|docx|doc|xlsx|xls|ods|pptx|csv|txt|zip|rar|7z|xml|html)$/i;

function coletarAnexosDePartes(
  parts: gmail_v1.Schema$MessagePart[] | undefined,
  acumulador: AnexoExtraidoMeta[] = []
): AnexoExtraidoMeta[] {
  if (!parts) return acumulador;

  for (const part of parts) {
    const filename = (part.filename || '').trim();
    const attachmentId = part.body?.attachmentId;
    const mimeType = part.mimeType || 'application/octet-stream';
    const size = part.body?.size || 0;

    const headers = part.headers || [];
    const disp =
      headers
        .find((h) => (h.name || '').toLowerCase() === 'content-disposition')
        ?.value?.toLowerCase() || '';
    const hasContentId = headers.some(
      (h) => (h.name || '').toLowerCase() === 'content-id'
    );

    const isImagemAssinaturaOuInline =
      mimeType.startsWith('image/') &&
      (disp.includes('inline') ||
        hasContentId ||
        /^(?:image\d*|img_\d+|outlook-[a-z0-9_-]+|assinatura|logo[_-]?.*)\.(?:png|jpe?g|gif|bmp|webp)$/i.test(
          filename
        ));

    if (filename && attachmentId && !isImagemAssinaturaOuInline) {
      // Aceita documentos oficiais (.pdf, .odt, .docx, planilhas, etc.) e fotos/imagens reais anexadas explicitamente (Content-Disposition: attachment)
      if (EXTENSOES_VALIDAS.test(filename) || size >= 4096) {
        acumulador.push({
          partId: part.partId || filename,
          attachmentId,
          filename,
          mimeType,
          size,
          isInlineImage: false,
        });
      }
    }

    if (part.parts && part.parts.length > 0) {
      coletarAnexosDePartes(part.parts, acumulador);
    }
  }

  return acumulador;
}

function extrairResumoTextoEmail(
  payload: gmail_v1.Schema$MessagePart | undefined
): string {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return Buffer.from(payload.body.data, 'base64url')
      .toString('utf-8')
      .slice(0, 1500);
  }
  for (const p of payload.parts || []) {
    const achou = extrairResumoTextoEmail(p);
    if (achou) return achou;
  }
  return '';
}

export async function executarCicloArquivamentoAutomaticoGmail(params?: {
  origem?: string;
  maxMensagens?: number;
}): Promise<{
  executado: boolean;
  mensagensAnalisadas: number;
  arquivosArquivados: number;
  pastasCriadasNestaRodada: number;
  erro?: string;
}> {
  const st = getDaemonState();
  if (st.emExecucao) {
    return {
      executado: false,
      mensagensAnalisadas: 0,
      arquivosArquivados: 0,
      pastasCriadasNestaRodada: 0,
      erro: 'Já existe uma verificação em andamento.',
    };
  }

  const gmailConn = await verificarConexaoGmail();
  if (!gmailConn.autorizado) {
    st.ultimoErro = gmailConn.erro || 'Gmail ainda não autorizado.';
    return {
      executado: false,
      mensagensAnalisadas: 0,
      arquivosArquivados: 0,
      pastasCriadasNestaRodada: 0,
      erro: st.ultimoErro,
    };
  }

  st.emExecucao = true;
  let mensagensAnalisadas = 0;
  let arquivosArquivados = 0;
  let pastasCriadasNestaRodada = 0;

  try {
    const gmail = await getGmailClient();
    const labelId = await obterOuCriarLabelGmail(gmail);
    const startEpoch = obterStartEpochArquivoGeral();

    // Duas buscas combinadas: no Gmail, -label:<nome> filtra por conversa (thread),
    // o que escondia respostas (Re:) com novos anexos dentro de threads já marcadas.
    const [resSemLabel, resRecentes] = await Promise.all([
      gmail.users.messages.list({
        userId: 'me',
        q: `has:attachment -label:${GMAIL_LABEL_ARQUIVADO} -in:trash -in:spam after:${startEpoch}`,
        maxResults: params?.maxMensagens || 25,
      }),
      gmail.users.messages.list({
        userId: 'me',
        q: 'has:attachment -in:trash -in:spam newer_than:14d',
        maxResults: 60,
      }),
    ]);

    const mapaStubs = new Map<string, gmail_v1.Schema$Message>();
    for (const m of [...(resSemLabel.data.messages || []), ...(resRecentes.data.messages || [])]) {
      if (m.id && !mapaStubs.has(m.id)) {
        mapaStubs.set(m.id, m);
      }
    }

    // Processa do mais antigo para o mais novo (ordem aproximada do Gmail é mais novo primeiro)
    const msgStubs = Array.from(mapaStubs.values()).reverse();
    const anoPadrao = obterAnoAtualSP();

    for (const stub of msgStubs) {
      if (!stub.id) continue;

      // Checa labelIds e internalDate da MENSAGEM INDIVIDUAL (barato, format: 'minimal')
      const minimalRes = await gmail.users.messages.get({
        userId: 'me',
        id: stub.id,
        format: 'minimal',
      });
      const minLabels = minimalRes.data.labelIds || [];
      if (minLabels.includes(labelId)) {
        continue;
      }
      if (minimalRes.data.internalDate) {
        const msgEpoch = Math.floor(Number(minimalRes.data.internalDate) / 1000);
        if (msgEpoch < startEpoch) {
          continue;
        }
      }

      mensagensAnalisadas++;

      const msgRes = await gmail.users.messages.get({
        userId: 'me',
        id: stub.id,
        format: 'full',
      });

      const msg = msgRes.data;
      const headers = msg.payload?.headers || [];
      const getHeader = (name: string) =>
        headers.find((h) => (h.name || '').toLowerCase() === name.toLowerCase())
          ?.value || '';

      const assunto = getHeader('Subject') || '(Sem assunto)';
      const remetente = getHeader('From') || '';
      const dataEmail = msg.internalDate
        ? new Date(Number(msg.internalDate)).toISOString()
        : new Date().toISOString();
      const anoEmail = msg.internalDate
        ? new Date(Number(msg.internalDate)).getFullYear()
        : anoPadrao;

      const corpoResumo =
        extrairResumoTextoEmail(msg.payload) || msg.snippet || '';
      const anexos = coletarAnexosDePartes(
        msg.payload?.parts ? msg.payload.parts : msg.payload ? [msg.payload] : []
      );

      if (anexos.length === 0) {
        // Marca com a label para não reconsultar mensagem que só tinha assinatura inline
        await gmail.users.messages.modify({
          userId: 'me',
          id: stub.id,
          requestBody: { addLabelIds: [labelId] },
        });
        continue;
      }

      const nomesTodosAnexos = anexos.map((a) => a.filename);
      let todosAnexosSalvos = true;

      for (let idx = 0; idx < anexos.length; idx++) {
        const anexo = anexos[idx];
        const attachmentKey = `${stub.id}::${idx}::${anexo.filename}`;

        if (verificarAttachmentJaArquivado(attachmentKey)) {
          continue;
        }

        try {
          const attRes = await gmail.users.messages.attachments.get({
            userId: 'me',
            messageId: stub.id,
            id: anexo.attachmentId,
          });

          const rawBase64 = attRes.data.data;
          if (!rawBase64) continue;
          const fileBuffer = Buffer.from(rawBase64, 'base64url');

          const irmaos = nomesTodosAnexos.filter((_, i) => i !== idx);

          const decisao = await classificarDocumentoArquivoGeral({
            nomeArquivo: anexo.filename,
            mimeType: anexo.mimeType,
            buffer: fileBuffer,
            assuntoEmail: assunto,
            remetenteEmail: remetente,
            corpoEmailResumo: corpoResumo,
            anoPadrao: anoEmail || anoPadrao,
            nomesAnexosIrmaos: irmaos,
          });

          const caminhoResolvido = await resolverOuCriarCaminhoNoDrive({
            baseFolderId: decisao.baseFolderId,
            caminhoBase: decisao.caminhoBase,
            subpastas: decisao.subpastas,
            motivoArquivo: anexo.filename,
            categoria: decisao.categoria,
          });

          if (caminhoResolvido.criouAlgumaPasta) {
            pastasCriadasNestaRodada++;
          }

          const salvoDrive = await salvarArquivoGenericoNaPastaDoDrive({
            folderId: caminhoResolvido.folderIdFinal,
            nomeArquivo: anexo.filename,
            mimeType: anexo.mimeType,
            fileBuffer,
          });

          registrarItemArquivoGeral({
            gmailMessageId: stub.id,
            gmailThreadId: msg.threadId || null,
            attachmentKey,
            assuntoEmail: assunto,
            remetenteEmail: remetente,
            dataEmail,
            nomeArquivo: anexo.filename,
            mimeType: anexo.mimeType,
            categoria: decisao.categoria,
            metodoClassificacao: decisao.metodo,
            justificativa: decisao.justificativa,
            caminhoPastaDrive: caminhoResolvido.caminhoCompletoFinal,
            folderIdDrive: caminhoResolvido.folderIdFinal,
            fileIdDrive: salvoDrive.fileId,
            fileUrlDrive: salvoDrive.fileUrl,
            pastaNovaCriada: caminhoResolvido.criouAlgumaPasta,
          });

          arquivosArquivados++;
        } catch (err) {
          todosAnexosSalvos = false;
          console.error(
            `Erro ao arquivar anexo "${anexo.filename}" do e-mail ${stub.id}:`,
            err
          );
        }
      }

      if (todosAnexosSalvos) {
        await gmail.users.messages.modify({
          userId: 'me',
          id: stub.id,
          requestBody: {
            addLabelIds: [labelId],
            removeLabelIds: ['UNREAD'],
          },
        });
      }
    }

    st.ultimaVerificacaoEm = new Date().toISOString();
    st.ultimoErro = null;
    st.totalCiclos += 1;

    if (arquivosArquivados > 0) {
      gravarAuditLog({
        usuario: 'robo-arquivo-geral',
        modulo: 'ARQUIVO_GERAL_IA',
        acao: 'CICLO_ARQUIVAMENTO_CONCLUIDO',
        detalhes: `${arquivosArquivados} arquivo(s) arquivado(s) em ${mensagensAnalisadas} e-mail(s) | ${pastasCriadasNestaRodada} pasta(s) criada(s)`,
      });
    }

    return {
      executado: true,
      mensagensAnalisadas,
      arquivosArquivados,
      pastasCriadasNestaRodada,
    };
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Falha ao verificar caixa do Gmail.';
    st.ultimoErro = msg;
    st.ultimaVerificacaoEm = new Date().toISOString();
    return {
      executado: false,
      mensagensAnalisadas,
      arquivosArquivados,
      pastasCriadasNestaRodada,
      erro: msg,
    };
  } finally {
    st.emExecucao = false;
  }
}

export async function arquivarUploadAvulsoArquivoGeral(params: {
  nomeArquivo: string;
  mimeType: string;
  buffer: Buffer;
  assuntoContexto?: string;
  usuario: string;
}) {
  const anoPadrao = obterAnoAtualSP();
  const decisao = await classificarDocumentoArquivoGeral({
    nomeArquivo: params.nomeArquivo,
    mimeType: params.mimeType,
    buffer: params.buffer,
    assuntoEmail: params.assuntoContexto || 'Envio Manual / Teste de Classificação',
    remetenteEmail: params.usuario,
    corpoEmailResumo: '',
    anoPadrao,
    nomesAnexosIrmaos: [],
  });

  const caminhoResolvido = await resolverOuCriarCaminhoNoDrive({
    baseFolderId: decisao.baseFolderId,
    caminhoBase: decisao.caminhoBase,
    subpastas: decisao.subpastas,
    motivoArquivo: params.nomeArquivo,
    categoria: decisao.categoria,
  });

  const salvo = await salvarArquivoGenericoNaPastaDoDrive({
    folderId: caminhoResolvido.folderIdFinal,
    nomeArquivo: params.nomeArquivo,
    mimeType: params.mimeType,
    fileBuffer: params.buffer,
  });

  const item = registrarItemArquivoGeral({
    gmailMessageId: `manual-${Date.now()}`,
    gmailThreadId: null,
    attachmentKey: `manual::${Date.now()}::${params.nomeArquivo}`,
    assuntoEmail: params.assuntoContexto || 'Envio Manual no Painel',
    remetenteEmail: params.usuario,
    dataEmail: new Date().toISOString(),
    nomeArquivo: params.nomeArquivo,
    mimeType: params.mimeType,
    categoria: decisao.categoria,
    metodoClassificacao: decisao.metodo,
    justificativa: decisao.justificativa,
    caminhoPastaDrive: caminhoResolvido.caminhoCompletoFinal,
    folderIdDrive: caminhoResolvido.folderIdFinal,
    fileIdDrive: salvo.fileId,
    fileUrlDrive: salvo.fileUrl,
    pastaNovaCriada: caminhoResolvido.criouAlgumaPasta,
  });

  return item;
}

export async function moverItemEEnsinarIA(params: {
  itemId: number;
  novoBaseFolderIdOuLink: string;
  subpastasExtras?: string;
  categoriaPersonalizada?: string;
  descricaoPadraoMemoria?: string;
  memorizarParaFuturos: boolean;
}): Promise<void> {
  const item = obterItemArquivoGeralPorId(params.itemId);
  if (!item) {
    throw new Error('Registro do arquivo não encontrado.');
  }

  const extraidoId = extrairIdPastaDrive(params.novoBaseFolderIdOuLink);
  if (!extraidoId) {
    throw new Error('Informe um link ou ID válido de pasta do Google Drive.');
  }

  const catalogo = await obterCatalogoPastasDrive();
  const itemCat = catalogo.find((c) => c.id === extraidoId);
  let caminhoBase = itemCat?.caminho || '';
  if (!caminhoBase) {
    const validada = await validarPastaDrive(extraidoId);
    caminhoBase = validada.name;
  }

  const subpastas = (params.subpastasExtras || '')
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  const destino = await resolverOuCriarCaminhoNoDrive({
    baseFolderId: extraidoId,
    caminhoBase,
    subpastas,
    motivoArquivo: item.nomeArquivo,
    categoria: params.categoriaPersonalizada || item.categoria,
  });

  await moverArquivoEntrePastasNoDrive({
    fileId: item.fileIdDrive,
    antigoFolderId: item.folderIdDrive,
    novoFolderId: destino.folderIdFinal,
  });

  const novaCategoria = (
    params.categoriaPersonalizada || item.categoria
  ).toUpperCase();

  atualizarDestinoItemArquivoGeral({
    id: item.id,
    categoria: novaCategoria,
    caminhoPastaDrive: destino.caminhoCompletoFinal,
    folderIdDrive: destino.folderIdFinal,
    justificativa: `Movido e ensinado manualmente para ${destino.caminhoCompletoFinal}.`,
  });

  if (params.memorizarParaFuturos) {
    const tokens = extrairTokensAssinaturaDocumento(
      item.nomeArquivo,
      item.assuntoEmail
    );
    const assinatura = tokens.slice(0, 5).join('_') || novaCategoria;
    const subTemplate = subpastas
      .map((s) => (/^20\d{2}$/.test(s) ? '{ano}' : s))
      .join('/');

    salvarMemoriaIAArquivoGeral({
      assinaturaPadrao: assinatura,
      palavrasChave: tokens.join(' '),
      descricaoTipo:
        params.descricaoPadraoMemoria?.trim() ||
        `Regra ensinada a partir de "${item.nomeArquivo}"`,
      exemploArquivo: item.nomeArquivo,
      categoria: novaCategoria,
      caminhoDestinoTemplate: [
        caminhoBase,
        ...(subTemplate ? [subTemplate] : []),
      ].join('/'),
      baseFolderId: extraidoId,
      subpastaTemplate: subTemplate,
      origem: 'ENSINADO_HUMANO',
      confianca: 1.0,
    });
  }
}

export async function obterPainelArquivoGeral() {
  iniciarDaemonArquivoGeral();
  const st = getDaemonState();
  const gmailStatus = await verificarConexaoGmail();
  const geminiAtiva = Boolean(obterChaveGeminiConfigurada());
  const startEpoch = obterStartEpochArquivoGeral();
  const catalogo = await obterCatalogoPastasDrive();

  return {
    automacaoAtiva: isAutomacaoArquivoGeralHabilitada(),
    intervaloMinutos: INTERVALO_MINUTOS_COMERCIAL,
    agendaDescricao: DESCRICAO_AGENDA_COMERCIAL,
    emHorarioComercialAgora: estaEmHorarioComercialSP(new Date()),
    proximaVerificacaoEm: st.proximaVerificacaoEm,
    emExecucaoAgora: st.emExecucao,
    ultimaVerificacaoEm: st.ultimaVerificacaoEm,
    ultimoErro: st.ultimoErro,
    totalCiclos: st.totalCiclos,
    processandoAPartirDe: new Date(startEpoch * 1000).toISOString(),
    gmailStatus,
    geminiAtiva,
    itensArquivados: listarItensArquivoGeral(200),
    pastasCriadas: listarPastasCriadasArquivoGeral(120),
    memoriaIA: listarMemoriaIAArquivoGeral(120),
    catalogoPastas: catalogo,
  };
}
