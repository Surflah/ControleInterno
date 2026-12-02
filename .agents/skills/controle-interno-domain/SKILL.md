---
name: controle-interno-domain
description: >-
  Domain rules for Controle Interno modules: HR Opinion generation (Parecer de Nomeação e Exoneração
  with automatic annual numbering, current date, Nome/CPF input, and annual Drive folder config),
  smart Unicode & multi-page PDF splitter/archiver for Holerites and Espelho Ponto, and Gmail
  attachments workflow. Activate whenever working on business logic of any Controle Interno module.
---

# Regras de Domínio — Unidade de Controle Interno

## 1. Módulo RH: Parecer de Nomeação e Exoneração
- **Modelo Oficial Google Docs**: `116zIRAfV2SuK9QdqHcly6hv4hJC7mmKUtasXXurL23Y`.
- **Numeração Automática Anual**:
  - Formato `NN-AAAA` (ex.: `01-2026` ... `30-2026`, próximo em 2026 = `31-2026`; ao iniciar `2027` reinicia automaticamente em `01-2027`).
  - Sincroniza tanto com a tabela local `pareceres_rh` quanto com os arquivos já existentes na pasta anual do Google Drive para evitar duplicidade.
- **Data Automática**: Sempre o dia atual em `America/Sao_Paulo`, por extenso em português (`1 de dezembro de 2026`), preenchendo `<<Data>>`.
- **Entrada Simplificada (Sem Planilha)**:
  - Obrigatórios: **Nome completo**, **CPF** (formatado `000.000.000-00`) e **Tipo** (`NOMEACAO` → `<<Processo>> = NOMEAÇÃO`, `<<minúscula>> = nomeação`, título `Nomeação`; `EXONERACAO` → `<<Processo>> = EXONERAÇÃO`, `<<minúscula>> = exoneração`, título `Exoneração`).
  - Opcional: **Cargo**. Se informado, substitui `<<Cargo>>`. Se deixado em branco, remove ` ao cargo de <<Cargo>>` no corpo do texto e coloca `—` na célula da tabela para manter redação jurídica impecável.
- **Pasta Anual no Google Drive**:
  - Ano `2026` pré-configurado com `18svWrN8VwC19Rrj6s1IfQv4ard9GPVG4`.
  - No 1º parecer de cada novo ano (ou caso o ano não tenha pasta configurada), o sistema solicita ao usuário colar o Link ou ID da pasta do Drive e salva em `year_folders`.
  - Título do arquivo gerado: `Parecer Controle Interno {numero} - {Nomeação|Exoneração} - {nome}`.

## 2. Módulo Arquivo Oficial: Dividir e Arquivar Holerites & Espelho Ponto
- **Extração Unicode Completa (Correção do Bug de Acentos como `Márcio`)**:
  - Nunca usar `[A-Z]` puro. Capturar letras latinas acentuadas (`\p{L}` com flag `u`) e normalizar quebras de linha antes de `Período Folha` (`MM/AAAA`) ou `Cargo:`.
  - **Holerite (IPM Atende.Net)**: cabeçalho `604118-00 MÁRCIO JOSÉ PUGLIA DE \n MELO07/2026` → extrai matrícula `604118-00`, nome `MÁRCIO JOSÉ PUGLIA DE MELO` e competência `07-2026`.
  - **Espelho Ponto (IPM Atende.Net)**: linha `Funcionário: 604095-00    FLAVIO DE SOUZA FERREIRA` antes de `Cargo:` → extrai matrícula `604095-00`, nome `FLAVIO DE SOUZA FERREIRA` e competência `Periodo Folha: 08/2026` → `08-2026`.
- **Agrupamento Inteligente Multi-Página**:
  - Agrupa todas as páginas do mesmo funcionário (pela matrícula ou nome normalizado sem acento) em **um único PDF por funcionário**.
  - Se uma página subsequente for continuação sem cabeçalho `Funcionário:` (e não for página final de resumo geral da folha), anexa automaticamente ao funcionário corrente em vez de descartar a página.
- **Nomenclatura Padrão no Google Drive**:
  - Holerite: `{NOME SEM ACENTO MAIÚSCULO} - {MM}-{AAAA}.pdf`
  - Espelho Ponto: `Espelho Ponto - {MM}-{AAAA} - {NOME SEM ACENTO MAIÚSCULO}.pdf`
- **Localização e Criação de Pastas no Google Drive**:
  - Pastas base padrão: `Servidores` (`1gJB_h2tmKodV6lKccV_UAVeZxtj09XMB`) e `Vereadores` (`1L9fP07LShpsDqf8IvU8PN4lnUrHjzTxI`), além de vínculos diretos salvos em `employee_folders`.
  - Busca insensível a acentos e caixa (`MÁRCIO JOSÉ PUGLIA DE MELO` encontra `MARCIO JOSE PUGLIA DE MELO` automaticamente).
  - **Pasta Ausente**: quando a pasta do funcionário não existir no Drive, o sistema alerta na tela de revisão e permite **criar a pasta na hora** (em `Servidores`, `Vereadores` ou outra pasta indicada) **ou colar o Link/ID** de uma pasta existente, salvando o vínculo para usos futuros.
  - Subestrutura automática dentro da pasta do servidor/vereador: `Holerites e Espelhos Ponto / {AAAA} / {MM}-{AAAA}`.
