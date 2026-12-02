---
name: clean-architecture
description: >-
  Modular Next.js 15 + TypeScript + SQLite (node:sqlite WAL) architecture, scrypt + JWT HttpOnly
  authentication, AuditLog trail, Google OAuth2 server-side credential storage, and VPS deploy
  standards for Controle Interno. Activate when building backend APIs, database, auth, or deploy.
---

# Clean Architecture & Infraestrutura — Controle Interno

## 1. Stack Tecnológica
- **Fullstack**: **Next.js 15 (App Router)** + **React 19** + **TypeScript estrito**.
- **Banco de Dados**: **SQLite nativo (`node:sqlite` com `PRAGMA journal_mode = WAL`)** em `data/controle-interno.db` — zero binários C++ externos, altíssima velocidade e backup trivial em arquivo único.
- **Autenticação**: Hash de senha com `node:crypto` (`scryptSync` + `timingSafeEqual`) + cookie de sessão assinado `HS256` (`jose`, `HttpOnly`, `SameSite=Lax`, `Secure` em HTTPS) validado em `src/middleware.ts`.
- **Motor PDF & Google APIs**:
  - `unpdf` (extração de texto página a página com suporte total a UTF-8 e acentuação em português) + `pdf-lib` (divisão e mesclagem vetorial sem perda de fontes/assinaturas).
  - `googleapis` com OAuth2 `refresh_token` persistido em `data/google/token.json` e `data/google/credentials.json` (renovação automática transparente no servidor).

## 2. Organização Modular para Múltiplos Módulos
```text
src/
├── core/
│   ├── types.ts              # Contratos TypeScript de todos os módulos
│   └── modules-registry.ts   # Registro central dos módulos do Controle Interno (fácil expansão)
├── lib/
│   ├── session-token.ts      # Assinatura/verificação JWT Edge-compatible (jose)
│   ├── password.ts           # Hash e verificação scrypt
│   └── text-utils.ts         # Normalização Unicode/NFD, CPF, datas por extenso pt-BR, IDs Drive
├── services/
│   ├── db.ts                 # SQLite WAL (users, settings, year_folders, pareceres_rh, employee_folders, archive_batches, audit_logs)
│   ├── google-drive.ts       # Cliente OAuth2 Google Drive v3 + Docs v1 + Apps Script
│   ├── parecer-rh.ts         # Emissão de Parecer Nomeação/Exoneração + numeração anual automática
│   └── pdf-splitter.ts       # Divisor inteligente de Holerites e Espelhos Ponto (multi-página + acentos)
├── app/
│   ├── login/page.tsx        # Tela de acesso institucional
│   ├── (protected)/          # Shell autenticado com sidebar modular
│   └── api/                  # Endpoints REST organizados por módulo (/api/auth, /api/rh/pareceres, /api/arquivo/pdf, /api/arquivo/gmail, /api/admin)
└── components/               # Shell, Sidebar e painéis modulares independentes
```
