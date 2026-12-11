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

## ADR-004 — Fluxo Conferência → Aprovar → Assinatura Digital (Itapoá Sign) → Google Drive sem armazenamento na VPS (2026-12-02)
- **Contexto**: Após gerar o Google Docs do Parecer RH, o Analista de Controle Interno realiza conferência/edição no Docs e precisa aprovar o parecer para gerar PDF, solicitar sua assinatura digital no **Itapoá Sign** (mesma VPS, porta `8001`) e salvar o PDF assinado de volta na pasta do ano no Google Drive com opção de download, sem reter documentos salvos na VPS.
- **Decisão**: Criar `src/services/itapoa-sign.ts` e evoluir `parecer-rh.ts` com 3 estágios (`EM_CONFERENCIA` → `AGUARDANDO_ASSINATURA` → `ASSINADO`): (1) exportar o Google Docs atualizado em `Buffer` na RAM; (2) enviar via `POST /api/documentos/` no SGAD para `Flavio de Souza Ferreira` (`assinante_id=2`, `area_envio=5`); (3) monitor automático (servidor 15s + cliente 6s) captura o PDF assinado em memória assim que concluído no Itapoá Sign e grava na mesma pasta anual do Google Drive (`folder_id`); (4) rota `/api/rh/pareceres/download` faz stream direto do Google Drive. Atualizado também o card em `sistemas.camaraitapoa.sc.gov.br` para `"Emissão de pareceres, auditorias."`.
- **Impacto**: Fluxo ponta a ponta automatizado com push notification no app Itapoá Sign e zero acúmulo de PDFs na VPS do Controle Interno.

## ADR-005 — Autenticação Interna sem Senha no Itapoá Sign + Fallback Modal e Controle Mensal de Envios ao Drive (2026-12-02)
- **Contexto**: Evitar interrupção caso o usuário altere sua senha pessoal no Itapoá Sign e exibir logo ao abrir o sistema quais meses recentes de Holerites e Espelho Ponto já foram enviados ao Google Drive e quais faltam enviar.
- **Decisão**: (1) Autenticação em 2 camadas em `itapoa-sign.ts`: token JWT `SimpleJWT` interno assinado localmente na VPS (`SGAD_INTERNAL_SIGNING_KEY`, independente de senha) + fallback automático em `<dialog>` (`SGAD_AUTH_REQUIRED` HTTP 428) caso qualquer credencial falhe, salvando a nova senha em `settings`; (2) tabela de cache `competencias_status` sincronizada com varredura rápida das pastas `MM-YYYY` no Google Drive, exibida no `DashboardModule` e no topo do `DivisorPdfModule`.
- **Impacto**: Integração imune a trocas de senha no Itapoá Sign e visibilidade instantânea de competências pendentes (ex.: `11/2026`).

## ADR-006 — Classificador Inteligente 24/7 do Arquivo Geral (`arquivo@camaraitapoa.sc.gov.br`) com IA Gemini e Memória de Decisões (2026-12-11)
- **Contexto**: Substituir o fluxo do Google Workspace Studio que cometia falhas ao arquivar PDFs e ODTs recebidos em `arquivo@camaraitapoa.sc.gov.br` (criava pastas literais falsas `"Meu drive"` e `"Compartilhados Comigo"`, divergia de `"Projetos de Leis Ordinários"`, confundia comprovantes de e-mail administrativos com legislativos e jogava processos de Compras/RH/Prestação de Contas em `"outro."`).
- **Decisão**: Construir motor híbrido em 4 camadas (`arquivo-geral-classifier.ts` + `arquivo-geral-daemon.ts` iniciado via `src/instrumentation.ts`):
  1. **Extração em memória RAM**: leitura do texto interno de `.pdf` (`unpdf`), `.odt` e `.docx` (`JSZip`) + assunto e anexos irmãos do mesmo e-mail, sem gravar arquivos em disco na VPS.
  2. **20 Regras Oficiais Determinísticas + IDs Reais do Drive**: Câmara Mirim transversal (`Escola do Legislativo/{ano}/camara mirim`), `PLO`/`PLC` + `Histórico` + `Parecer` em `PLO {numero}-{ano}` / `PLC {numero}-{ano}`, `Ata`, `Ofício`, `Ofício Resposta`, `Indicação`, `Portaria`, `Requerimento`, `Moção`, `Decreto Legislativo`, `Termo de Uso`, `Termo de Responsabilidade`, `Termo de Devolução` e separação semântica entre `email Administrativo` (`Comprovante de e.mail/{ano}`) e `email Legislativo` (`Legislativo/Assinaturas/{ano}`).
  3. **Memória Persistente da IA (`arquivo_ia_memoria`)**: precedentes aprendidos pela IA e correções ensinadas via botão `"Mover / Ensinar IA"` são aplicados automaticamente em documentos futuros semelhantes.
  4. **IA Gemini + Catálogo Vivo do Drive**: para documentos fora das 20 regras fixas, consulta `gemini-flash-lite-latest` / `gemini-flash-latest` contra o catálogo real de pastas do Google Drive e cria subpastas faltantes automaticamente (registradas em `arquivo_pastas_criadas` e `arquivo_geral_itens`).
- **Impacto**: Arquivamento 100% automático a cada 3 minutos com marcador `Arquivado-UCI` no Gmail, relatório auditável de arquivos e pastas criadas, e aprendizado contínuo sem pastas duplicadas.
