import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { extractText } from 'unpdf';
import {
  extrairCompetenciaDeTextoOuNome,
  normalizarNomeChave,
  obterDataAtualPartesSP,
  sanitizarNomeArquivoDrive,
} from '@/lib/text-utils';
import {
  arquivarPdfFuncionarioNoDrive,
  carregarIndicePastasFuncionariosDrive,
  criarPastaFuncionarioNoDrive,
  escanearCompetenciasNoDrive,
  validarPastaDrive,
} from '@/services/google-drive';
import {
  listarVinculosPastasFuncionarios,
  obterLotePDF,
  salvarLotePDF,
  salvarVinculoPastaFuncionario,
} from '@/services/db';
import type {
  ItemDivisaoPDF,
  LoteDivisaoPDF,
  ResultadoArquivamentoItem,
  TipoDocumentoPDF,
} from '@/core/types';

function getBatchDir(batchId: string): string {
  const base = path.join(process.cwd(), 'data', 'batches', batchId);
  fs.mkdirSync(base, { recursive: true });
  return base;
}

export function getBatchItemPdfPath(batchId: string, itemId: string): string {
  const safeBatch = batchId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeItem = itemId.replace(/[^a-zA-Z0-9_-]/g, '');
  return path.join(process.cwd(), 'data', 'batches', safeBatch, `${safeItem}.pdf`);
}

interface IdentificacaoPagina {
  matricula: string | null;
  nomeOriginal: string | null;
  isResumoGeral: boolean;
}

/**
 * Extrai matrícula e nome completo (com suporte integral a acentos como MÁRCIO, JOÃO, CONCEIÇÃO)
 * de páginas de Holerite e Espelho de Ponto do sistema IPM / Atende.Net e equivalentes.
 */
export function identificarFuncionarioNaPagina(
  pageText: string,
  tipo: TipoDocumentoPDF
): IdentificacaoPagina {
  const texto = (pageText || '').replace(/\r/g, '\n');

  // 1) Padrão direto "Funcionário: 604095-00 FLAVIO DE SOUZA FERREIRA" (Espelho Ponto e variações)
  const matchDireto = texto.match(
    /Funcion[áa]rio:\s*(\d{1,8}-\d{1,3})\s+([\p{L}\s.'’-]{3,120}?)(?=\s*(?:Cargo:|Admiss[ãa]o:|Centro\s*Custo:|Per[ií]odo|Data\s*Admiss|\n|$))/iu
  );
  if (matchDireto) {
    const nome = limparNomeExtraido(matchDireto[2]);
    if (nome) {
      return {
        matricula: matchDireto[1].trim(),
        nomeOriginal: nome,
        isResumoGeral: false,
      };
    }
  }

  // 2) Padrão Holerite IPM (cabeçalho em colunas e dados abaixo, podendo quebrar linha e colar no MM/YYYY:
  //    "604118-00 MÁRCIO JOSÉ PUGLIA DE \n MELO07/2026" ou "604095-00 FLAVIO DE SOUZA FERREIRA 08/2026")
  const matchColunar = texto.match(
    /\b(\d{1,8}-\d{1,3})\s+([\p{L}\s.'’-]{3,140}?)(?=\s*(?:0[1-9]|1[0-3])\/20\d{2}\b|\s*Cargo:)/iu
  );
  if (matchColunar) {
    const nome = limparNomeExtraido(matchColunar[2]);
    if (nome) {
      return {
        matricula: matchColunar[1].trim(),
        nomeOriginal: nome,
        isResumoGeral: false,
      };
    }
  }

  // 3) Fallback amplo para matrículas curtas ou sem competência colada antes de Cargo/CPF
  const matchFallback = texto.match(
    /(?:Funcion[áa]rio|Servidor|Nome)[\s\S]{0,120}?\b(\d{1,8}-\d{1,3})\s+([\p{L}\s.'’-]{3,100}?)(?=\s*(?:Cargo:|CPF:|Per[ií]odo|Banco:|\d{2}\/\d{4}|\n\s*\n))/iu
  );
  if (matchFallback) {
    const nome = limparNomeExtraido(matchFallback[2]);
    if (nome) {
      return {
        matricula: matchFallback[1].trim(),
        nomeOriginal: nome,
        isResumoGeral: false,
      };
    }
  }

  // 4) Detecta se é página final de Resumo/Totalização Geral da Folha (sem funcionário)
  const isResumo =
    tipo === 'HOLERITE'
      ? /\b(Resumo\s+Geral|Total\s+Geral\s+da\s+Folha|Totaliza[çc][ãa]o\s+Geral|Resumo\s+dos\s+Eventos|Resumo\s+da\s+Folha)\b/i.test(
          texto
        )
      : /\b(Resumo\s+Geral|Totaliza[çc][ãa]o\s+Geral)\b/i.test(texto);

  return {
    matricula: null,
    nomeOriginal: null,
    isResumoGeral: isResumo,
  };
}

function limparNomeExtraido(raw: string): string | null {
  let nome = (raw || '')
    .replace(/\s+/g, ' ')
    .replace(/\bCargo$/i, '')
    .replace(/\s+[C]$/, (m) => (raw.includes('\n') ? '' : m))
    .trim();

  // Remove eventuais rótulos residuais caso o extrator misture colunas
  nome = nome
    .replace(/^(?:Nome\s+Funcion[áa]rio:|Funcion[áa]rio:)\s*/i, '')
    .trim();

  if (nome.length < 2) return null;
  return nome;
}

export function montarNomeArquivoPadrao(
  tipo: TipoDocumentoPDF,
  nomeSemAcento: string,
  competencia: string
): string {
  const limpo = sanitizarNomeArquivoDrive(nomeSemAcento);
  if (tipo === 'ESPELHO_PONTO') {
    return `Espelho Ponto - ${competencia} - ${limpo}.pdf`;
  }
  return `${limpo} - ${competencia}.pdf`;
}

export async function processarDivisaoPDF(params: {
  pdfBuffer: Buffer;
  nomeArquivoOriginal: string;
  tipo: TipoDocumentoPDF;
  competenciaInformada?: string;
  usuario: string;
}): Promise<LoteDivisaoPDF> {
  // unpdf transfere/destaca o ArrayBuffer subjacente para o worker PDF.js, então passamos cópias independentes
  const uint8ForText = new Uint8Array(params.pdfBuffer);
  const uint8ForPdfLib = new Uint8Array(params.pdfBuffer);
  const { text: paginasTexto } = await extractText(uint8ForText, { mergePages: false });
  const srcPdf = await PDFDocument.load(uint8ForPdfLib, { ignoreEncryption: true });
  const totalPaginas = srcPdf.getPageCount();

  if (totalPaginas === 0) {
    throw new Error('O arquivo PDF enviado não possui páginas.');
  }

  const amostraInicial = paginasTexto.slice(0, 3).join('\n');
  let competencia = (params.competenciaInformada || '').trim();
  if (!/^\d{2}-\d{4}$/.test(competencia)) {
    const detectada = extrairCompetenciaDeTextoOuNome(
      params.nomeArquivoOriginal,
      amostraInicial
    );
    if (detectada) {
      competencia = detectada;
    } else {
      const hoje = obterDataAtualPartesSP();
      competencia = `${String(hoje.mes).padStart(2, '0')}-${hoje.ano}`;
    }
  }

  // Agrupamento inteligente por funcionário (suporta 2+ páginas consecutivas ou repetidas do mesmo servidor)
  interface GrupoTemp {
    chave: string;
    matricula: string | null;
    nomeOriginal: string;
    nomeSemAcento: string;
    paginasZeroBased: number[];
    isResumoGeral: boolean;
  }

  const ordemChaves: string[] = [];
  const grupos = new Map<string, GrupoTemp>();
  let chaveAtual: string | null = null;

  for (let i = 0; i < totalPaginas; i++) {
    const textoPagina = paginasTexto[i] || '';
    const ident = identificarFuncionarioNaPagina(textoPagina, params.tipo);

    if (ident.nomeOriginal) {
      const nomeSemAcento = sanitizarNomeArquivoDrive(ident.nomeOriginal);
      // Agrupa por matrícula (mais exato) ou pelo nome normalizado sem acento
      const chave = ident.matricula
        ? `MAT:${ident.matricula}`
        : `NOME:${normalizarNomeChave(ident.nomeOriginal)}`;

      let grupo = grupos.get(chave);
      if (!grupo) {
        grupo = {
          chave,
          matricula: ident.matricula,
          nomeOriginal: ident.nomeOriginal.toUpperCase(),
          nomeSemAcento,
          paginasZeroBased: [],
          isResumoGeral: false,
        };
        grupos.set(chave, grupo);
        ordemChaves.push(chave);
      }
      grupo.paginasZeroBased.push(i);
      chaveAtual = chave;
    } else if (ident.isResumoGeral) {
      const chaveResumo = `RESUMO_GERAL_${i + 1}`;
      grupos.set(chaveResumo, {
        chave: chaveResumo,
        matricula: null,
        nomeOriginal: `Resumo Geral da Folha (Pág. ${i + 1})`,
        nomeSemAcento: `RESUMO GERAL PAG ${i + 1}`,
        paginasZeroBased: [i],
        isResumoGeral: true,
      });
      ordemChaves.push(chaveResumo);
      chaveAtual = null;
    } else if (chaveAtual && grupos.has(chaveAtual)) {
      // Página de continuação sem cabeçalho repetido -> anexa ao funcionário atual!
      grupos.get(chaveAtual)!.paginasZeroBased.push(i);
    } else {
      // Página órfã no início do PDF sem cabeçalho identificado
      const chaveNaoIdent = `PAGINA_NAO_IDENTIFICADA_${i + 1}`;
      grupos.set(chaveNaoIdent, {
        chave: chaveNaoIdent,
        matricula: null,
        nomeOriginal: `Página Não Identificada ${i + 1}`,
        nomeSemAcento: `PAGINA NAO IDENTIFICADA ${i + 1}`,
        paginasZeroBased: [i],
        isResumoGeral: true,
      });
      ordemChaves.push(chaveNaoIdent);
    }
  }

  // Carrega índice de pastas do Google Drive (Servidores + Vereadores + Vínculos Salvos) em lote
  const vinculosSalvos = listarVinculosPastasFuncionarios();
  let indicePastas = new Map<
    string,
    { id: string; name: string; nomeNormalizado: string; origem: string }
  >();
  try {
    indicePastas = await carregarIndicePastasFuncionariosDrive({
      incluirVereadores: true,
      vinculosSalvos,
    });
  } catch (err) {
    console.warn('Aviso ao consultar pastas no Google Drive durante preview:', err);
  }

  const batchId = randomUUID();
  const batchDir = getBatchDir(batchId);
  const itens: ItemDivisaoPDF[] = [];

  let idx = 1;
  for (const chave of ordemChaves) {
    const g = grupos.get(chave)!;
    const itemId = `item-${String(idx++).padStart(3, '0')}`;

    // Gera o PDF individual contendo TODAS as páginas daquele funcionário
    const outPdf = await PDFDocument.create();
    const copiedPages = await outPdf.copyPages(srcPdf, g.paginasZeroBased);
    for (const cp of copiedPages) {
      outPdf.addPage(cp);
    }
    const pdfBytes = await outPdf.save();
    fs.writeFileSync(path.join(batchDir, `${itemId}.pdf`), Buffer.from(pdfBytes));

    const chaveBusca = normalizarNomeChave(g.nomeOriginal);
    const pastaMatch = g.isResumoGeral ? undefined : indicePastas.get(chaveBusca);

    itens.push({
      itemId,
      matricula: g.matricula,
      nomeOriginal: g.nomeOriginal,
      nomeSemAcento: g.nomeSemAcento,
      paginas: g.paginasZeroBased.map((p) => p + 1),
      totalPaginas: g.paginasZeroBased.length,
      nomeArquivoSugerido: montarNomeArquivoPadrao(
        params.tipo,
        g.nomeSemAcento,
        competencia
      ),
      isResumoGeral: g.isResumoGeral,
      statusPasta: g.isResumoGeral
        ? 'IGNORADO'
        : pastaMatch
          ? 'ENCONTRADA'
          : 'NAO_ENCONTRADA',
      folderIdEncontrado: pastaMatch?.id || null,
      folderNomeEncontrado: pastaMatch?.name || null,
      origemPasta: pastaMatch?.origem || null,
    });
  }

  const lote: LoteDivisaoPDF = {
    batchId,
    tipo: params.tipo,
    nomeArquivoOriginal: params.nomeArquivoOriginal,
    competencia,
    totalPaginasOriginais: totalPaginas,
    itens,
    criadoPor: params.usuario,
    criadoEm: new Date().toISOString(),
    arquivadoEm: null,
  };

  salvarLotePDF(lote);
  return lote;
}

export async function resolverPastaItemLote(params: {
  batchId: string;
  itemId: string;
  modo: 'CRIAR' | 'VINCULAR';
  destinoCriacao?: 'SERVIDORES' | 'VEREADORES' | 'CUSTOM';
  pastaLinkOuId?: string;
  nomePersonalizado?: string;
}): Promise<LoteDivisaoPDF> {
  const lote = obterLotePDF(params.batchId);
  if (!lote) {
    throw new Error('Lote de divisão não encontrado.');
  }

  const item = lote.itens.find((i) => i.itemId === params.itemId);
  if (!item) {
    throw new Error('Item do funcionário não encontrado no lote.');
  }

  if (params.nomePersonalizado && params.nomePersonalizado.trim().length >= 3) {
    item.nomeOriginal = params.nomePersonalizado.trim().toUpperCase();
    item.nomeSemAcento = sanitizarNomeArquivoDrive(item.nomeOriginal);
    item.nomeArquivoSugerido = montarNomeArquivoPadrao(
      lote.tipo,
      item.nomeSemAcento,
      lote.competencia
    );
  }

  if (params.modo === 'CRIAR') {
    const destino = params.destinoCriacao || 'SERVIDORES';
    const criada = await criarPastaFuncionarioNoDrive({
      nomePasta: item.nomeSemAcento,
      destinoBase: destino,
      customParentId: params.pastaLinkOuId,
    });
    item.statusPasta = 'ENCONTRADA';
    item.folderIdEncontrado = criada.folderId;
    item.folderNomeEncontrado = item.nomeSemAcento;
    item.origemPasta = `${criada.origemLabel} (Nova)`;

    salvarVinculoPastaFuncionario({
      nomeExibicao: item.nomeSemAcento,
      matricula: item.matricula,
      folderId: criada.folderId,
      origem: criada.origemLabel,
    });
  } else {
    if (!params.pastaLinkOuId) {
      throw new Error('Cole o link ou ID da pasta do funcionário no Google Drive.');
    }
    const validada = await validarPastaDrive(params.pastaLinkOuId);
    item.statusPasta = 'ENCONTRADA';
    item.folderIdEncontrado = validada.id;
    item.folderNomeEncontrado = validada.name;
    item.origemPasta = 'Vínculo Informado';

    salvarVinculoPastaFuncionario({
      nomeExibicao: item.nomeSemAcento,
      matricula: item.matricula,
      folderId: validada.id,
      origem: 'Vínculo Informado',
    });
  }

  item.isResumoGeral = false;
  salvarLotePDF(lote);
  return lote;
}

export async function arquivarLoteNoDrive(params: {
  batchId: string;
  competencia?: string;
  itemIdsSelecionados?: string[];
}): Promise<{
  lote: LoteDivisaoPDF;
  resultados: ResultadoArquivamentoItem[];
}> {
  const lote = obterLotePDF(params.batchId);
  if (!lote) {
    throw new Error('Lote de divisão não encontrado.');
  }

  if (params.competencia && /^\d{2}-\d{4}$/.test(params.competencia.trim())) {
    lote.competencia = params.competencia.trim();
    for (const item of lote.itens) {
      if (!item.isResumoGeral) {
        item.nomeArquivoSugerido = montarNomeArquivoPadrao(
          lote.tipo,
          item.nomeSemAcento,
          lote.competencia
        );
      }
    }
  }

  const [, ano] = lote.competencia.split('-');
  const filtroIds = params.itemIdsSelecionados
    ? new Set(params.itemIdsSelecionados)
    : null;

  const resultados: ResultadoArquivamentoItem[] = [];

  for (const item of lote.itens) {
    if (item.isResumoGeral || item.statusPasta === 'IGNORADO') {
      continue;
    }
    if (filtroIds && !filtroIds.has(item.itemId)) {
      continue;
    }

    if (!item.folderIdEncontrado || item.statusPasta !== 'ENCONTRADA') {
      resultados.push({
        itemId: item.itemId,
        nomeServidor: item.nomeOriginal,
        nomeArquivo: item.nomeArquivoSugerido,
        status: 'PENDENTE_PASTA',
        mensagem:
          'Pasta do funcionário não encontrada no Google Drive. Crie ou indique o link da pasta.',
      });
      continue;
    }

    const pdfPath = getBatchItemPdfPath(lote.batchId, item.itemId);
    if (!fs.existsSync(pdfPath)) {
      resultados.push({
        itemId: item.itemId,
        nomeServidor: item.nomeOriginal,
        nomeArquivo: item.nomeArquivoSugerido,
        status: 'ERRO',
        mensagem: 'Arquivo PDF temporário não encontrado no servidor. Refaça a divisão.',
      });
      continue;
    }

    try {
      const pdfBuffer = fs.readFileSync(pdfPath);
      const arq = await arquivarPdfFuncionarioNoDrive({
        pastaFuncionarioId: item.folderIdEncontrado,
        nomeFuncionarioExibicao: item.folderNomeEncontrado || item.nomeSemAcento,
        ano,
        competencia: lote.competencia,
        nomeArquivo: item.nomeArquivoSugerido,
        pdfBuffer,
      });

      // Remove o PDF temporário da VPS assim que estiver salvo no Google Drive
      try {
        fs.unlinkSync(pdfPath);
      } catch {
        // ignora se já removido
      }

      resultados.push({
        itemId: item.itemId,
        nomeServidor: item.nomeOriginal,
        nomeArquivo: item.nomeArquivoSugerido,
        status: 'ARQUIVADO',
        mensagem: `Salvo em ${arq.caminhoCompleto}`,
        fileId: arq.fileId,
        fileUrl: arq.fileUrl,
        pastaMesId: arq.pastaMesId,
        pastaMesUrl: arq.pastaMesUrl,
        caminhoCompleto: arq.caminhoCompleto,
      });
    } catch (err) {
      resultados.push({
        itemId: item.itemId,
        nomeServidor: item.nomeOriginal,
        nomeArquivo: item.nomeArquivoSugerido,
        status: 'ERRO',
        mensagem: err instanceof Error ? err.message : 'Falha ao enviar ao Drive',
      });
    }
  }

  const todosArquivados = resultados.length > 0 && resultados.every((r) => r.status === 'ARQUIVADO');
  if (todosArquivados) {
    lote.arquivadoEm = new Date().toISOString();
    try {
      const dir = path.join(process.cwd(), 'data', 'batches', lote.batchId);
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignora erro de limpeza de diretório temporário
    }
  }
  salvarLotePDF(lote);

  // Atualiza imediatamente o status mensal de envio no cache SQLite
  if (resultados.some((r) => r.status === 'ARQUIVADO')) {
    await escanearCompetenciasNoDrive([lote.competencia]).catch(() => {});
  }

  return { lote, resultados };
}
