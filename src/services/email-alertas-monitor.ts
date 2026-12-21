import type { gmail_v1 } from 'googleapis';
import {
  getGmailReadOnlyClient,
  obterEmailContaLeitura,
  verificarConexaoGmailLeitura,
  type ContaGmailLeitura,
} from '@/services/google-drive';
import { obterChaveGeminiConfigurada } from '@/services/arquivo-geral-classifier';
import {
  criarOuAtualizarAlertaUci,
  emailJaTriado,
  marcarAlertaNotificadoPush,
  registrarEmailTriado,
} from '@/services/db';
import { enviarPushParaTodosDispositivos } from '@/services/web-push';
import { sincronizarAlertasDiarias } from '@/services/diarias-monitor';
import type { AlertaPrioridade } from '@/core/types';

const MODELOS_TRIAGEM = ['gemini-flash-lite-latest', 'gemini-flash-latest'] as const;

const REMETENTES_IGNORADOS =
  /(noreply|no-reply|newsletter|marketing|promotions|updates@|notificacoes@|mailer-daemon|google\.com|linkedin\.com|youtube\.com|github\.com|facebookmail\.com)/i;

function getHeader(
  headers: gmail_v1.Schema$MessagePartHeader[] | undefined,
  name: string
): string {
  const h = (headers || []).find(
    (x) => (x.name || '').toLowerCase() === name.toLowerCase()
  );
  return (h?.value || '').trim();
}

function extrairCorpoTexto(payload: gmail_v1.Schema$MessagePart | undefined): string {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return Buffer.from(payload.body.data, 'base64url')
      .toString('utf-8')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 1400);
  }
  for (const part of payload.parts || []) {
    const t = extrairCorpoTexto(part);
    if (t) return t;
  }
  return '';
}

interface TriagemIAOutput {
  precisaAcao: boolean;
  prioridade: AlertaPrioridade;
  titulo: string;
  resumo: string;
  acaoSugerida: string;
  prazo: string | null;
}

async function analisarEmailComGemini(params: {
  contaEmail: string;
  assunto: string;
  remetente: string;
  snippet: string;
  corpo: string;
}): Promise<TriagemIAOutput | null> {
  const apiKey = obterChaveGeminiConfigurada();
  if (!apiKey) return null;

  const prompt = `Triagem de e-mail para Flavio de Souza Ferreira (Analista de Controle Interno e responsável pelo Arquivo Geral da Câmara Municipal de Itapoá-SC).
Conta: ${params.contaEmail}
De: ${params.remetente}
Assunto: ${params.assunto}
Trecho: ${(params.corpo || params.snippet).slice(0, 1200)}

Decida se este e-mail exige ALGUMA ação, resposta, parecer, conferência, prazo ou providência do Controle Interno / Flavio.
Ignore avisos meramente informativos, comprovantes sem pendência, propaganda e notificações genéricas.
Responda APENAS JSON válido:
{
  "precisaAcao": true,
  "prioridade": "ALTA" | "MEDIA" | "BAIXA",
  "titulo": "Título curto e direto (máx 75 caracteres)",
  "resumo": "Resumo objetivo de 1-2 frases",
  "acaoSugerida": "O que Flavio precisa fazer",
  "prazo": "YYYY-MM-DD ou null se não houver prazo citado"
}`;

  const payload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
    },
  };

  for (const modelo of MODELOS_TRIAGEM) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(20_000),
        }
      );
      if (!res.ok) continue;

      const data = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts;
      if (!Array.isArray(parts)) continue;
      const rawJson = parts
        .filter((p: { thought?: boolean; text?: string }) => p && !p.thought && typeof p.text === 'string')
        .map((p: { text: string }) => p.text)
        .join('')
        .trim()
        .replace(/^```json\s*/i, '')
        .replace(/```$/i, '')
        .trim();

      const parsed = JSON.parse(rawJson) as Partial<TriagemIAOutput>;
      const prioridade: AlertaPrioridade =
        parsed.prioridade === 'ALTA' || parsed.prioridade === 'BAIXA'
          ? parsed.prioridade
          : 'MEDIA';

      return {
        precisaAcao: Boolean(parsed.precisaAcao),
        prioridade,
        titulo: String(parsed.titulo || params.assunto || 'E-mail requer atenção').slice(0, 110),
        resumo: String(parsed.resumo || params.snippet || '').slice(0, 400),
        acaoSugerida: String(parsed.acaoSugerida || '').slice(0, 260),
        prazo:
          typeof parsed.prazo === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.prazo)
            ? parsed.prazo
            : null,
      };
    } catch {
      // tenta próximo modelo econômico
    }
  }
  return null;
}

export interface ResultadoTriagemConta {
  conta: ContaGmailLeitura;
  email: string;
  autorizado: boolean;
  analisados: number;
  alertasCriados: number;
  erro?: string;
}

export async function executarTriagemContaEmail(
  conta: ContaGmailLeitura
): Promise<ResultadoTriagemConta> {
  const email = obterEmailContaLeitura(conta);
  const conn = await verificarConexaoGmailLeitura(conta);
  if (!conn.autorizado) {
    return {
      conta,
      email,
      autorizado: false,
      analisados: 0,
      alertasCriados: 0,
      erro: conn.erro,
    };
  }

  let analisados = 0;
  let alertasCriados = 0;
  let mencionouDiaria = false;

  try {
    // Usa exclusivamente escopo gmail.readonly: é tecnicamente impossível marcar e-mail como lido.
    const gmail = await getGmailReadOnlyClient(conta);
    const list = await gmail.users.messages.list({
      userId: 'me',
      q: 'in:inbox newer_than:2d',
      maxResults: 12,
    });

    const stubs = list.data.messages || [];
    for (const stub of stubs) {
      if (!stub.id) continue;
      if (emailJaTriado(email, stub.id)) continue;

      const msgRes = await gmail.users.messages.get({
        userId: 'me',
        id: stub.id,
        format: 'full',
      });
      const msg = msgRes.data;
      const headers = msg.payload?.headers;
      const assunto = getHeader(headers, 'Subject') || '(sem assunto)';
      const remetente = getHeader(headers, 'From');
      const snippet = (msg.snippet || '').trim();
      const corpo = extrairCorpoTexto(msg.payload);

      if (REMETENTES_IGNORADOS.test(remetente)) {
        registrarEmailTriado({
          contaEmail: email,
          gmailMessageId: stub.id,
          assunto,
          remetente,
          precisaAcao: false,
          resumoIa: 'Ignorado automaticamente (remetente automático/newsletter).',
        });
        continue;
      }

      // Se o e-mail em controleinterno@ for notificação do Sistema de Diárias, sincroniza direto com o banco/API do Diárias 2.0
      if (
        conta === 'controleinterno' &&
        /di[aá]ria/i.test(`${assunto} ${snippet}`) &&
        /(an[aá]lise\s+do?\s*controle\s+interno|parecer\s+do?\s*controle\s+interno|presta[cç][aã]o\s+de\s+contas|diariasapp)/i.test(
          `${assunto} ${snippet} ${corpo}`
        )
      ) {
        mencionouDiaria = true;
        registrarEmailTriado({
          contaEmail: email,
          gmailMessageId: stub.id,
          assunto,
          remetente,
          precisaAcao: true,
          resumoIa: 'Notificação de diária direcionada ao sincronizador Diárias 2.0.',
        });
        analisados++;
        continue;
      }

      const triagem = await analisarEmailComGemini({
        contaEmail: email,
        assunto,
        remetente,
        snippet,
        corpo,
      });

      if (!triagem) {
        continue;
      }

      analisados++;
      registrarEmailTriado({
        contaEmail: email,
        gmailMessageId: stub.id,
        assunto,
        remetente,
        precisaAcao: triagem.precisaAcao,
        resumoIa: triagem.resumo,
      });

      if (triagem.precisaAcao) {
        const origem = conta === 'flavio' ? 'EMAIL_FLAVIO' : 'EMAIL_CONTROLE';
        const linkEmail = `https://mail.google.com/mail/u/0/#inbox/${stub.id}`;
        const { alerta, ehNovo } = criarOuAtualizarAlertaUci({
          chaveDedup: `EMAIL::${conta}::${stub.id}`,
          origem,
          prioridade: triagem.prioridade,
          titulo: triagem.titulo,
          descricao: `De: ${remetente}\n${triagem.resumo}`,
          acaoSugerida: triagem.acaoSugerida,
          prazo: triagem.prazo,
          linkExterno: linkEmail,
          referenciaExterna: stub.id,
          contaEmail: email,
        });

        if (ehNovo) {
          alertasCriados++;
          await enviarPushParaTodosDispositivos({
            title: `[${conta === 'flavio' ? 'flavio@' : 'controleinterno@'}] ${triagem.titulo}`,
            body: triagem.acaoSugerida || triagem.resumo,
            url: '/?modulo=alertas',
            tag: `email-${conta}-${stub.id}`,
          });
          marcarAlertaNotificadoPush(alerta.id);
        }
      }
    }

    if (mencionouDiaria) {
      await sincronizarAlertasDiarias();
    }

    return { conta, email, autorizado: true, analisados, alertasCriados };
  } catch (err) {
    return {
      conta,
      email,
      autorizado: true,
      analisados,
      alertasCriados,
      erro: err instanceof Error ? err.message : 'Erro ao ler caixa de e-mail.',
    };
  }
}

export async function executarTriagemEmailsIA(): Promise<ResultadoTriagemConta[]> {
  const resFlavio = await executarTriagemContaEmail('flavio');
  const resCI = await executarTriagemContaEmail('controleinterno');
  return [resFlavio, resCI];
}
