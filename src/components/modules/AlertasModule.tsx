'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ativarNotificacoesPushNesteDispositivo } from '@/lib/push-client';
import type { AlertaOrigem, AlertaPrioridade, AlertaUciRegistro } from '@/core/types';
import {
  IconBell,
  IconRefresh,
  IconSmartphone,
} from '@/components/ui/Icons';

interface ContaGmailStatus {
  conta: 'flavio' | 'controleinterno';
  emailEsperado: string;
  autorizado: boolean;
  email?: string;
  mensagensTotal?: number;
  erro?: string;
}

interface PainelAlertasData {
  alertas: AlertaUciRegistro[];
  pendentesTotal: number;
  emailsTriadosStats: { total: number; comAcao: number };
  contasGmail: ContaGmailStatus[];
  ultimoStatusDiarias: {
    ok: boolean;
    pendentes: number;
    novosAlertas?: number;
    erro?: string;
    verificadoEm?: string;
  } | null;
  ultimaVerificacaoAlertasEm: string | null;
  dispositivosPush: number;
  recessoGeral: boolean;
  recessoParlamentar: boolean;
}

function fmtDataHora(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function labelOrigem(o: AlertaOrigem): string {
  switch (o) {
    case 'DIARIA':
      return 'Diárias 2.0';
    case 'EMAIL_FLAVIO':
      return 'flavio@';
    case 'EMAIL_CONTROLE':
      return 'controleinterno@';
    case 'RELATORIO_DIARIO':
      return 'Relatório Diário';
    default:
      return 'Tarefa Manual';
  }
}

export default function AlertasModule({
  onPendentesChange,
}: {
  onPendentesChange?: (total: number) => void;
}) {
  const [dados, setDados] = useState<PainelAlertasData | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [verificando, setVerificando] = useState(false);
  const [mensagem, setMensagem] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(null);

  const [filtroStatus, setFiltroStatus] = useState<'PENDENTE' | 'CONCLUIDO' | 'TODOS'>('PENDENTE');
  const [filtroOrigem, setFiltroOrigem] = useState<string>('TODAS');

  // Nova tarefa manual
  const [novaTitulo, setNovaTitulo] = useState('');
  const [novaDescricao, setNovaDescricao] = useState('');
  const [novaPrioridade, setNovaPrioridade] = useState<AlertaPrioridade>('MEDIA');
  const [novaPrazo, setNovaPrazo] = useState('');
  const [criandoTarefa, setCriandoTarefa] = useState(false);

  // Push mobile
  const [ativandoPush, setAtivandoPush] = useState(false);
  const [testandoPush, setTestandoPush] = useState(false);

  // OAuth2 readonly por conta
  const [codigoPorConta, setCodigoPorConta] = useState<Record<string, string>>({});
  const [urlPorConta, setUrlPorConta] = useState<Record<string, string>>({});
  const [processandoOAuth, setProcessandoOAuth] = useState<string | null>(null);

  const aplicarDados = useCallback(
    (d: PainelAlertasData) => {
      setDados(d);
      if (onPendentesChange) {
        onPendentesChange(d.pendentesTotal);
      }
    },
    [onPendentesChange]
  );

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const res = await fetch('/api/alertas', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && data.ok) {
        aplicarDados(data);
      } else {
        setMensagem({ tipo: 'err', texto: data.error || 'Erro ao carregar alertas.' });
      }
    } catch {
      setMensagem({ tipo: 'err', texto: 'Falha de comunicação ao carregar alertas.' });
    } finally {
      setCarregando(false);
    }
  }, [aplicarDados]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function verificarAgora() {
    setVerificando(true);
    setMensagem(null);
    try {
      const res = await fetch('/api/alertas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'VERIFICAR_AGORA' }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setMensagem({ tipo: 'err', texto: data.error || 'Falha na verificação.' });
        return;
      }
      aplicarDados(data);
      const dRes = data.resultado?.diarias;
      const eRes = (data.resultado?.emails || []) as Array<{
        conta: string;
        autorizado: boolean;
        analisados: number;
        alertasCriados: number;
      }>;
      const totalEmails = eRes.reduce((s, x) => s + x.analisados, 0);
      const novosEmails = eRes.reduce((s, x) => s + x.alertasCriados, 0);
      setMensagem({
        tipo: 'ok',
        texto: `Verificação concluída: Diárias 2.0 (${dRes?.pendentes ?? 0} pendente(s), ${dRes?.novosAlertas ?? 0} novo(s)) • E-mails (${totalEmails} lido(s) sem marcar como lido, ${novosEmails} alerta(s) criado(s)).`,
      });
    } catch {
      setMensagem({ tipo: 'err', texto: 'Erro de rede ao verificar e-mails e diárias.' });
    } finally {
      setVerificando(false);
    }
  }

  async function alternarRecesso(campo: 'recessoGeral' | 'recessoParlamentar', valor: boolean) {
    setMensagem(null);
    try {
      const res = await fetch('/api/alertas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ATUALIZAR_RECESSO', [campo]: valor }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        aplicarDados(data);
        setMensagem({
          tipo: 'ok',
          texto:
            campo === 'recessoGeral'
              ? valor
                ? 'Modo Recesso Geral ATIVADO: alertas automáticos, triagem de e-mails e relatório diário estão pausados.'
                : 'Modo Recesso Geral DESATIVADO: automações retomadas em horário comercial.'
              : valor
                ? 'Recesso Parlamentar ATIVADO: sessões de segunda/terça desativadas até fevereiro (segunda usa janela 16h–20h).'
                : 'Recesso Parlamentar DESATIVADO: sessões de segunda e terça reativadas.',
        });
      }
    } catch {
      setMensagem({ tipo: 'err', texto: 'Falha ao atualizar modo recesso.' });
    }
  }

  async function acaoAlerta(id: number, action: 'CONCLUIR' | 'ARQUIVAR' | 'REABRIR') {
    const res = await fetch('/api/alertas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, id }),
    });
    const data = await res.json();
    if (res.ok && data.ok) aplicarDados(data);
  }

  async function criarTarefaManual(e: React.FormEvent) {
    e.preventDefault();
    if (!novaTitulo.trim()) return;
    setCriandoTarefa(true);
    setMensagem(null);
    try {
      const res = await fetch('/api/alertas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'CRIAR_MANUAL',
          titulo: novaTitulo.trim(),
          descricao: novaDescricao.trim(),
          prioridade: novaPrioridade,
          prazo: novaPrazo || null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setMensagem({ tipo: 'err', texto: data.error || 'Erro ao criar tarefa.' });
        return;
      }
      aplicarDados(data);
      setNovaTitulo('');
      setNovaDescricao('');
      setNovaPrazo('');
      setNovaPrioridade('MEDIA');
      setMensagem({ tipo: 'ok', texto: 'Tarefa adicionada à lista.' });
    } finally {
      setCriandoTarefa(false);
    }
  }

  async function handleAtivarPush() {
    setAtivandoPush(true);
    setMensagem(null);
    const res = await ativarNotificacoesPushNesteDispositivo();
    setAtivandoPush(false);
    if (!res.ok) {
      setMensagem({ tipo: 'err', texto: res.erro || 'Não foi possível ativar notificações.' });
      return;
    }
    setDados((prev) =>
      prev ? { ...prev, dispositivosPush: res.dispositivosCount ?? prev.dispositivosPush + 1 } : prev
    );
    setMensagem({
      tipo: 'ok',
      texto: 'Notificações Push ativadas neste dispositivo! Toque em "Testar Push" para confirmar.',
    });
  }

  async function handleTestarPush() {
    setTestandoPush(true);
    setMensagem(null);
    try {
      const res = await fetch('/api/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'TESTAR_PUSH' }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setMensagem({ tipo: 'err', texto: data.error || 'Falha ao enviar push de teste.' });
        return;
      }
      setMensagem({
        tipo: 'ok',
        texto: `Push de teste enviado para ${data.resultado?.enviados ?? 0} dispositivo(s).`,
      });
    } finally {
      setTestandoPush(false);
    }
  }

  async function gerarUrlOAuth(conta: 'flavio' | 'controleinterno') {
    setProcessandoOAuth(conta);
    setMensagem(null);
    try {
      const res = await fetch('/api/alertas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'GERAR_URL_OAUTH', conta }),
      });
      const data = await res.json();
      if (res.ok && data.ok && data.authUrl) {
        setUrlPorConta((p) => ({ ...p, [conta]: data.authUrl }));
        window.open(data.authUrl, '_blank', 'noopener,noreferrer');
      } else {
        setMensagem({ tipo: 'err', texto: data.error || 'Erro ao gerar URL OAuth.' });
      }
    } finally {
      setProcessandoOAuth(null);
    }
  }

  async function concluirOAuth(e: React.FormEvent, conta: 'flavio' | 'controleinterno') {
    e.preventDefault();
    const codigo = (codigoPorConta[conta] || '').trim();
    if (!codigo) return;
    setProcessandoOAuth(conta);
    setMensagem(null);
    try {
      const res = await fetch('/api/alertas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'CONCLUIR_OAUTH', conta, codigoOuUrl: codigo }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setMensagem({ tipo: 'err', texto: data.error || 'Falha ao validar código OAuth.' });
        return;
      }
      aplicarDados(data);
      setCodigoPorConta((p) => ({ ...p, [conta]: '' }));
      setMensagem({
        tipo: 'ok',
        texto: `Conta ${conta}@ autorizada em modo somente leitura (não marca e-mails como lidos).`,
      });
    } finally {
      setProcessandoOAuth(null);
    }
  }

  const alertasFiltrados = useMemo(() => {
    return (dados?.alertas || []).filter((a) => {
      if (filtroStatus !== 'TODOS' && a.status !== filtroStatus) return false;
      if (filtroOrigem !== 'TODAS' && a.origem !== filtroOrigem) return false;
      return true;
    });
  }, [dados?.alertas, filtroStatus, filtroOrigem]);

  if (carregando && !dados) {
    return (
      <div className="surface-card">
        <p style={{ color: 'var(--ink-500)' }}>Carregando Central de Alertas &amp; Tarefas...</p>
      </div>
    );
  }

  const diariasPendentes = (dados?.alertas || []).filter(
    (a) => a.origem === 'DIARIA' && a.status === 'PENDENTE'
  ).length;
  const emailsPendentes = (dados?.alertas || []).filter(
    (a) =>
      (a.origem === 'EMAIL_FLAVIO' || a.origem === 'EMAIL_CONTROLE') &&
      a.status === 'PENDENTE'
  ).length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Barra de Controle & Recesso */}
      <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: '14px',
          }}
        >
          <div>
            <h2 style={{ fontSize: '1.14rem', fontWeight: 800 }}>
              Central de Alertas &amp; Coisas para Fazer
            </h2>
            <p style={{ fontSize: '0.85rem', color: 'var(--ink-500)', marginTop: '3px' }}>
              Monitora <strong>Diárias 2.0</strong> e lê <strong>flavio@</strong> /{' '}
              <strong>controleinterno@</strong> 3x ao dia (09:00, 13:30 e 16:30, Seg–Sex), sem
              marcar e-mails como lidos.
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={verificando}
              onClick={verificarAgora}
            >
              {verificando ? (
                <>
                  <span className="btn-spinner" aria-hidden="true" />
                  <span>Verificando...</span>
                </>
              ) : (
                <>
                  <IconRefresh size={15} />
                  <span>Verificar E-mails &amp; Diárias Agora</span>
                </>
              )}
            </button>
            <button
              type="button"
              className="btn btn-cyan btn-sm"
              disabled={ativandoPush}
              onClick={handleAtivarPush}
            >
              {ativandoPush ? (
                <>
                  <span className="btn-spinner" aria-hidden="true" />
                  <span>Ativando...</span>
                </>
              ) : (
                <>
                  <IconSmartphone size={15} />
                  <span>Ativar Notificações no Celular</span>
                </>
              )}
            </button>
            {(dados?.dispositivosPush || 0) > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={testandoPush}
                onClick={handleTestarPush}
              >
                {testandoPush ? (
                  <>
                    <span className="btn-spinner" aria-hidden="true" />
                    <span>Enviando...</span>
                  </>
                ) : (
                  <>
                    <IconBell size={15} />
                    <span>Testar Push</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Controles de Recesso (Native HTML switch com fallback progressivo) */}
        <div className="recess-panel">
          <label className="switch-row" htmlFor="switch-recesso-geral-alertas">
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                Modo Recesso Geral (Pausar toda a automação)
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--ink-500)' }}>
                Desativa leitura automática de e-mails, alertas de diárias e relatório diário no
                fim de ano / férias.
              </div>
            </div>
            <input
              id="switch-recesso-geral-alertas"
              type="checkbox"
              className="uci-switch"
              {...({ switch: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
              checked={Boolean(dados?.recessoGeral)}
              onChange={(e) => alternarRecesso('recessoGeral', e.target.checked)}
            />
          </label>

          <label className="switch-row" htmlFor="switch-recesso-parl-alertas">
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                Recesso Parlamentar (Sem sessões até fevereiro)
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--ink-500)' }}>
                Desmarca transmissão/sessão de segunda e comissões de terça; segunda volta para
                horário 16h–20h.
              </div>
            </div>
            <input
              id="switch-recesso-parl-alertas"
              type="checkbox"
              className="uci-switch"
              {...({ switch: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
              checked={Boolean(dados?.recessoParlamentar)}
              onChange={(e) => alternarRecesso('recessoParlamentar', e.target.checked)}
            />
          </label>
        </div>

        {mensagem && (
          <div
            role={mensagem.tipo === 'err' ? 'alert' : 'status'}
            style={{
              padding: '11px 14px',
              borderRadius: '10px',
              background: mensagem.tipo === 'err' ? 'var(--err-bg)' : 'var(--ok-bg)',
              border: `1px solid ${mensagem.tipo === 'err' ? 'var(--err-border)' : 'var(--ok-border)'}`,
              color: mensagem.tipo === 'err' ? 'var(--err)' : 'var(--ok)',
              fontSize: '0.86rem',
              fontWeight: 600,
            }}
          >
            {mensagem.texto}
          </div>
        )}

        {/* KPIs */}
        <div className="kpi-grid">
          <div className="kpi-card kpi-accent-amber" style={{ padding: '16px' }}>
            <span className="kpi-label">Pendências Ativas</span>
            <span className="kpi-value mono">{dados?.pendentesTotal ?? 0}</span>
            <span style={{ fontSize: '0.76rem', color: 'var(--ink-500)' }}>
              Última varredura: {fmtDataHora(dados?.ultimaVerificacaoAlertasEm)}
            </span>
          </div>
          <div className="kpi-card kpi-accent-cyan" style={{ padding: '16px' }}>
            <span className="kpi-label">Diárias Pendentes CI</span>
            <span className="kpi-value mono" style={{ color: '#0369a1' }}>
              {diariasPendentes}
            </span>
            <span style={{ fontSize: '0.76rem', color: 'var(--ink-500)' }}>
              {dados?.ultimoStatusDiarias?.ok
                ? 'Sincronizado com Diárias 2.0'
                : dados?.ultimoStatusDiarias?.erro || 'Aguardando 1ª leitura'}
            </span>
          </div>
          <div className="kpi-card kpi-accent-emerald" style={{ padding: '16px' }}>
            <span className="kpi-label">E-mails com Ação</span>
            <span className="kpi-value mono" style={{ color: '#047857' }}>
              {emailsPendentes}
            </span>
            <span style={{ fontSize: '0.76rem', color: 'var(--ink-500)' }}>
              {dados?.emailsTriadosStats?.total ?? 0} analisados pela IA
            </span>
          </div>
          <div className="kpi-card kpi-accent-navy" style={{ padding: '16px' }}>
            <span className="kpi-label">Aparelhos Push</span>
            <span className="kpi-value mono">{dados?.dispositivosPush ?? 0}</span>
            <span style={{ fontSize: '0.76rem', color: 'var(--ink-500)' }}>
              Instale o app na Tela de Início
            </span>
          </div>
        </div>
      </div>

      {/* Lista de Alertas + Nova Tarefa Manual */}
      <div
        className="surface-card"
        style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
          }}
        >
          <h3 style={{ fontSize: '1.02rem', fontWeight: 800 }}>Lista de Alertas e Tarefas</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <select
              className="select"
              style={{ width: 'auto', padding: '7px 12px', fontSize: '0.84rem' }}
              aria-label="Filtrar por status"
              value={filtroStatus}
              onChange={(e) => setFiltroStatus(e.target.value as 'PENDENTE' | 'CONCLUIDO' | 'TODOS')}
            >
              <option value="PENDENTE">Pendentes</option>
              <option value="CONCLUIDO">Concluídos</option>
              <option value="TODOS">Todos</option>
            </select>
            <select
              className="select"
              style={{ width: 'auto', padding: '7px 12px', fontSize: '0.84rem' }}
              aria-label="Filtrar por origem"
              value={filtroOrigem}
              onChange={(e) => setFiltroOrigem(e.target.value)}
            >
              <option value="TODAS">Todas as origens</option>
              <option value="DIARIA">Diárias 2.0</option>
              <option value="EMAIL_CONTROLE">controleinterno@</option>
              <option value="EMAIL_FLAVIO">flavio@</option>
              <option value="MANUAL">Manuais</option>
            </select>
          </div>
        </div>

        {/* Adicionar tarefa rápida */}
        <form
          onSubmit={criarTarefaManual}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
            gap: '10px',
            padding: '14px',
            borderRadius: '14px',
            background: 'var(--bg-subtle)',
            border: '1px solid var(--border)',
          }}
        >
          <input
            type="text"
            className="input"
            placeholder="Adicionar nova tarefa rápida..."
            value={novaTitulo}
            onChange={(e) => setNovaTitulo(e.target.value)}
            required
          />
          <input
            type="text"
            className="input"
            placeholder="Detalhes (opcional)"
            value={novaDescricao}
            onChange={(e) => setNovaDescricao(e.target.value)}
          />
          <select
            className="select"
            aria-label="Prioridade"
            value={novaPrioridade}
            onChange={(e) => setNovaPrioridade(e.target.value as AlertaPrioridade)}
          >
            <option value="ALTA">Prioridade Alta</option>
            <option value="MEDIA">Prioridade Média</option>
            <option value="BAIXA">Prioridade Baixa</option>
          </select>
          <input
            type="date"
            className="input mono"
            aria-label="Prazo"
            value={novaPrazo}
            onChange={(e) => setNovaPrazo(e.target.value)}
          />
          <button type="submit" className="btn btn-primary" disabled={criandoTarefa}>
            {criandoTarefa ? 'Salvando...' : 'Adicionar Tarefa'}
          </button>
        </form>

        {alertasFiltrados.length === 0 ? (
          <div
            style={{
              padding: '28px 18px',
              textAlign: 'center',
              borderRadius: '14px',
              border: '1px dashed var(--border-strong)',
              color: 'var(--ink-500)',
              fontSize: '0.88rem',
            }}
          >
            Nenhuma pendência neste filtro. Tudo em dia!
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {alertasFiltrados.map((a) => (
              <article
                key={a.id}
                className="alerta-card"
                style={{
                  borderColor:
                    a.status === 'PENDENTE' && a.prioridade === 'ALTA'
                      ? '#fca5a5'
                      : 'var(--border)',
                  opacity: a.status === 'PENDENTE' ? 1 : 0.72,
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                    <span
                      className={`badge ${
                        a.prioridade === 'ALTA'
                          ? 'badge-err'
                          : a.prioridade === 'MEDIA'
                            ? 'badge-warn'
                            : 'badge-neutral'
                      }`}
                    >
                      {a.prioridade}
                    </span>
                    <span className="badge badge-neutral">{labelOrigem(a.origem)}</span>
                    {a.prazo && (
                      <span className="badge badge-warn mono">
                        Prazo: {a.prazo.split('-').reverse().join('/')}
                      </span>
                    )}
                    {a.status === 'CONCLUIDO' && (
                      <span className="badge badge-ok">Concluído</span>
                    )}
                  </div>
                  <div style={{ fontWeight: 800, fontSize: '0.96rem', color: 'var(--ink-900)' }}>
                    {a.titulo}
                  </div>
                  {a.descricao && (
                    <div
                      style={{
                        fontSize: '0.83rem',
                        color: 'var(--ink-700)',
                        whiteSpace: 'pre-line',
                      }}
                    >
                      {a.descricao}
                    </div>
                  )}
                  {a.acaoSugerida && (
                    <div style={{ fontSize: '0.82rem', color: 'var(--emerald-700)', fontWeight: 600 }}>
                      Providência: {a.acaoSugerida}
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                  {a.linkExterno && (
                    <a
                      href={a.linkExterno}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary btn-sm"
                    >
                      Abrir ↗
                    </a>
                  )}
                  {a.status === 'PENDENTE' ? (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => acaoAlerta(a.id, 'CONCLUIR')}
                    >
                      Concluir
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => acaoAlerta(a.id, 'REABRIR')}
                    >
                      Reabrir
                    </button>
                  )}
                  {a.status !== 'ARQUIVADO' && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => acaoAlerta(a.id, 'ARQUIVAR')}
                    >
                      Arquivar
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Conexões Gmail Somente Leitura (flavio@ e controleinterno@) */}
      <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div>
          <h3 style={{ fontSize: '1.02rem', fontWeight: 800 }}>
            Contas de E-mail Conectadas (Somente Leitura)
          </h3>
          <p style={{ fontSize: '0.82rem', color: 'var(--ink-500)' }}>
            Autorização estritamente com escopo <code>gmail.readonly</code>: a IA analisa novas
            mensagens e <strong>nunca marca como lido</strong>.
          </p>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
            gap: '14px',
          }}
        >
          {(dados?.contasGmail || []).map((c) => (
            <div
              key={c.conta}
              style={{
                padding: '16px',
                borderRadius: '14px',
                border: `1px solid ${c.autorizado ? 'var(--ok-border)' : 'var(--warn-border)'}`,
                background: c.autorizado ? 'var(--ok-bg)' : 'var(--warn-bg)',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <strong style={{ fontSize: '0.9rem' }}>{c.emailEsperado}</strong>
                <span className={`badge ${c.autorizado ? 'badge-ok' : 'badge-warn'}`}>
                  {c.autorizado ? 'Leitura Ativa' : 'Autorizar'}
                </span>
              </div>

              {c.autorizado ? (
                <div style={{ fontSize: '0.8rem', color: '#065f46' }}>
                  Conectado em modo somente leitura ({c.mensagensTotal ?? 0} mensagens na caixa).
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn-cyan btn-sm"
                    disabled={processandoOAuth === c.conta}
                    onClick={() => gerarUrlOAuth(c.conta)}
                  >
                    1. Autorizar {c.emailEsperado} ↗
                  </button>
                  {urlPorConta[c.conta] && (
                    <a
                      href={urlPorConta[c.conta]}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ fontSize: '0.78rem', color: '#0284c7', fontWeight: 600 }}
                    >
                      Abrir link novamente ↗
                    </a>
                  )}
                  <form
                    onSubmit={(e) => concluirOAuth(e, c.conta)}
                    style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}
                  >
                    <input
                      type="text"
                      className="input mono"
                      style={{ fontSize: '0.78rem', padding: '8px 10px' }}
                      placeholder="2. Cole http://localhost/?code=..."
                      value={codigoPorConta[c.conta] || ''}
                      onChange={(e) =>
                        setCodigoPorConta((p) => ({ ...p, [c.conta]: e.target.value }))
                      }
                      required
                    />
                    <button
                      type="submit"
                      className="btn btn-primary btn-sm"
                      disabled={processandoOAuth === c.conta}
                    >
                      Ativar Leitura Somente Leitura
                    </button>
                  </form>
                </>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
