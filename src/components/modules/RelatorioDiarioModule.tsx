'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { ModalidadeJornada, RelatorioDiarioRegistro } from '@/core/types';

interface AtividadeItem {
  fonte: string;
  descricao: string;
}

interface EstadoRelatorioData {
  hojeDataIso: string;
  dataAlvo: string;
  diaSemanaAlvo: number;
  modalidadeSugerida: ModalidadeJornada;
  incluirTransmissaoSugerido: boolean;
  incluirComissoesSugerido: boolean;
  relatorioAtual: RelatorioDiarioRegistro | null;
  atividadesHoje: AtividadeItem[];
  historico: RelatorioDiarioRegistro[];
  recessoGeral: boolean;
  recessoParlamentar: boolean;
  sessaoFormsConfigurada: boolean;
  googleFormsUrl: string;
}

const NOMES_DIAS = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
];

function fmtHoraSP(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function fmtDataBR(iso: string): string {
  return iso.split('-').reverse().join('/');
}

export default function RelatorioDiarioModule() {
  const [estado, setEstado] = useState<EstadoRelatorioData | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [dataIso, setDataIso] = useState('');
  const [modalidade, setModalidade] = useState<ModalidadeJornada>('Presencial');
  const [chefiaImediata, setChefiaImediata] = useState('Presidente');
  const [incluirTransmissao, setIncluirTransmissao] = useState(false);
  const [incluirComissoes, setIncluirComissoes] = useState(false);
  const [notasManuais, setNotasManuais] = useState('');
  const [textoRelatorio, setTextoRelatorio] = useState('');

  const [gerandoIA, setGerandoIA] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [sorteando, setSorteando] = useState(false);
  const [mensagem, setMensagem] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(null);

  // Sessão Google Forms
  const [cookieInput, setCookieInput] = useState('');
  const [salvandoCookie, setSalvandoCookie] = useState(false);
  const [testandoCookie, setTestandoCookie] = useState(false);

  const aplicarEstado = useCallback((d: EstadoRelatorioData) => {
    setEstado(d);
    setDataIso(d.dataAlvo);
    if (d.relatorioAtual) {
      setModalidade(d.relatorioAtual.modalidade);
      setChefiaImediata(d.relatorioAtual.chefiaImediata || 'Presidente');
      setIncluirTransmissao(d.relatorioAtual.incluirTransmissaoSessao);
      setIncluirComissoes(d.relatorioAtual.incluirComissoes);
      setNotasManuais(d.relatorioAtual.notasManuais || '');
      setTextoRelatorio(d.relatorioAtual.textoRelatorio || '');
    } else {
      setModalidade(d.modalidadeSugerida);
      setChefiaImediata('Presidente');
      setIncluirTransmissao(d.incluirTransmissaoSugerido);
      setIncluirComissoes(d.incluirComissoesSugerido);
      setNotasManuais('');
      setTextoRelatorio('');
    }
  }, []);

  const carregar = useCallback(
    async (dataOverride?: string) => {
      setCarregando(true);
      try {
        const q = dataOverride ? `?data=${encodeURIComponent(dataOverride)}` : '';
        const res = await fetch(`/api/relatorio-diario${q}`, { cache: 'no-store' });
        const data = await res.json();
        if (res.ok && data.ok) {
          aplicarEstado(data);
        } else {
          setMensagem({ tipo: 'err', texto: data.error || 'Erro ao carregar relatório diário.' });
        }
      } finally {
        setCarregando(false);
      }
    },
    [aplicarEstado]
  );

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function alternarRecesso(campo: 'recessoGeral' | 'recessoParlamentar', valor: boolean) {
    setMensagem(null);
    const res = await fetch('/api/relatorio-diario', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'ATUALIZAR_RECESSO', dataIso, [campo]: valor }),
    });
    const data = await res.json();
    if (res.ok && data.ok) {
      aplicarEstado(data);
      setMensagem({
        tipo: 'ok',
        texto:
          campo === 'recessoGeral'
            ? valor
              ? 'Modo Recesso Geral ativado (automação pausada).'
              : 'Modo Recesso Geral desativado (automação ativa).'
            : valor
              ? 'Recesso Parlamentar ativado (sem sessões de Seg/Ter até fevereiro).'
              : 'Recesso Parlamentar desativado (sessões de Seg/Ter reativadas).',
      });
    }
  }

  async function gerarComIA() {
    setGerandoIA(true);
    setMensagem(null);
    try {
      const res = await fetch('/api/relatorio-diario', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'GERAR_RASCUNHO',
          dataIso,
          modalidade,
          chefiaImediata,
          incluirTransmissaoSessao: incluirTransmissao,
          incluirComissoes,
          notasManuais,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setMensagem({ tipo: 'err', texto: data.error || 'Erro ao gerar relatório com IA.' });
        return;
      }
      aplicarEstado(data);
      setMensagem({
        tipo: 'ok',
        texto: 'Minuta gerada pela IA com base nas suas atividades reais e Resolução nº 7/2014. Revise antes de aprovar!',
      });
    } finally {
      setGerandoIA(false);
    }
  }

  async function sortearHorario() {
    setSorteando(true);
    setMensagem(null);
    try {
      const res = await fetch('/api/relatorio-diario', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'SORTEAR_HORARIO', dataIso }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        aplicarEstado(data);
        setMensagem({
          tipo: 'ok',
          texto: `Novo horário quebrado sorteado: ${fmtHoraSP(data.novoHorario)}.`,
        });
      }
    } finally {
      setSorteando(false);
    }
  }

  async function aprovarEAgendar() {
    setSalvando(true);
    setMensagem(null);
    try {
      const res = await fetch('/api/relatorio-diario', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'APROVAR_AGENDAR',
          dataIso,
          modalidade,
          chefiaImediata,
          incluirTransmissaoSessao: incluirTransmissao,
          incluirComissoes,
          notasManuais,
          textoRelatorio,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setMensagem({ tipo: 'err', texto: data.error || 'Falha ao aprovar relatório.' });
        return;
      }
      aplicarEstado(data);
      setMensagem({
        tipo: 'ok',
        texto: `Aprovado! Envio automático agendado para ${fmtHoraSP(data.relatorioAtual?.horarioAgendadoIso)} no Google Forms (sem cópia por e-mail).`,
      });
    } finally {
      setSalvando(false);
    }
  }

  async function aprovarEEnviarAgora() {
    setEnviando(true);
    setMensagem(null);
    try {
      const res = await fetch('/api/relatorio-diario', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'APROVAR_ENVIAR_AGORA',
          dataIso,
          modalidade,
          chefiaImediata,
          incluirTransmissaoSessao: incluirTransmissao,
          incluirComissoes,
          notasManuais,
          textoRelatorio,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setMensagem({ tipo: 'err', texto: data.error || 'Falha ao enviar ao Google Forms.' });
        return;
      }
      aplicarEstado(data);
      setMensagem({
        tipo: 'ok',
        texto: 'Relatório aprovado e enviado com sucesso ao Google Forms!',
      });
    } finally {
      setEnviando(false);
    }
  }

  async function salvarCookieForms(e: React.FormEvent) {
    e.preventDefault();
    if (!cookieInput.trim()) return;
    setSalvandoCookie(true);
    setMensagem(null);
    try {
      const res = await fetch('/api/relatorio-diario', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'SALVAR_COOKIE_FORMS', cookie: cookieInput.trim(), dataIso }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setMensagem({ tipo: 'err', texto: data.error || 'Cookie inválido.' });
        return;
      }
      setCookieInput('');
      aplicarEstado(data);
      setMensagem({
        tipo: 'ok',
        texto: `Sessão Google Forms validada (${data.teste?.emailDetectado || 'flavio@camaraitapoa.sc.gov.br'})! Envio automático pronto.`,
      });
    } finally {
      setSalvandoCookie(false);
    }
  }

  async function testarCookieForms() {
    setTestandoCookie(true);
    setMensagem(null);
    try {
      const res = await fetch('/api/relatorio-diario', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'TESTAR_COOKIE_FORMS', dataIso }),
      });
      const data = await res.json();
      if (data.teste?.ok) {
        setMensagem({
          tipo: 'ok',
          texto: `Sessão ativa! Formulário acessível (${data.teste.camposEncontrados?.length ?? 0} campos mapeados).`,
        });
      } else {
        setMensagem({ tipo: 'err', texto: data.teste?.erro || 'Sessão expirada.' });
      }
    } finally {
      setTestandoCookie(false);
    }
  }

  async function copiarTextoRelatorio() {
    if (!textoRelatorio.trim()) return;
    await navigator.clipboard.writeText(textoRelatorio.trim());
    setMensagem({ tipo: 'ok', texto: 'Texto copiado para a área de transferência!' });
  }

  if (carregando && !estado) {
    return (
      <div className="surface-card">
        <p style={{ color: 'var(--ink-500)' }}>Carregando Relatório Diário (IA)...</p>
      </div>
    );
  }

  const rel = estado?.relatorioAtual;
  const diaNome = NOMES_DIAS[estado?.diaSemanaAlvo ?? 1];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Topo com Recesso */}
      <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '12px', alignItems: 'center' }}>
          <div>
            <h2 style={{ fontSize: '1.14rem', fontWeight: 800 }}>
              Relatório Diário de Atividades (Resolução nº 7/2014 + Arquivo Geral)
            </h2>
            <p style={{ fontSize: '0.84rem', color: 'var(--ink-500)' }}>
              Gera a minuta com IA, pede sua aprovação e envia ao Google Forms (<strong>flavio@camaraitapoa.sc.gov.br</strong>, sem cópia por e-mail) em horário quebrado.
            </p>
          </div>
          {rel && (
            <span
              className={`badge ${
                rel.status === 'ENVIADO'
                  ? 'badge-ok'
                  : rel.status === 'APROVADO_AGENDADO'
                    ? 'badge-neutral'
                    : rel.status === 'ERRO_ENVIO'
                      ? 'badge-err'
                      : 'badge-warn'
              }`}
            >
              {rel.status === 'ENVIADO'
                ? `Enviado às ${fmtHoraSP(rel.enviadoEm)}`
                : rel.status === 'APROVADO_AGENDADO'
                  ? `Aprovado • envio às ${fmtHoraSP(rel.horarioAgendadoIso)}`
                  : rel.status === 'ERRO_ENVIO'
                    ? 'Erro no envio'
                    : 'Aguardando sua aprovação'}
            </span>
          )}
        </div>

        <div className="recess-panel">
          <label className="switch-row" htmlFor="switch-recesso-geral-rel">
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>Modo Recesso Geral</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--ink-500)' }}>
                Pausa geração e envio automático durante férias / recesso de fim de ano.
              </div>
            </div>
            <input
              id="switch-recesso-geral-rel"
              type="checkbox"
              className="uci-switch"
              {...({ switch: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
              checked={Boolean(estado?.recessoGeral)}
              onChange={(e) => alternarRecesso('recessoGeral', e.target.checked)}
            />
          </label>

          <label className="switch-row" htmlFor="switch-recesso-parl-rel">
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                Recesso Parlamentar (Volta em fevereiro)
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--ink-500)' }}>
                Desativa inclusão automática de Sessão Ordinária/Comissões e muda segunda para 16h–20h.
              </div>
            </div>
            <input
              id="switch-recesso-parl-rel"
              type="checkbox"
              className="uci-switch"
              {...({ switch: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
              checked={Boolean(estado?.recessoParlamentar)}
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
      </div>

      {/* Editor e Aprovação do Relatório */}
      <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '14px',
          }}
        >
          <div className="field">
            <label htmlFor="rel-data">Data ({diaNome})</label>
            <input
              id="rel-data"
              type="date"
              className="input mono"
              value={dataIso}
              onChange={(e) => {
                setDataIso(e.target.value);
                void carregar(e.target.value);
              }}
            />
          </div>

          <div className="field">
            <label htmlFor="rel-modalidade">Modalidade (editável)</label>
            <select
              id="rel-modalidade"
              className="select"
              value={modalidade}
              onChange={(e) => setModalidade(e.target.value as ModalidadeJornada)}
            >
              <option value="Presencial">Presencial (padrão Seg/Ter)</option>
              <option value="Remota">Remota (padrão Qua–Sex)</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="rel-chefia">Chefia Imediata</label>
            <input
              id="rel-chefia"
              type="text"
              className="input"
              value={chefiaImediata}
              onChange={(e) => setChefiaImediata(e.target.value)}
            />
          </div>
        </div>

        {/* Flags de Sessão Ordinária (Segunda) e Comissões (Terça) */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px' }}>
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 14px',
              borderRadius: '10px',
              border: '1px solid var(--border)',
              background: incluirTransmissao ? 'var(--emerald-soft)' : 'var(--bg-subtle)',
              fontSize: '0.84rem',
              cursor: 'pointer',
              fontWeight: 600,
            }}
          >
            <input
              type="checkbox"
              checked={incluirTransmissao}
              onChange={(e) => setIncluirTransmissao(e.target.checked)}
            />
            <span>Incluir transmissão e acompanhamento da Sessão Ordinária (Seg)</span>
          </label>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 14px',
              borderRadius: '10px',
              border: '1px solid var(--border)',
              background: incluirComissoes ? 'var(--emerald-soft)' : 'var(--bg-subtle)',
              fontSize: '0.84rem',
              cursor: 'pointer',
              fontWeight: 600,
            }}
          >
            <input
              type="checkbox"
              checked={incluirComissoes}
              onChange={(e) => setIncluirComissoes(e.target.checked)}
            />
            <span>Incluir acompanhamento da reunião das Comissões (Ter)</span>
          </label>
        </div>

        {/* Atividades coletadas automaticamente hoje */}
        <div
          style={{
            padding: '14px',
            borderRadius: '12px',
            background: 'var(--bg-subtle)',
            border: '1px solid var(--border)',
          }}
        >
          <div style={{ fontWeight: 700, fontSize: '0.84rem', marginBottom: '6px' }}>
            Atividades detectadas automaticamente no sistema em {dataIso ? fmtDataBR(dataIso) : 'hoje'} (
            {estado?.atividadesHoje.length ?? 0}):
          </div>
          {estado?.atividadesHoje.length ? (
            <ul style={{ paddingLeft: '18px', fontSize: '0.82rem', color: 'var(--ink-700)' }}>
              {estado.atividadesHoje.map((a, idx) => (
                <li key={idx}>
                  <strong>[{a.fonte}]</strong> {a.descricao}
                </li>
              ))}
            </ul>
          ) : (
            <div style={{ fontSize: '0.82rem', color: 'var(--ink-500)' }}>
              Nenhuma movimentação automática hoje — a IA incluirá atividades de organização do
              Arquivo Geral (PDFs assinados / ODF).
            </div>
          )}
        </div>

        <div className="field">
          <label htmlFor="rel-notas">Anotações extras para a IA incluir (opcional)</label>
          <input
            id="rel-notas"
            type="text"
            className="input"
            placeholder="Ex.: Reunião com a Contabilidade sobre LRF; conferência de contrato..."
            value={notasManuais}
            onChange={(e) => setNotasManuais(e.target.value)}
          />
        </div>

        <div>
          <button
            type="button"
            className="btn btn-cyan"
            disabled={gerandoIA}
            onClick={gerarComIA}
          >
            {gerandoIA ? 'Gerando texto com IA...' : textoRelatorio ? 'Regerar Texto com IA' : 'Gerar Texto com IA'}
          </button>
        </div>

        <div className="field">
          <label htmlFor="rel-texto">
            Texto que será enviado ao Google Forms (revise e edite livremente)
          </label>
          <textarea
            id="rel-texto"
            className="textarea"
            rows={5}
            placeholder='Clique em "Gerar Texto com IA" ou escreva diretamente aqui...'
            value={textoRelatorio}
            onChange={(e) => setTextoRelatorio(e.target.value)}
          />
        </div>

        {/* Horário quebrado + Ações de Aprovação */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            paddingTop: '10px',
            borderTop: '1px solid var(--border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--ink-700)' }}>
              Horário quebrado sorteado:{' '}
              <strong className="mono" style={{ color: 'var(--emerald-700)' }}>
                {rel?.horarioAgendadoIso ? fmtHoraSP(rel.horarioAgendadoIso) : 'Será sorteado ao aprovar'}
              </strong>
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={sorteando}
              onClick={sortearHorario}
            >
              Sortear outro horário
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!textoRelatorio.trim()}
              onClick={copiarTextoRelatorio}
            >
              Copiar Texto
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={salvando || !textoRelatorio.trim() || rel?.status === 'ENVIADO'}
              onClick={aprovarEAgendar}
            >
              {salvando ? 'Agendando...' : 'Aprovar e Agendar Envio'}
            </button>
            <button
              type="button"
              className="btn btn-cyan"
              disabled={enviando || !textoRelatorio.trim()}
              onClick={aprovarEEnviarAgora}
            >
              {enviando ? 'Enviando...' : 'Aprovar e Enviar Agora'}
            </button>
          </div>
        </div>

        {rel?.erroEnvio && (
          <div
            role="alert"
            style={{
              padding: '12px',
              borderRadius: '10px',
              background: 'var(--err-bg)',
              border: '1px solid var(--err-border)',
              color: 'var(--err)',
              fontSize: '0.84rem',
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              gap: '8px',
              alignItems: 'center',
            }}
          >
            <span>{rel.erroEnvio}</span>
            <a
              href={estado?.googleFormsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary btn-sm"
            >
              Abrir Google Forms ↗
            </a>
          </div>
        )}
      </div>

      {/* Configuração da Sessão Google Forms */}
      <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
          <div>
            <h3 style={{ fontSize: '1rem', fontWeight: 800 }}>
              Sessão Autenticada do Google Forms (flavio@camaraitapoa.sc.gov.br)
            </h3>
            <p style={{ fontSize: '0.82rem', color: 'var(--ink-500)' }}>
              Como o formulário é restrito à Câmara e você preenche como servidor, conecte sua
              sessão do Chrome uma vez para envio automático após aprovação (sem cópia por e-mail).
            </p>
          </div>
          <span className={`badge ${estado?.sessaoFormsConfigurada ? 'badge-ok' : 'badge-warn'}`}>
            {estado?.sessaoFormsConfigurada ? 'Configurada' : 'Pendente'}
          </span>
        </div>

        <ol
          style={{
            margin: 0,
            paddingLeft: '20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            fontSize: '0.83rem',
            color: 'var(--ink-700)',
            background: 'var(--bg-subtle)',
            border: '1px solid var(--border)',
            borderRadius: '12px',
            paddingTop: '12px',
            paddingBottom: '12px',
            paddingRight: '14px',
          }}
        >
          <li>
            Clique em <strong>Abrir Form ↗</strong> no Chrome do computador (logado em{' '}
            <code>flavio@camaraitapoa.sc.gov.br</code>).
          </li>
          <li>
            Aperte <strong>Cmd + Option + I</strong> (no Mac) ou <strong>F12</strong> (no Windows),
            clique na aba <strong>Rede</strong> (<em>Network</em>) e recarregue a página (
            <strong>Cmd + R</strong> / <strong>F5</strong>).
          </li>
          <li>
            Clique com o botão direito no primeiro item <strong>viewform</strong> →{' '}
            <strong>Copiar</strong> (<em>Copy</em>) → <strong>Copiar como cURL</strong> (
            <em>Copy as cURL</em>), cole na caixa abaixo e clique em{' '}
            <strong>Validar e Salvar Sessão</strong>.
          </li>
        </ol>

        <form
          onSubmit={salvarCookieForms}
          style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
        >
          <textarea
            className="textarea mono"
            rows={3}
            style={{ fontSize: '0.8rem' }}
            placeholder="Cole aqui o comando completo de 'Copiar como cURL' (ou apenas o valor do Cookie)..."
            autoComplete="off"
            spellCheck={false}
            aria-label="Comando cURL ou Cookie da sessão Google Forms"
            value={cookieInput}
            onChange={(e) => setCookieInput(e.target.value)}
            required
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
            <button type="submit" className="btn btn-primary btn-sm" disabled={salvandoCookie}>
              {salvandoCookie ? 'Validando...' : 'Validar e Salvar Sessão'}
            </button>
            {estado?.sessaoFormsConfigurada && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={testandoCookie}
                onClick={testarCookieForms}
              >
                {testandoCookie ? 'Testando...' : 'Testar Sessão'}
              </button>
            )}
            <a
              href={estado?.googleFormsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary btn-sm"
            >
              Abrir Form ↗
            </a>
          </div>
        </form>
      </div>

      {/* Histórico */}
      <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <h3 style={{ fontSize: '1rem', fontWeight: 800 }}>Histórico de Relatórios Diários</h3>
        {(estado?.historico.length ?? 0) === 0 ? (
          <p style={{ fontSize: '0.85rem', color: 'var(--ink-500)' }}>
            Nenhum relatório registrado ainda.
          </p>
        ) : (
          <div className="table-region" tabIndex={0} role="region" aria-label="Histórico de relatórios diários">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Modalidade</th>
                  <th>Agendado / Enviado</th>
                  <th>Status</th>
                  <th>Abrir</th>
                </tr>
              </thead>
              <tbody>
                {estado?.historico.map((h) => (
                  <tr key={h.id}>
                    <td data-label="Data" className="mono" style={{ fontWeight: 700 }}>
                      {fmtDataBR(h.dataIso)}
                    </td>
                    <td data-label="Modalidade">{h.modalidade}</td>
                    <td data-label="Horário" className="mono">
                      {h.enviadoEm ? fmtHoraSP(h.enviadoEm) : fmtHoraSP(h.horarioAgendadoIso)}
                    </td>
                    <td data-label="Status">
                      <span
                        className={`badge ${
                          h.status === 'ENVIADO'
                            ? 'badge-ok'
                            : h.status === 'APROVADO_AGENDADO'
                              ? 'badge-neutral'
                              : h.status === 'ERRO_ENVIO'
                                ? 'badge-err'
                                : 'badge-warn'
                        }`}
                      >
                        {h.status}
                      </span>
                    </td>
                    <td data-label="Abrir">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void carregar(h.dataIso)}
                      >
                        Ver / Editar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
