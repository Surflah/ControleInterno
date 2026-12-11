# Estado do Projeto — Controle Interno (UCI)

## Status Atual
- **Fase**: **Implantado e Operacional em Produção (v1.3 — Arquivo Geral Automático E-mail & IA Gemini + Memória de Decisões)**
- **Domínio de Produção**: `https://controleinterno.camaraitapoa.sc.gov.br` (VPS `177.153.60.71`, serviço `controleinterno.service` na porta `3009`, Nginx + SSL Let's Encrypt)
- **Repositório GitHub**: `https://github.com/Surflah/ControleInterno`
- **Portal Central**: `https://sistemas.camaraitapoa.sc.gov.br/` (`/var/www/sistemas/index.html`, card `UCI • CONTROLE INTERNO` → `"Emissão de pareceres, auditorias."`)
- **Integrações Ativas**:
  - **Google Drive, Docs & Gmail OAuth2**: `arquivo@camaraitapoa.sc.gov.br` (credenciais em `/var/www/controleinterno/data/google/`, com assistente web de 2 cliques para ativar escopo `gmail.modify`)
  - **Google Gemini AI**: chave configurada em `/var/www/controleinterno/.env` (`GEMINI_API_KEY`, fora do Git) para classificação temática inteligente de documentos fora do padrão.
  - **Itapoá Sign (SGAD)**: autenticação interna `SimpleJWT` sem depender de senha na VPS (`SGAD_INTERNAL_SIGNING_KEY`) + modal automático de contingência.

## Módulos Entregues e Ativos
1. **Painel Geral (Dashboard)**: Indicadores anuais, status Google OAuth2, Controle Mensal no Google Drive (Holerites e Espelho Ponto enviados vs pendentes) e atalhos rápidos.
2. **RH — Parecer de Nomeação e Exoneração**: Emissão sem planilha, numeração anual automática (`31-2026`), conferência no Google Docs, aprovação com assinatura digital no Itapoá Sign e retorno automático do PDF assinado ao Drive.
3. **Arquivo Oficial — Holerites e Espelho Ponto**: Divisor inteligente Unicode + multi-página, controle mensal de competências e criação/vínculo de pastas no Drive.
4. **Arquivo Oficial — Arquivo Geral (E-mail & IA)**: Monitoramento automático leve de hora em hora em horário comercial (`Seg–Sex, 08:00 às 17:00` Brasília) de `arquivo@camaraitapoa.sc.gov.br`, leitura interna de `.pdf`/`.odt`/`.docx` em memória, 20 regras oficiais + Câmara Mirim + IA Gemini com catálogo real do Drive, criação automática de subpastas, **Relatório de Arquivos Salvos**, **Relatório de Pastas Criadas** e **Memória de Decisões da IA** (com botão *Mover / Ensinar IA*).
5. **Administração**: Gestão de pastas anuais, usuários/senhas e trilha de auditoria.
