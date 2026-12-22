const ALARM_NAME = 'uci-relatorio-poll';
const DEFAULT_SERVER_URL = 'https://controleinterno.camaraitapoa.sc.gov.br';
const TARGET_EMAIL = 'flavio@camaraitapoa.sc.gov.br';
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

function extrairEmailLogadoDoHtml(html) {
  const mOpep = html.match(/"oPEP7c":"([^"]+@[^"]+)"/);
  if (mOpep?.[1]) return mOpep[1].trim().toLowerCase();

  const mRegistrar = html.match(
    /(?:Registrar|Record)\s+([a-zA-Z0-9._%+-]+@camaraitapoa\.sc\.gov\.br)\s+(?:como|as)/i
  );
  if (mRegistrar?.[1]) return mRegistrar[1].trim().toLowerCase();

  const mEmailSpan = html.match(
    />([a-zA-Z0-9._%+-]+@camaraitapoa\.sc\.gov\.br)<\/span>/i
  );
  if (mEmailSpan?.[1]) return mEmailSpan[1].trim().toLowerCase();

  return null;
}

function extrairEstruturaForms(html) {
  const emailLogado = extrairEmailLogadoDoHtml(html);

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
    emailLogado,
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

function montarUrlPorConta(formsUrl, accountIndex) {
  return formsUrl.replace(
    /https:\/\/docs\.google\.com\/forms\/(?:u\/\d+\/)?d\/e\//i,
    `https://docs.google.com/forms/u/${accountIndex}/d/e/`
  );
}

async function lerFormNoSlot(formsUrl, accountIndex) {
  const url = montarUrlPorConta(formsUrl, accountIndex);
  const res = await fetch(url, {
    method: 'GET',
    credentials: 'include',
    redirect: 'follow',
    headers: {
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
  });
  if (!res.ok) return null;
  const html = await res.text();
  if (!html.includes('FB_PUBLIC_LOAD_DATA_')) return null;

  const estrutura = extrairEstruturaForms(html);
  if (
    !estrutura.entryData ||
    !estrutura.entryModalidade ||
    !estrutura.entryChefia ||
    !estrutura.entryRelatorio ||
    !estrutura.entryAceite
  ) {
    return null;
  }
  return estrutura;
}

async function encontrarContaFlavioNoChrome(formsUrl) {
  const stored = await chrome.storage.local.get(['googleAccountIndex']);
  const salvo = Number(stored.googleAccountIndex);
  const candidatos = [];
  if (Number.isInteger(salvo) && salvo >= 0 && salvo <= 4) {
    candidatos.push(salvo);
  }
  for (let i = 0; i <= 4; i++) {
    if (!candidatos.includes(i)) candidatos.push(i);
  }

  const emailsEncontrados = [];
  for (const idx of candidatos) {
    try {
      const est = await lerFormNoSlot(formsUrl, idx);
      if (!est) continue;
      if (est.emailLogado) {
        emailsEncontrados.push(`/u/${idx}: ${est.emailLogado}`);
      }
      if (est.emailLogado === TARGET_EMAIL) {
        await chrome.storage.local.set({ googleAccountIndex: idx, googleEmail: TARGET_EMAIL });
        return { accountIndex: idx, email: TARGET_EMAIL, estrutura: est };
      }
    } catch {
      // tenta próximo índice
    }
  }

  const detalhe = emailsEncontrados.length
    ? ` Contas encontradas: ${emailsEncontrados.join(', ')}.`
    : ' Nenhuma conta Google logada conseguiu abrir o formulário.';
  throw new Error(
    `A conta ${TARGET_EMAIL} não foi encontrada entre os perfis logados neste Chrome.${detalhe} Faça login em ${TARGET_EMAIL} no Chrome e clique em "Verificar e Enviar Agora".`
  );
}

function aguardarCarregamentoAba(tabId, timeoutMs = 15_000) {
  return new Promise((resolve, reject) => {
    let concluido = false;
    const timer = setTimeout(() => {
      if (concluido) return;
      concluido = true;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      reject(new Error('Tempo esgotado ao carregar o Google Forms na aba em segundo plano.'));
    }, timeoutMs);

    function onUpdated(updatedId, changeInfo) {
      if (updatedId !== tabId) return;
      if (changeInfo.status === 'complete') {
        if (concluido) return;
        concluido = true;
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(onUpdated);
        resolve();
      }
    }

    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.get(tabId).then((t) => {
      if (t?.status === 'complete' && !concluido) {
        concluido = true;
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(onUpdated);
        resolve();
      }
    }).catch(() => {});
  });
}

function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function enviarRelatorioViaAbaOculta(rel, formsUrl) {
  const { accountIndex, email, estrutura: est } = await encontrarContaFlavioNoChrome(formsUrl);

  const chefiaValor = resolverOpcaoDropdown(rel.chefiaImediata || 'Presidente', est.opcoesChefia);
  const aceiteValor = est.opcaoAceite || 'Concordo.';
  const textoLimpo = String(rel.textoRelatorio || '').trim();

  const prefilledUrlObj = new URL(montarUrlPorConta(formsUrl, accountIndex));
  prefilledUrlObj.searchParams.set('usp', 'pp_url');
  prefilledUrlObj.searchParams.set(est.entryData, String(rel.dataIso));
  prefilledUrlObj.searchParams.set(est.entryModalidade, String(rel.modalidade));
  prefilledUrlObj.searchParams.set(est.entryChefia, chefiaValor);
  prefilledUrlObj.searchParams.set(est.entryRelatorio, textoLimpo);
  prefilledUrlObj.searchParams.set(est.entryAceite, aceiteValor);

  const tab = await chrome.tabs.create({
    url: prefilledUrlObj.toString(),
    active: false,
  });

  try {
    await aguardarCarregamentoAba(tab.id, 18_000);

    const [prepResult] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      args: [TARGET_EMAIL, String(rel.modalidade), aceiteValor, textoLimpo],
      func: async (targetEmail, modalidadeVal, aceiteVal, textoVal) => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

        // 1) Aguarda até 6s pela renderização do formulário
        let submitBtn = null;
        for (let i = 0; i < 24; i++) {
          const allButtons = Array.from(document.querySelectorAll('div[role="button"], button'));
          submitBtn =
            document.querySelector('div[role="button"][jsname="M2UYVd"]') ||
            allButtons.find((el) => /^(enviar|submit)$/i.test((el.textContent || '').trim())) ||
            null;
          if (submitBtn && document.querySelector('[role="checkbox"]')) break;
          await sleep(250);
        }

        if (!submitBtn) {
          return {
            ok: false,
            erro: 'Botão Enviar não encontrado na página do Google Forms (verifique se o Chrome está logado).',
          };
        }

        // 2) Confirma conta exata logada
        const pageText = (document.body?.innerText || '').toLowerCase();
        if (!pageText.includes(targetEmail.toLowerCase())) {
          return {
            ok: false,
            erro: `O formulário abriu em outra conta diferente de ${targetEmail}. Envio cancelado por segurança.`,
          };
        }

        // 3) Marca checkbox de e-mail verificado (Registrar flavio@...)
        const checkboxes = Array.from(document.querySelectorAll('[role="checkbox"]'));
        const emailCheckbox = checkboxes.find((cb) => {
          const label = (cb.getAttribute('aria-label') || '').toLowerCase();
          const containerText = (
            cb.closest('label')?.innerText ||
            cb.parentElement?.parentElement?.innerText ||
            ''
          ).toLowerCase();
          return (
            label.includes(targetEmail.toLowerCase()) ||
            containerText.includes(targetEmail.toLowerCase()) ||
            containerText.includes('registrar ')
          );
        });
        if (emailCheckbox && emailCheckbox.getAttribute('aria-checked') !== 'true') {
          emailCheckbox.click();
          await sleep(150);
        }

        // 4) Garante toggle "Enviar uma cópia das respostas para o meu e-mail" DESMARCADO
        const receiptSwitch = checkboxes.find((cb) => {
          const label = (cb.getAttribute('aria-label') || '').toLowerCase();
          const containerText = (
            cb.closest('label')?.innerText ||
            cb.parentElement?.parentElement?.innerText ||
            ''
          ).toLowerCase();
          return label.includes('cópia') || label.includes('copy') || containerText.includes('cópia das respostas');
        });
        if (receiptSwitch && receiptSwitch.getAttribute('aria-checked') === 'true') {
          receiptSwitch.click();
          await sleep(100);
        }

        // 5) Garante radio de Modalidade e Termo de Aceite marcados
        const radios = Array.from(document.querySelectorAll('[role="radio"]'));
        for (const alvo of [modalidadeVal, aceiteVal]) {
          const alvoNorm = String(alvo || '').trim().toLowerCase();
          if (!alvoNorm) continue;
          const radio = radios.find((r) => {
            const dv = (r.getAttribute('data-value') || '').trim().toLowerCase();
            const al = (r.getAttribute('aria-label') || '').trim().toLowerCase();
            return dv === alvoNorm || al === alvoNorm;
          });
          if (radio && radio.getAttribute('aria-checked') !== 'true') {
            radio.click();
            await sleep(120);
          }
        }

        // 6) Garante texto do relatório preenchido (caso o prefill falhe por tamanho)
        const textInputs = Array.from(
          document.querySelectorAll('textarea, input[type="text"]')
        );
        const relField = textInputs.find((el) => {
          const listItem = el.closest('[role="listitem"]');
          const txt = (listItem?.innerText || '').toLowerCase();
          return txt.includes('relatório das atividades') || txt.includes('relatorio das atividades');
        });
        if (relField && !relField.value.trim() && textoVal) {
          relField.focus();
          relField.value = textoVal;
          relField.dispatchEvent(new Event('input', { bubbles: true }));
          relField.dispatchEvent(new Event('change', { bubbles: true }));
          await sleep(120);
        }

        // 7) Clica em Enviar
        submitBtn.click();
        return { ok: true };
      },
    });

    if (!prepResult?.result?.ok) {
      throw new Error(prepResult?.result?.erro || 'Falha ao preencher o Google Forms no Chrome.');
    }

    // 8) Aguarda até 15s pela confirmação real de /formResponse
    for (let i = 0; i < 30; i++) {
      await delay(500);
      const [check] = await chrome.scripting
        .executeScript({
          target: { tabId: tab.id },
          func: () => {
            const href = window.location.href;
            const txt = (document.body?.innerText || '').toLowerCase();
            const confirmado =
              href.includes('/formResponse') &&
              (txt.includes('resposta foi registrada') ||
                txt.includes('response has been recorded') ||
                txt.includes('enviar outra resposta') ||
                txt.includes('submit another response'));
            if (confirmado) return { status: 'OK' };

            const alerta = Array.from(document.querySelectorAll('[role="alert"]'))
              .map((el) => (el.textContent || '').trim())
              .find((t) => t.length > 3);
            if (alerta) return { status: 'ERRO', erro: alerta };

            return { status: 'AGUARDANDO' };
          },
        })
        .catch(() => [{ result: { status: 'AGUARDANDO' } }]);

      if (check?.result?.status === 'OK') {
        return email;
      }
      if (check?.result?.status === 'ERRO') {
        throw new Error(`Google Forms recusou o envio: ${check.result.erro}`);
      }
    }

    throw new Error('Tempo esgotado aguardando a confirmação do Google Forms após clicar em Enviar.');
  } finally {
    await chrome.tabs.remove(tab.id).catch(() => {});
  }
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
      googleEmail !== TARGET_EMAIL ||
      Date.now() - Number(stLocal.lastSchemaSyncMs || 0) >= SCHEMA_SYNC_INTERVAL_MS;

    if (precisaSyncSchema && data.googleFormsUrl) {
      try {
        const { email, estrutura: est } = await encontrarContaFlavioNoChrome(data.googleFormsUrl);
        googleEmail = email;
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
        const msg = err instanceof Error ? err.message : 'Erro ao localizar conta flavio@ no Chrome.';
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
        const emailUsado = await enviarRelatorioViaAbaOculta(rel, data.googleFormsUrl);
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
