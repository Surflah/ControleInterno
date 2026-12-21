# Estado do Projeto — Controle Interno (UCI)

## Status Atual
- **Fase**: **Implantado e Operacional em Produção (v1.4 — Central de Alertas E-mails & Diárias 2.0 + PWA Push + Relatório Diário IA Google Forms + Modo Recesso)**
- **Domínio de Produção**: `https://controleinterno.camaraitapoa.sc.gov.br` (VPS `177.153.60.71`, serviço `controleinterno.service` na porta `3009`, Nginx + SSL Let's Encrypt)
- **Repositório GitHub**: `https://github.com/Surflah/ControleInterno`
- **Portal Central**: `https://sistemas.camaraitapoa.sc.gov.br/` (`/var/www/sistemas/index.html`, card `UCI • CONTROLE INTERNO` → `"Emissão de pareceres, auditorias."`)
- **Integrações Ativas**:
  - **Google Drive, Docs & Gmail OAuth2 (`arquivo@`)**: `data/google/token.json` (fora do Git)
  - **Gmail OAuth2 Somente Leitura (`flavio@` e `controleinterno@`)**: `data/google/token-flavio.json` e `token-controleinterno.json` (`gmail.readonly`, nunca marca como lido)
  - **Diárias 2.0**: integração direta servidor-a-servidor em `127.0.0.1:8000` (`DIARIAS_INTERNAL_SIGNING_KEY`, usuário CI `id=3`)
  - **Google Gemini AI**: chave em `/var/www/controleinterno/.env` (`GEMINI_API_KEY`, fora do Git)
  - **Itapoá Sign (SGAD)**: autenticação interna `SimpleJWT` sem senha (`SGAD_INTERNAL_SIGNING_KEY`)
  - **PWA & Web Push**: `manifest.webmanifest`, `sw.js`, ícones `192`/`512` e chaves VAPID auto-geradas no SQLite

## Módulos Entregues e Ativos
1. **Painel Geral (Dashboard)**: Indicadores anuais, status Google OAuth2, Controle Mensal no Google Drive (Holerites e Espelho Ponto) e atalhos rápidos.
2. **Alertas & Tarefas (IA + Diárias 2.0 + Push)**: Triagem 3x/dia (`09:00`, `13:30`, `16:30`, Seg–Sex) de `flavio@` e `controleinterno@` sem marcar como lido, sincronização direta com Diárias 2.0, tarefas manuais, notificações Push no celular e **Modo Recesso Geral / Parlamentar**.
3. **Relatório Diário (IA → Google Forms)**: Gera minuta formal baseada na Resolução nº 7/2014 e Arquivo Geral, pré-marca `Presencial` (Seg/Ter) ou `Remota` (Qua–Sex), flags de transmissão da Sessão Ordinária (Seg) e Comissões (Ter), sorteia horário quebrado (Seg `20:42–21:22`, Ter–Sex `16:14–19:53`), exige aprovação explícita antes de enviar ao Google Forms (sem cópia por e-mail) e inclui controles de **Modo Recesso**.
4. **RH — Parecer de Nomeação e Exoneração**: Emissão sem planilha, numeração anual automática, cargo obrigatório (masc/fem/neutro + outro), escolha rápida de já nomeados na exoneração, conferência no Google Docs e assinatura digital no Itapoá Sign.
5. **Arquivo Oficial — Holerites e Espelho Ponto**: Divisor inteligente Unicode + multi-página e controle mensal de competências no Drive.
6. **Arquivo Oficial — Arquivo Geral (E-mail & IA)**: Monitoramento automático de hora em hora (Seg–Sex, `08:00–17:00`) de `arquivo@camaraitapoa.sc.gov.br`, 20 regras oficiais + IA Gemini + Memória de Decisões.
7. **Administração**: Gestão de pastas anuais, usuários/senhas e trilha de auditoria.
