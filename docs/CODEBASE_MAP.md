# Codebase Map — Controle Interno (UCI)

Mapa arquitetural enxuto para navegação rápida com economia de tokens (`token-economy`).

## Árvore Principal
```text
/
├── AGENTS.md                                 # Regras globais permanentes do agente
├── .agents/
│   ├── memory/                               # Memória persistente exclusiva (PROJECT_STATE, DECISIONS, LEGACY_SYSTEM_SPEC)
│   └── skills/                               # Skills: controle-interno-memory, token-economy, frontend-excellence, clean-architecture, controle-interno-domain, frontend-design, tokenleak, llm-cost-optimization, webapp-testing, subagent-orchestrator
├── public/
│   ├── manifest.webmanifest                  # Manifesto PWA instalável no celular (iOS/Android)
│   ├── sw.js                                 # Service Worker para Notificações Push nativas
│   └── icon-{192,512}.png                    # Ícones PWA gerados do brasão
├── deploy/
│   ├── controleinterno.service               # Unidade systemd (porta 3009)
│   └── nginx-controleinterno.conf            # Proxy reverso Nginx (client_max_body_size 80M)
├── deploy-vps.sh                             # Script idempotente de deploy na VPS (177.153.60.71)
├── scripts/
│   ├── set-admin-password.ts                 # Utilitário CLI para troca rápida de senha admin
│   └── organizar-temporarios.ts              # Organização pontual da pasta Temporários para arquivar
└── src/
    ├── instrumentation.ts                    # Boot Node.js: inicia Arquivo Geral (1h comercial) + Rotina Diária (Alertas/Forms)
    ├── core/
    │   ├── types.ts                          # Interfaces de todos os módulos
    │   └── modules-registry.ts               # Catálogo modular da sidebar (expansível)
    ├── lib/
    │   ├── password.ts                       # Hash/verificação scrypt
    │   ├── session-token.ts                  # JWT HS256 (jose) cookie uci_camara_itapoa_session
    │   ├── auth-server.ts                    # Helpers de sessão e auditoria no servidor
    │   ├── push-client.ts                    # Registro SW e assinatura Web Push no cliente
    │   └── text-utils.ts                     # CPF, NFD sem acento, data por extenso SP, extração de IDs Drive
    ├── middleware.ts                         # Proteção global de páginas e rotas /api/* (libera manifest/sw/ícones)
    ├── services/
    │   ├── db.ts                             # SQLite WAL (users, settings, pareceres_rh, arquivo_geral_*, alertas_uci, emails_triados, relatorios_diarios, push_subscriptions, audit_logs)
    │   ├── google-drive.ts                   # OAuth2 Drive/Docs/Gmail (arquivo@) + Gmail readonly multi-conta (flavio@, controleinterno@)
    │   ├── web-push.ts                       # VAPID automático + disparo Web Push para dispositivos registrados
    │   ├── diarias-monitor.ts                # Monitor direto do Diárias 2.0 (SimpleJWT interno em 127.0.0.1:8000)
    │   ├── email-alertas-monitor.ts          # Triagem IA Gemini de flavio@ e controleinterno@ (gmail.readonly, nunca marca lido)
    │   ├── relatorio-diario.ts               # Gerador IA (Resolução nº 7/2014 + Arquivo Geral), Modo Recesso, horário quebrado e envio ao Google Forms
    │   ├── rotina-diaria-daemon.ts           # Agendador leve (3x/dia Seg–Sex + minuta fim do dia + disparo aprovado)
    │   ├── arquivo-geral-classifier.ts       # Extrator em memória (.pdf/.odt/.docx), 20 regras oficiais, catálogo Drive, Gemini e Memória IA
    │   ├── arquivo-geral-daemon.ts           # Verificador horário comercial (Seg–Sex 08h–17h) com marcador Arquivado-UCI
    │   ├── itapoa-sign.ts                    # Integração em memória com Itapoá Sign (SGAD porta 8001)
    │   ├── parecer-rh.ts                     # Fluxo Parecer RH -> Docs -> Aprovar -> Itapoá Sign -> PDF assinado no Drive
    │   └── pdf-splitter.ts                   # Divisor PDF Unicode + agrupamento multi-página + arquivamento no Drive
    ├── app/
    │   ├── login/page.tsx                    # Tela de login institucional
    │   ├── page.tsx                          # Entrada autenticada do painel
    │   └── api/
    │       ├── auth/{login,logout,me}/       # Autenticação e sessão
    │       ├── dashboard/                    # Indicadores iniciais, status OAuth2 e competências no Drive
    │       ├── alertas/                      # GET/POST Central de Alertas, tarefas manuais, OAuth readonly e Modo Recesso
    │       ├── relatorio-diario/             # GET/POST minuta IA, aprovação/agendamento, envio Google Forms e sessão Forms
    │       ├── push/                         # GET chave VAPID | POST inscrição/remoção/teste Web Push
    │       ├── rh/pareceres/                 # Emissão, aprovação p/ assinatura, sincronização e download
    │       ├── arquivo/competencias/         # Conferência de competências enviadas/pendentes no Drive
    │       ├── arquivo/pdf/{dividir,pasta,arquivar,download}/ # Holerites e Espelho Ponto
    │       ├── arquivo/geral/                # Arquivo Geral (E-mail & IA)
    │       ├── arquivo/gmail/                # Rota legada Apps Script
    │       └── admin/                        # Pastas anuais, vínculos, usuários e auditoria
    └── components/
        ├── ControleInternoApp.tsx            # Shell responsivo com sidebar, badge de alertas e barra inferior mobile PWA
        └── modules/                          # DashboardModule, AlertasModule, RelatorioDiarioModule, ParecerRhModule, DivisorPdfModule, GmailModule, AdminModule
```
