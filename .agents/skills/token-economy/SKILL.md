---
name: token-economy
description: >-
  Context compression, surgical file reading, terminal output pruning, and codebase atlas
  navigation (Headroom + Cartographer). Activate throughout development to minimize token
  consumption while keeping reasoning fast and accurate.
---

# Token Economy — Compressão de Contexto & Atlas de Código

Aplica os protocolos **Headroom** (economia de janela de contexto) e **Cartographer** (navegação guiada por mapa) em todos os prompts do projeto **Controle Interno**.

## 1. Navegação Guiada por Mapa (`docs/CODEBASE_MAP.md`)
- Consulte [`docs/CODEBASE_MAP.md`](../../../docs/CODEBASE_MAP.md) antes de fazer buscas amplas no código.
- Sempre atualize `docs/CODEBASE_MAP.md` ao criar novos módulos, rotas de API ou tabelas no SQLite.

## 2. Leitura Cirúrgica de Arquivos
- Prefira buscar o símbolo/trecho exato e usar `read_file` com `StartLine` e `EndLine` em vez de ler arquivos extensos inteiros.
- Nunca releia os scripts antigos da pasta `divPDF/`: consulte primeiro `.agents/memory/LEGACY_SYSTEM_SPEC.md`.

## 3. Contenção de Saída de Terminal
- Filtre comandos verbosos (`npm install`, `npm run build`, deploys SSH) com `--silent` ou `| tail -n 35` quando precisar apenas validar sucesso ou inspecionar o erro final.

## 4. Edições Atômicas e Respostas Diretas
- Prefira `edit_file` pontual em vez de reescrever arquivos grandes com `write_file`.
- Referencie arquivos modificados com links clicáveis e resumos objetivos sem duplicar código longo no chat.
