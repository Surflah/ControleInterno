# Controle Interno (UCI) — Diretrizes do Agente (Câmara Municipal de Itapoá)

Este arquivo define as regras permanentes do sistema web da **Unidade de Controle Interno (`Controle Interno`)** da Câmara Municipal de Itapoá-SC, garantindo organização arquitetural modular, excelência visual (UI/UX), integridade com Google Drive/Docs e economia rigorosa de tokens em todos os prompts.

## 1. Memória Exclusiva e Economia de Tokens
- **Consulta Obrigatória ao Iniciar**: Antes de planejar ou editar qualquer código, ative a skill `controle-interno-memory` e leia [`.agents/memory/PROJECT_STATE.md`](.agents/memory/PROJECT_STATE.md) para carregar o estado atual, módulos implementados, infraestrutura e próximos passos.
- **Especificação Completa do Sistema Legado (`divPDF`)**: Jamais releia todos os scripts Python antigos em `divPDF/` sem necessidade explícita. Todo o funcionamento original, IDs de pastas/templates públicos do Drive, bugs corrigidos e regras de migração já estão documentados em [`.agents/memory/LEGACY_SYSTEM_SPEC.md`](.agents/memory/LEGACY_SYSTEM_SPEC.md). Use `StartLine`/`EndLine` para leituras cirúrgicas.
- **Decisões Arquiteturais**: Consulte e atualize [`.agents/memory/DECISIONS.md`](.agents/memory/DECISIONS.md) sempre que adicionar novos módulos ou alterar regras de negócio, banco, autenticação ou deploy.

## 2. Uso de Skills Modulares (Progressive Disclosure)
Ative sob demanda as skills do projeto em `.agents/skills/` (além das skills globais do Antigravity, especialmente **`modern-web-guidance`** antes de criar/alterar HTML, CSS, formulários, tabelas ou modais):
- `controle-interno-memory`: **Exclusiva para gestão da memória persistente deste projeto** (`.agents/memory/PROJECT_STATE.md`, `DECISIONS.md` e `LEGACY_SYSTEM_SPEC.md`). Ativar no início e no fechamento de cada entrega.
- `token-economy`: Protocolos Headroom de compressão de contexto, leitura cirúrgica por linhas, contenção de saída de terminal e manutenção do [`docs/CODEBASE_MAP.md`](docs/CODEBASE_MAP.md).
- `frontend-excellence`: Design system institucional da Unidade de Controle Interno (paleta Azul-Marinho & Esmeralda Institucional, tipografia `Plus Jakarta Sans` + `JetBrains Mono`, modais `<dialog>` nativos, validação `:user-invalid`, tabelas responsivas com `@container` e fluxo interativo de upload/revisão de PDFs).
- `clean-architecture`: Arquitetura modular em Next.js 15 (App Router) + TypeScript estrito + SQLite nativo (`node:sqlite` WAL), autenticação `scrypt` + sessão JWT `HttpOnly`, trilha de auditoria (`audit_logs`) e escalabilidade limpa para novos módulos futuros do Controle Interno.
- `controle-interno-domain`: Regras de negócio dos módulos (Pareceres RH de Nomeação/Exoneração com numeração anual automática, data atual automática e pasta anual do Drive; Divisor Inteligente Unicode e Multi-página de Holerites e Espelhos Ponto com criação/vínculo de pastas no Drive; Automação de Anexos do Gmail).
- `frontend-design`: Diretrizes de alto rigor visual e hierarquia de interface (de `sickn33/agentic-awesome-skills`).
- `tokenleak`: Regras enxutas de economia de tokens durante leituras, logs e chamadas de ferramentas.
- `llm-cost-optimization`: Boas práticas de redução de custo de chamadas Gemini (modelos econômicos, prompts concisos e cache/deduplicação).
- `webapp-testing`: Validação local automatizada via Playwright quando necessário.
- `subagent-orchestrator`: Coordenação paralela de subagentes para tarefas amplas com consciência de cota.

## 3. Padrões de Engenharia, Segurança e Infraestrutura
- **Modularidade Estrita para Expansão**: Cada módulo do Controle Interno vive isolado em `src/core/`, `src/services/`, `src/app/api/` e `src/components/modules/`, facilitando a adição de novos módulos em prompts futuros sem acoplamento.
- **Segurança Estrita de Credenciais**: `credentials.json`, `token.json`, `.env`, hashes de senha e `JWT_SECRET` ficam exclusivamente em `data/` e `.env` no servidor/ambiente local (ignorados pelo `.gitignore`), **jamais** versionados no GitHub ou expostos em `.agents/memory/`.
- **Política de Suporte de Navegadores**: Utilizar recursos Baseline Widely Available nativamente e aplicar fallbacks leves recomendados pelo `modern-web-guidance` para recursos Newly/Limited Available (`<dialog>`, `:user-invalid`, `@container`).
- **Infraestrutura VPS**: Produção em `https://controleinterno.camaraitapoa.sc.gov.br` (VPS `177.153.60.71`, porta `3009`, serviço systemd `controleinterno.service`, Nginx + SSL Let's Encrypt e card no portal `https://sistemas.camaraitapoa.sc.gov.br/`).
