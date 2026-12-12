'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { formatarCPF, validarCPF } from '@/lib/text-utils';
import type { ParecerRHRegistro, PastaAnualParecer, TipoParecerRH } from '@/core/types';

const CARGOS_MASCULINOS = [
  'Assessor Parlamentar',
  'Assessor da Mesa Diretora',
  'Assessor Jurídico',
  'Secretário Geral',
  'Diretor Legislativo',
  'Diretor Administrativo',
  'Contador',
];

const CARGOS_FEMININOS = [
  'Assessora Parlamentar',
  'Assessora da Mesa Diretora',
  'Assessora Jurídica',
  'Secretária Geral',
  'Diretora Legislativa',
  'Diretora Administrativa',
  'Contadora',
];

const CARGOS_NEUTROS = ['Agente Administrativo I', 'Analista de Controle Interno'];

const CARGO_OUTRO = '__OUTRO__';

interface PessoaNomeada {
  nome: string;
  cpf: string;
  cargo: string;
  numeroParecerNomeacao: string;
}

const normalizarCargo = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

export default function ParecerRhModule() {
  const [anoAtual, setAnoAtual] = useState<number>(new Date().getFullYear());
  const [dataExtenso, setDataExtenso] = useState<string>('');
  const [proximoNumero, setProximoNumero] = useState<string>('...');
  const [proximoSeq, setProximoSeq] = useState<number>(1);
  const [pastaAnoAtual, setPastaAnoAtual] = useState<PastaAnualParecer | null>(null);
  const [itapoaSignBaseUrl, setItapoaSignBaseUrl] = useState<string>(
    'https://itapoasign.camaraitapoa.sc.gov.br'
  );
  const [historico, setHistorico] = useState<ParecerRHRegistro[]>([]);

  const [tipo, setTipo] = useState<TipoParecerRH>('NOMEACAO');
  const [nome, setNome] = useState('');
  const [cpf, setCpf] = useState('');
  const [cargo, setCargo] = useState('');
  const [cargoModoOutro, setCargoModoOutro] = useState(false);
  const [pessoasNomeadas, setPessoasNomeadas] = useState<PessoaNomeada[]>([]);
  const [cargosUsados, setCargosUsados] = useState<string[]>([]);
  const [pessoaNomeadaSel, setPessoaNomeadaSel] = useState('');
  const [usarSeqManual, setUsarSeqManual] = useState(false);
  const [seqManual, setSeqManual] = useState<string>('');

  const [enviando, setEnviando] = useState(false);
  const [aprovandoId, setAprovandoId] = useState<number | null>(null);
  const [verificandoAssinatura, setVerificandoAssinatura] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [parecerEmDestaqueId, setParecerEmDestaqueId] = useState<number | null>(null);
  const [busca, setBusca] = useState('');

  // Modal nativo <dialog> para configurar pasta do ano
  const dialogPastaRef = useRef<HTMLDialogElement | null>(null);
  const [linkPastaAno, setLinkPastaAno] = useState('');
  const [reenviarAposPasta, setReenviarAposPasta] = useState(false);

  // Modal nativo <dialog> caso a senha do Itapoá Sign seja solicitada em contingência
  const dialogSgadSenhaRef = useRef<HTMLDialogElement | null>(null);
  const [parecerPendenteSgadId, setParecerPendenteSgadId] = useState<number | null>(null);
  const [novaSenhaSgad, setNovaSenhaSgad] = useState('');
  const [mostrarSenhaSgad, setMostrarSenhaSgad] = useState(false);
  const [erroModalSgad, setErroModalSgad] = useState<string | null>(null);

  const aplicarEstadoServidor = useCallback((data: Record<string, unknown>) => {
    if (typeof data.anoAtual === 'number') setAnoAtual(data.anoAtual);
    if (typeof data.dataHojeExtenso === 'string') setDataExtenso(data.dataHojeExtenso);
    if (typeof data.proximoNumero === 'string') setProximoNumero(data.proximoNumero);
    if (typeof data.proximoSequencial === 'number') {
      setProximoSeq(data.proximoSequencial);
      setSeqManual((prev) => prev || String(data.proximoSequencial));
    }
    if ('pastaAnoAtual' in data) {
      setPastaAnoAtual((data.pastaAnoAtual as PastaAnualParecer | null) || null);
    }
    if (typeof data.itapoaSignBaseUrl === 'string' && data.itapoaSignBaseUrl) {
      setItapoaSignBaseUrl(data.itapoaSignBaseUrl);
    }
    if (Array.isArray(data.historico)) {
      setHistorico(data.historico as ParecerRHRegistro[]);
    }
    if (Array.isArray(data.pessoasNomeadas)) {
      setPessoasNomeadas(data.pessoasNomeadas as PessoaNomeada[]);
    }
    if (Array.isArray(data.cargosUsados)) {
      setCargosUsados(data.cargosUsados as string[]);
    }
  }, []);

  const carregarEstado = useCallback(async () => {
    const res = await fetch('/api/rh/pareceres');
    const data = await res.json();
    if (data.ok) {
      aplicarEstadoServidor(data);
    }
  }, [aplicarEstadoServidor]);

  useEffect(() => {
    carregarEstado();
  }, [carregarEstado]);

  // Enquanto houver qualquer parecer aguardando assinatura no Itapoá Sign,
  // sincroniza automaticamente a cada 6 segundos para puxar o PDF assinado para o Google Drive!
  const possuiAguardandoAssinatura = historico.some(
    (h) => h.statusFluxo === 'AGUARDANDO_ASSINATURA'
  );

  useEffect(() => {
    if (!possuiAguardandoAssinatura) return;

    const timer = setInterval(async () => {
      try {
        const res = await fetch('/api/rh/pareceres', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'SINCRONIZAR_ASSINATURAS' }),
        });
        const data = await res.json();
        if (data.ok) {
          aplicarEstadoServidor(data);
        }
      } catch {
        // tentativa silenciosa
      }
    }, 6000);

    return () => clearInterval(timer);
  }, [possuiAguardandoAssinatura, aplicarEstadoServidor]);

  const padraoNormalizado = new Set(
    [...CARGOS_MASCULINOS, ...CARGOS_FEMININOS, ...CARGOS_NEUTROS].map(normalizarCargo)
  );
  const cargosJaUsadosExtras = cargosUsados.filter(
    (c) => !padraoNormalizado.has(normalizarCargo(c))
  );

  function definirCargoDaLista(valor: string) {
    if (valor === CARGO_OUTRO) {
      setCargoModoOutro(true);
      setCargo('');
      return;
    }
    setCargoModoOutro(false);
    setCargo(valor);
  }

  function escolherPessoaNomeada(cpfEscolhido: string) {
    setPessoaNomeadaSel(cpfEscolhido);
    const pessoa = pessoasNomeadas.find((p) => p.cpf === cpfEscolhido);
    if (!pessoa) return;
    setNome(pessoa.nome);
    setCpf(formatarCPF(pessoa.cpf));
    if (pessoa.cargo) {
      const conhecido =
        padraoNormalizado.has(normalizarCargo(pessoa.cargo)) ||
        cargosUsados.some((c) => normalizarCargo(c) === normalizarCargo(pessoa.cargo));
      setCargoModoOutro(!conhecido);
      setCargo(pessoa.cargo);
    }
  }

  function abrirModalPastaAno(deveReenviar: boolean) {
    setReenviarAposPasta(deveReenviar);
    setLinkPastaAno(pastaAnoAtual?.folderId || '');
    dialogPastaRef.current?.showModal();
  }

  async function emitirParecer(pastaOverride?: string) {
    setErro(null);

    if (nome.trim().length < 3) {
      setErro('Digite o nome completo da pessoa.');
      return;
    }
    if (cargo.trim().length < 3) {
      setErro('Selecione o cargo na lista ou escolha "Outro cargo" e digite.');
      return;
    }
    if (!validarCPF(cpf)) {
      setErro('O CPF informado é inválido. Confira os 11 dígitos.');
      return;
    }

    if (!pastaAnoAtual?.folderId && !pastaOverride) {
      abrirModalPastaAno(true);
      return;
    }

    setEnviando(true);
    try {
      const res = await fetch('/api/rh/pareceres', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tipo,
          nome: nome.trim(),
          cpf,
          cargo: cargo.trim(),
          sequencialManual: usarSeqManual ? Number(seqManual) : undefined,
          pastaAnoLinkOuId: pastaOverride,
        }),
      });
      const data = await res.json();

      if (res.status === 428 && data.code === 'YEAR_FOLDER_REQUIRED') {
        setEnviando(false);
        abrirModalPastaAno(true);
        return;
      }

      if (!res.ok || !data.ok) {
        setErro(data.error || 'Falha ao gerar o parecer no Google Docs.');
        setEnviando(false);
        return;
      }

      aplicarEstadoServidor(data);
      if (data.parecer?.id) {
        setParecerEmDestaqueId(data.parecer.id);
        setSeqManual(String(data.proximoSequencial));
      }

      setNome('');
      setCpf('');
      setCargo('');
      setCargoModoOutro(false);
      setPessoaNomeadaSel('');
      setUsarSeqManual(false);
    } catch {
      setErro('Erro de comunicação com o servidor ao gerar o parecer.');
    } finally {
      setEnviando(false);
    }
  }

  async function handleAprovarParecer(parecerId: number, senhaSgadInformada?: string) {
    setErro(null);
    setErroModalSgad(null);
    setAprovandoId(parecerId);
    try {
      const res = await fetch('/api/rh/pareceres', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'APROVAR_PARECER',
          parecerId,
          novaSenhaSgad: senhaSgadInformada || undefined,
        }),
      });
      const data = await res.json();

      if (res.status === 428 && data.code === 'SGAD_AUTH_REQUIRED') {
        setParecerPendenteSgadId(parecerId);
        if (senhaSgadInformada) {
          setErroModalSgad('Senha incorreta no Itapoá Sign. Confira e tente novamente.');
        } else {
          setNovaSenhaSgad('');
          dialogSgadSenhaRef.current?.showModal();
        }
        return;
      }

      if (!res.ok || !data.ok) {
        setErro(data.error || 'Erro ao aprovar parecer e enviar para assinatura.');
        return;
      }

      dialogSgadSenhaRef.current?.close();
      setNovaSenhaSgad('');
      aplicarEstadoServidor(data);
      setParecerEmDestaqueId(parecerId);
    } catch {
      setErro('Falha ao conectar com o serviço de assinatura digital.');
    } finally {
      setAprovandoId(null);
    }
  }

  async function handleSincronizarManual() {
    setVerificandoAssinatura(true);
    setErro(null);
    try {
      const res = await fetch('/api/rh/pareceres', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'SINCRONIZAR_ASSINATURAS' }),
      });
      const data = await res.json();
      if (data.ok) {
        aplicarEstadoServidor(data);
      }
    } finally {
      setVerificandoAssinatura(false);
    }
  }

  async function handleSubmitForm(e: React.FormEvent) {
    e.preventDefault();
    await emitirParecer();
  }

  async function handleConfirmarPastaModal(e: React.FormEvent) {
    e.preventDefault();
    if (!linkPastaAno.trim()) return;

    if (reenviarAposPasta) {
      dialogPastaRef.current?.close();
      await emitirParecer(linkPastaAno.trim());
    } else {
      setEnviando(true);
      try {
        const res = await fetch('/api/rh/pareceres', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'CONFIGURAR_PASTA_ANO',
            ano: anoAtual,
            pastaLinkOuId: linkPastaAno.trim(),
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          setErro(data.error || 'Pasta inválida.');
        } else {
          aplicarEstadoServidor(data);
          dialogPastaRef.current?.close();
        }
      } finally {
        setEnviando(false);
      }
    }
  }

  // Destaca o parecer recém-emitido ou qualquer parecer em conferência/aguardando assinatura
  const parecerAtivo =
    historico.find((h) => h.id === parecerEmDestaqueId) ||
    historico.find(
      (h) =>
        h.statusFluxo === 'EM_CONFERENCIA' ||
        h.statusFluxo === 'AGUARDANDO_ASSINATURA'
    ) ||
    null;

  const historicoFiltrado = historico.filter((item) => {
    if (!busca.trim()) return true;
    const t = busca.toLowerCase();
    return (
      item.nomeServidor.toLowerCase().includes(t) ||
      item.numero.toLowerCase().includes(t) ||
      item.cpf.includes(t)
    );
  });

  const numeroExibido = usarSeqManual
    ? `${String(Number(seqManual || 1)).padStart(2, '0')}-${anoAtual}`
    : proximoNumero;

  function renderBadgeStatus(item: ParecerRHRegistro) {
    switch (item.statusFluxo) {
      case 'ASSINADO':
        return <span className="badge badge-ok">Assinado no Drive ✓</span>;
      case 'AGUARDANDO_ASSINATURA':
        return <span className="badge badge-warn">Aguardando Assinatura</span>;
      case 'RECUSADO':
        return <span className="badge badge-err">Assinatura Recusada</span>;
      default:
        return <span className="badge badge-neutral">Em Conferência (Docs)</span>;
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
      {/* Painel de Fluxo do Parecer em Destaque (Conferência -> Aprovar -> Assinatura -> Download Drive) */}
      {parecerAtivo && (
        <div
          style={{
            padding: '22px 24px',
            borderRadius: '18px',
            background:
              parecerAtivo.statusFluxo === 'ASSINADO'
                ? '#ecfdf5'
                : parecerAtivo.statusFluxo === 'AGUARDANDO_ASSINATURA'
                  ? '#fffbeb'
                  : '#f0f9ff',
            border: `1px solid ${
              parecerAtivo.statusFluxo === 'ASSINADO'
                ? '#6ee7b7'
                : parecerAtivo.statusFluxo === 'AGUARDANDO_ASSINATURA'
                  ? '#fcd34d'
                  : '#7dd3fc'
            }`,
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}
        >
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
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap' }}>
                {renderBadgeStatus(parecerAtivo)}
                <span className="mono" style={{ fontSize: '0.78rem', color: '#475569' }}>
                  Parecer Nº {parecerAtivo.numero}
                </span>
              </div>
              <h3 style={{ fontSize: '1.08rem', fontWeight: 800, color: '#0f172a' }}>
                {parecerAtivo.docTitle}
              </h3>
              <p style={{ fontSize: '0.85rem', color: '#334155', marginTop: '3px' }}>
                {parecerAtivo.statusFluxo === 'EM_CONFERENCIA' &&
                  '1º Passo: Abra o Google Docs para conferir ou editar o texto. Depois clique em "Aprovar" para gerar o PDF e enviar para sua assinatura digital no Itapoá Sign.'}
                {parecerAtivo.statusFluxo === 'AGUARDANDO_ASSINATURA' &&
                  '2º Passo: Pedido de assinatura enviado para Flavio de Souza Ferreira no Itapoá Sign! Assim que assinar (no celular ou web), o PDF assinado será salvo automaticamente na pasta do ano no Google Drive.'}
                {parecerAtivo.statusFluxo === 'ASSINADO' &&
                  `Concluído! O PDF assinado já voltou do Itapoá Sign e está salvo na pasta de ${parecerAtivo.ano} no Google Drive (sem ocupar espaço na VPS).`}
                {parecerAtivo.statusFluxo === 'RECUSADO' &&
                  'O pedido de assinatura anterior foi recusado. Você pode ajustar o Google Docs e clicar em Aprovar novamente.'}
              </p>
            </div>

            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
              {(parecerAtivo.statusFluxo === 'EM_CONFERENCIA' ||
                parecerAtivo.statusFluxo === 'RECUSADO') && (
                <>
                  <a
                    href={parecerAtivo.docUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-secondary"
                  >
                    1. Conferir / Editar Docs ↗
                  </a>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={aprovandoId === parecerAtivo.id}
                    onClick={() => handleAprovarParecer(parecerAtivo.id)}
                  >
                    {aprovandoId === parecerAtivo.id
                      ? 'Gerando PDF e Enviando ao Itapoá Sign...'
                      : '✓ 2. Aprovar e Solicitar Assinatura'}
                  </button>
                </>
              )}

              {parecerAtivo.statusFluxo === 'AGUARDANDO_ASSINATURA' && (
                <>
                  {parecerAtivo.sgadDocId && (
                    <a
                      href={`${itapoaSignBaseUrl}/documentos/${parecerAtivo.sgadDocId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-cyan"
                    >
                      Abrir no Itapoá Sign ↗
                    </a>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={verificandoAssinatura}
                    onClick={handleSincronizarManual}
                  >
                    {verificandoAssinatura
                      ? 'Verificando...'
                      : '↻ Verificar Assinatura Agora'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={aprovandoId === parecerAtivo.id}
                    onClick={() => handleAprovarParecer(parecerAtivo.id)}
                    title="Caso tenha editado o Google Docs novamente antes de assinar"
                  >
                    Reenviar PDF do Docs
                  </button>
                </>
              )}

              {parecerAtivo.statusFluxo === 'ASSINADO' && (
                <>
                  <a
                    href={`/api/rh/pareceres/download?id=${parecerAtivo.id}`}
                    className="btn btn-primary"
                  >
                    ⬇ Baixar PDF Assinado
                  </a>
                  {parecerAtivo.pdfAssinadoDriveUrl && (
                    <a
                      href={parecerAtivo.pdfAssinadoDriveUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary"
                    >
                      Ver PDF no Drive ↗
                    </a>
                  )}
                  <a
                    href={`https://drive.google.com/drive/folders/${parecerAtivo.folderId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-secondary"
                  >
                    Pasta {parecerAtivo.ano} ↗
                  </a>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Card Principal de Emissão */}
      <div className="surface-card">
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '14px',
            paddingBottom: '18px',
            marginBottom: '20px',
            borderBottom: '1px solid #e2e8f0',
          }}
        >
          <div>
            <h2 style={{ fontSize: '1.12rem', fontWeight: 800 }}>
              Novo Parecer de Controle Interno — RH
            </h2>
            <p style={{ fontSize: '0.85rem', color: '#64748b' }}>
              Gera o Google Docs para conferência → ao clicar em <strong>Aprovar</strong>, exporta o PDF, solicita sua assinatura no Itapoá Sign e devolve assinado para a pasta do ano no Google Drive.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div
              style={{
                padding: '8px 14px',
                borderRadius: '12px',
                background: '#f8fafc',
                border: '1px solid #cbd5e1',
                fontSize: '0.83rem',
              }}
            >
              Próximo Nº:{' '}
              <strong className="mono" style={{ color: '#047857', fontSize: '0.96rem' }}>
                {numeroExibido}
              </strong>{' '}
              • <span>{dataExtenso}</span>
            </div>

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => abrirModalPastaAno(false)}
            >
              {pastaAnoAtual?.folderId
                ? `Pasta ${anoAtual}: Configurada`
                : `Configurar Pasta ${anoAtual}`}
            </button>
          </div>
        </div>

        <form
          onSubmit={handleSubmitForm}
          style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}
        >
          {/* Seleção Nomeação vs Exoneração */}
          <div className="field">
            <label>Tipo do Processo</label>
            <div className="choice-grid">
              <div
                onClick={() => setTipo('NOMEACAO')}
                className={`choice-card ${tipo === 'NOMEACAO' ? 'selected-nomeacao' : ''}`}
                role="radio"
                aria-checked={tipo === 'NOMEACAO'}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    setTipo('NOMEACAO');
                  }
                }}
              >
                <input
                  type="radio"
                  name="tipoParecer"
                  checked={tipo === 'NOMEACAO'}
                  onChange={() => setTipo('NOMEACAO')}
                  style={{ accentColor: '#059669', width: '18px', height: '18px' }}
                />
                <div>
                  <div style={{ fontWeight: 800, color: '#0f172a' }}>Nomeação</div>
                  <div style={{ fontSize: '0.79rem', color: '#64748b' }}>
                    Admissão / Nomeação em cargo público
                  </div>
                </div>
              </div>

              <div
                onClick={() => setTipo('EXONERACAO')}
                className={`choice-card ${tipo === 'EXONERACAO' ? 'selected-exoneracao' : ''}`}
                role="radio"
                aria-checked={tipo === 'EXONERACAO'}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    setTipo('EXONERACAO');
                  }
                }}
              >
                <input
                  type="radio"
                  name="tipoParecer"
                  checked={tipo === 'EXONERACAO'}
                  onChange={() => setTipo('EXONERACAO')}
                  style={{ accentColor: '#ea580c', width: '18px', height: '18px' }}
                />
                <div>
                  <div style={{ fontWeight: 800, color: '#0f172a' }}>Exoneração</div>
                  <div style={{ fontSize: '0.79rem', color: '#64748b' }}>
                    Desligamento / Exoneração do cargo
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Exoneração: escolher entre pessoas já nomeadas (preenche nome, CPF e cargo) */}
          {tipo === 'EXONERACAO' && pessoasNomeadas.length > 0 && (
            <div className="field">
              <label htmlFor="parecer-pessoa-nomeada">
                Escolher pessoa já nomeada (opcional)
              </label>
              <span className="hint">
                Preenche nome, CPF e cargo automaticamente. Você também pode digitar os dados abaixo.
              </span>
              <select
                id="parecer-pessoa-nomeada"
                className="select"
                value={pessoaNomeadaSel}
                onChange={(e) => escolherPessoaNomeada(e.target.value)}
              >
                <option value="">— Selecionar pessoa nomeada —</option>
                {pessoasNomeadas.map((p) => (
                  <option key={p.cpf || p.nome} value={p.cpf}>
                    {p.nome} • {p.cargo || 'sem cargo'} • Parecer {p.numeroParecerNomeacao}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Nome e CPF */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: '16px',
            }}
          >
            <div className="field">
              <label htmlFor="parecer-nome">Nome Completo *</label>
              <span className="hint">Exatamente como sairá no parecer oficial</span>
              <input
                id="parecer-nome"
                type="text"
                className="input"
                placeholder="Ex: João Marcos Ferreira dos Santos"
                autoComplete="off"
                required
                minLength={3}
                value={nome}
                onChange={(e) => setNome(e.target.value)}
              />
              <div className="field-error">Digite o nome completo (mínimo 3 caracteres).</div>
            </div>

            <div className="field">
              <label htmlFor="parecer-cpf">CPF *</label>
              <span className="hint">Formato: 000.000.000-00 (formatação automática)</span>
              <input
                id="parecer-cpf"
                type="text"
                inputMode="numeric"
                className="input mono"
                placeholder="000.000.000-00"
                required
                pattern="\d{3}\.\d{3}\.\d{3}-\d{2}"
                value={cpf}
                onChange={(e) => setCpf(formatarCPF(e.target.value))}
              />
              <div className="field-error">Digite um CPF completo no formato 000.000.000-00.</div>
            </div>
          </div>

          {/* Cargo obrigatório + Ajuste opcional de número */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: '16px',
              alignItems: 'end',
            }}
          >
            <div className="field">
              <label htmlFor="parecer-cargo">Cargo *</label>
              <span className="hint">
                Selecione na lista (masculino ou feminino) ou escolha "Outro cargo" para digitar.
              </span>
              <select
                id="parecer-cargo"
                className="select"
                required
                value={cargoModoOutro ? CARGO_OUTRO : cargo}
                onChange={(e) => definirCargoDaLista(e.target.value)}
              >
                <option value="" disabled>
                  — Selecione o cargo —
                </option>
                <optgroup label="Masculino">
                  {CARGOS_MASCULINOS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Feminino">
                  {CARGOS_FEMININOS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Neutro">
                  {CARGOS_NEUTROS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </optgroup>
                {cargosJaUsadosExtras.length > 0 && (
                  <optgroup label="Já usados em pareceres anteriores">
                    {cargosJaUsadosExtras.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </optgroup>
                )}
                <option value={CARGO_OUTRO}>Outro cargo (digitar)…</option>
              </select>
              {cargoModoOutro && (
                <input
                  type="text"
                  className="input"
                  placeholder="Digite o cargo. Ex: Assessora de Imprensa"
                  aria-label="Digite o cargo"
                  autoFocus
                  required
                  minLength={3}
                  value={cargo}
                  onChange={(e) => setCargo(e.target.value)}
                />
              )}
            </div>

            <div className="field">
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={usarSeqManual}
                  onChange={(e) => {
                    setUsarSeqManual(e.target.checked);
                    if (!e.target.checked) setSeqManual(String(proximoSeq));
                  }}
                />
                <span>Definir número sequencial manualmente</span>
              </label>
              {usarSeqManual && (
                <input
                  type="number"
                  min={1}
                  className="input mono"
                  value={seqManual}
                  onChange={(e) => setSeqManual(e.target.value)}
                  aria-label="Número sequencial manual"
                />
              )}
            </div>
          </div>

          {erro && (
            <div
              role="alert"
              style={{
                padding: '12px 14px',
                borderRadius: '10px',
                background: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#b91c1c',
                fontWeight: 600,
                fontSize: '0.86rem',
              }}
            >
              Erro: {erro}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
            <button type="submit" className="btn btn-primary" disabled={enviando}>
              {enviando
                ? 'Gerando Google Docs para Conferência...'
                : `Emitir Parecer Nº ${numeroExibido} (Gerar Docs)`}
            </button>
          </div>
        </form>
      </div>

      {/* Histórico e Acompanhamento de Pareceres */}
      <div className="surface-card">
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            marginBottom: '14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <h2 style={{ fontSize: '1.02rem', fontWeight: 700 }}>
              Histórico e Assinaturas de Pareceres
            </h2>
            {possuiAguardandoAssinatura && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={verificandoAssinatura}
                onClick={handleSincronizarManual}
              >
                {verificandoAssinatura ? 'Sincronizando...' : '↻ Atualizar Assinaturas'}
              </button>
            )}
          </div>

          <input
            type="search"
            className="input"
            style={{ maxWidth: '280px', padding: '8px 12px', fontSize: '0.85rem' }}
            placeholder="Filtrar por nome, CPF ou número..."
            aria-label="Filtrar histórico de pareceres"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>

        {historicoFiltrado.length > 0 ? (
          <div className="table-region" tabIndex={0} role="region" aria-label="Histórico de pareceres RH">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Número</th>
                  <th>Tipo</th>
                  <th>Nome / CPF</th>
                  <th>Situação</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {historicoFiltrado.map((item) => (
                  <tr
                    key={item.id}
                    onClick={() => setParecerEmDestaqueId(item.id)}
                    style={{ cursor: 'pointer' }}
                  >
                    <td data-label="Número" className="mono" style={{ fontWeight: 700 }}>
                      {item.numero}
                    </td>
                    <td data-label="Tipo">
                      <span
                        className={`badge ${item.tipo === 'NOMEACAO' ? 'badge-ok' : 'badge-warn'}`}
                      >
                        {item.tipo === 'NOMEACAO' ? 'Nomeação' : 'Exoneração'}
                      </span>
                    </td>
                    <td data-label="Servidor">
                      <div style={{ fontWeight: 600 }}>{item.nomeServidor}</div>
                      <div className="mono" style={{ fontSize: '0.76rem', color: '#64748b' }}>
                        {item.cpf} • {item.dataExtenso}
                      </div>
                    </td>
                    <td data-label="Situação">{renderBadgeStatus(item)}</td>
                    <td
                      data-label="Ações"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        <a
                          href={item.docUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-secondary btn-sm"
                        >
                          Docs ↗
                        </a>

                        {(item.statusFluxo === 'EM_CONFERENCIA' ||
                          item.statusFluxo === 'RECUSADO') && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={aprovandoId === item.id}
                            onClick={() => handleAprovarParecer(item.id)}
                          >
                            {aprovandoId === item.id ? 'Enviando...' : '✓ Aprovar'}
                          </button>
                        )}

                        {item.statusFluxo === 'AGUARDANDO_ASSINATURA' && item.sgadDocId && (
                          <a
                            href={`${itapoaSignBaseUrl}/documentos/${item.sgadDocId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-cyan btn-sm"
                          >
                            Itapoá Sign ↗
                          </a>
                        )}

                        {item.statusFluxo === 'ASSINADO' && (
                          <a
                            href={`/api/rh/pareceres/download?id=${item.id}`}
                            className="btn btn-primary btn-sm"
                          >
                            ⬇ Baixar PDF Assinado
                          </a>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p style={{ fontSize: '0.86rem', color: '#64748b' }}>
            Nenhum parecer registrado neste filtro ainda.
          </p>
        )}
      </div>

      {/* Modal Nativo <dialog> para Pasta do Ano */}
      <dialog ref={dialogPastaRef} aria-labelledby="titulo-modal-pasta-ano">
        <div className="dialog-body">
          <div className="dialog-header">
            <div>
              <h1 id="titulo-modal-pasta-ano" className="dialog-title">
                Pasta do Google Drive — Ano {anoAtual}
              </h1>
              <p style={{ fontSize: '0.84rem', color: '#64748b', marginTop: '4px' }}>
                Cole abaixo o link ou o ID da pasta do Google Drive onde os pareceres e PDFs assinados de {anoAtual} devem ser salvos.
              </p>
            </div>
          </div>

          <form
            onSubmit={handleConfirmarPastaModal}
            style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
          >
            <div className="field">
              <label htmlFor="input-pasta-ano">Link ou ID da Pasta no Google Drive</label>
              <input
                id="input-pasta-ano"
                type="text"
                className="input mono"
                placeholder="https://drive.google.com/drive/folders/18svWrN8..."
                required
                autoFocus
                value={linkPastaAno}
                onChange={(e) => setLinkPastaAno(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => dialogPastaRef.current?.close()}
              >
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary" disabled={enviando}>
                {reenviarAposPasta ? 'Salvar Pasta e Emitir Parecer' : 'Salvar Pasta do Ano'}
              </button>
            </div>
          </form>
        </div>
      </dialog>

      {/* Modal Nativo <dialog> de Contingência da Senha do Itapoá Sign */}
      <dialog ref={dialogSgadSenhaRef} aria-labelledby="titulo-modal-sgad-senha">
        <div className="dialog-body">
          <div className="dialog-header">
            <div>
              <h1 id="titulo-modal-sgad-senha" className="dialog-title">
                Senha do Itapoá Sign Atualizada
              </h1>
              <p style={{ fontSize: '0.84rem', color: '#64748b', marginTop: '4px' }}>
                Digite sua nova senha do <strong>Itapoá Sign</strong> (flavio@camaraitapoa.sc.gov.br). Ela será validada e salva com segurança para os próximos envios.
              </p>
            </div>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!parecerPendenteSgadId || !novaSenhaSgad.trim()) return;
              await handleAprovarParecer(parecerPendenteSgadId, novaSenhaSgad);
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
          >
            <div className="field">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label htmlFor="input-senha-sgad">Nova Senha no Itapoá Sign</label>
                <button
                  type="button"
                  onClick={() => setMostrarSenhaSgad((v) => !v)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#0284c7',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {mostrarSenhaSgad ? 'Ocultar' : 'Mostrar'}
                </button>
              </div>
              <input
                id="input-senha-sgad"
                type={mostrarSenhaSgad ? 'text' : 'password'}
                className="input"
                placeholder="Digite sua senha atual do Itapoá Sign"
                autoComplete="current-password"
                required
                autoFocus
                value={novaSenhaSgad}
                onChange={(e) => setNovaSenhaSgad(e.target.value)}
              />
            </div>

            {erroModalSgad && (
              <div
                role="alert"
                style={{
                  padding: '10px 12px',
                  borderRadius: '10px',
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  color: '#b91c1c',
                  fontSize: '0.83rem',
                  fontWeight: 600,
                }}
              >
                Erro: {erroModalSgad}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => dialogSgadSenhaRef.current?.close()}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={aprovandoId !== null}
              >
                {aprovandoId !== null ? 'Validando e Aprovando...' : 'Salvar Senha e Aprovar'}
              </button>
            </div>
          </form>
        </div>
      </dialog>
    </div>
  );
}
