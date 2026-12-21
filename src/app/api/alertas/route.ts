import { NextRequest, NextResponse } from 'next/server';
import { auditarAcao, exigirSessaoServidor } from '@/lib/auth-server';
import {
  atualizarStatusAlertaUci,
  contarAlertasPendentesUci,
  contarEmailsTriadosRecentes,
  criarOuAtualizarAlertaUci,
  listarAlertasUci,
  listarPushSubscriptions,
} from '@/services/db';
import {
  concluirAutorizacaoGmailLeitura,
  gerarUrlAutorizacaoGmailLeitura,
  verificarConexaoGmailLeitura,
  type ContaGmailLeitura,
} from '@/services/google-drive';
import { obterUltimoStatusDiarias } from '@/services/diarias-monitor';
import {
  definirFlagsRecesso,
  isModoRecessoGeralAtivo,
  isModoRecessoParlamentarAtivo,
} from '@/services/relatorio-diario';
import {
  executarCicloVerificacaoAlertas,
  obterUltimaVerificacaoAlertasEm,
} from '@/services/rotina-diaria-daemon';
import type { AlertaOrigem, AlertaPrioridade, AlertaStatus } from '@/core/types';

async function montarEstadoAlertas() {
  const [statusFlavio, statusCI] = await Promise.all([
    verificarConexaoGmailLeitura('flavio'),
    verificarConexaoGmailLeitura('controleinterno'),
  ]);

  return {
    alertas: listarAlertasUci({ limite: 180 }),
    pendentesTotal: contarAlertasPendentesUci(),
    emailsTriadosStats: contarEmailsTriadosRecentes(),
    contasGmail: [statusFlavio, statusCI],
    ultimoStatusDiarias: obterUltimoStatusDiarias(),
    ultimaVerificacaoAlertasEm: obterUltimaVerificacaoAlertasEm(),
    dispositivosPush: listarPushSubscriptions().length,
    recessoGeral: isModoRecessoGeralAtivo(),
    recessoParlamentar: isModoRecessoParlamentarAtivo(),
  };
}

export async function GET(req: NextRequest) {
  try {
    await exigirSessaoServidor();
    if (req.nextUrl.searchParams.get('resumo') === '1') {
      return NextResponse.json({
        ok: true,
        pendentesTotal: contarAlertasPendentesUci(),
        recessoGeral: isModoRecessoGeralAtivo(),
      });
    }
    const estado = await montarEstadoAlertas();
    return NextResponse.json({ ok: true, ...estado });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao carregar alertas.';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: msg === 'NAO_AUTENTICADO' ? 401 : 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessao = await exigirSessaoServidor();
    const body = await req.json();
    const action = String(body.action || '');

    if (action === 'VERIFICAR_AGORA') {
      const resultado = await executarCicloVerificacaoAlertas();
      const estado = await montarEstadoAlertas();
      return NextResponse.json({ ok: true, resultado, ...estado });
    }

    if (action === 'CRIAR_MANUAL') {
      const titulo = String(body.titulo || '').trim();
      if (titulo.length < 3) {
        return NextResponse.json(
          { ok: false, error: 'Informe um título com pelo menos 3 caracteres.' },
          { status: 400 }
        );
      }
      const prioridadeRaw = String(body.prioridade || 'MEDIA');
      const prioridade: AlertaPrioridade =
        prioridadeRaw === 'ALTA' || prioridadeRaw === 'BAIXA' ? prioridadeRaw : 'MEDIA';

      criarOuAtualizarAlertaUci({
        chaveDedup: `MANUAL::${Date.now()}::${Math.random().toString(36).slice(2, 7)}`,
        origem: 'MANUAL' as AlertaOrigem,
        prioridade,
        titulo,
        descricao: String(body.descricao || '').trim(),
        acaoSugerida: String(body.acaoSugerida || '').trim(),
        prazo: body.prazo ? String(body.prazo).trim() : null,
      });

      await auditarAcao({
        usuario: sessao.username,
        modulo: 'ALERTAS',
        acao: 'TAREFA_CRIADA',
        detalhes: titulo,
      });

      const estado = await montarEstadoAlertas();
      return NextResponse.json({ ok: true, ...estado });
    }

    if (action === 'CONCLUIR' || action === 'ARQUIVAR' || action === 'REABRIR') {
      const id = Number(body.id);
      if (!id) {
        return NextResponse.json({ ok: false, error: 'ID inválido.' }, { status: 400 });
      }
      const status: AlertaStatus =
        action === 'CONCLUIR'
          ? 'CONCLUIDO'
          : action === 'ARQUIVAR'
            ? 'ARQUIVADO'
            : 'PENDENTE';
      atualizarStatusAlertaUci(id, status);
      const estado = await montarEstadoAlertas();
      return NextResponse.json({ ok: true, ...estado });
    }

    if (action === 'GERAR_URL_OAUTH') {
      const conta: ContaGmailLeitura =
        body.conta === 'controleinterno' ? 'controleinterno' : 'flavio';
      const authUrl = gerarUrlAutorizacaoGmailLeitura(conta);
      return NextResponse.json({ ok: true, conta, authUrl });
    }

    if (action === 'CONCLUIR_OAUTH') {
      const conta: ContaGmailLeitura =
        body.conta === 'controleinterno' ? 'controleinterno' : 'flavio';
      const codigoOuUrl = String(body.codigoOuUrl || '');
      const info = await concluirAutorizacaoGmailLeitura(conta, codigoOuUrl);

      await auditarAcao({
        usuario: sessao.username,
        modulo: 'ALERTAS',
        acao: 'GMAIL_READONLY_AUTORIZADO',
        detalhes: `Conta ${conta} (${info.email || ''}) autorizada somente leitura.`,
      });

      const estado = await montarEstadoAlertas();
      return NextResponse.json({ ok: true, info, ...estado });
    }

    if (action === 'ATUALIZAR_RECESSO') {
      definirFlagsRecesso({
        recessoGeral:
          typeof body.recessoGeral === 'boolean' ? body.recessoGeral : undefined,
        recessoParlamentar:
          typeof body.recessoParlamentar === 'boolean'
            ? body.recessoParlamentar
            : undefined,
      });
      await auditarAcao({
        usuario: sessao.username,
        modulo: 'ALERTAS',
        acao: 'RECESSO_ATUALIZADO',
        detalhes: `recessoGeral=${isModoRecessoGeralAtivo()} | recessoParlamentar=${isModoRecessoParlamentarAtivo()}`,
      });
      const estado = await montarEstadoAlertas();
      return NextResponse.json({ ok: true, ...estado });
    }

    return NextResponse.json({ ok: false, error: 'Ação inválida.' }, { status: 400 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro na operação de alertas.';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: msg === 'NAO_AUTENTICADO' ? 401 : 400 }
    );
  }
}
