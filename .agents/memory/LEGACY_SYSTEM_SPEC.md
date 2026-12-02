# Especificação Técnica do Sistema Legado (`divPDF`)

Documento de referência permanente do aplicativo desktop antigo (`divPDF/controleInterno.py`) para evitar releituras desnecessárias dos scripts Python.

## 1. Visão Geral da Versão Antiga
- **Interface**: Aplicativo desktop local em Python 3 + `Tkinter` (`controleInterno.py`), com fundo `background.png` e dois menus principais:
  1. **Arquivo Oficial**: `Dividir Holerites`, `Arquivar Holerites`, `Dividir Espelho Ponto`, `Arquivar Espelho Ponto` e `Salvar Anexos do Gmail`.
  2. **Recursos Humanos**: `Parecer Admissão/Exoneração`.
- **Autenticação Google**: OAuth2 Desktop (`credentials.json` + `token.json` com `refresh_token`) usando escopos `drive`, `drive.file`, `documents`, `spreadsheets.readonly`.

## 2. IDs Oficiais no Google Drive / Docs / Apps Script
- **Modelo Google Docs de Parecer RH**: `116zIRAfV2SuK9QdqHcly6hv4hJC7mmKUtasXXurL23Y`
  - Placeholders no documento: `<<Número>>`, `<<Processo>>`, `<<Nome>>`, `<<CPF>>`, `<<Cargo>>`, `<<minúscula>>`, `<<Data>>`.
- **Pasta de Pareceres RH 2026**: `18svWrN8VwC19Rrj6s1IfQv4ard9GPVG4` (último parecer emitido no legado em 01/12/2026: `30-2026 - Exoneração - Daniel Wagner Lamim`).
- **Pasta Base `Servidores` (Holerites e Espelho Ponto)**: `1gJB_h2tmKodV6lKccV_UAVeZxtj09XMB`
- **Pasta Base `Vereadores` (Holerites e eventual Ponto)**: `1L9fP07LShpsDqf8IvU8PN4lnUrHjzTxI`
- **Planilha Antiga de Pareceres RH (Descontinuada na nova versão)**: `1HhlkXVjyZ_HP7h2eDg_WmDFu6KDQklCH3WAkWRjvVYM`
- **URL Google Apps Script (Anexos Gmail)**: `https://script.google.com/macros/s/AKfycby8X646hx7Y4CuErRxCmJ6cJ2Wa0VBm3SglVC6hsUwQ/dev`

## 3. Diagnóstico dos Problemas do Legado (Corrigidos na Nova Versão Web)
1. **Nomes com acento cortados (ex.: `Márcio` virava `M`)**:
   - `holerites.py` e `espelhoPonto.py` usavam `r'\d{2}-\d{2}\s+((?:[A-Z\s]+\n?)+)'` (apenas ASCII `A-Z`). Ao encontrar `Á` em `MÁRCIO JOSÉ PUGLIA DE MELO`, a regex parava em `M`. Além disso, `sanitize_filename` removia tudo fora de `[A-Za-z0-9\s\-]`.
2. **Período colado em nomes longos no Holerite**:
   - No PDF do IPM Sistemas (`Atende.Net`), nomes longos quebram linha e encostam na competência: `604118-00 MÁRCIO JOSÉ PUGLIA DE \n MELO07/2026`.
3. **Letra `C` de `Cargo:` capturada no Espelho Ponto**:
   - No Espelho Ponto (`Funcionário: 604095-00 FLAVIO DE SOUZA FERREIRA\nCargo: ...`), a regex antiga invadia a linha seguinte e capturava o `C` maiúsculo de `Cargo:`.
4. **Falha em Holerites e Espelhos Ponto com 2+ páginas**:
   - `holerites.py` salvava cada página isoladamente (`_1.pdf`) sem agrupar por servidor/vereador.
   - `espelhoPonto.py` descartava páginas de continuação sem cabeçalho (`if employee_name is None: continue`).
5. **Falha silenciosa quando pasta do funcionário não existia no Drive**:
   - `drive_utils.py` e `drive_utilsHolerites.py` apenas imprimiam log no terminal e ignoravam o arquivo, sem permitir criar a pasta ou vincular link/ID existente.
