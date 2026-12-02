---
name: controle-interno-memory
description: >-
  Exclusive persistent cross-session memory skill for the Controle Interno (UCI) web system
  of Câmara Municipal de Itapoá. Activate at the start of every session or prompt to load
  current project state and architectural decisions, and at the end of every milestone to
  persist progress into .agents/memory/.
---

# Controle-Interno-Memory — Memória Persistente Exclusiva do Projeto

Esta skill é **exclusiva deste projeto (`Controle Interno`)** para garantir memória contínua entre sessões e prompts, evitando retrabalho de leitura do sistema legado (`divPDF`) e preservando o histórico de todos os módulos e evoluções solicitadas.

## Estrutura de Armazenamento (`.agents/memory/`)

1. [`PROJECT_STATE.md`](../../memory/PROJECT_STATE.md):
   - Resumo executivo vivo (~80 linhas máx.): fase atual, módulos ativos, próximo número de parecer, status da VPS/GitHub/Portal Central e próximos passos.
2. [`DECISIONS.md`](../../memory/DECISIONS.md):
   - Registro histórico de decisões arquiteturais e regras de negócio (formato ADR enxuto: Data, Contexto, Decisão e Impacto).
3. [`LEGACY_SYSTEM_SPEC.md`](../../memory/LEGACY_SYSTEM_SPEC.md):
   - Especificação técnica completa do aplicativo desktop antigo (`divPDF`), formatos reais dos PDFs da folha/ponto (IPM Atende.Net), template Google Docs de Pareceres RH e mapeamento das pastas do Google Drive.

## Protocolo Obrigatório em Todo Prompt

### 1. Na Abertura da Tarefa
1. Leia [`PROJECT_STATE.md`](../../memory/PROJECT_STATE.md) e [`docs/CODEBASE_MAP.md`](../../../docs/CODEBASE_MAP.md).
2. Se houver mudança de regra de negócio, arquitetura, banco ou integração Google, consulte [`DECISIONS.md`](../../memory/DECISIONS.md).
3. Se precisar conferir detalhes do legado `divPDF` ou layout bruto dos PDFs da Câmara, leia apenas a seção específica de [`LEGACY_SYSTEM_SPEC.md`](../../memory/LEGACY_SYSTEM_SPEC.md).

### 2. No Fechamento da Tarefa
1. Atualize [`PROJECT_STATE.md`](../../memory/PROJECT_STATE.md) e [`docs/CODEBASE_MAP.md`](../../../docs/CODEBASE_MAP.md) caso novos arquivos/rotas/módulos tenham sido criados.
2. Registre novas decisões ou mudanças de regra em [`DECISIONS.md`](../../memory/DECISIONS.md).

### 3. Regras de Ouro
- **Zero Segredos**: Jamais salve tokens OAuth2, `client_secret`, chaves SSH, PATs do GitHub ou senhas em texto puro nos arquivos de memória.
- **Concisão**: Mantenha `PROJECT_STATE.md` direto ao ponto para economizar tokens em toda abertura de prompt.
