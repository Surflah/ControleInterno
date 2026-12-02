# Estado do Projeto — Controle Interno (UCI)

## Status Atual
- **Fase**: Em construção (implantação inicial completa na VPS)
- **Domínio Alvo**: `https://controleinterno.camaraitapoa.sc.gov.br` (VPS `177.153.60.71`, porta `3009`, serviço `controleinterno.service`)
- **Repositório GitHub**: `https://github.com/Surflah/ControleInterno`
- **Portal Central**: `https://sistemas.camaraitapoa.sc.gov.br/` (`/var/www/sistemas/index.html`)

## Módulos Planejados / Em Implementação
1. **Autenticação & Segurança**: Login/senha (`scrypt` + JWT cookie `HttpOnly`), gestão de usuários/alteração de senha e `audit_logs`.
2. **Painel Geral (Dashboard)**: Resumo operacional, status da conta Google OAuth2, contadores anuais e histórico recente.
3. **RH — Parecer de Nomeação e Exoneração**: Numeração anual automática (`31-2026` em 2026; `01-AAAA` em novos anos), data atual automática, entrada direta de Nome + CPF + Tipo (+ Cargo opcional) e configuração automática/sob demanda da pasta anual do Google Drive.
4. **Arquivo Oficial — Holerites e Espelho Ponto**: Upload PDF, extração Unicode sem corte em acentos, agrupamento multi-página por funcionário, conferência automática no Drive (`Servidores` e `Vereadores`) e criação/vínculo de pasta para funcionários sem pasta.
5. **Arquivo Oficial — Anexos do Gmail**: Disparo OAuth2 do Google Apps Script e acesso direto ao último relatório gerado.
6. **Administração & Configurações**: Pastas do Drive por ano, vínculos de servidores, usuários e auditoria.
