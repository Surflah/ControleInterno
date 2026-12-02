# Estado do Projeto — Controle Interno (UCI)

## Status Atual
- **Fase**: **Implantado e Operacional em Produção (v1.2 — Auth Sem Senha Itapoá Sign + Controle Mensal Drive)**
- **Domínio de Produção**: `https://controleinterno.camaraitapoa.sc.gov.br` (VPS `177.153.60.71`, serviço `controleinterno.service` na porta `3009`, Nginx + SSL Let's Encrypt)
- **Repositório GitHub**: `https://github.com/Surflah/ControleInterno`
- **Portal Central**: `https://sistemas.camaraitapoa.sc.gov.br/` (`/var/www/sistemas/index.html`, card `UCI • CONTROLE INTERNO` → `"Emissão de pareceres, auditorias."`)
- **Integrações Ativas**:
  - **Google Drive & Docs OAuth2**: `arquivo@camaraitapoa.sc.gov.br` (credenciais em `/var/www/controleinterno/data/google/`, fora do Git)
  - **Itapoá Sign (SGAD)**: autenticação interna `SimpleJWT` sem depender de senha na VPS (`SGAD_INTERNAL_SIGNING_KEY`) + modal automático de contingência caso alguma credencial seja alterada.

## Módulos Entregues e Ativos
1. **Painel Geral (Dashboard)**: Indicadores anuais, status Google OAuth2 e **Controle Mensal no Google Drive** mostrando na abertura quais meses de Holerites e Espelho Ponto já foram enviados e quais faltam enviar (com clique direto para abrir o módulo na competência pendente).
2. **RH — Parecer de Nomeação e Exoneração**: Emissão sem planilha, numeração anual automática (`31-2026`), conferência no Google Docs, botão **Aprovar** (gera PDF + envia ao Itapoá Sign para Flavio de Souza Ferreira) e retorno automático do PDF assinado para a pasta anual do Drive com download direto.
3. **Arquivo Oficial — Holerites e Espelho Ponto**: Barra superior dos últimos meses enviados/pendentes no Drive, divisor inteligente Unicode (suporte total a acentos) + multi-página, criação/vínculo de pastas no Drive e limpeza automática de temporários na VPS.
4. **Arquivo Oficial — Salvar Anexos do Gmail** & **Administração**.
