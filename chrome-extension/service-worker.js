const ALARM_NAME = 'uci-relatorio-poll';
const DEFAULT_SERVER_URL = 'https://controleinterno.camaraitapoa.sc.gov.br';
const SCHEMA_SYNC_INTERVAL_MS = 12 * 60 * 60 * 1000;
const ICON_URL = chrome.runtime.getURL('icons/icon-128.png');

async function obterConfig() {
  const stored = await chrome.storage.local.get(['serverUrl', 'token']);
  let serverUrl = (stored.serverUrl || '').trim().replace(/\/+$/, '');
  let token = (stored.token || '').trim();

  if (!serverUrl || !token) {
    try {
      const res = await fetch(chrome.runtime.getURL('config.json'));
      if (res.ok) {
        const cfg = await res.json();
        if (!serverUrl && cfg.serverUrl) {
          serverUrl = String(cfg.serverUrl).trim().replace(/\/+$/, '');
        }
        if (!token && cfg.token) {
          token = String(cfg.token).trim();
        }
        if (serverUrl || token) {
          await chrome.storage.local.set({ serverUrl, token });
        }
      }
    } catch {
      // ignora se config.json ausente
    }
  }

  return {
    serverUrl: serverUrl || DEFAULT_SERVER_URL,
    token,
  };
}

function extrairEstruturaForms(html) {
  const fbzxMatch = html.match(/name="fbzx"\s+value="([^"]+)"/);
  const dlutMatch = html.match(/name="dlut"\s+value="([^"]+)"/);
  const emailMatch = html.match(/([a-zA-Z0-9._%+-]+@camaraitapoa\.sc\.gov\.br)/);

  const campos = [];
  const dataMatch = html.match(/FB_PUBLIC_LOAD_DATA_\s*=\s*(\[[\s\S]*?\]);\s*<\/script>/);
  if (dataMatch) {
    try {
      const parsed = JSON.parse(dataMatch[1]);
      const items = parsed?.[1]?.[1];
      if (Array.isArray(items)) {
        for (const item of items) {
          const label = String(item?.[1] || '').trim();
          const type = Number(item?.[3] ?? -1);
          const entryNum = item?.[4]?.[0]?.[0];
          const rawOpts = item?.[4]?.[0]?.[1];
          const options = Array.isArray(rawOpts)
            ? rawOpts
                .map((o) => (Array.isArray(o) ? String(o[0] || '').trim() : ''))
                .filter(Boolean)
            : [];
          if (entryNum) {
            campos.push({
              label,
              entryId: `entry.${entryNum}`,
              type,
              options,
            });
          }
        }
      }
    } catch {
      // falha ao parsear JSON do formulário
    }
  }

  const acharCampo = (regex) => campos.find((c) => regex.test(c.label)) || null;
  const campoData = acharCampo(/data\s+do\s+relat/i) || campos.find((c) => c.type === 9) || null;
  const campoModalidade = acharCampo(/modalidade/i);
  const campoChefia = acharCampo(/chefia/i);
  const campoRelatorio = acharCampo(/relat[oó]rio\s+das\s+atividades/i);
  const campoAceite = acharCampo(/termo\s+de\s+aceite/i);

  return {
    fbzx: fbzxMatch?.[1] || '',
    dlut: dlutMatch?.[1] || String(Date.now()),
    emailVerificado: emailMatch?.[1] || 'flavio@camaraitapoa.sc.gov.br',
    entryData: campoData?.entryId || null,
    entryModalidade: campoModalidade?.entryId || null,
    entryChefia: campoChefia?.entryId || null,
    entryRelatorio: campoRelatorio?.entryId || null,
    entryAceite: campoAceite?.entryId || null,
    opcoesChefia: campoChefia?.options || [],
    opcoesModalidade: campoModalidade?.options || [],
    opcaoAceite: campoAceite?.options?.[0] || 'Concordo.',
    campos,
  };
}

function resolverOpcaoDropdown(valorDesejado, opcoes) {
  const alvo = String(valorDesejado || '').trim();
  if (!Array.isArray(opcoes) || opcoes.length === 0) return alvo || 'Presidente';
  const exata = opcoes.find((o) => o.trim().toLowerCase() === alvo.toLowerCase());
  if (exata) return exata;
  if (/presiden/i.test(alvo)) {
    const pres = opcoes.find((o) => /presiden/i.test(o));
    if (pres) return pres;
  }
  return alvo || opcoes[0];
}

async function buscarViewFormNoChrome(formsUrl) {
  const res = await fetch(formsUrl, {
    method: 'GET',
    credentials: 'include',
    redirect: 'follow',
    headers: {
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error(
      `O Chrome não está logado no Google Forms (HTTP ${res.status}). Faça login em flavio@camaraitapoa.sc.gov.br no Chrome.`
    );
  }
  if (!res.ok) {
    throw new Error(`Google Forms retornou HTTP ${res.status} ao abrir no Chrome.`);
  }

  const html = await res.text();
  if (!html.includes('FB_PUBLIC_LOAD_DATA_')) {
    throw new Error(
      'Google pediu login ou confirmação no Chrome. Abra o formulário uma vez no navegador para manter a sessão ativa.'
    );
  }

  const estrutura = extrairEstruturaForms(html);
  if (
    !estrutura.entryData ||
    !estrutura.entryModalidade ||
    !estrutura.entryChefia ||
    !estrutura.entryRelatorio ||
    !estrutura.entryAceite
  ) {
    throw new Error(
      `Campos do formulário não encontrados completamente (${estrutura.campos.length} encontrados).`
    );
  }

  return estrutura;
}

async function enviarRelatorioNoChrome(rel, formsUrl, responseUrl) {
  const est = await buscarViewFormNoChrome(formsUrl);
  const [yyyy, mm, dd] = String(rel.dataIso).split('-');
  const chefiaValor = resolverOpcaoDropdown(rel.chefiaImediata || 'Presidente', est.opcoesChefia);
  const aceiteValor = est.opcaoAceite || 'Concordo.';

  const body = new URLSearchParams();
  // E-mail verificado obrigatório da organização — SEM emailReceipt (não envia cópia por e-mail)
  body.append('emailAddress', est.emailVerificado || 'flavio@camaraitapoa.sc.gov.br');
  body.append(`${est.entryData}_year`, yyyy);
  body.append(`${est.entryData}_month`, String(Number(mm)));
  body.append(`${est.entryData}_day`, String(Number(dd)));
  body.append(est.entryModalidade, rel.modalidade);
  body.append(`${est.entryModalidade}_sentinel`, '');
  body.append(est.entryChefia, chefiaValor);
  body.append(est.entryRelatorio, String(rel.textoRelatorio || '').trim());
  body.append(est.entryAceite, aceiteValor);
  body.append(`${est.entryAceite}_sentinel`, '');
  body.append('fvv', '1');
  body.append('pageHistory', '0');
  if (est.fbzx) body.append('fbzx', est.fbzx);
  if (est.dlut) body.append('dlut', est.dlut);

  const postRes = await fetch(responseUrl, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });

  if (postRes.status === 401 || postRes.status === 403) {
    throw new Error(`Sessão Google no Chrome recusada ao enviar (HTTP ${postRes.status}).`);
  }

  const respHtml = await postRes.text();
  const sucesso =
    postRes.ok &&
    /(resposta\s+foi\s+registrada|response\s+has\s+been\s+recorded|freebirdFormviewerViewResponseConfirmationMessage|Sua\s+resposta)/i.test(
      respHtml
    );

  if (!sucesso) {
    throw new Error(`Google Forms não confirmou o registro (HTTP ${postRes.status}).`);
  }

  return est.emailVerificado || 'flavio@camaraitapoa.sc.gov.br';
}

async function notificar(id, title, message) {
  try {
    await chrome.notifications.create(id, {
      type: 'basic',
      iconUrl: ICON_URL,
      title,
      message,
    });
  } catch {
    // falha silenciosa caso notificações estejam desativadas no SO
  }
}

async function apiBridge(serverUrl, token, method, payload) {
  const res = await fetch(`${serverUrl}/api/relatorio-diario/extensao`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(payload ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Servidor retornou HTTP ${res.status}`);
  }
  return data;
}

async function atualizarBadge(texto, cor) {
  await chrome.action.setBadgeText({ text: texto });
  if (cor) {
    await chrome.action.setBadgeBackgroundColor({ color: cor });
  }
}

async function executarCicloExtensao(forcarSyncSchema = false) {
  const { serverUrl, token } = await obterConfig();
  const agoraIso = new Date().toISOString();

  if (!token) {
    await chrome.storage.local.set({
      lastCheckAt: agoraIso,
      lastStatus: 'SEM_TOKEN',
      lastError: 'Token não configurado. Baixe a extensão pré-configurada no painel.',
    });
    await atualizarBadge('!', '#d97706');
    return { ok: false, error: 'Token não configurado.' };
  }

  try {
    const data = await apiBridge(serverUrl, token, 'GET');
    const stLocal = await chrome.storage.local.get(['lastSchemaSyncMs', 'googleEmail']);
    let googleEmail = stLocal.googleEmail || null;

    const precisaSyncSchema =
      !data.schemaCacheado ||
      forcarSyncSchema ||
      Date.now() - Number(stLocal.lastSchemaSyncMs || 0) >= SCHEMA_SYNC_INTERVAL_MS;

    if (precisaSyncSchema && data.googleFormsUrl) {
      try {
        const est = await buscarViewFormNoChrome(data.googleFormsUrl);
        googleEmail = est.emailVerificado || googleEmail;
        await apiBridge(serverUrl, token, 'POST', {
          action: 'SYNC_SCHEMA',
          emailDetectado: googleEmail,
          schema: {
            entryData: est.entryData,
            entryModalidade: est.entryModalidade,
            entryChefia: est.entryChefia,
            entryRelatorio: est.entryRelatorio,
            entryAceite: est.entryAceite,
            opcoesChefia: est.opcoesChefia,
            opcoesModalidade: est.opcoesModalidade,
            opcaoAceite: est.opcaoAceite,
            atualizadoEm: agoraIso,
          },
        });
        await chrome.storage.local.set({
          lastSchemaSyncMs: Date.now(),
          googleEmail,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao ler formulário no Chrome.';
        await chrome.storage.local.set({
          lastCheckAt: agoraIso,
          lastStatus: 'LOGIN_GOOGLE_PENDENTE',
          lastError: msg,
          nextScheduled: data.agendadosFuturos?.[0] || null,
        });
        await atualizarBadge('!', '#ef4444');
        return { ok: false, error: msg };
      }
    }

    const pendentes = Array.isArray(data.pendentesParaEnvio) ? data.pendentesParaEnvio : [];
    const session = await chrome.storage.session.get(['sendingIds']);
    const sendingIds = Array.isArray(session.sendingIds) ? session.sendingIds : [];

    let enviadosAgora = 0;
    let ultimoErro = null;

    for (const rel of pendentes) {
      if (sendingIds.includes(rel.id)) continue;
      sendingIds.push(rel.id);
      await chrome.storage.session.set({ sendingIds });

      try {
        const emailUsado = await enviarRelatorioNoChrome(
          rel,
          data.googleFormsUrl,
          data.googleFormsResponseUrl
        );
        await apiBridge(serverUrl, token, 'POST', {
          action: 'CONFIRMAR_ENVIO',
          id: rel.id,
          emailUsado,
        });
        enviadosAgora += 1;
        await notificar(
          `uci-enviado-${rel.id}`,
          'Relatório Diário enviado!',
          `Registrado no Google Forms (${rel.dataIso.split('-').reverse().join('/')}, ${rel.modalidade}).`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Falha ao enviar pelo Chrome.';
        ultimoErro = msg;
        await apiBridge(serverUrl, token, 'POST', {
          action: 'REPORTAR_ERRO',
          id: rel.id,
          erro: msg,
        }).catch(() => {});
        await notificar(`uci-erro-${rel.id}`, 'Erro ao enviar Relatório Diário', msg);
      } finally {
        const s2 = await chrome.storage.session.get(['sendingIds']);
        const filtered = (Array.isArray(s2.sendingIds) ? s2.sendingIds : []).filter(
          (x) => x !== rel.id
        );
        await chrome.storage.session.set({ sendingIds: filtered });
      }
    }

    const proximo = Array.isArray(data.agendadosFuturos) ? data.agendadosFuturos[0] || null : null;
    await chrome.storage.local.set({
      lastCheckAt: agoraIso,
      lastStatus: ultimoErro ? 'ERRO_ENVIO' : 'OK',
      lastError: ultimoErro,
      googleEmail,
      nextScheduled: proximo,
      ...(enviadosAgora > 0 ? { lastSentAt: agoraIso } : {}),
    });

    if (ultimoErro) {
      await atualizarBadge('!', '#ef4444');
    } else if (proximo) {
      await atualizarBadge('1', '#059669');
    } else {
      await atualizarBadge('', '#059669');
    }

    return { ok: !ultimoErro, enviadosAgora, error: ultimoErro };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Falha ao conectar com Controle Interno.';
    await chrome.storage.local.set({
      lastCheckAt: agoraIso,
      lastStatus: 'ERRO_CONEXAO',
      lastError: msg,
    });
    await atualizarBadge('!', '#d97706');
    return { ok: false, error: msg };
  }
}

async function garantirAlarm() {
  const existing = await chrome.alarms.get(ALARM_NAME);
  if (!existing) {
    chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1 });
  }
}

chrome.runtime.onInstalled.addListener(() => {
  (async () => {
    await garantirAlarm();
    await executarCicloExtensao(true);
  })();
});

chrome.runtime.onStartup.addListener(() => {
  (async () => {
    await garantirAlarm();
    await executarCicloExtensao(false);
  })();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    void executarCicloExtensao(false);
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    if (message?.type === 'CHECK_NOW') {
      const result = await executarCicloExtensao(Boolean(message.forcarSyncSchema));
      const state = await chrome.storage.local.get(null);
      sendResponse({ ...result, state });
      return;
    }

    if (message?.type === 'SAVE_CONFIG') {
      const serverUrl = String(message.serverUrl || DEFAULT_SERVER_URL)
        .trim()
        .replace(/\/+$/, '');
      const token = String(message.token || '').trim();
      await chrome.storage.local.set({ serverUrl, token });
      const result = await executarCicloExtensao(true);
      const state = await chrome.storage.local.get(null);
      sendResponse({ ...result, state });
      return;
    }

    if (message?.type === 'GET_STATUS') {
      await obterConfig();
      const state = await chrome.storage.local.get(null);
      sendResponse({ ok: true, state });
      return;
    }

    sendResponse({ ok: false, error: 'Ação desconhecida.' });
  })();
  return true;
});
