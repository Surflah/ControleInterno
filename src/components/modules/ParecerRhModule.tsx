'use client';

import React, { useEffect, useRef, useState } from 'react';
import { formatarCPF, validarCPF } from '@/lib/text-utils';
import type { ParecerRHRegistro, PastaAnualParecer, TipoParecerRH } from '@/core/types';

const CARGOS_SUGERIDOS = [
  'Assessor Parlamentar',
  'Assessor da Mesa Diretora',
  'Assessora Jurídica',
  'Secretário Geral',
  'Diretor Legislativo',
  'Diretor Administrativo',
  'Agente Administrativo I',
  'Analista de Controle Interno',
  'Contador',
];

export default function ParecerRhModule() {
  const [anoAtual, setAnoAtual] = useState<number>(new Date().getFullYear());
  const [dataExtenso, setDataExtenso] = useState<string>('');
  const [proximoNumero, setProximoNumero] = useState<string>('...');
  const [proximoSeq, setProximoSeq] = useState<number>(1);
  const [pastaAnoAtual, setPastaAnoAtual] = useState<PastaAnualParecer | null>(null);
  const [historico, setHistorico] = useState<ParecerRHRegistro[]>([]);

  const [tipo, setTipo] = useState<TipoParecerRH>('NOMEACAO');
  const [nome, setNome] = useState('');
  const [cpf, setCpf] = useState('');
  const [cargo, setCargo] = useState('');
  const [usarSeqManual, setUsarSeqManual] = useState(false);
  const [seqManual, setSeqManual] = useState<string>('');

  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ultimoEmitido, setUltimoEmitido] = useState<ParecerRHRegistro | null>(null);
  const [busca, setBusca] = useState('');

  // Modal nativo <dialog> para configurar pasta do ano quando não existir (1º do ano) ou quando quiser trocar
  const dialogPastaRef = useRef<HTMLDialogElement | null>(null);
  const [linkPastaAno, setLinkPastaAno] = useState('');
  const [reenviarAposPasta, setReenviarAposPasta] = useState(false);

  async function carregarEstado() {
    const res = await fetch('/api/rh/pareceres');
    const data = await res.json();
    if (data.ok) {
      setAnoAtual(data.anoAtual);
      setDataExtenso(data.dataHojeExtenso);
      setProximoNumero(data.proximoNumero);
      setProximoSeq(data.proximoSequencial);
      setSeqManual(String(data.proximoSequencial));
      setPastaAnoAtual(data.pastaAnoAtual || null);
      setHistorico(data.historico || []);
    }
  }

  useEffect(() => {
    carregarEstado();
  }, []);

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
    if (!validarCPF(cpf)) {
      setErro('O CPF informado é inválido. Confira os 11 dígitos.');
      return;
    }

    // Se o ano ainda não tiver pasta configurada, pede primeiro o link/ID da pasta do ano!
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

      setUltimoEmitido(data.parecer);
      setAnoAtual(data.anoAtual);
      setDataExtenso(data.dataHojeExtenso);
      setProximoNumero(data.proximoNumero);
      setProximoSeq(data.proximoSequencial);
      setSeqManual(String(data.proximoSequencial));
      setPastaAnoAtual(data.pastaAnoAtual || null);
      setHistorico(data.historico || []);

      // Limpa campos para o próximo
      setNome('');
      setCpf('');
      setCargo('');
      setUsarSeqManual(false);
    } catch {
      setErro('Erro de comunicação com o servidor ao gerar o parecer.');
    } finally {
      setEnviando(false);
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
          setPastaAnoAtual(data.pastaAnoAtual);
          setProximoNumero(data.proximoNumero);
          setProximoSeq(data.proximoSequencial);
          dialogPastaRef.current?.close();
        }
      } finally {
        setEnviando(false);
      }
    }
  }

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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
      {/* Banner de Sucesso do Parecer Recém-Gerado */}
      {ultimoEmitido && (
        <div
          style={{
            padding: '20px 22px',
            borderRadius: '16px',
            background: '#ecfdf5',
            border: '1px solid #6ee7b7',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '16px',
          }}
        >
          <div>
            <span className="badge badge-ok" style={{ marginBottom: '6px' }}>
              Parecer Gerado com Sucesso no Google Drive
            </span>
            <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#064e3b' }}>
              {ultimoEmitido.docTitle}
            </h3>
            <p style={{ fontSize: '0.84rem', color: '#047857' }}>
              CPF: <span className="mono">{ultimoEmitido.cpf}</span> • Data:{' '}
              {ultimoEmitido.dataExtenso}
            </p>
          </div>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <a
              href={ultimoEmitido.docUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary"
            >
              Abrir Google Doc para Assinar ↗
            </a>
            <a
              href={`https://drive.google.com/drive/folders/${ultimoEmitido.folderId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary"
            >
              Abrir Pasta {ultimoEmitido.ano} ↗
            </a>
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
              Preencha apenas Nome, CPF e selecione Nomeação ou Exoneração. Numeração e data são geradas automaticamente.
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

          {/* Cargo opcional + Ajuste opcional de número */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: '16px',
              alignItems: 'end',
            }}
          >
            <div className="field">
              <label htmlFor="parecer-cargo">Cargo (Opcional)</label>
              <span className="hint">
                Se deixar em branco, o texto do parecer é adaptado automaticamente sem lacunas.
              </span>
              <input
                id="parecer-cargo"
                type="text"
                list="lista-cargos-camara"
                className="input"
                placeholder="Opcional — Ex: Assessor Parlamentar"
                value={cargo}
                onChange={(e) => setCargo(e.target.value)}
              />
              <datalist id="lista-cargos-camara">
                {CARGOS_SUGERIDOS.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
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
                ? 'Gerando Parecer no Google Docs...'
                : `Emitir Parecer Nº ${numeroExibido}`}
            </button>
          </div>
        </form>
      </div>

      {/* Histórico de Pareceres */}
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
          <h2 style={{ fontSize: '1.02rem', fontWeight: 700 }}>
            Histórico de Pareceres Emitidos
          </h2>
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
                  <th>Nome</th>
                  <th>CPF</th>
                  <th>Data no Parecer</th>
                  <th>Ação</th>
                </tr>
              </thead>
              <tbody>
                {historicoFiltrado.map((item) => (
                  <tr key={item.id}>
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
                    <td data-label="Nome" style={{ fontWeight: 600 }}>
                      {item.nomeServidor}
                    </td>
                    <td data-label="CPF" className="mono">
                      {item.cpf}
                    </td>
                    <td data-label="Data">{item.dataExtenso}</td>
                    <td data-label="Ação">
                      <a
                        href={item.docUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-secondary btn-sm"
                      >
                        Abrir Google Doc ↗
                      </a>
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
                Cole abaixo o link ou o ID da pasta do Google Drive onde os pareceres de {anoAtual} devem ser salvos. Esta configuração só é pedida uma vez por ano.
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
    </div>
  );
}
