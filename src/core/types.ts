export type TipoParecerRH = 'NOMEACAO' | 'EXONERACAO';

export type StatusFluxoParecer =
  | 'EM_CONFERENCIA'
  | 'AGUARDANDO_ASSINATURA'
  | 'ASSINADO'
  | 'RECUSADO';

export type TipoDocumentoPDF = 'HOLERITE' | 'ESPELHO_PONTO';

export interface UsuarioSistema {
  id: number;
  username: string;
  nome: string;
  cargo: string;
  ativo: number;
  criadoEm: string;
  ultimoLoginEm: string | null;
}

export interface SessaoUsuario {
  uid: number;
  username: string;
  nome: string;
  cargo: string;
}

export interface ParecerRHRegistro {
  id: number;
  ano: number;
  sequencial: number;
  numero: string; // Ex: "31-2026"
  tipo: TipoParecerRH;
  nomeServidor: string;
  cpf: string;
  cargo: string;
  dataExtenso: string;
  folderId: string;
  docId: string;
  docTitle: string;
  docUrl: string;
  statusFluxo: StatusFluxoParecer;
  sgadDocId: number | null;
  pdfAssinadoDriveId: string | null;
  pdfAssinadoDriveUrl: string | null;
  pdfAssinadoNome: string | null;
  aprovadoEm: string | null;
  assinadoEm: string | null;
  emitidoPor: string;
  criadoEm: string;
}

export interface PastaAnualParecer {
  ano: number;
  folderId: string;
  folderName: string | null;
  atualizadoPor: string;
  atualizadoEm: string;
}

export interface VinculoPastaFuncionario {
  id: number;
  nomeNormalizado: string;
  nomeExibicao: string;
  matricula: string | null;
  folderId: string;
  origem: string;
  atualizadoEm: string;
}

export interface ItemDivisaoPDF {
  itemId: string;
  matricula: string | null;
  nomeOriginal: string;
  nomeSemAcento: string;
  paginas: number[]; // 1-based page numbers
  totalPaginas: number;
  nomeArquivoSugerido: string;
  isResumoGeral: boolean;
  statusPasta: 'ENCONTRADA' | 'NAO_ENCONTRADA' | 'IGNORADO';
  folderIdEncontrado: string | null;
  folderNomeEncontrado: string | null;
  origemPasta: string | null; // "Servidores" | "Vereadores" | "Vínculo Salvo"
}

export interface LoteDivisaoPDF {
  batchId: string;
  tipo: TipoDocumentoPDF;
  nomeArquivoOriginal: string;
  competencia: string; // "MM-YYYY"
  totalPaginasOriginais: number;
  itens: ItemDivisaoPDF[];
  criadoPor: string;
  criadoEm: string;
  arquivadoEm: string | null;
}

export interface ResultadoArquivamentoItem {
  itemId: string;
  nomeServidor: string;
  nomeArquivo: string;
  status: 'ARQUIVADO' | 'PENDENTE_PASTA' | 'ERRO';
  mensagem: string;
  fileId?: string;
  fileUrl?: string;
  pastaMesId?: string;
  pastaMesUrl?: string;
  caminhoCompleto?: string;
}

export interface CompetenciaEnvioStatus {
  competencia: string; // "MM-YYYY"
  mesAnoExibicao: string; // "11/2026"
  nomeMesAno: string; // "Novembro/2026"
  isMesAtual: boolean;
  qtdHolerites: number;
  qtdEspelhos: number;
  holeritesEnviados: boolean;
  espelhosEnviados: boolean;
  verificadoEm: string | null;
}

export interface AuditLogEntry {
  id: number;
  usuario: string;
  modulo: string;
  acao: string;
  detalhes: string | null;
  ip: string | null;
  criadoEm: string;
}

export interface ModuloDefinicao {
  id: string;
  grupo: 'VISAO_GERAL' | 'RECURSOS_HUMANOS' | 'ARQUIVO_OFICIAL' | 'ADMINISTRACAO';
  grupoTitulo: string;
  titulo: string;
  subtitulo: string;
  badge?: string;
  status: 'ATIVO' | 'EM_BREVE';
}

// ======================= ARQUIVO GERAL (GMAIL + IA + MEMÓRIA) =======================

export type MetodoClassificacaoArquivo =
  | 'REGRA_EXATA'
  | 'MEMORIA_IA'
  | 'GEMINI_IA'
  | 'ENSINADO_HUMANO';

export interface ArquivoGeralItemRegistro {
  id: number;
  gmailMessageId: string;
  gmailThreadId: string | null;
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
  criadoEm: string;
}

export interface ArquivoPastaCriadaRegistro {
  id: number;
  nomePasta: string;
  caminhoCompleto: string;
  folderId: string;
  parentFolderId: string;
  motivoArquivo: string;
  categoria: string;
  criadoEm: string;
}

export interface ArquivoMemoriaIARegistro {
  id: number;
  assinaturaPadrao: string;
  palavrasChave: string;
  descricaoTipo: string;
  exemploArquivo: string;
  categoria: string;
  caminhoDestinoTemplate: string;
  baseFolderId: string;
  subpastaTemplate: string;
  origem: 'IA_APRENDIDO' | 'ENSINADO_HUMANO';
  confianca: number;
  vezesUsado: number;
  atualizadoEm: string;
}

// ======================= ALERTAS, TAREFAS & DIÁRIAS 2.0 =======================

export type AlertaOrigem =
  | 'EMAIL_FLAVIO'
  | 'EMAIL_CONTROLE'
  | 'DIARIA'
  | 'MANUAL'
  | 'RELATORIO_DIARIO';

export type AlertaPrioridade = 'ALTA' | 'MEDIA' | 'BAIXA';

export type AlertaStatus = 'PENDENTE' | 'CONCLUIDO' | 'ARQUIVADO';

export interface AlertaUciRegistro {
  id: number;
  chaveDedup: string;
  origem: AlertaOrigem;
  prioridade: AlertaPrioridade;
  status: AlertaStatus;
  titulo: string;
  descricao: string;
  acaoSugerida: string;
  prazo: string | null;
  linkExterno: string | null;
  referenciaExterna: string | null;
  contaEmail: string | null;
  notificadoPush: boolean;
  criadoEm: string;
  concluidoEm: string | null;
}

// ======================= RELATÓRIO DIÁRIO (IA -> GOOGLE FORMS) =======================

export type RelatorioDiarioStatus =
  | 'RASCUNHO'
  | 'APROVADO_AGENDADO'
  | 'ENVIADO'
  | 'ERRO_ENVIO';

export type ModalidadeJornada = 'Presencial' | 'Remota';

export interface RelatorioDiarioRegistro {
  id: number;
  dataIso: string; // YYYY-MM-DD
  diaSemana: number; // 0=Dom .. 6=Sab
  modalidade: ModalidadeJornada;
  chefiaImediata: string;
  incluirTransmissaoSessao: boolean;
  incluirComissoes: boolean;
  atividadesColetadasJson: string;
  notasManuais: string;
  textoRelatorio: string;
  status: RelatorioDiarioStatus;
  horarioAgendadoIso: string | null;
  aprovadoEm: string | null;
  enviadoEm: string | null;
  erroEnvio: string | null;
  criadoEm: string;
  atualizadoEm: string;
}

export interface ConfiguracaoRotinaDiaria {
  recessoGeral: boolean;
  recessoParlamentar: boolean;
  sessaoFormsConfigurada: boolean;
  ultimaVerificacaoAlertasEm: string | null;
  ultimoStatusDiarias: {
    ok: boolean;
    pendentes: number;
    erro?: string;
    verificadoEm?: string;
  } | null;
}

export interface PushSubscriptionRegistro {
  id: number;
  usuario: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent: string | null;
  criadoEm: string;
}

export interface NotaDiariaRelatorio {
  id: number;
  dataIso: string;
  horaRegistro: string;
  texto: string;
  criadoEm: string;
}
