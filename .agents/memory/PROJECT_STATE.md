# Estado do Projeto — Controle Interno (UCI)

## Status Atual
- **Fase**: **Implantado e Operacional em Produção**
- **Domínio de Produção**: `https://controleinterno.camaraitapoa.sc.gov.br` (VPS `177.153.60.71`, serviço systemd `controleinterno.service` na porta `3009`, Nginx proxy reverso + SSL Let's Encrypt)
- **Repositório GitHub**: `https://github.com/Surflah/ControleInterno`
- **Portal Central**: Integrado em `https://sistemas.camaraitapoa.sc.gov.br/` (`/var/www/sistemas/index.html`, card `UCI • CONTROLE INTERNO`)
- **Conexão Google OAuth2**: Ativa na VPS (`arquivo@camaraitapoa.sc.gov.br`, credenciais isoladas em `/var/www/controleinterno/data/google/` com permissão `600`, fora do Git)

## Módulos Entregues e Ativos
1. **Autenticação & Segurança**: Login institucional (`/login`), hash `scrypt` + sessão JWT `HttpOnly` (`uci_camara_itapoa_session`), cadastro/alteração de senha no painel e utilitário CLI (`npm run admin:senha`).
2. **Painel Geral (Dashboard)**: Indicadores em tempo real, conferência automática da conta OAuth2 Google, próximo número de parecer e trilha de auditoria.
3. **RH — Parecer de Nomeação e Exoneração**:
   - Numeração anual automática sincronizada com o Drive (`30` emitidos no legado em 2026 → próximo `31-2026`; reinício automático `01-AAAA` a cada novo ano).
   - Data sempre do dia atual por extenso em `America/Sao_Paulo`.
   - Entrada direta apenas de **Nome**, **CPF** e seleção **Nomeação / Exoneração** (com Cargo opcional) sem depender de planilha.
   - Pasta anual `2026` pré-configurada (`18svWrN8VwC19Rrj6s1IfQv4ard9GPVG4`); nos anos seguintes abre modal solicitando colar Link/ID no primeiro envio do ano.
4. **Arquivo Oficial — Holerites e Espelho Ponto**:
   - Extração Unicode completa sem corte em acentos (ex.: `MÁRCIO JOSÉ PUGLIA DE MELO`).
   - Agrupamento inteligente de múltiplas páginas por servidor/vereador (tanto cabeçalho repetido quanto página de continuação).
   - Pré-visualização interativa com status da pasta no Google Drive (`Servidores`, `Vereadores` e vínculos salvos) e modal imediato para **criar pasta** ou **indicar link/ID** quando não existir.
5. **Arquivo Oficial — Salvar Anexos do Gmail**: Disparo autenticado do Google Apps Script e link direto para o último relatório gerado.
6. **Administração**: Gestão de pastas anuais, pastas base, vínculos de servidores, usuários/senhas e trilha de auditoria (`audit_logs`).

## Próximo Passo Recomendado
Pronto para uso operacional imediato e para a inclusão de novos módulos do Controle Interno nos próximos prompts.
