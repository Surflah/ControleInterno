import JSZip from 'jszip';
import { extractText } from 'unpdf';
import { drive_v3 } from 'googleapis';
import {
  normalizarNomeChave,
  obterDataAtualPartesSP,
  removerAcentos,
} from '@/lib/text-utils';
import { executeWithBackoff, getDriveClient } from '@/services/google-drive';
import {
  incrementarUsoMemoriaIA,
  listarMemoriaIAArquivoGeral,
  obterSegredoInterno,
  registrarPastaCriadaArquivoGeral,
  salvarMemoriaIAArquivoGeral,
} from '@/services/db';
import type {
  ArquivoMemoriaIARegistro,
  MetodoClassificacaoArquivo,
} from '@/core/types';

/**
 * Mapeamento das pastas-base OFICIAIS verificadas diretamente no Google Drive de arquivo@camaraitapoa.sc.gov.br.
 * Evita o erro do Google Workspace Studio que criava pastas duplicadas literais como "Meu drive", "Ordinárias" ou "Compartilhados Comigo".
 */
export const PASTAS_OFICIAIS_ARQUIVO = {
  PLO_BASE: {
    id: '1i1RRixtPyAlRzMyBsEOAF-xIXnPGPiPb',
    caminho: 'Legislativo/Projetos/Projetos de Leis Ordinários',
  },
  PLC_BASE: {
    id: '1iRolbEKyrVgh46NfiXdYaa2WM6cH8edk',
    caminho: 'Legislativo/Projetos/Projetos de Leis Complementares',
  },
  PR_BASE: {
    id: '15E06_Mf-SQpWaMOAhEZYAJVJSVanVv5T',
    caminho: 'Legislativo/Projetos/Projetos de Resolução',
  },
  PELO_BASE: {
    id: '1zCfSO0ZGWFmH-ENxKpVhWbHNIuMjHDqj',
    caminho: 'Legislativo/Projetos/Projeto Emenda a Lei Orgânica',
  },
  PROJETOS_DECRETO_BASE: {
    id: '192jfS3QIVEEjIrFr-2Qc5kCeDvYe27vC',
    caminho: 'Legislativo/Projetos/Projetos Decreto',
  },
  ATAS_BASE: {
    id: '1XrlxhOSp0agBbtzhAd-FZmfLm258hNJO',
    caminho: 'Legislativo/Atas',
  },
  OFICIOS_BASE: {
    id: '1CsZPve4M872iFWnnQzgNpxcZVqinaD6t',
    caminho: 'Legislativo/Ofícios',
  },
  INDICACOES_BASE: {
    id: '1WRk9_jwVB7IPyLmTOYWZ07I27UxNAMup',
    caminho: 'Legislativo/Indicações',
  },
  PORTARIAS_BASE: {
    id: '1HOt-FWDJ2PGyt03qoWBTc40r7Szmuzbl',
    caminho: 'Legislativo/Portarias',
  },
  REQUERIMENTOS_BASE: {
    id: '1qDSSmrrHMXZkf97iGM1V3ZGIfCfqL6eU',
    caminho: 'Legislativo/Requerimentos',
  },
  MOCOES_BASE: {
    id: '16K7lcFcis0Y3DGDcsG2Z_X8Rznk8vx2j',
    caminho: 'Legislativo/Moções',
  },
  DECRETOS_LEG_BASE: {
    id: '1cjgIT6stjOBayGEyIuzhmPNtkQiSGhjU',
    caminho: 'Legislativo/Decretos/Decretos do Legislativo',
  },
  RESOLUCOES_BASE: {
    id: '13dD6DCepgy64Sl_PZYezw2HwRqv4LW8K',
    caminho: 'Legislativo/Resoluções',
  },
  PAUTAS_BASE: {
    id: '158xp8JWgA_-cLyxPiu2IVSVoMIdDlwsk',
    caminho: 'Legislativo/Pautas',
  },
  INSTRUCAO_NORMATIVA_BASE: {
    id: '1siOGPRMrY6ZfqPrXbW_O6tIf9Hc2vrns',
    caminho: 'Legislativo/Instrução Normativa',
  },
  TERMO_USO_BASE: {
    id: '1_OV4jQTZiG5s9kMfGIGyxBNdbsxIxNH5',
    caminho: 'Administrativo/Patrimônio/Termo de responsabilidade/Temos de uso',
  },
  TERMO_RESP_TI_BASE: {
    id: '13IM8rhzDSK-auoOZ4VOa7vMReRXCC87-',
    caminho: 'Administrativo/Tecnologia da Informação/termo de responsabilidade',
  },
  TERMO_DEVOLUCAO_BASE: {
    id: '1gHJBbtB76MksG-AqrRl0OYedqPvLF14v',
    caminho: 'Administrativo/Patrimônio/Termo de responsabilidade/Termo de devolução',
  },
  EMAIL_ADMIN_BASE: {
    id: '1WIH4J5OuwlLQ9Ylg-uR-6iuF8-4lzqOR',
    caminho: 'Compartilhados Comigo/Comprovante de e.mail',
  },
  EMAIL_LEG_BASE: {
    id: '1TG4sKNLjICV2uAlLxwn6wadvQqEjc-yb',
    caminho: 'Legislativo/Assinaturas',
  },
  ESCOLA_LEGISLATIVO_BASE: {
    id: '1YaN8lYr2SPADxWEMa7J_TQcF8NHdm0Ly',
    caminho: 'Escola do Legislativo',
  },
  ADMIN_COMPRAS_BASE: {
    id: '12cpU45KlOxPFnVyiCmPmVIqWt34JauW3',
    caminho: 'Administrativo/Compras',
  },
  ADMIN_LICITACAO_BASE: {
    id: '1baxYzVVZZ2i-89d4M_tW7uoyhuX2Ntxr',
    caminho: 'Administrativo/Licitação',
  },
  ADMIN_CONTABILIDADE_BASE: {
    id: '11SMsX2LMLQfdwxzfDS4E0f6VtvW8BFVj',
    caminho: 'Administrativo/Contabilidade',
  },
  ADMIN_RH_BASE: {
    id: '1HJwIU54WVXQq13NH_ERtzOMu3I5dLwrj',
    caminho: 'Administrativo/Recursos Humanos',
  },
  ADMIN_DIARIAS_BASE: {
    id: '1w656-ODkAtMm4RBHzmLL4vd0BReQoU77',
    caminho: 'Administrativo/Diárias',
  },
  ADMIN_PATRIMONIO_BASE: {
    id: '18S6cdFt2eRcNqd4NwfcBrw5kpSni_gB8',
    caminho: 'Administrativo/Patrimônio',
  },
  ADMIN_TI_BASE: {
    id: '1sIw5UJl7G-ac-cfXTAomUbuyY_f6tq2D',
    caminho: 'Administrativo/Tecnologia da Informação',
  },
  ADMIN_OUTROS_BASE: {
    id: '1pA1DqLxRWloqHsYSkJqKpaoeop73MdMs',
    caminho: 'Administrativo/Outros',
  },
  CONTROLE_INTERNO_BASE: {
    id: '1fdDYBm2MVO7J3Z38Mk7VeFr_-qsPVYys',
    caminho: 'Controle Interno',
  },
  SECRETARIA_CONTRATOS_BASE: {
    id: '1sOS9HXjSmFlCtG34mV-8_WgBOJHahYj9',
    caminho: 'Secretaria Geral/Contratos',
  },
  MP_TJ_TCE_BASE: {
    id: '19N7GsTa6VJg21gGykXPw0GJNJHNPX7VB',
    caminho: 'MP ; TJ; TCE',
  },
} as const;

export interface ContextoAnexoParaClassificar {
  nomeArquivo: string;
  mimeType: string;
  buffer: Buffer;
  assuntoEmail: string;
  remetenteEmail: string;
  corpoEmailResumo: string;
  anoPadrao: number;
  nomesAnexosIrmaos: string[];
}

export interface DecisaoClassificacao {
  categoria: string;
  metodo: MetodoClassificacaoArquivo;
  baseFolderId: string;
  caminhoBase: string;
  subpastas: string[]; // ex: ["2026", "PLO 83-2026"]
  justificativa: string;
  confianca: number;
  salvarNaMemoria?: {
    assinaturaPadrao: string;
    palavrasChave: string;
    descricaoTipo: string;
    subpastaTemplate: string;
  };
}

// ======================= 1. EXTRAÇÃO DE TEXTO EM MEMÓRIA (.PDF, .ODT, .DOCX) =======================

export async function extrairTextoDocumentoEmMemoria(
  nomeArquivo: string,
  mimeType: string,
  buffer: Buffer
): Promise<string> {
  const lower = nomeArquivo.toLowerCase();
  try {
    if (lower.endsWith('.pdf') || mimeType.includes('pdf')) {
      const copy = new Uint8Array(buffer);
      const { text } = await extractText(copy, { mergePages: false });
      return (text || []).slice(0, 3).join('\n').slice(0, 3500);
    }

    if (
      lower.endsWith('.odt') ||
      mimeType.includes('opendocument.text')
    ) {
      const zip = await JSZip.loadAsync(buffer);
      const contentXml = await zip.file('content.xml')?.async('string');
      if (contentXml) {
        return limparXmlParaTexto(contentXml).slice(0, 3500);
      }
    }

    if (
      lower.endsWith('.docx') ||
      mimeType.includes('wordprocessingml.document')
    ) {
      const zip = await JSZip.loadAsync(buffer);
      const docXml = await zip.file('word/document.xml')?.async('string');
      if (docXml) {
        return limparXmlParaTexto(docXml).slice(0, 3500);
      }
    }

    if (lower.endsWith('.txt') || mimeType.startsWith('text/')) {
      return buffer.toString('utf-8').slice(0, 3500);
    }
  } catch (err) {
    console.warn(`Aviso ao extrair texto de ${nomeArquivo}:`, err);
  }
  return '';
}

function limparXmlParaTexto(xml: string): string {
  return xml
    .replace(/<\/(?:text:p|text:h|w:p|table:table-row)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

// ======================= 2. UTILITÁRIOS DE EXTRAÇÃO DE ANO E NÚMERO DE PROJETO =======================

function normalizarAnoCurto(anoRaw: string, fallbackAno: number): number {
  const n = Number(anoRaw);
  if (anoRaw.length === 4 && n >= 1990 && n <= 2100) return n;
  if (anoRaw.length === 2 && n >= 19 && n <= 99) return 2000 + n;
  return fallbackAno;
}

function normalizarParaBusca(s: string): string {
  return removerAcentos(s)
    .toLowerCase()
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extrairAnoGeral(texto: string, fallbackAno: number): number {
  const limpo = texto.replace(/[_]+/g, ' ');
  const matches = limpo.match(/\b(20[1-3]\d)\b/g);
  if (matches && matches.length > 0) {
    return Number(matches[0]);
  }
  return fallbackAno;
}

interface RefProjeto {
  tipo: 'PLO' | 'PLC';
  numero: string;
  ano: number;
}

function extrairReferenciaPloOuPlc(
  fontes: string[],
  fallbackAno: number
): RefProjeto | null {
  const padrões: Array<{ tipo: 'PLC' | 'PLO'; regex: RegExp }> = [
    {
      tipo: 'PLC',
      regex:
        /\b(?:PLC|P\.?\s*L\.?\s*C\.?|PROJETO\s+DE\s+LEI\s+COMPLEMENTAR)\s*(?:N[º°.]?\s*)?0*(\d{1,4})(?:\s*(?:\/|-|_|\.|DE|\s)\s*(20\d{2}|\d{2}))?\b/iu,
    },
    {
      tipo: 'PLO',
      regex:
        /\b(?:PLO|P\.?\s*L\.?\s*O\.?|PROJETO\s+DE\s+LEI\s+ORDIN[ÁA]RIA|PROJETO\s+DE\s+LEI(?!\s+COMPLEMENTAR))\s*(?:N[º°.]?\s*)?0*(\d{1,4})(?:\s*(?:\/|-|_|\.|DE|\s)\s*(20\d{2}|\d{2}))?\b/iu,
    },
  ];

  for (const fonteRaw of fontes) {
    if (!fonteRaw) continue;
    const fonte = fonteRaw.replace(/[_]+/g, ' ');
    for (const p of padrões) {
      const m = fonte.match(p.regex);
      if (m) {
        const numero = String(Number(m[1]));
        const ano = m[2]
          ? normalizarAnoCurto(m[2], fallbackAno)
          : extrairAnoGeral(fonte, fallbackAno);
        return { tipo: p.tipo, numero, ano };
      }
    }
  }
  return null;
}

// ======================= 3. DETECÇÃO DE COMPROVANTE DE E-MAIL (ADMIN vs LEGISLATIVO) =======================

function isArquivoComprovanteEmail(
  nomeArquivo: string,
  textoExtraido: string
): boolean {
  const nomeSemAcento = normalizarParaBusca(nomeArquivo);
  if (
    /^(?:e-?mail\s+de\s+|gmail\s*-\s*|comprovante\s+de\s+e-?mail)/i.test(
      nomeSemAcento
    )
  ) {
    return true;
  }
  // PDF impresso do Gmail com cabeçalho típico no topo
  const topo = removerAcentos(textoExtraido.slice(0, 500)).toLowerCase();
  if (
    nomeSemAcento.endsWith('.pdf') &&
    topo.includes('mensagem') &&
    topo.includes('arquivo@camaraitapoa.sc.gov.br') &&
    /solicitacao de assinatura|encaminha|fwd:|re:/i.test(topo) &&
    !/parecer\s+de\s+controle\s+interno|projeto\s+de\s+lei\s+n|portaria\s+n/i.test(
      nomeSemAcento
    )
  ) {
    return true;
  }
  return false;
}

function classificarNaturezaEmailComprovante(
  ctx: ContextoAnexoParaClassificar,
  textoExtraido: string
): 'ADMINISTRATIVO' | 'LEGISLATIVO' {
  const combinado = normalizarParaBusca(
    [
      ctx.nomeArquivo,
      ctx.assuntoEmail,
      ...ctx.nomesAnexosIrmaos,
      textoExtraido.slice(0, 1200),
    ].join(' | ')
  );

  // Sinais fortemente administrativos (Termos de Uso/Devolução/Responsabilidade, Compras, Contratos, Licitação, RH administrativo, Banco, Patrimônio)
  const regexAdmin =
    /\b(termo\s+de\s+uso|termo\s+de\s+devolucao|termo\s+de\s+responsabilidade|patr\.?\s*\d+|patrimonio|notebook|processo\s+administrativo|compra|licitacao|pregao|dispensa|inexigibilidade|contrato\s+administrativo|aditivo\s+contrato|justificativa\s+de\s+preco|margem\s+consignavel|tempo\s+de\s+contribuicao|rescisao|banco\s+do\s+brasil|caixa\s+economica|cincatarina|amunesc|atestado\s+de\s+capacidade|estagio|estagiari[oa]|diaria|prestacao\s+de\s+contas\s+de\s+diaria|nota\s+fiscal|empenho)\b/i;

  const regexLeg =
    /\b(plo|plc|projeto\s+de\s+lei|projeto\s+de\s+decreto|decreto\s+legislativo|projeto\s+de\s+resolucao|emenda\s+a\s+lei\s+organica|indicacao|mocao|requerimento|ata\s+n|reuniao\s+ordinaria|reuniao\s+extraordinaria|sessao\s+ordinaria|sessao\s+extraordinaria|comissoes\s+permanentes|parecer\s+(?:n\s*\.?\s*)?\d+|oficio\s+(?:n\s*\.?\s*)?\d+|portaria\s+(?:n\s*\.?\s*)?\d+|pauta|subemenda)\b/i;

  const temAdmin = regexAdmin.test(combinado);
  const temLeg = regexLeg.test(combinado);

  if (temAdmin && !temLeg) return 'ADMINISTRATIVO';
  if (temLeg && !temAdmin) return 'LEGISLATIVO';

  // Desempate: se o próprio nome do arquivo de e-mail fala em Termo / Contrato / Compra -> Administrativo
  const nomeProprio = normalizarParaBusca(ctx.nomeArquivo);
  if (regexAdmin.test(nomeProprio)) return 'ADMINISTRATIVO';
  if (regexLeg.test(nomeProprio)) return 'LEGISLATIVO';

  return 'ADMINISTRATIVO';
}

// ======================= 4. MOTOR DETERMINÍSTICO DAS 20 REGRAS OFICIAIS =======================

export function aplicarRegrasDeterministicas(
  ctx: ContextoAnexoParaClassificar,
  textoExtraido: string
): DecisaoClassificacao | null {
  const nome = ctx.nomeArquivo;
  const nomeNorm = normalizarParaBusca(nome);
  const assuntoNorm = normalizarParaBusca(ctx.assuntoEmail);
  const irmaosNorm = normalizarParaBusca(ctx.nomesAnexosIrmaos.join(' | '));
  const topoDocNorm = normalizarParaBusca(textoExtraido.slice(0, 1400));

  const ano = extrairAnoGeral(
    `${nome} ${ctx.assuntoEmail} ${textoExtraido.slice(0, 600)}`,
    ctx.anoPadrao
  );

  // REGRA 0 (Prioridade Transversal): Tudo referente à Câmara Mirim -> Escola do Legislativo/{ano}/camara mirim
  if (
    /\b(camara\s+mirim|vereador(?:es|a|as)?\s+mirim|vereador(?:es)?\s+mirins|sessao\s+mirim|eleicao\s+mirim|eleicoes\s+mirins|legislativo\s+mirim)\b/i.test(
      `${nomeNorm} ${assuntoNorm} ${topoDocNorm.slice(0, 700)}`
    )
  ) {
    return {
      categoria: 'CAMARA_MIRIM',
      metodo: 'REGRA_EXATA',
      baseFolderId: PASTAS_OFICIAIS_ARQUIVO.ESCOLA_LEGISLATIVO_BASE.id,
      caminhoBase: PASTAS_OFICIAIS_ARQUIVO.ESCOLA_LEGISLATIVO_BASE.caminho,
      subpastas: [String(ano), 'camara mirim'],
      justificativa: 'Documento referente à Câmara Mirim → Escola do Legislativo/{ano}/camara mirim.',
      confianca: 0.99,
    };
  }

  // REGRA 1: Comprovantes de E-mail (email Administrativo vs email Legislativo)
  if (isArquivoComprovanteEmail(nome, textoExtraido)) {
    const natureza = classificarNaturezaEmailComprovante(ctx, textoExtraido);
    if (natureza === 'LEGISLATIVO') {
      return {
        categoria: 'EMAIL_LEGISLATIVO',
        metodo: 'REGRA_EXATA',
        baseFolderId: PASTAS_OFICIAIS_ARQUIVO.EMAIL_LEG_BASE.id,
        caminhoBase: PASTAS_OFICIAIS_ARQUIVO.EMAIL_LEG_BASE.caminho,
        subpastas: [String(ano)],
        justificativa: 'Comprovante de e-mail legislativo → Legislativo/Assinaturas/{ano}.',
        confianca: 0.96,
      };
    }
    return {
      categoria: 'EMAIL_ADMINISTRATIVO',
      metodo: 'REGRA_EXATA',
      baseFolderId: PASTAS_OFICIAIS_ARQUIVO.EMAIL_ADMIN_BASE.id,
      caminhoBase: PASTAS_OFICIAIS_ARQUIVO.EMAIL_ADMIN_BASE.caminho,
      subpastas: [String(ano)],
      justificativa:
        'Comprovante de e-mail administrativo → Compartilhados Comigo/Comprovante de e.mail/{ano}.',
      confianca: 0.95,
    };
  }

  // REGRA 2: Termos Administrativos (Termo de Devolução, Termo de Responsabilidade TI/E-mail, Termo de Uso Patrimônio)
  if (/\btermo[s]?\s+(?:de\s+)?devolucao\b/i.test(`${nomeNorm} ${topoDocNorm.slice(0, 350)}`)) {
    return {
      categoria: 'TERMO_DE_DEVOLUCAO',
      metodo: 'REGRA_EXATA',
      baseFolderId: PASTAS_OFICIAIS_ARQUIVO.TERMO_DEVOLUCAO_BASE.id,
      caminhoBase: PASTAS_OFICIAIS_ARQUIVO.TERMO_DEVOLUCAO_BASE.caminho,
      subpastas: [`Termo devolução ${ano}`],
      justificativa: `Termo de devolução patrimonial → Termo devolução ${ano}.`,
      confianca: 0.98,
    };
  }

  // Termo de responsabilidade de TI / E-mail oficial (mesmo quando escrito "Termo de Uso e Responsabilidade ao E-mail Oficial")
  if (
    /\btermo\b/i.test(`${nomeNorm} ${topoDocNorm.slice(0, 350)}`) &&
    /\b(e-?mail\s+oficial|conta\s+de\s+e-?mail|tecnologia\s+da\s+informacao|acesso\s+a[o]?\s+sistema|credenciais)\b/i.test(
      `${nomeNorm} ${assuntoNorm} ${topoDocNorm.slice(0, 500)}`
    )
  ) {
    return {
      categoria: 'TERMO_DE_RESPONSABILIDADE',
      metodo: 'REGRA_EXATA',
      baseFolderId: PASTAS_OFICIAIS_ARQUIVO.TERMO_RESP_TI_BASE.id,
      caminhoBase: PASTAS_OFICIAIS_ARQUIVO.TERMO_RESP_TI_BASE.caminho,
      subpastas: [String(ano)],
      justificativa:
        'Termo de responsabilidade de TI / e-mail oficial → Tecnologia da Informação/termo de responsabilidade/{ano}.',
      confianca: 0.98,
    };
  }

  if (/\btermo[s]?\s+(?:de\s+)?uso\b/i.test(`${nomeNorm} ${topoDocNorm.slice(0, 350)}`)) {
    return {
      categoria: 'TERMO_DE_USO',
      metodo: 'REGRA_EXATA',
      baseFolderId: PASTAS_OFICIAIS_ARQUIVO.TERMO_USO_BASE.id,
      caminhoBase: PASTAS_OFICIAIS_ARQUIVO.TERMO_USO_BASE.caminho,
      subpastas: [`Termos assinados ${ano}`],
      justificativa: `Termo de uso patrimonial → Termos assinados ${ano}.`,
      confianca: 0.98,
    };
  }

  if (
    /\btermo[s]?\s+de\s+responsabilidade\b/i.test(
      `${nomeNorm} ${topoDocNorm.slice(0, 350)}`
    )
  ) {
    return {
      categoria: 'TERMO_DE_RESPONSABILIDADE',
      metodo: 'REGRA_EXATA',
      baseFolderId: PASTAS_OFICIAIS_ARQUIVO.TERMO_RESP_TI_BASE.id,
      caminhoBase: PASTAS_OFICIAIS_ARQUIVO.TERMO_RESP_TI_BASE.caminho,
      subpastas: [String(ano)],
      justificativa:
        'Termo de responsabilidade → Tecnologia da Informação/termo de responsabilidade/{ano}.',
      confianca: 0.95,
    };
  }

  // REGRA 3: Histórico PLO / PLC, Parecer PLO / PLC, Emendas/Mensagens de PLO / PLC e próprio PLO / PLC
  const refProjeto = extrairReferenciaPloOuPlc(
    [nome, ctx.assuntoEmail, textoExtraido.slice(0, 900), irmaosNorm],
    ano
  );

  if (refProjeto) {
    const baseProj =
      refProjeto.tipo === 'PLC'
        ? PASTAS_OFICIAIS_ARQUIVO.PLC_BASE
        : PASTAS_OFICIAIS_ARQUIVO.PLO_BASE;
    const pastaProjeto = `${refProjeto.tipo} ${refProjeto.numero}-${refProjeto.ano}`;

    if (/\bhistorico\b/i.test(`${nomeNorm} ${topoDocNorm.slice(0, 250)}`)) {
      return {
        categoria:
          refProjeto.tipo === 'PLC' ? 'HISTORICO_PLC' : 'HISTORICO_PLO',
        metodo: 'REGRA_EXATA',
        baseFolderId: baseProj.id,
        caminhoBase: baseProj.caminho,
        subpastas: [String(refProjeto.ano), pastaProjeto],
        justificativa: `Histórico vinculado ao ${pastaProjeto}.`,
        confianca: 0.99,
      };
    }

    if (/\bparecer\b/i.test(`${nomeNorm} ${topoDocNorm.slice(0, 300)}`)) {
      return {
        categoria: refProjeto.tipo === 'PLC' ? 'PARECER_PLC' : 'PARECER_PLO',
        metodo: 'REGRA_EXATA',
        baseFolderId: baseProj.id,
        caminhoBase: baseProj.caminho,
        subpastas: [String(refProjeto.ano), pastaProjeto],
        justificativa: `Parecer vinculado ao ${pastaProjeto}.`,
        confianca: 0.99,
      };
    }

    // Se o próprio arquivo é o PLO/PLC, ou Emenda/Subemenda/Mensagem Modificativa/Redação Final referente a esse PLO/PLC
    if (
      /\b(plo|plc|projeto\s+de\s+lei|emenda|subemenda|mensagem\s+modificativa|substitutivo|redacao\s+final|anexo)\b/i.test(
        `${nomeNorm} ${topoDocNorm.slice(0, 350)}`
      ) &&
      !/^(?:oficio|ata|portaria|requerimento|indicacao|mocao)\b/i.test(nomeNorm)
    ) {
      return {
        categoria:
          refProjeto.tipo === 'PLC'
            ? 'PROJETO_LEI_COMPLEMENTAR'
            : 'PROJETO_LEI_ORDINARIA',
        metodo: 'REGRA_EXATA',
        baseFolderId: baseProj.id,
        caminhoBase: baseProj.caminho,
        subpastas: [String(refProjeto.ano), pastaProjeto],
        justificativa: `Documento integrante do processo legislativo ${pastaProjeto}.`,
        confianca: 0.97,
      };
    }
  }

  // REGRA 4: Decreto Legislativo / Projeto de Decreto Legislativo
  if (
    /\b(decreto\s+legislativo|projeto\s+de\s+decreto)\b/i.test(
      `${nomeNorm} ${topoDocNorm.slice(0, 400)}`
    )
  ) {
    return {
      categoria: 'DECRETO_LEGISLATIVO',
      metodo: 'REGRA_EXATA',
      baseFolderId: PASTAS_OFICIAIS_ARQUIVO.DECRETOS_LEG_BASE.id,
      caminhoBase: PASTAS_OFICIAIS_ARQUIVO.DECRETOS_LEG_BASE.caminho,
      subpastas: [String(ano)],
      justificativa:
        'Decreto Legislativo → Legislativo/Decretos/Decretos do Legislativo/{ano}.',
      confianca: 0.98,
    };
  }

  // REGRA 5: Ofício Resposta vs Ofício comum
  if (/\boficio\b/i.test(nomeNorm) || /^oficio\b/i.test(topoDocNorm)) {
    const isResposta =
      /\b(oficio[\s\-_]*resposta|resposta\s+ao\s+oficio|resp\.?\s+oficio|em\s+resposta\s+ao\s+oficio)\b/i.test(
        `${nomeNorm} ${assuntoNorm} ${topoDocNorm.slice(0, 600)}`
      );
    if (isResposta) {
      return {
        categoria: 'OFICIO_RESPOSTA',
        metodo: 'REGRA_EXATA',
        baseFolderId: PASTAS_OFICIAIS_ARQUIVO.OFICIOS_BASE.id,
        caminhoBase: PASTAS_OFICIAIS_ARQUIVO.OFICIOS_BASE.caminho,
        subpastas: [String(ano), 'Respostas'],
        justificativa: 'Ofício Resposta → Legislativo/Ofícios/{ano}/Respostas.',
        confianca: 0.98,
      };
    }
    return {
      categoria: 'OFICIO',
      metodo: 'REGRA_EXATA',
      baseFolderId: PASTAS_OFICIAIS_ARQUIVO.OFICIOS_BASE.id,
      caminhoBase: PASTAS_OFICIAIS_ARQUIVO.OFICIOS_BASE.caminho,
      subpastas: [String(ano)],
      justificativa: 'Ofício → Legislativo/Ofícios/{ano}.',
      confianca: 0.97,
    };
  }

  // REGRA 6: Ata (exceto Ata de Registro de Preços administrativa, que vai para Compras/Licitação via IA!)
  if (
    /\bata\b/i.test(nomeNorm) &&
    !/\bregistro\s+de\s+preco/i.test(`${nomeNorm} ${assuntoNorm} ${topoDocNorm}`)
  ) {
    return {
      categoria: 'ATA',
      metodo: 'REGRA_EXATA',
      baseFolderId: PASTAS_OFICIAIS_ARQUIVO.ATAS_BASE.id,
      caminhoBase: PASTAS_OFICIAIS_ARQUIVO.ATAS_BASE.caminho,
      subpastas: [String(ano)],
      justificativa: 'Ata Legislativa / Comissões → Legislativo/Atas/{ano}.',
      confianca: 0.97,
    };
  }

  // REGRA 7: Indicação
  if (/\bindicac(?:ao|oes)\b/i.test(nomeNorm) || /^indicacao\s+n/i.test(topoDocNorm)) {
    return {
      categoria: 'INDICACAO',
      metodo: 'REGRA_EXATA',
      baseFolderId: PASTAS_OFICIAIS_ARQUIVO.INDICACOES_BASE.id,
      caminhoBase: PASTAS_OFICIAIS_ARQUIVO.INDICACOES_BASE.caminho,
      subpastas: [String(ano)],
      justificativa: 'Indicação Parlamentar → Legislativo/Indicações/{ano}.',
      confianca: 0.98,
    };
  }

  // REGRA 8: Portaria (somente quando realmente for Portaria, sem confundir Processo de Nomeação/Rescisão avulso!)
  if (/\bportaria\b/i.test(nomeNorm) || /^portaria\s+n/i.test(topoDocNorm)) {
    return {
      categoria: 'PORTARIA',
      metodo: 'REGRA_EXATA',
      baseFolderId: PASTAS_OFICIAIS_ARQUIVO.PORTARIAS_BASE.id,
      caminhoBase: PASTAS_OFICIAIS_ARQUIVO.PORTARIAS_BASE.caminho,
      subpastas: [String(ano)],
      justificativa: 'Portaria → Legislativo/Portarias/{ano}.',
      confianca: 0.98,
    };
  }

  // REGRA 9: Requerimento
  if (/\brequerimento[s]?\b/i.test(nomeNorm) || /^requerimento\s+n/i.test(topoDocNorm)) {
    return {
      categoria: 'REQUERIMENTO',
      metodo: 'REGRA_EXATA',
      baseFolderId: PASTAS_OFICIAIS_ARQUIVO.REQUERIMENTOS_BASE.id,
      caminhoBase: PASTAS_OFICIAIS_ARQUIVO.REQUERIMENTOS_BASE.caminho,
      subpastas: [String(ano)],
      justificativa: 'Requerimento → Legislativo/Requerimentos/{ano}.',
      confianca: 0.98,
    };
  }

  // REGRA 10: Moção
  if (/\bmoc(?:ao|oes)\b/i.test(nomeNorm) || /^mocao\s+n/i.test(topoDocNorm)) {
    return {
      categoria: 'MOCAO',
      metodo: 'REGRA_EXATA',
      baseFolderId: PASTAS_OFICIAIS_ARQUIVO.MOCOES_BASE.id,
      caminhoBase: PASTAS_OFICIAIS_ARQUIVO.MOCOES_BASE.caminho,
      subpastas: [String(ano)],
      justificativa: 'Moção → Legislativo/Moções/{ano}.',
      confianca: 0.98,
    };
  }

  return null;
}

// ======================= 5. MEMÓRIA DE DECISÕES DA IA (BUSCA DE PRECEDENTES) =======================

const STOPWORDS_PT = new Set([
  'DE',
  'DA',
  'DO',
  'DAS',
  'DOS',
  'PARA',
  'COM',
  'SEM',
  'POR',
  'AO',
  'AOS',
  'EM',
  'NO',
  'NA',
  'NOS',
  'NAS',
  'CAMARA',
  'MUNICIPAL',
  'ITAPOA',
  'ASSINADO',
  'SIGNED',
  'PDF',
  'ODT',
  'DOCX',
  'ASSINATURA',
  'DIGITAL',
  'SOLICITACAO',
]);

export function extrairTokensAssinaturaDocumento(
  nomeArquivo: string,
  assuntoEmail: string
): string[] {
  const bruto = normalizarNomeChave(
    `${nomeArquivo.replace(/\.[a-z0-9]{2,4}$/i, '')} ${assuntoEmail}`
  );
  const palavras = bruto
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !STOPWORDS_PT.has(w));

  return Array.from(new Set(palavras)).slice(0, 10);
}

function buscarPrecedenteNaMemoria(
  ctx: ContextoAnexoParaClassificar,
  apenasEnsinadoHumano: boolean
): { memoria: ArquivoMemoriaIARegistro; score: number } | null {
  const memorias = listarMemoriaIAArquivoGeral(150);
  if (memorias.length === 0) return null;

  const tokensDoc = new Set(
    extrairTokensAssinaturaDocumento(ctx.nomeArquivo, ctx.assuntoEmail)
  );
  if (tokensDoc.size === 0) return null;

  let melhor: { memoria: ArquivoMemoriaIARegistro; score: number } | null = null;

  for (const mem of memorias) {
    if (apenasEnsinadoHumano && mem.origem !== 'ENSINADO_HUMANO') continue;
    const tokensMem = normalizarNomeChave(
      `${mem.assinaturaPadrao} ${mem.palavrasChave}`
    )
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !STOPWORDS_PT.has(w));

    if (tokensMem.length === 0) continue;

    let intersecao = 0;
    for (const t of tokensMem) {
      if (tokensDoc.has(t)) intersecao++;
    }

    const coberturaMem = intersecao / tokensMem.length;
    const bonusHumano = mem.origem === 'ENSINADO_HUMANO' ? 0.12 : 0;
    const score = coberturaMem + bonusHumano;

    const limiar = mem.origem === 'ENSINADO_HUMANO' ? 0.72 : 0.82;
    if (intersecao >= 2 && score >= limiar) {
      if (!melhor || score > melhor.score) {
        melhor = { memoria: mem, score };
      }
    }
  }

  return melhor;
}

// ======================= 6. CATÁLOGO VIVO DO GOOGLE DRIVE + CLASSIFICADOR GEMINI IA =======================

export interface PastaCatalogoDrive {
  key: string;
  id: string;
  caminho: string;
}

let catalogoCache: { itens: PastaCatalogoDrive[]; expiraEm: number } | null =
  null;

const PASTAS_RAIZ_IGNORADAS = new Set([
  'OUTRO',
  'MEU DRIVE',
  'COMPARTILHADOS COMIGO',
  '100MEDIA',
  'IDX',
  'MISC',
  'TEMPORARIOS PARA ARQUIVAR',
  'IMAGENS DO DRONE',
  'RELATORIO DE ARQUIVAMENTO AUTOMATIZADO',
]);

export async function obterCatalogoPastasDrive(): Promise<PastaCatalogoDrive[]> {
  if (catalogoCache && catalogoCache.expiraEm > Date.now()) {
    return catalogoCache.itens;
  }

  const mapa = new Map<string, PastaCatalogoDrive>();
  for (const [key, val] of Object.entries(PASTAS_OFICIAIS_ARQUIVO)) {
    mapa.set(val.id, { key, id: val.id, caminho: val.caminho });
  }

  try {
    const drive = await getDriveClient();
    const roots = await drive.files.list({
      q: `'root' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
      fields: 'files(id, name)',
      pageSize: 80,
    });

    const validRoots = (roots.data.files || []).filter((f) => {
      if (!f.id || !f.name) return false;
      const n = normalizarNomeChave(f.name);
      if (PASTAS_RAIZ_IGNORADAS.has(n)) return false;
      if (f.name.includes('@') || /^\d{2}[-_]\d{2}/.test(f.name)) return false;
      return true;
    });

    for (const r of validRoots.slice(0, 18)) {
      if (!mapa.has(r.id!)) {
        mapa.set(r.id!, {
          key: `DRIVE_${r.id!.slice(0, 6)}`,
          id: r.id!,
          caminho: r.name!,
        });
      }
      const subs = await drive.files.list({
        q: `'${r.id}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
        fields: 'files(id, name)',
        pageSize: 40,
      });
      for (const s of subs.data.files || []) {
        if (!s.id || !s.name) continue;
        if (/^(19|20)\d{2}$/.test(s.name.trim())) continue; // anos são criados dinamicamente
        if (!mapa.has(s.id)) {
          mapa.set(s.id, {
            key: `DRIVE_${s.id.slice(0, 6)}`,
            id: s.id,
            caminho: `${r.name}/${s.name}`,
          });
        }
      }
    }
  } catch (err) {
    console.warn('Aviso ao atualizar catálogo complementar do Drive:', err);
  }

  const itens = Array.from(mapa.values());
  catalogoCache = {
    itens,
    expiraEm: Date.now() + 30 * 60 * 1000,
  };
  return itens;
}

const MODELOS_GEMINI = [
  'gemini-flash-lite-latest',
  'gemini-flash-latest',
  'gemini-3.8-flash',
  'gemini-3.1-flash-lite',
] as const;

export function obterChaveGeminiConfigurada(): string {
  return (
    obterSegredoInterno('GEMINI_API_KEY_SECRET') ||
    process.env.GEMINI_API_KEY ||
    ''
  ).trim();
}

async function classificarComGeminiIA(
  ctx: ContextoAnexoParaClassificar,
  textoExtraido: string,
  anoDetectado: number
): Promise<DecisaoClassificacao | null> {
  const apiKey = obterChaveGeminiConfigurada();
  if (!apiKey) return null;

  const catalogo = await obterCatalogoPastasDrive();
  const memorias = listarMemoriaIAArquivoGeral(40);

  const catalogoTexto = catalogo
    .map((c) => `- ID="${c.id}" => "${c.caminho}"`)
    .join('\n');

  const memoriaTexto =
    memorias.length > 0
      ? memorias
          .map(
            (m) =>
              `- [${m.origem}] Padrão="${m.descricaoTipo}" (palavras: ${m.palavrasChave}, ex: "${m.exemploArquivo}") => baseFolderId="${m.baseFolderId}", caminho="${m.caminhoDestinoTemplate}", subpasta="${m.subpastaTemplate}"`
          )
          .join('\n')
      : 'Nenhuma memória anterior registrada ainda.';

  const prompt = `Você é o Arquivista Oficial de Controle Interno da Câmara Municipal de Itapoá-SC.
Sua tarefa é classificar o documento abaixo (recebido em arquivo@camaraitapoa.sc.gov.br) e escolher a PASTA MAIS CORRETA no Google Drive, evitando erros e NUNCA jogando em pastas genéricas se houver pasta temática adequada.

DADOS DO ARQUIVO:
- Nome do arquivo: ${ctx.nomeArquivo}
- Tipo MIME: ${ctx.mimeType}
- Assunto do e-mail: ${ctx.assuntoEmail}
- Remetente: ${ctx.remetenteEmail}
- Outros anexos no mesmo e-mail: ${ctx.nomesAnexosIrmaos.join(', ') || 'nenhum'}
- Ano de referência detectado: ${anoDetectado}
- Trecho do conteúdo interno do documento:
"""
${textoExtraido.slice(0, 2200) || '(sem texto extraível)'}
"""

REGRAS OFICIAIS PRIORITÁRIAS:
1. Tudo referente à Câmara Mirim -> baseFolderId="${PASTAS_OFICIAIS_ARQUIVO.ESCOLA_LEGISLATIVO_BASE.id}" ("Escola do Legislativo"), subpastas=["${anoDetectado}", "camara mirim"], categoria="CAMARA_MIRIM".
2. PLO / Histórico PLO / Parecer PLO -> baseFolderId="${PASTAS_OFICIAIS_ARQUIVO.PLO_BASE.id}", subpastas=["{ano}", "PLO {numero}-{ano}"].
3. PLC / Histórico PLC / Parecer PLC -> baseFolderId="${PASTAS_OFICIAIS_ARQUIVO.PLC_BASE.id}", subpastas=["{ano}", "PLC {numero}-{ano}"].
4. Projeto de Resolução -> baseFolderId="${PASTAS_OFICIAIS_ARQUIVO.PR_BASE.id}", subpastas=["{ano}"].
5. Projeto de Decreto Legislativo / Decreto Legislativo -> baseFolderId="${PASTAS_OFICIAIS_ARQUIVO.DECRETOS_LEG_BASE.id}", subpastas=["{ano}"].
6. Ata legislativa/comissões -> baseFolderId="${PASTAS_OFICIAIS_ARQUIVO.ATAS_BASE.id}", subpastas=["{ano}"]. (Nota: Ata de Registro de Preços é administrativa -> Compras/Licitação!).
7. Ofício Resposta -> baseFolderId="${PASTAS_OFICIAIS_ARQUIVO.OFICIOS_BASE.id}", subpastas=["{ano}", "Respostas"]. Demais Ofícios -> subpastas=["{ano}"].
8. Indicação -> "${PASTAS_OFICIAIS_ARQUIVO.INDICACOES_BASE.id}" ["{ano}"]; Portaria -> "${PASTAS_OFICIAIS_ARQUIVO.PORTARIAS_BASE.id}" ["{ano}"]; Requerimento -> "${PASTAS_OFICIAIS_ARQUIVO.REQUERIMENTOS_BASE.id}" ["{ano}"]; Moção -> "${PASTAS_OFICIAIS_ARQUIVO.MOCOES_BASE.id}" ["{ano}"].
9. Termo de uso patrimonial (bens, notebooks, patr.) -> baseFolderId="${PASTAS_OFICIAIS_ARQUIVO.TERMO_USO_BASE.id}", subpastas=["Termos assinados {ano}"].
10. Termo de responsabilidade de TI / e-mail oficial -> baseFolderId="${PASTAS_OFICIAIS_ARQUIVO.TERMO_RESP_TI_BASE.id}", subpastas=["{ano}"].
11. Termo de devolução patrimonial -> baseFolderId="${PASTAS_OFICIAIS_ARQUIVO.TERMO_DEVOLUCAO_BASE.id}", subpastas=["Termo devolução {ano}"].
12. PDF de Comprovante de E-mail Administrativo -> baseFolderId="${PASTAS_OFICIAIS_ARQUIVO.EMAIL_ADMIN_BASE.id}", subpastas=["{ano}"].
13. PDF de Comprovante de E-mail Legislativo -> baseFolderId="${PASTAS_OFICIAIS_ARQUIVO.EMAIL_LEG_BASE.id}", subpastas=["{ano}"].
14. Documentos Administrativos/Outros: escolha no CATÁLOGO DO DRIVE abaixo a pasta temática mais exata (ex: Compras/{ano} para processos de compra/justificativa de preço; Licitação/{ano} para editais/pregões/dispensas; Secretaria Geral/Contratos para contratos e aditivos; Administrativo/Recursos Humanos para rescisões/admissões/férias/DTC/margem consignável; Administrativo/Contabilidade; Controle Interno/{ano}; MP ; TJ; TCE para respostas/consultas ao MP ou TCE). Pode incluir subpasta do ano ["${anoDetectado}"] quando fizer sentido organizar por ano.

MEMÓRIA DE DECISÕES ANTERIORES (siga o mesmo padrão caso seja documento parecido!):
${memoriaTexto}

CATÁLOGO DE PASTAS REAIS DO GOOGLE DRIVE:
${catalogoTexto}

Responda ESTRITAMENTE em JSON válido (sem markdown) neste formato exato:
{
  "categoria": "NOME_CURTO_CATEGORIA_MAIUSCULO",
  "baseFolderId": "ID_EXATO_DO_CATALOGO",
  "subpastas": ["${anoDetectado}"],
  "justificativa": "Explicação curta e clara em português do motivo da pasta escolhida",
  "confianca": 0.92,
  "assinaturaPadrao": "TIPO_DOCUMENTO_CHAVE",
  "palavrasChave": "palavra1 palavra2 palavra3",
  "descricaoTipo": "Descrição curta do tipo documental para memória futura",
  "subpastaTemplate": "{ano}"
}`;

  const payload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
    },
  };

  for (const modelo of MODELOS_GEMINI) {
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
          signal: AbortSignal.timeout(25000),
        }
      );

      if (res.status === 401 || res.status === 403) {
        console.error('Chave Gemini inválida (401/403).');
        return null;
      }
      if (!res.ok) {
        console.warn(`[Gemini ${modelo}] HTTP ${res.status} para "${ctx.nomeArquivo}"`);
        continue;
      }

      const data = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts;
      if (!Array.isArray(parts)) continue;
      const rawJson = parts
        .filter(
          (p: { thought?: boolean; text?: string }) =>
            p && !p.thought && typeof p.text === 'string'
        )
        .map((p: { text: string }) => p.text)
        .join('')
        .trim()
        .replace(/^```json\s*/i, '')
        .replace(/```$/i, '')
        .trim();

      const parsed = JSON.parse(rawJson) as {
        categoria?: string;
        baseFolderId?: string;
        subpastas?: string[];
        justificativa?: string;
        confianca?: number;
        assinaturaPadrao?: string;
        palavrasChave?: string;
        descricaoTipo?: string;
        subpastaTemplate?: string;
      };

      const itemCat = catalogo.find((c) => c.id === parsed.baseFolderId);
      if (!itemCat) {
        console.warn(`[Gemini ${modelo}] baseFolderId fora do catálogo (${parsed.baseFolderId}) para "${ctx.nomeArquivo}"`);
        continue;
      }

      const subpastas = Array.isArray(parsed.subpastas)
        ? parsed.subpastas
            .map((s) => String(s || '').trim())
            .filter((s) => s.length > 0 && s !== '/')
        : [];

      return {
        categoria: (parsed.categoria || 'CLASSIFICADO_IA')
          .toUpperCase()
          .replace(/[^A-Z0-9_]/g, '_'),
        metodo: 'GEMINI_IA',
        baseFolderId: itemCat.id,
        caminhoBase: itemCat.caminho,
        subpastas,
        justificativa:
          parsed.justificativa ||
          `Classificado por IA (${modelo}) em ${itemCat.caminho}.`,
        confianca: Number(parsed.confianca || 0.88),
        salvarNaMemoria:
          parsed.assinaturaPadrao && parsed.palavrasChave
            ? {
                assinaturaPadrao: parsed.assinaturaPadrao,
                palavrasChave: parsed.palavrasChave,
                descricaoTipo:
                  parsed.descricaoTipo || parsed.categoria || 'Documento IA',
                subpastaTemplate:
                  parsed.subpastaTemplate ||
                  subpastas
                    .map((s) => (s === String(anoDetectado) ? '{ano}' : s))
                    .join('/'),
              }
            : undefined,
      };
    } catch (err) {
      console.warn(`[Gemini ${modelo}] falha para "${ctx.nomeArquivo}": ${(err as Error).message}`);
    }
  }

  return null;
}

// ======================= 7. PIPELINE COMPLETO DE CLASSIFICAÇÃO =======================

export async function classificarDocumentoArquivoGeral(
  ctx: ContextoAnexoParaClassificar
): Promise<DecisaoClassificacao> {
  const textoExtraido = await extrairTextoDocumentoEmMemoria(
    ctx.nomeArquivo,
    ctx.mimeType,
    ctx.buffer
  );
  const ano = extrairAnoGeral(
    `${ctx.nomeArquivo} ${ctx.assuntoEmail} ${textoExtraido.slice(0, 600)}`,
    ctx.anoPadrao
  );

  // 1) Verifica primeiro se existe regra ensinada diretamente por humano para esse padrão específico
  const ensinado = buscarPrecedenteNaMemoria(ctx, true);
  if (ensinado) {
    incrementarUsoMemoriaIA(ensinado.memoria.id);
    const subpastas = ensinado.memoria.subpastaTemplate
      ? ensinado.memoria.subpastaTemplate
          .replace(/\{ano\}/gi, String(ano))
          .split('/')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    const caminhoBase = ensinado.memoria.caminhoDestinoTemplate
      .replace(/\/\{ano\}.*$/i, '')
      .trim();
    return {
      categoria: ensinado.memoria.categoria,
      metodo: 'MEMORIA_IA',
      baseFolderId: ensinado.memoria.baseFolderId,
      caminhoBase,
      subpastas,
      justificativa: `Aplicada regra ensinada na memória: "${ensinado.memoria.descricaoTipo}".`,
      confianca: 0.99,
    };
  }

  // 2) Aplica motor determinístico das 20 regras oficiais
  const regraExata = aplicarRegrasDeterministicas(ctx, textoExtraido);
  if (regraExata) {
    return regraExata;
  }

  // 3) Consulta Memória Aprendida da IA de alta confiança
  const precedenteIA = buscarPrecedenteNaMemoria(ctx, false);
  if (precedenteIA && precedenteIA.score >= 0.88) {
    incrementarUsoMemoriaIA(precedenteIA.memoria.id);
    const subpastas = precedenteIA.memoria.subpastaTemplate
      ? precedenteIA.memoria.subpastaTemplate
          .replace(/\{ano\}/gi, String(ano))
          .split('/')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    const caminhoBase = precedenteIA.memoria.caminhoDestinoTemplate
      .replace(/\/\{ano\}.*$/i, '')
      .trim();
    return {
      categoria: precedenteIA.memoria.categoria,
      metodo: 'MEMORIA_IA',
      baseFolderId: precedenteIA.memoria.baseFolderId,
      caminhoBase,
      subpastas,
      justificativa: `Memória da IA (precedente similar "${precedenteIA.memoria.exemploArquivo}").`,
      confianca: precedenteIA.memoria.confianca,
    };
  }

  // 4) Classificação contextual inteligente com Gemini IA + Catálogo Real do Drive
  const decisaoIA = await classificarComGeminiIA(ctx, textoExtraido, ano);
  if (decisaoIA) {
    if (decisaoIA.salvarNaMemoria && decisaoIA.confianca >= 0.8) {
      const caminhoTemplate = [
        decisaoIA.caminhoBase,
        ...(decisaoIA.salvarNaMemoria.subpastaTemplate
          ? [decisaoIA.salvarNaMemoria.subpastaTemplate]
          : []),
      ].join('/');

      salvarMemoriaIAArquivoGeral({
        assinaturaPadrao: decisaoIA.salvarNaMemoria.assinaturaPadrao,
        palavrasChave: decisaoIA.salvarNaMemoria.palavrasChave,
        descricaoTipo: decisaoIA.salvarNaMemoria.descricaoTipo,
        exemploArquivo: ctx.nomeArquivo,
        categoria: decisaoIA.categoria,
        caminhoDestinoTemplate: caminhoTemplate,
        baseFolderId: decisaoIA.baseFolderId,
        subpastaTemplate: decisaoIA.salvarNaMemoria.subpastaTemplate,
        origem: 'IA_APRENDIDO',
        confianca: decisaoIA.confianca,
      });
    }
    return decisaoIA;
  }

  // 5) Fallback heurístico temático caso a IA esteja temporariamente indisponível (sem jogar em "outro.")
  const combinado = removerAcentos(
    `${ctx.nomeArquivo} ${ctx.assuntoEmail} ${textoExtraido.slice(0, 1000)}`
  ).toLowerCase();

  if (/\b(compra|cotacao|orcamento|preco|dispensa\s+simplificada)\b/.test(combinado)) {
    return {
      categoria: 'ADMINISTRATIVO_COMPRAS',
      metodo: 'REGRA_EXATA',
      baseFolderId: PASTAS_OFICIAIS_ARQUIVO.ADMIN_COMPRAS_BASE.id,
      caminhoBase: PASTAS_OFICIAIS_ARQUIVO.ADMIN_COMPRAS_BASE.caminho,
      subpastas: [String(ano)],
      justificativa: 'Documento administrativo de compras → Administrativo/Compras/{ano}.',
      confianca: 0.8,
    };
  }

  if (/\b(contrato|aditivo|contratada)\b/.test(combinado)) {
    return {
      categoria: 'CONTRATO_ADMINISTRATIVO',
      metodo: 'REGRA_EXATA',
      baseFolderId: PASTAS_OFICIAIS_ARQUIVO.SECRETARIA_CONTRATOS_BASE.id,
      caminhoBase: PASTAS_OFICIAIS_ARQUIVO.SECRETARIA_CONTRATOS_BASE.caminho,
      subpastas: [String(ano)],
      justificativa: 'Contrato/Aditivo → Secretaria Geral/Contratos/{ano}.',
      confianca: 0.8,
    };
  }

  if (/\b(rescisao|nomeacao|exoneracao|ferias|admissao|servidor|estagio|contribuicao)\b/.test(combinado)) {
    return {
      categoria: 'ADMINISTRATIVO_RH',
      metodo: 'REGRA_EXATA',
      baseFolderId: PASTAS_OFICIAIS_ARQUIVO.ADMIN_RH_BASE.id,
      caminhoBase: PASTAS_OFICIAIS_ARQUIVO.ADMIN_RH_BASE.caminho,
      subpastas: ['Documentos', String(ano)],
      justificativa: 'Documento de Recursos Humanos → Administrativo/Recursos Humanos/Documentos/{ano}.',
      confianca: 0.8,
    };
  }

  return {
    categoria: 'ADMINISTRATIVO_GERAL',
    metodo: 'REGRA_EXATA',
    baseFolderId: PASTAS_OFICIAIS_ARQUIVO.ADMIN_OUTROS_BASE.id,
    caminhoBase: PASTAS_OFICIAIS_ARQUIVO.ADMIN_OUTROS_BASE.caminho,
    subpastas: [String(ano)],
    justificativa: 'Arquivado em Administrativo/Outros/{ano}.',
    confianca: 0.7,
  };
}

// ======================= 8. RESOLUÇÃO E CRIAÇÃO INTELIGENTE DE SUBPASTAS NO GOOGLE DRIVE =======================

export async function resolverOuCriarCaminhoNoDrive(params: {
  baseFolderId: string;
  caminhoBase: string;
  subpastas: string[];
  motivoArquivo: string;
  categoria: string;
}): Promise<{
  folderIdFinal: string;
  caminhoCompletoFinal: string;
  criouAlgumaPasta: boolean;
}> {
  const drive = await getDriveClient();
  let currentId = params.baseFolderId;
  const partesCaminho = [params.caminhoBase];
  let criouAlgumaPasta = false;

  for (const segmentoDesejado of params.subpastas) {
    const seg = segmentoDesejado.trim();
    if (!seg) continue;

    // Lista subpastas existentes dentro de currentId para casar sem duplicar acentos/maiúsculas ou zeros à esquerda em PLO/PLC
    const res: { data: drive_v3.Schema$FileList } = await drive.files.list({
      q: `'${currentId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
      fields: 'files(id, name)',
      pageSize: 400,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });

    const existentes = res.data.files || [];
    const segNorm = normalizarNomeChave(seg);
    const matchPloPlc = seg.match(/^(PLO|PLC)\s*0*(\d+)-(\d{4})$/i);

    const encontrada = existentes.find((f) => {
      if (!f.name || !f.id) return false;
      if (normalizarNomeChave(f.name) === segNorm) return true;

      // Para PLO 5-2026 vs PLO 05-2026 (ou "PLO 83-2026 - Assunto")
      if (matchPloPlc) {
        const tipo = matchPloPlc[1].toUpperCase();
        const num = Number(matchPloPlc[2]);
        const ano = matchPloPlc[3];
        const mExist = f.name.match(
          new RegExp(`^${tipo}\\s*0*(\\d+)[-_/\\s]+${ano}\\b`, 'i')
        );
        if (mExist && Number(mExist[1]) === num) {
          return true;
        }
      }
      return false;
    });

    if (encontrada?.id) {
      currentId = encontrada.id;
      partesCaminho.push(encontrada.name || seg);
    } else {
      // Cria a nova pasta no Google Drive e registra no Relatório de Pastas Criadas!
      const created = await executeWithBackoff(() =>
        drive.files.create({
          supportsAllDrives: true,
          fields: 'id, name',
          requestBody: {
            name: seg,
            mimeType: 'application/vnd.google-apps.folder',
            parents: [currentId],
          },
        })
      );
      const novoId = created.data.id!;
      const caminhoAteAqui = [...partesCaminho, seg].join('/');

      registrarPastaCriadaArquivoGeral({
        nomePasta: seg,
        caminhoCompleto: caminhoAteAqui,
        folderId: novoId,
        parentFolderId: currentId,
        motivoArquivo: params.motivoArquivo,
        categoria: params.categoria,
      });

      currentId = novoId;
      partesCaminho.push(seg);
      criouAlgumaPasta = true;
    }
  }

  return {
    folderIdFinal: currentId,
    caminhoCompletoFinal: partesCaminho.join('/'),
    criouAlgumaPasta,
  };
}

export function obterAnoAtualSP(): number {
  return obterDataAtualPartesSP().ano;
}
