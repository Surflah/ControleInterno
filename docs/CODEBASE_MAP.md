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
    ├── core/
    │   ├── types.ts                          # Interfaces de todos os módulos
    │   └── modules-registry.ts               # Catálogo modular da sidebar (expansível)
    ├── lib/
    │   ├── password.ts                       # Hash/verificação scrypt
    │   ├── session-token.ts                  # JWT HS256 (jose) cookie uci_camara_itapoa_session
    │   ├── auth-server.ts                    # Helpers de sessão e auditoria no servidor
    │   └── text-utils.ts                     # CPF, NFD sem acento, data por extenso SP, extração de IDs Drive
    ├── middleware.ts                         # Proteção global de páginas e rotas /api/*
    ├── services/
    │   ├── db.ts                             # SQLite WAL (users, settings, year_folders, year_counters, pareceres_rh, employee_folders, archive_batches, audit_logs)
    │   ├── google-drive.ts                   # Cliente OAuth2 Google Drive v3 + Docs v1 + exportação/download PDF em memória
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
    │       ├── arquivo/gmail/                # Disparo da rotina de anexos do Gmail
    │       └── admin/                        # Pastas anuais, vínculos de servidores, usuários/senhas e auditoria
    └── components/
        ├── ControleInternoApp.tsx            # Shell principal responsivo com sidebar modular
        └── modules/                          # DashboardModule, ParecerRhModule, DivisorPdfModule, GmailModule, AdminModule
```
