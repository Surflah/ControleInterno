import { NextRequest, NextResponse } from 'next/server';
import { exigirSessaoServidor } from '@/lib/auth-server';
import {
  listarPushSubscriptions,
  removerPushSubscriptionPorEndpoint,
  salvarPushSubscription,
} from '@/services/db';
import {
  enviarPushParaTodosDispositivos,
  obterVapidPublicKey,
} from '@/services/web-push';

export async function GET() {
  try {
    await exigirSessaoServidor();
    return NextResponse.json({
      ok: true,
      vapidPublicKey: obterVapidPublicKey(),
      dispositivosCount: listarPushSubscriptions().length,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao obter configuração push.';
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

    if (action === 'INSCREVER') {
      const sub = body.subscription;
      if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) {
        return NextResponse.json(
          { ok: false, error: 'Assinatura Push inválida.' },
          { status: 400 }
        );
      }
      salvarPushSubscription({
        usuario: sessao.username,
        endpoint: String(sub.endpoint),
        p256dh: String(sub.keys.p256dh),
        auth: String(sub.keys.auth),
        userAgent: req.headers.get('user-agent') || null,
      });
      return NextResponse.json({
        ok: true,
        dispositivosCount: listarPushSubscriptions().length,
      });
    }

    if (action === 'REMOVER') {
      const endpoint = String(body.endpoint || '');
      if (endpoint) {
        removerPushSubscriptionPorEndpoint(endpoint);
      }
      return NextResponse.json({
        ok: true,
        dispositivosCount: listarPushSubscriptions().length,
      });
    }

    if (action === 'TESTAR_PUSH') {
      const res = await enviarPushParaTodosDispositivos({
        title: 'Controle Interno — Teste de Notificação',
        body: 'As notificações push no seu celular estão funcionando corretamente!',
        url: '/?modulo=alertas',
        tag: 'uci-teste-push',
      });
      return NextResponse.json({ ok: true, resultado: res });
    }

    return NextResponse.json({ ok: false, error: 'Ação inválida.' }, { status: 400 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro na operação Push.';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: msg === 'NAO_AUTENTICADO' ? 401 : 400 }
    );
  }
}
