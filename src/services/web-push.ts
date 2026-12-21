import * as webpushNs from 'web-push';
import {
  listarPushSubscriptions,
  obterSegredoInterno,
  removerPushSubscriptionPorEndpoint,
  salvarSegredoInterno,
} from '@/services/db';

const webpush =
  (webpushNs as unknown as { default?: typeof webpushNs }).default || webpushNs;

const VAPID_PUBLIC_KEY_SETTING = 'VAPID_PUBLIC_KEY';
const VAPID_PRIVATE_KEY_SETTING = 'VAPID_PRIVATE_KEY_SECRET';
const VAPID_SUBJECT = 'mailto:controleinterno@camaraitapoa.sc.gov.br';

let vapidConfigured = false;

function garantirChavesVapid(): { publicKey: string; privateKey: string } {
  let publicKey = obterSegredoInterno(VAPID_PUBLIC_KEY_SETTING);
  let privateKey = obterSegredoInterno(VAPID_PRIVATE_KEY_SETTING);

  if (!publicKey || !privateKey) {
    const keys = webpush.generateVAPIDKeys();
    publicKey = keys.publicKey;
    privateKey = keys.privateKey;
    salvarSegredoInterno(VAPID_PUBLIC_KEY_SETTING, publicKey);
    salvarSegredoInterno(VAPID_PRIVATE_KEY_SETTING, privateKey);
    vapidConfigured = false;
  }

  if (!vapidConfigured) {
    webpush.setVapidDetails(VAPID_SUBJECT, publicKey, privateKey);
    vapidConfigured = true;
  }

  return { publicKey, privateKey };
}

export function obterVapidPublicKey(): string {
  return garantirChavesVapid().publicKey;
}

export async function enviarPushParaTodosDispositivos(payload: {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}): Promise<{ enviados: number; removidos: number; falhas: number }> {
  const subs = listarPushSubscriptions();
  if (subs.length === 0) {
    return { enviados: 0, removidos: 0, falhas: 0 };
  }

  garantirChavesVapid();

  const message = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url || '/?modulo=alertas',
    tag: payload.tag || 'uci-alerta',
  });

  let enviados = 0;
  let removidos = 0;
  let falhas = 0;

  for (const sub of subs) {
    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: {
            p256dh: sub.p256dh,
            auth: sub.auth,
          },
        },
        message,
        { TTL: 60 * 60 * 12 }
      );
      enviados++;
    } catch (err) {
      const statusCode = (err as { statusCode?: number })?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        removerPushSubscriptionPorEndpoint(sub.endpoint);
        removidos++;
      } else {
        falhas++;
        console.warn('Aviso ao enviar Web Push:', (err as Error)?.message);
      }
    }
  }

  return { enviados, removidos, falhas };
}
