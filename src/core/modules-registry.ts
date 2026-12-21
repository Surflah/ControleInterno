import type { ModuloDefinicao } from './types';

/**
 * Registro central de módulos do Sistema de Controle Interno.
 * Para adicionar novos módulos em evoluções futuras, basta registrar aqui
 * e conectar o componente correspondente no Shell principal.
 */
export const MODULOS_CONTROLE_INTERNO: ModuloDefinicao[] = [
  {
    id: 'dashboard',
    grupo: 'VISAO_GERAL',
    grupoTitulo: 'Visão Geral',
    titulo: 'Painel de Controle',
    subtitulo: 'Resumo operacional, indicadores anuais, status do Google Drive e auditoria recente.',
    status: 'ATIVO',
  },
  {
    id: 'alertas',
    grupo: 'VISAO_GERAL',
    grupoTitulo: 'Visão Geral',
    titulo: 'Alertas & Tarefas',
    subtitulo: 'Triagem inteligente de e-mails (flavio@ e controleinterno@), monitoramento do Diárias 2.0 e notificações push no celular.',
    badge: 'IA',
    status: 'ATIVO',
  },
  {
    id: 'relatorio-diario',
    grupo: 'VISAO_GERAL',
    grupoTitulo: 'Visão Geral',
    titulo: 'Relatório Diário (IA)',
    subtitulo: 'Geração automática com base na Resolução nº 7/2014 e Arquivo Geral, aprovação prévia e envio ao Google Forms em horário quebrado.',
    badge: 'Forms',
    status: 'ATIVO',
  },
  {
    id: 'parecer-rh',
    grupo: 'RECURSOS_HUMANOS',
    grupoTitulo: 'Recursos Humanos',
    titulo: 'Pareceres Nomeação / Exoneração',
    subtitulo: 'Emissão automática numerada por ano no Google Docs a partir de Nome e CPF.',
    badge: 'RH',
    status: 'ATIVO',
  },
  {
    id: 'holerites',
    grupo: 'ARQUIVO_OFICIAL',
    grupoTitulo: 'Arquivo Oficial',
    titulo: 'Holerites (Folha de Pagamento)',
    subtitulo: 'Divisão inteligente multi-página com suporte a acentos e arquivamento nas pastas dos servidores e vereadores.',
    badge: 'PDF',
    status: 'ATIVO',
  },
  {
    id: 'espelho-ponto',
    grupo: 'ARQUIVO_OFICIAL',
    grupoTitulo: 'Arquivo Oficial',
    titulo: 'Espelho Ponto',
    subtitulo: 'Divisão por servidor preservando múltiplas folhas e arquivamento estruturado por ano e mês no Drive.',
    badge: 'PDF',
    status: 'ATIVO',
  },
  {
    id: 'anexos-gmail',
    grupo: 'ARQUIVO_OFICIAL',
    grupoTitulo: 'Arquivo Oficial',
    titulo: 'Arquivo Geral (E-mail & IA)',
    subtitulo: 'Classificação inteligente automática 24/7 do e-mail arquivo@camaraitapoa.sc.gov.br com memória de decisões da IA e relatórios de pastas.',
    badge: 'IA',
    status: 'ATIVO',
  },
  {
    id: 'configuracoes',
    grupo: 'ADMINISTRACAO',
    grupoTitulo: 'Administração & Segurança',
    titulo: 'Pastas Drive, Usuários e Auditoria',
    subtitulo: 'Gestão de pastas anuais, vínculos de pastas de servidores, credenciais de acesso e trilha de auditoria.',
    status: 'ATIVO',
  },
];
