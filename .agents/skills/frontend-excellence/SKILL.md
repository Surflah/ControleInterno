---
name: frontend-excellence
description: >-
  Institutional UI/UX design system for Unidade de Controle Interno (Câmara Municipal de Itapoá),
  combining Navy/Emerald palette, modular sidebar shell, native <dialog> modals, :user-invalid
  validation, @container responsive tables, and interactive PDF split/archive preview. Activate
  whenever building or refining any UI page or component.
---

# Frontend Excellence — Unidade de Controle Interno (UCI)

Antes de implementar qualquer interface HTML/CSS/JS (formulários, login, modais, tabelas, upload), siga as diretrizes do **`modern-web-guidance`** já consolidadas abaixo.

## 1. Identidade Visual Institucional (Controle Interno)
- **Paleta Principal (CSS Custom Properties)**:
  - Superfícies: `--bg-app: #f4f7fb` | `--bg-surface: #ffffff` | `--bg-sidebar: #071326` | `--bg-sidebar-hover: #0f2342`
  - Marca & Acento UCI: `--emerald-600: #059669` | `--emerald-700: #047857` | `--emerald-soft: #ecfdf5` | `--cyan-500: #0ea5e9`
  - Texto & Bordas: `--ink-900: #0f172a` | `--ink-600: #475569` | `--ink-400: #94a3b8` | `--border: #e2e8f0`
  - Semânticas: `--ok: #047857` (`#ecfdf5`) | `--warn: #b45309` (`#fffbeb`) | `--err: #b91c1c` (`#fef2f2`)
- **Tipografia**: `Plus Jakarta Sans` (interface e títulos) + `JetBrains Mono` (`tabular-nums` para números de parecer `31-2026`, CPFs, matrículas `604118-00` e IDs do Drive).

## 2. Padrões Modernos Obrigatórios (`modern-web-guidance`)
- **Formulário de Login (`/login`)**:
  - `<form>` semântico real, `<label for="...">` explícitos, `autocomplete="username"` com `spellcheck="false"` no usuário/e-mail, `autocomplete="current-password"` na senha, botão de alternar visualização da senha ("Mostrar/Ocultar senha"), `required` e permissão total para colar senha.
- **Validação Pós-Interação (`:user-invalid`)**:
  - Usar `:is(:user-invalid, .user-invalid-fallback)` para exibir bordas/mensagens de erro somente após interação/blur ou tentativa de envio, nunca ao carregar a página vazia. Colocar dicas de formato *acima* do `<input>`.
- **Modais Nativos (`<dialog>`)**:
  - Abrir sempre via `dialog.showModal()` (nunca adicionar `role="dialog"` ou `aria-modal` redundantes ao `<dialog>` nativo).
  - Nomear com `aria-labelledby`, aplicar `overscroll-behavior: contain` em `dialog:modal` e `overflow: hidden; overscroll-behavior: contain` em `dialog::backdrop`, e nunca travar `overflow: hidden` no `body`.
- **Tabelas Responsivas (`@container`)**:
  - Envolver tabelas em `.table-region` (`container-type: inline-size; overflow: auto; tabindex="0"; role="region"`), cabeçalho `<thead>` sticky no desktop e conversão automática em cards empilhados com rótulos `::before` em containers estreitos (`@container (width < 680px)`).
