const statusBadge = document.getElementById('status-badge');
const googleEmailEl = document.getElementById('google-email');
const lastCheckEl = document.getElementById('last-check');
const nextScheduledEl = document.getElementById('next-scheduled');
const errorBox = document.getElementById('error-box');
const btnCheck = document.getElementById('btn-check');
const linkPanel = document.getElementById('link-panel');
const form = document.getElementById('config-form');
const inputServer = document.getElementById('input-server');
const inputToken = document.getElementById('input-token');

function fmtHora(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function render(state = {}) {
  const serverUrl = state.serverUrl || 'https://controleinterno.camaraitapoa.sc.gov.br';
  inputServer.value = serverUrl;
  inputToken.value = state.token || '';
  linkPanel.href = `${serverUrl.replace(/\/+$/, '')}/?modulo=relatorio-diario`;

  googleEmailEl.textContent = state.googleEmail || '—';
  lastCheckEl.textContent = fmtHora(state.lastCheckAt);

  if (state.nextScheduled?.horarioAgendadoIso) {
    nextScheduledEl.textContent = fmtHora(state.nextScheduled.horarioAgendadoIso);
  } else {
    nextScheduledEl.textContent = 'Nenhum agendado';
  }

  const st = state.lastStatus || 'NEUTRAL';
  if (st === 'OK') {
    statusBadge.className = 'badge badge-ok';
    statusBadge.textContent = 'Conectada';
  } else if (st === 'SEM_TOKEN' || st === 'ERRO_CONEXAO') {
    statusBadge.className = 'badge badge-warn';
    statusBadge.textContent = st === 'SEM_TOKEN' ? 'Sem token' : 'Offline / Erro';
  } else if (st === 'LOGIN_GOOGLE_PENDENTE' || st === 'ERRO_ENVIO') {
    statusBadge.className = 'badge badge-err';
    statusBadge.textContent = st === 'LOGIN_GOOGLE_PENDENTE' ? 'Abrir Forms' : 'Erro no envio';
  } else {
    statusBadge.className = 'badge badge-neutral';
    statusBadge.textContent = 'Aguardando';
  }

  if (state.lastError) {
    errorBox.hidden = false;
    errorBox.textContent = state.lastError;
  } else {
    errorBox.hidden = true;
    errorBox.textContent = '';
  }
}

async function loadStatus() {
  const res = await chrome.runtime.sendMessage({ type: 'GET_STATUS' });
  if (res?.state) render(res.state);
}

btnCheck.addEventListener('click', async () => {
  btnCheck.disabled = true;
  btnCheck.textContent = 'Verificando...';
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'CHECK_NOW',
      forcarSyncSchema: true,
    });
    if (res?.state) render(res.state);
  } finally {
    btnCheck.disabled = false;
    btnCheck.textContent = 'Verificar e Enviar Agora';
  }
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  btnCheck.disabled = true;
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'SAVE_CONFIG',
      serverUrl: inputServer.value,
      token: inputToken.value,
    });
    if (res?.state) render(res.state);
  } finally {
    btnCheck.disabled = false;
  }
});

void loadStatus();
