# Estado do Projeto — Controle Interno (UCI)

## Status Atual
- **Fase**: **Implantado e Operacional em Produção (v1.1 — Assinatura Digital Integrada)**
- **Domínio de Produção**: `https://controleinterno.camaraitapoa.sc.gov.br` (VPS `177.153.60.71`, serviço `controleinterno.service` na porta `3009`, Nginx + SSL Let's Encrypt)
- **Repositório GitHub**: `https://github.com/Surflah/ControleInterno`
- **Portal Central**: `https://sistemas.camaraitapoa.sc.gov.br/` (`/var/www/sistemas/index.html`, card `UCI • CONTROLE INTERNO` com descrição `"Emissão de pareceres, auditorias."`)
- **Integrações Ativas**:
  - **Google Drive & Docs OAuth2**: `arquivo@camaraitapoa.sc.gov.br` (credenciais em `/var/www/controleinterno/data/google/`, fora do Git)
  - **Itapoá Sign (SGAD)**: `http://127.0.0.1:8001` na mesma VPS (`assinante_id=2` Flavio de Souza Ferreira, `area_envio=5` Controle Interno)

## Módulos Entregues e Ativos
1. **Autenticação & Segurança**: Login institucional (`/login`), `scrypt` + JWT `HttpOnly`, gestão de usuários/senhas e `audit_logs`.
2. **RH — Parecer de Nomeação e Exoneração (com Assinatura Digital)**:
   - Emissão sem planilha (Nome, CPF e Nomeação/Exoneração + Cargo opcional), numeração anual automática (`31-2026` em 2026; `01-AAAA` em novos anos) e data atual automática.
   - **Etapa Conferência → Aprovar**: permite revisar/editar o Google Docs e clicar em **Aprovar**, exportando o PDF atualizado em memória e criando pedido de assinatura para **Flavio de Souza Ferreira** no **Itapoá Sign**.
   - **Retorno Automático & Download**: assim que assinado no Itapoá Sign, o PDF assinado volta automaticamente em memória para a mesma pasta anual do Google Drive (`folder_id`) e libera o botão **Baixar PDF Assinado** (stream direto do Drive, sem salvar arquivos na VPS).
3. **Arquivo Oficial — Holerites e Espelho Ponto**: Divisor Unicode (sem corte em acentos como `Márcio`), agrupamento multi-página, criação/vínculo de pastas no Drive e remoção automática de temporários na VPS após arquivar.
4. **Arquivo Oficial — Salvar Anexos do Gmail** & **Administração**.
