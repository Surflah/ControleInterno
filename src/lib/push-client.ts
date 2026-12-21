export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function registrarServiceWorkerPWA(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch {
    return null;
  }
}

export async function ativarNotificacoesPushNesteDispositivo(): Promise<{
  ok: boolean;
  dispositivosCount?: number;
  erro?: string;
}> {
  if (typeof window === 'undefined') return { ok: false, erro: 'Ambiente inválido.' };
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return {
      ok: false,
      erro: 'Este navegador não suporta Notificações Push. No iPhone, primeiro toque em Compartilhar → "Adicionar à Tela de Início".',
    };
  }

  const perm = await Notification.requestPermission();
  if (perm !== 'granted') {
    return {
      ok: false,
      erro: 'Permissão de notificações negada no navegador/aparelho.',
    };
  }

  const reg = await registrarServiceWorkerPWA();
  if (!reg) {
    return { ok: false, erro: 'Não foi possível registrar o Service Worker do app.' };
  }

  await navigator.serviceWorker.ready;

  const keyRes = await fetch('/api/push', { cache: 'no-store' });
  const keyData = await keyRes.json();
  if (!keyRes.ok || !keyData.ok || !keyData.vapidPublicKey) {
    return { ok: false, erro: keyData.error || 'Chave VAPID indisponível.' };
  }

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(keyData.vapidPublicKey),
    });
  }

  const saveRes = await fetch('/api/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'INSCREVER', subscription: sub.toJSON() }),
  });
  const saveData = await saveRes.json();
  if (!saveRes.ok || !saveData.ok) {
    return { ok: false, erro: saveData.error || 'Falha ao salvar dispositivo no servidor.' };
  }

  return { ok: true, dispositivosCount: saveData.dispositivosCount };
}
