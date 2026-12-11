# Codebase Map — Controle Interno (UCI)

Mapa arquitetural enxuto para navegação rápida com economia de tokens (`token-economy`).

## Árvore Principal
```text
/
├── AGENTS.md                                 # Regras globais permanentes do agente
├── .agents/
│   ├── memory/                               # Memória persistente exclusiva (PROJECT_STATE, DECISIONS, LEGACY_SYSTEM_SPEC)
│   └── skills/                               # Skills: controle-interno-memory, token-economy, frontend-excellence, clean-architecture, controle-interno-domain
├── deploy/
│   ├── controleinterno.service               # Unidade systemd (porta 3009)
│   └── nginx-controleinterno.conf            # Proxy reverso Nginx (client_max_body_size 80M)
├── deploy-vps.sh                             # Script idempotente de deploy na VPS (177.153.60.71)
├── scripts/
│   └── set-admin-password.ts                 # Utilitário CLI para troca rápida de senha admin
└── src/
    ├── instrumentation.ts                    # Hook Node.js de boot do Next.js (agenda verificador horário comercial do Arquivo Geral)
    ├── core/
    │   ├── types.ts                          # Interfaces de todos os módulos (Pareceres, PDF, Competências, Arquivo Geral IA)
    │   └── modules-registry.ts               # Catálogo modular da sidebar (expansível)
    ├── lib/
    │   ├── password.ts                       # Hash/verificação scrypt
    │   ├── session-token.ts                  # JWT HS256 (jose) cookie uci_camara_itapoa_session
    │   ├── auth-server.ts                    # Helpers de sessão e auditoria no servidor
    │   └── text-utils.ts                     # CPF, NFD sem acento, data por extenso SP, extração de IDs Drive
    ├── middleware.ts                         # Proteção global de páginas e rotas /api/*
    ├── services/
    │   ├── db.ts                             # SQLite WAL (users, settings, year_folders, pareceres_rh, arquivo_geral_itens, arquivo_pastas_criadas, arquivo_ia_memoria, audit_logs)
    │   ├── google-drive.ts                   # Cliente OAuth2 Google Drive v3 + Docs v1 + Gmail v1 + fluxo OAuth2 incremental
    │   ├── arquivo-geral-classifier.ts       # Extrator em memória (.pdf/.odt/.docx), 20 regras oficiais, catálogo real do Drive, IA Gemini e Memória de Decisões
    │   ├── arquivo-geral-daemon.ts           # Robô 24/7 (a cada 3 min) com marcador Arquivado-UCI no Gmail + função Mover e Ensinar IA
    │   ├── itapoa-sign.ts                    # Integração em memória com Itapoá Sign (SGAD porta 8001) para assinatura de Flavio
    │   ├── parecer-rh.ts                     # Fluxo completo: Emissão Docs -> Conferência -> Aprovar (PDF + Itapoá Sign) -> Retorno Assinado ao Drive
    │   └── pdf-splitter.ts                   # Divisor PDF Unicode + agrupamento multi-página + arquivamento no Drive (sem reter PDFs na VPS)
    ├── app/
    │   ├── login/page.tsx                    # Tela de login institucional
    │   ├── page.tsx                          # Entrada autenticada do painel
    │   └── api/
    │       ├── auth/{login,logout,me}/       # Autenticação e sessão
    │       ├── dashboard/                    # Indicadores iniciais, status OAuth2 e painel mensal de competências no Drive
    │       ├── rh/pareceres/                 # GET estado/histórico | POST emitir, aprovar p/ assinatura e sincronizar | /download (stream do Drive)
    │       ├── arquivo/competencias/         # GET/POST conferência de competências enviadas/pendentes no Google Drive
    │       ├── arquivo/pdf/{dividir,pasta,arquivar,download}/ # Fluxo completo de Holerites e Espelho Ponto
    │       ├── arquivo/geral/                # GET relatórios/memória/catálogo | POST OAuth Gmail, verificação imediata, upload teste, mover & ensinar IA
    │       ├── arquivo/gmail/                # Rota legada Apps Script
    │       └── admin/                        # Pastas anuais, vínculos de servidores, usuários/senhas e auditoria
    └── components/
        ├── ControleInternoApp.tsx            # Shell principal responsivo com sidebar modular
        └── modules/                          # DashboardModule, ParecerRhModule, DivisorPdfModule, GmailModule (Arquivo Geral IA), AdminModule
```
