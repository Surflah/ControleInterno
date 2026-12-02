import {
  copiarModeloGoogleDocComFallback,
  descobrirMaiorNumeroParecerNaPastaDrive,
  executeWithBackoff,
  getDocsClient,
  validarPastaDrive,
} from '@/services/google-drive';
import {
  atualizarSequencialAno,
  listarPareceresRH,
  listarPastasAnuaisParecer,
  obterPastaAnoParecer,
  obterSetting,
  obterUltimoSequencialAno,
  registrarParecerRH,
  salvarPastaAnoParecer,
} from '@/services/db';
import {
  extrairIdPastaDrive,
  formatarCPF,
  formatarNumeroParecer,
  obterDataAtualPartesSP,
} from '@/lib/text-utils';
import type { ParecerRHRegistro, TipoParecerRH } from '@/core/types';

export async function obterEstadoInicialParecerRH() {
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
    historico: listarPareceresRH(80),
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
  if (cpfFormatado.replace(/\D/g, '').length !== 11) {
    throw new Error('Informe um CPF válido com 11 dígitos.');
  }

  // 1) Verifica ou configura a pasta do ano no Google Drive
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

  // 2) Calcula o próximo número sequencial do ano (sincronizando com o Drive)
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

  // 3) Copia o documento modelo para a pasta do ano
  const { docId, docUrl } = await copiarModeloGoogleDocComFallback({
    templateDocId,
    titulo: docTitle,
    folderId: pastaAno.folderId,
  });

  // 4) Preenche os placeholders no Google Docs
  const docs = await getDocsClient();
  const requests: Array<{
    replaceAllText: {
      containsText: { text: string; matchCase: boolean };
      replaceText: string;
    };
  }> = [];

  if (!cargoLimpo) {
    // Quando Cargo não é informado, ajusta o texto corrido para não sobrar "ao cargo de , conforme"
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

  // 5) Persiste registro no banco SQLite e avança o contador anual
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
