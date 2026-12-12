import {
  copiarModeloGoogleDocComFallback,
  descobrirMaiorNumeroParecerNaPastaDrive,
  executeWithBackoff,
  exportarGoogleDocComoPdfBuffer,
  getDocsClient,
  salvarPdfNaPastaDoDrive,
  validarPastaDrive,
} from '@/services/google-drive';
import {
  atualizarSequencialAno,
  gravarAuditLog,
  listarCargosJaUtilizadosParecer,
  listarPessoasNomeadasParaExoneracao,
  listarPareceresAguardandoAssinatura,
  listarPareceresRH,
  listarPastasAnuaisParecer,
  marcarParecerAguardandoAssinatura,
  marcarParecerAssinadoNoDrive,
  marcarParecerAssinaturaRecusada,
  obterParecerRHPorId,
  obterPastaAnoParecer,
  obterSetting,
  obterUltimoSequencialAno,
  registrarParecerRH,
  salvarPastaAnoParecer,
} from '@/services/db';
import {
  baixarPdfAssinadoDoSGAD,
  consultarDocumentoSGAD,
  criarPedidoAssinaturaFlavioSGAD,
  obterUrlPublicaDocumentoSGAD,
} from '@/services/itapoa-sign';
import {
  extrairIdPastaDrive,
  formatarCPF,
  formatarNumeroParecer,
  obterDataAtualPartesSP,
} from '@/lib/text-utils';
import type { ParecerRHRegistro, TipoParecerRH } from '@/core/types';

let sincronizandoAssinaturas = false;
let monitorInterval: ReturnType<typeof setInterval> | null = null;

export function garantirMonitorAssinaturasAtivo(): void {
  if (monitorInterval) return;
  monitorInterval = setInterval(() => {
    sincronizarAssinaturasPendentesPareceres().catch((err) => {
      console.error('Aviso no monitor automático de assinaturas:', err);
    });
  }, 15_000);
}

function encerrarMonitorSeVazio(): void {
  const pendentes = listarPareceresAguardandoAssinatura();
  if (pendentes.length === 0 && monitorInterval) {
    clearInterval(monitorInterval);
    monitorInterval = null;
  }
}

export async function sincronizarAssinaturasPendentesPareceres(): Promise<{
  verificados: number;
  concluidosAgora: number;
}> {
  const pendentes = listarPareceresAguardandoAssinatura();
  if (pendentes.length === 0) {
    encerrarMonitorSeVazio();
    return { verificados: 0, concluidosAgora: 0 };
  }

  garantirMonitorAssinaturasAtivo();

  if (sincronizandoAssinaturas) {
    return { verificados: pendentes.length, concluidosAgora: 0 };
  }

  sincronizandoAssinaturas = true;
  let concluidosAgora = 0;

  try {
    for (const p of pendentes) {
      if (!p.sgadDocId) continue;
      try {
        const st = await consultarDocumentoSGAD(p.sgadDocId);

        if (st.status === 'ASSINADO' && st.caminhoPdfAtual) {
          // 1) Baixa o PDF assinado diretamente em memória (sem salvar arquivo em disco na VPS)
          const pdfAssinadoBuffer = await baixarPdfAssinadoDoSGAD(
            st.caminhoPdfAtual
          );

          // 2) Salva o PDF assinado na mesma pasta anual do Google Drive onde ficou o Google Docs
          const nomePdfAssinado = `${p.docTitle} - Assinado.pdf`;
          const salvoDrive = await salvarPdfNaPastaDoDrive({
            folderId: p.folderId,
            nomeArquivo: nomePdfAssinado,
            pdfBuffer: pdfAssinadoBuffer,
          });

          // 3) Registra o arquivo do Drive no banco SQLite
          marcarParecerAssinadoNoDrive({
            id: p.id,
            pdfDriveId: salvoDrive.fileId,
            pdfDriveUrl: salvoDrive.fileUrl,
            pdfNome: nomePdfAssinado,
          });

          gravarAuditLog({
            usuario: 'itapoa-sign',
            modulo: 'PARECER_RH',
            acao: 'PARECER_ASSINADO_ARQUIVADO_DRIVE',
            detalhes: `${p.numero} • Salvo no Drive: ${nomePdfAssinado} (${salvoDrive.fileId})`,
          });

          concluidosAgora++;
        } else if (st.status === 'RECUSADO') {
          marcarParecerAssinaturaRecusada(p.id);
          gravarAuditLog({
            usuario: 'itapoa-sign',
            modulo: 'PARECER_RH',
            acao: 'PARECER_ASSINATURA_RECUSADA',
            detalhes: `${p.numero} • Documento SGAD #${p.sgadDocId} recusado`,
          });
        }
      } catch (err) {
        console.error(
          `Erro ao sincronizar assinatura do parecer ${p.numero} (SGAD #${p.sgadDocId}):`,
          err
        );
      }
    }
  } finally {
    sincronizandoAssinaturas = false;
    encerrarMonitorSeVazio();
  }

  return { verificados: pendentes.length, concluidosAgora };
}

export async function aprovarParecerParaAssinatura(params: {
  parecerId: number;
  usuario: string;
}): Promise<{
  parecer: ParecerRHRegistro;
  sgadWebUrl: string;
}> {
  const parecer = obterParecerRHPorId(params.parecerId);
  if (!parecer) {
    throw new Error('Parecer não encontrado.');
  }

  // 1) Exporta a versão atual do Google Docs (já com suas conferências/edições) para PDF em memória
  const pdfBuffer = await exportarGoogleDocComoPdfBuffer(parecer.docId);

  // 2) Envia o PDF em memória para o Itapoá Sign na mesma VPS solicitando assinatura de Flavio de Souza Ferreira
  const { sgadDocId, sgadWebUrl } = await criarPedidoAssinaturaFlavioSGAD({
    descricao: parecer.docTitle,
    nomeArquivoPdf: `${parecer.docTitle}.pdf`,
    pdfBuffer,
  });

  // 3) Marca como aguardando assinatura e inicia o monitor automático de retorno
  const atualizado = marcarParecerAguardandoAssinatura(parecer.id, sgadDocId);
  garantirMonitorAssinaturasAtivo();

  return {
    parecer: atualizado || parecer,
    sgadWebUrl,
  };
}

export async function obterEstadoInicialParecerRH() {
  // Se houver pareceres aguardando assinatura, sincroniza automaticamente antes de devolver a lista
  if (listarPareceresAguardandoAssinatura().length > 0) {
    await sincronizarAssinaturasPendentesPareceres();
  }

  const hoje = obterDataAtualPartesSP();
  const anoAtual = hoje.ano;
  const pastaAno = obterPastaAnoParecer(anoAtual);

  let ultimoSeq = obterUltimoSequencialAno(anoAtual);
  if (pastaAno?.folderId) {
    const maiorNoDrive = await descobrirMaiorNumeroParecerNaPastaDrive(
      pastaAno.folderId,
      anoAtual
    );
    if (maiorNoDrive > ultimoSeq) {
      atualizarSequencialAno(anoAtual, maiorNoDrive);
      ultimoSeq = maiorNoDrive;
    }
  }

  const proximoSequencial = ultimoSeq + 1;
  const proximoNumero = formatarNumeroParecer(proximoSequencial, anoAtual);

  return {
    anoAtual,
    dataHojeExtenso: hoje.extenso,
    pastaAnoAtual: pastaAno,
    pastasAnuais: listarPastasAnuaisParecer(),
    ultimoSequencial: ultimoSeq,
    proximoSequencial,
    proximoNumero,
    itapoaSignBaseUrl: obterUrlPublicaDocumentoSGAD(0).replace(/\/documentos\/0$/, ''),
    historico: listarPareceresRH(80),
    pessoasNomeadas: listarPessoasNomeadasParaExoneracao(),
    cargosUsados: listarCargosJaUtilizadosParecer(),
  };
}

export class PastaAnoNaoConfiguradaError extends Error {
  public readonly ano: number;
  constructor(ano: number) {
    super(
      `A pasta do Google Drive para o ano ${ano} ainda não está configurada. Informe o link ou ID da pasta do ano ${ano}.`
    );
    this.ano = ano;
  }
}

export async function emitirParecerRH(params: {
  nome: string;
  cpf: string;
  tipo: TipoParecerRH;
  cargo?: string;
  sequencialManual?: number;
  pastaAnoLinkOuId?: string;
  usuario: string;
}): Promise<ParecerRHRegistro> {
  const hoje = obterDataAtualPartesSP();
  const ano = hoje.ano;
  const dataExtenso = hoje.extenso;

  const nomeLimpo = params.nome.trim().replace(/\s+/g, ' ');
  const cpfFormatado = formatarCPF(params.cpf);
  const cargoLimpo = (params.cargo || '').trim();

  if (nomeLimpo.length < 3) {
    throw new Error('Informe o nome completo do servidor.');
  }
  if (cargoLimpo.length < 3) {
    throw new Error('Informe o cargo (selecione na lista ou digite).');
  }
  if (cpfFormatado.replace(/\D/g, '').length !== 11) {
    throw new Error('Informe um CPF válido com 11 dígitos.');
  }

  let pastaAno = obterPastaAnoParecer(ano);
  if (params.pastaAnoLinkOuId) {
    const extraido = extrairIdPastaDrive(params.pastaAnoLinkOuId);
    if (!extraido) {
      throw new Error(
        'Não foi possível identificar um ID válido a partir do link/ID da pasta informado.'
      );
    }
    const validada = await validarPastaDrive(extraido);
    salvarPastaAnoParecer(ano, validada.id, validada.name, params.usuario);
    pastaAno = obterPastaAnoParecer(ano);
  }

  if (!pastaAno?.folderId) {
    throw new PastaAnoNaoConfiguradaError(ano);
  }

  let ultimoSeq = obterUltimoSequencialAno(ano);
  const maiorNoDrive = await descobrirMaiorNumeroParecerNaPastaDrive(
    pastaAno.folderId,
    ano
  );
  if (maiorNoDrive > ultimoSeq) {
    atualizarSequencialAno(ano, maiorNoDrive);
    ultimoSeq = maiorNoDrive;
  }

  const sequencial =
    params.sequencialManual && params.sequencialManual > 0
      ? params.sequencialManual
      : ultimoSeq + 1;

  const numero = formatarNumeroParecer(sequencial, ano);

  const isNomeacao = params.tipo === 'NOMEACAO';
  const processoMaiusculo = isNomeacao ? 'NOMEAÇÃO' : 'EXONERAÇÃO';
  const tipoTitulo = isNomeacao ? 'Nomeação' : 'Exoneração';
  const tipoMinuscula = isNomeacao ? 'nomeação' : 'exoneração';

  const templateDocId = obterSetting('PARECER_TEMPLATE_DOC_ID');
  const docTitle = `Parecer Controle Interno ${numero} - ${tipoTitulo} - ${nomeLimpo}`;

  const { docId, docUrl } = await copiarModeloGoogleDocComFallback({
    templateDocId,
    titulo: docTitle,
    folderId: pastaAno.folderId,
  });

  const docs = await getDocsClient();
  const requests: Array<{
    replaceAllText: {
      containsText: { text: string; matchCase: boolean };
      replaceText: string;
    };
  }> = [];

  if (!cargoLimpo) {
    requests.push({
      replaceAllText: {
        containsText: { text: ' ao cargo de <<Cargo>>', matchCase: true },
        replaceText: '',
      },
    });
    requests.push({
      replaceAllText: {
        containsText: { text: '<<Cargo>>', matchCase: true },
        replaceText: '—',
      },
    });
  } else {
    requests.push({
      replaceAllText: {
        containsText: { text: '<<Cargo>>', matchCase: true },
        replaceText: cargoLimpo,
      },
    });
  }

  requests.push(
    {
      replaceAllText: {
        containsText: { text: '<<Nome>>', matchCase: true },
        replaceText: nomeLimpo,
      },
    },
    {
      replaceAllText: {
        containsText: { text: '<<CPF>>', matchCase: true },
        replaceText: cpfFormatado,
      },
    },
    {
      replaceAllText: {
        containsText: { text: '<<Processo>>', matchCase: true },
        replaceText: processoMaiusculo,
      },
    },
    {
      replaceAllText: {
        containsText: { text: '<<Data>>', matchCase: true },
        replaceText: dataExtenso,
      },
    },
    {
      replaceAllText: {
        containsText: { text: '<<minúscula>>', matchCase: true },
        replaceText: tipoMinuscula,
      },
    },
    {
      replaceAllText: {
        containsText: { text: '<<Número>>', matchCase: true },
        replaceText: numero,
      },
    }
  );

  await executeWithBackoff(() =>
    docs.documents.batchUpdate({
      documentId: docId,
      requestBody: { requests },
    })
  );

  return registrarParecerRH({
    ano,
    sequencial,
    numero,
    tipo: params.tipo,
    nomeServidor: nomeLimpo,
    cpf: cpfFormatado,
    cargo: cargoLimpo,
    dataExtenso,
    folderId: pastaAno.folderId,
    docId,
    docTitle,
    docUrl,
    emitidoPor: params.usuario,
  });
}
