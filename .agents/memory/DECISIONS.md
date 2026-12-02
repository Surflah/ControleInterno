# Decisões Arquiteturais e de Produto — Controle Interno (UCI)

## ADR-001 — Stack Fullstack Unificada (2026-12-01)
- **Contexto**: Migrar o sistema desktop Python/Tkinter (`divPDF`) para uma plataforma web moderna na VPS da Câmara (`177.153.60.71`), alinhada aos demais sistemas (`Comissoes`, `eventos`, `PautaOnline`).
- **Decisão**: Adotar **Next.js 15 (App Router) + TypeScript + SQLite nativo (`node:sqlite` WAL)** na porta `3009`, com `googleapis` para integração direta Google Drive/Docs OAuth2 (reaproveitando `credentials.json` + `token.json` existentes com auto-refresh) e `unpdf` + `pdf-lib` para divisão inteligente de PDFs em memória/disco temporário.
- **Impacto**: Aplicação única rápida, tipada, fácil de manter e expandir com novos módulos de Controle Interno, sem depender de múltiplos processos no servidor.

## ADR-002 — Novo Fluxo de Parecer RH sem Planilha (2026-12-01)
- **Contexto**: Antes era necessário preencher uma planilha Google Sheets antes de emitir o parecer no sistema.
- **Decisão**: Eliminar dependência da planilha. O sistema gera numeração sequencial automática por ano (`NN-AAAA`, iniciando em `31-2026` em 2026 após os 30 já emitidos e reiniciando em `01-AAAA` a cada novo ano), aplica sempre a data atual por extenso (`America/Sao_Paulo`), exige apenas **Nome**, **CPF** e seleção **Nomeação / Exoneração** (com Cargo opcional) e solicita o Link/ID da pasta do Google Drive apenas no primeiro uso de cada ano (`2026` já configurado).
- **Impacto**: Emissão de parecer reduzida a poucos segundos, com histórico auditável no banco SQLite.

## ADR-003 — Divisor Inteligente Unicode + Multi-página e Gestão de Pastas Drive (2026-12-01)
- **Contexto**: Nomes acentuados como `Márcio` eram cortados para `M`, documentos de 2 páginas falhavam e pastas inexistentes no Drive não podiam ser criadas/vinculadas na hora.
- **Decisão**: Extrair matrícula + nome completo com regex Unicode (`\p{L}`), normalizar NFD para correspondência insensível a acentos no Google Drive (`Servidores`, `Vereadores` e vínculos salvos em `employee_folders`), agrupar múltiplas páginas por funcionário (com cabeçalho repetido ou página de continuação) e exibir pré-visualização interativa com botões para **criar pasta no Drive** ou **colar Link/ID de pasta existente** antes/durante o arquivamento.
- **Impacto**: Zero perda de páginas, 100% de precisão em nomes acentuados e resolução imediata de novos servidores/vereadores.
