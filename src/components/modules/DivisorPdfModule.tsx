'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CompetenciaEnvioStatus,
  ItemDivisaoPDF,
  LoteDivisaoPDF,
  ResultadoArquivamentoItem,
  TipoDocumentoPDF,
} from '@/core/types';

interface Props {
  tipo: TipoDocumentoPDF;
  competenciaInicial?: string;
}

export default function DivisorPdfModule({ tipo, competenciaInicial }: Props) {
  const isHolerite = tipo === 'HOLERITE';
  const tituloDoc = isHolerite ? 'Holerites (Folha de Pagamento)' : 'Espelho Ponto';

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [competenciaManual, setCompetenciaManual] = useState(competenciaInicial || '');
  const [competenciasMeses, setCompetenciasMeses] = useState<CompetenciaEnvioStatus[]>([]);
  const [atualizandoMeses, setAtualizandoMeses] = useState(false);
  const [processandoDivisao, setProcessandoDivisao] = useState(false);
  const [arquivando, setArquivando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const [lote, setLote] = useState<LoteDivisaoPDF | null>(null);
  const [competenciaLote, setCompetenciaLote] = useState('');
  const [filtroStatus, setFiltroStatus] = useState<'TODOS' | 'SEM_PASTA' | 'PRONTOS'>('TODOS');
  const [resultados, setResultados] = useState<ResultadoArquivamentoItem[] | null>(null);

  // Modal <dialog> para Criar ou Vincular pasta de funcionário ausente
  const dialogPastaRef = useRef<HTMLDialogElement | null>(null);
  const [itemEmConfiguracao, setItemEmConfiguracao] = useState<ItemDivisaoPDF | null>(null);
  const [modoPasta, setModoPasta] = useState<'CRIAR' | 'VINCULAR'>('CRIAR');
  const [destinoCriacao, setDestinoCriacao] = useState<'SERVIDORES' | 'VEREADORES' | 'CUSTOM'>(
    'SERVIDORES'
  );
  const [linkPastaFuncionario, setLinkPastaFuncionario] = useState('');
  const [nomeEditavel, setNomeEditavel] = useState('');
  const [salvandoPasta, setSalvandoPasta] = useState(false);

  // Modal <dialog> de alerta caso clique em Arquivar ainda tendo pastas faltando
  const dialogPendentesRef = useRef<HTMLDialogElement | null>(null);

  const carregarStatusMeses = useCallback(async (forcar = false) => {
    if (forcar) setAtualizandoMeses(true);
    try {
      const res = await fetch('/api/arquivo/competencias', {
        method: forcar ? 'POST' : 'GET',
        headers: forcar ? { 'Content-Type': 'application/json' } : undefined,
        body: forcar ? JSON.stringify({ forcarRefresh: true }) : undefined,
      });
      const d = await res.json();
      if (d.ok && Array.isArray(d.competencias)) {
        setCompetenciasMeses(d.competencias);
      }
    } catch {
      // silencioso
    } finally {
      if (forcar) setAtualizandoMeses(false);
    }
  }, []);

  useEffect(() => {
    carregarStatusMeses(false);
  }, [carregarStatusMeses]);

  async function enviarPdfParaDivisao(file: File) {
    setErro(null);
    setResultados(null);
    setProcessandoDivisao(true);

    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('tipo', tipo);
      if (competenciaManual.trim()) {
        fd.append('competencia', competenciaManual.trim());
      }

      const res = await fetch('/api/arquivo/pdf/dividir', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErro(data.error || 'Falha ao dividir o arquivo PDF.');
        return;
      }

      setLote(data.lote);
      setCompetenciaLote(data.lote.competencia);
    } catch {
      setErro('Erro de conexão ao processar o PDF.');
    } finally {
      setProcessandoDivisao(false);
    }
  }

  function abrirModalResolverPasta(item: ItemDivisaoPDF) {
    setItemEmConfiguracao(item);
    setNomeEditavel(item.nomeSemAcento);
    setModoPasta('CRIAR');
    setDestinoCriacao('SERVIDORES');
    setLinkPastaFuncionario('');
    dialogPastaRef.current?.showModal();
  }

  async function salvarResolucaoPasta(e: React.FormEvent) {
    e.preventDefault();
    if (!lote || !itemEmConfiguracao) return;

    setSalvandoPasta(true);
    setErro(null);
    try {
      const res = await fetch('/api/arquivo/pdf/pasta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          batchId: lote.batchId,
          itemId: itemEmConfiguracao.itemId,
          modo: modoPasta,
          destinoCriacao,
          pastaLinkOuId: linkPastaFuncionario.trim() || undefined,
          nomePersonalizado: nomeEditavel.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErro(data.error || 'Não foi possível configurar a pasta do funcionário.');
        return;
      }
      setLote(data.lote);
      dialogPastaRef.current?.close();
    } finally {
      setSalvandoPasta(false);
    }
  }

  async function executarArquivamentoNoDrive() {
    if (!lote) return;
    dialogPendentesRef.current?.close();
    setArquivando(true);
    setErro(null);

    try {
      const res = await fetch('/api/arquivo/pdf/arquivar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          batchId: lote.batchId,
          competencia: competenciaLote.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErro(data.error || 'Erro ao arquivar arquivos no Google Drive.');
        return;
      }
      setLote(data.lote);
      setResultados(data.resultados);
      carregarStatusMeses(false);
    } catch {
      setErro('Falha de rede durante o envio para o Google Drive.');
    } finally {
      setArquivando(false);
    }
  }

  function handleClickArquivar() {
    if (!lote) return;
    const pendentes = lote.itens.filter((i) => i.statusPasta === 'NAO_ENCONTRADA');
    if (pendentes.length > 0) {
      dialogPendentesRef.current?.showModal();
      return;
    }
    executarArquivamentoNoDrive();
  }

  const totalFuncionarios = lote
    ? lote.itens.filter((i) => !i.isResumoGeral).length
    : 0;
  const totalProntos = lote
    ? lote.itens.filter((i) => i.statusPasta === 'ENCONTRADA').length
    : 0;
  const totalSemPasta = lote
    ? lote.itens.filter((i) => i.statusPasta === 'NAO_ENCONTRADA').length
    : 0;
  const totalMultiPagina = lote
    ? lote.itens.filter((i) => !i.isResumoGeral && i.totalPaginas > 1).length
    : 0;

  const itensExibidos = lote
    ? lote.itens.filter((item) => {
        if (filtroStatus === 'SEM_PASTA') return item.statusPasta === 'NAO_ENCONTRADA';
        if (filtroStatus === 'PRONTOS') return item.statusPasta === 'ENCONTRADA';
        return true;
      })
    : [];

  const mapaResultados = new Map<string, ResultadoArquivamentoItem>();
  for (const r of resultados || []) {
    mapaResultados.set(r.itemId, r);
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
      {/* Barra de Controle Mensal (Já Enviados vs Falta Enviar) */}
      <div className="surface-card" style={{ padding: '18px 22px' }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            marginBottom: '12px',
          }}
        >
          <div>
            <h2 style={{ fontSize: '0.98rem', fontWeight: 800 }}>
              Últimos Meses no Google Drive — {tituloDoc}
            </h2>
            <p style={{ fontSize: '0.8rem', color: '#64748b' }}>
              Clique em um mês pendente caso queira preencher a competência automaticamente.
            </p>
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={atualizandoMeses}
            onClick={() => carregarStatusMeses(true)}
          >
            {atualizandoMeses ? 'Conferindo...' : '↻ Conferir no Drive'}
          </button>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(142px, 1fr))',
            gap: '10px',
          }}
        >
          {competenciasMeses.map((c) => {
            const enviado = isHolerite ? c.holeritesEnviados : c.espelhosEnviados;
            const qtd = isHolerite ? c.qtdHolerites : c.qtdEspelhos;
            const selecionado = competenciaManual === c.competencia;

            return (
              <button
                key={c.competencia}
                type="button"
                onClick={() => setCompetenciaManual(c.competencia)}
                style={{
                  textAlign: 'left',
                  padding: '10px 12px',
                  borderRadius: '12px',
                  cursor: 'pointer',
                  border: selecionado
                    ? '2px solid #0284c7'
                    : enviado
                      ? '1px solid #a7f3d0'
                      : c.isMesAtual
                        ? '1px solid #cbd5e1'
                        : '1px solid #fcd34d',
                  background: enviado
                    ? '#ecfdf5'
                    : c.isMesAtual
                      ? '#f8fafc'
                      : '#fffbeb',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '4px',
                  }}
                >
                  <strong style={{ fontSize: '0.88rem', color: '#0f172a' }}>
                    {c.mesAnoExibicao}
                  </strong>
                  <span className="mono" style={{ fontSize: '0.7rem', color: '#64748b' }}>
                    {c.competencia}
                  </span>
                </div>
                <div
                  style={{
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    color: enviado ? '#047857' : c.isMesAtual ? '#64748b' : '#b45309',
                  }}
                >
                  {enviado
                    ? `✓ Enviado (${qtd} arq.)`
                    : c.isMesAtual
                      ? 'Mês atual (pendente)'
                      : '⚠ Falta enviar'}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Área de Upload */}
      <div className="surface-card">
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '14px',
            marginBottom: '18px',
          }}
        >
          <div>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 800 }}>
              1. Selecionar PDF Único de {tituloDoc}
            </h2>
            <p style={{ fontSize: '0.84rem', color: '#64748b' }}>
              O sistema extrai nomes com acento sem cortes, une múltiplas folhas do mesmo servidor e confere as pastas no Google Drive antes de salvar.
            </p>
          </div>

          <div className="field" style={{ minWidth: '180px' }}>
            <label htmlFor="comp-opcional" style={{ fontSize: '0.78rem' }}>
              Competência (auto ou MM-AAAA)
            </label>
            <input
              id="comp-opcional"
              type="text"
              className="input mono"
              style={{ padding: '8px 12px', fontSize: '0.86rem' }}
              placeholder="Automático do PDF"
              value={competenciaManual}
              onChange={(e) => setCompetenciaManual(e.target.value)}
            />
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,.pdf"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) enviarPdfParaDivisao(f);
            e.target.value = '';
          }}
        />

        <div
          className={`dropzone ${dragging ? 'dragging' : ''}`}
          onClick={() => !processandoDivisao && fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const f = e.dataTransfer.files?.[0];
            if (f) enviarPdfParaDivisao(f);
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
        >
          <div style={{ fontSize: '2rem', marginBottom: '8px' }} aria-hidden="true">
            📄
          </div>
          <div style={{ fontSize: '1.02rem', fontWeight: 700, color: '#0f172a' }}>
            {processandoDivisao
              ? 'Lendo páginas, agrupando por servidor e consultando pastas no Google Drive...'
              : `Clique aqui ou arraste o PDF de ${tituloDoc}`}
          </div>
          <div style={{ fontSize: '0.82rem', color: '#64748b', marginTop: '4px' }}>
            Detecta automaticamente o mês/ano pelo conteúdo do PDF ou pelo nome do arquivo
          </div>
        </div>

        {erro && (
          <div
            role="alert"
            style={{
              marginTop: '14px',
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
      </div>

      {/* Resultado da Divisão & Revisão antes de Salvar no Drive */}
      {lote && (
        <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '14px',
              paddingBottom: '16px',
              borderBottom: '1px solid #e2e8f0',
            }}
          >
            <div>
              <h2 style={{ fontSize: '1.08rem', fontWeight: 800 }}>
                2. Conferência da Divisão — {lote.nomeArquivoOriginal}
              </h2>
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '8px',
                  marginTop: '8px',
                }}
              >
                <span className="badge badge-neutral">
                  {lote.totalPaginasOriginais} págs originais → {totalFuncionarios} funcionários
                </span>
                {totalMultiPagina > 0 && (
                  <span className="badge badge-neutral">
                    {totalMultiPagina} com 2+ páginas unificadas
                  </span>
                )}
                <span className="badge badge-ok">{totalProntos} pastas encontradas</span>
                {totalSemPasta > 0 && (
                  <span className="badge badge-warn">
                    {totalSemPasta} sem pasta no Drive (clique em Criar/Vincular)
                  </span>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <label
                  htmlFor="comp-lote"
                  style={{ fontSize: '0.8rem', fontWeight: 700, color: '#475569' }}
                >
                  Mês/Ano:
                </label>
                <input
                  id="comp-lote"
                  type="text"
                  className="input mono"
                  style={{ width: '112px', padding: '8px 10px', fontSize: '0.86rem' }}
                  value={competenciaLote}
                  onChange={(e) => setCompetenciaLote(e.target.value)}
                />
              </div>

              <a
                href={`/api/arquivo/pdf/download?batchId=${encodeURIComponent(lote.batchId)}&zip=1`}
                className="btn btn-secondary"
              >
                Baixar .ZIP ({totalFuncionarios})
              </a>

              <button
                type="button"
                className="btn btn-primary"
                disabled={arquivando || totalFuncionarios === 0}
                onClick={handleClickArquivar}
              >
                {arquivando
                  ? 'Salvando nas Pastas do Google Drive...'
                  : 'Arquivar Todos no Google Drive'}
              </button>
            </div>
          </div>

          {/* Resumo pós-arquivamento */}
          {resultados && (
            <div
              style={{
                padding: '14px 18px',
                borderRadius: '12px',
                background: resultados.every((r) => r.status === 'ARQUIVADO')
                  ? '#ecfdf5'
                  : '#fffbeb',
                border: `1px solid ${
                  resultados.every((r) => r.status === 'ARQUIVADO') ? '#6ee7b7' : '#fde68a'
                }`,
                fontSize: '0.88rem',
                fontWeight: 600,
              }}
            >
              Arquivamento concluído:{' '}
              <strong>
                {resultados.filter((r) => r.status === 'ARQUIVADO').length} de {resultados.length}
              </strong>{' '}
              arquivos enviados para <code>Holerites e Espelhos Ponto / {competenciaLote.split('-')[1]} / {competenciaLote}</code>!
            </div>
          )}

          {/* Filtros rápidos */}
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${filtroStatus === 'TODOS' ? 'btn-cyan' : 'btn-secondary'}`}
              onClick={() => setFiltroStatus('TODOS')}
            >
              Todos ({lote.itens.length})
            </button>
            {totalSemPasta > 0 && (
              <button
                type="button"
                className={`btn btn-sm ${filtroStatus === 'SEM_PASTA' ? 'btn-cyan' : 'btn-secondary'}`}
                onClick={() => setFiltroStatus('SEM_PASTA')}
              >
                Sem Pasta ({totalSemPasta})
              </button>
            )}
            <button
              type="button"
              className={`btn btn-sm ${filtroStatus === 'PRONTOS' ? 'btn-cyan' : 'btn-secondary'}`}
              onClick={() => setFiltroStatus('PRONTOS')}
            >
              Pasta Encontrada ({totalProntos})
            </button>
          </div>

          {/* Tabela de Itens Divididos */}
          <div className="table-region" tabIndex={0} role="region" aria-label="Arquivos divididos por funcionário">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Funcionário Extraído</th>
                  <th>Matrícula</th>
                  <th>Páginas</th>
                  <th>Pasta no Google Drive</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {itensExibidos.map((item) => {
                  const resArq = mapaResultados.get(item.itemId);
                  return (
                    <tr key={item.itemId}>
                      <td data-label="Funcionário">
                        <div style={{ fontWeight: 700, color: '#0f172a' }}>
                          {item.nomeOriginal}
                        </div>
                        <div className="mono" style={{ fontSize: '0.75rem', color: '#64748b' }}>
                          {item.nomeArquivoSugerido}
                        </div>
                      </td>

                      <td data-label="Matrícula" className="mono">
                        {item.matricula || '—'}
                      </td>

                      <td data-label="Páginas">
                        <span
                          className={`badge ${
                            item.totalPaginas > 1 ? 'badge-ok' : 'badge-neutral'
                          }`}
                        >
                          {item.totalPaginas} {item.totalPaginas === 1 ? 'pág' : 'págs'} (p.{' '}
                          {item.paginas.join(', ')})
                        </span>
                      </td>

                      <td data-label="Pasta no Drive">
                        {resArq?.status === 'ARQUIVADO' ? (
                          <div>
                            <span className="badge badge-ok">Arquivado no Drive ✓</span>
                            <div style={{ marginTop: '4px', fontSize: '0.76rem' }}>
                              <a
                                href={resArq.fileUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{ color: '#0284c7', fontWeight: 600 }}
                              >
                                Abrir PDF no Drive ↗
                              </a>
                            </div>
                          </div>
                        ) : item.statusPasta === 'ENCONTRADA' ? (
                          <div>
                            <span className="badge badge-ok">
                              {item.origemPasta || 'Encontrada'}
                            </span>
                            {item.folderIdEncontrado && (
                              <div style={{ marginTop: '3px', fontSize: '0.75rem' }}>
                                <a
                                  href={`https://drive.google.com/drive/folders/${item.folderIdEncontrado}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  style={{ color: '#0284c7' }}
                                >
                                  {item.folderNomeEncontrado} ↗
                                </a>
                              </div>
                            )}
                          </div>
                        ) : item.statusPasta === 'IGNORADO' ? (
                          <span className="badge badge-neutral">Resumo ignorado</span>
                        ) : (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <span className="badge badge-warn">Pasta não existe</span>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => abrirModalResolverPasta(item)}
                            >
                              Criar ou Indicar Link
                            </button>
                          </div>
                        )}
                      </td>

                      <td data-label="Ações">
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          <a
                            href={`/api/arquivo/pdf/download?batchId=${encodeURIComponent(lote.batchId)}&itemId=${encodeURIComponent(item.itemId)}&inline=1`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-secondary btn-sm"
                          >
                            Ver PDF
                          </a>
                          {!item.isResumoGeral && item.statusPasta === 'ENCONTRADA' && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => abrirModalResolverPasta(item)}
                              title="Alterar pasta vinculada"
                            >
                              Pasta
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal <dialog> Criar ou Indicar Link da Pasta do Funcionário */}
      <dialog ref={dialogPastaRef} aria-labelledby="modal-pasta-func-title">
        <div className="dialog-body">
          <div className="dialog-header">
            <div>
              <h1 id="modal-pasta-func-title" className="dialog-title">
                Configurar Pasta no Google Drive
              </h1>
              <p style={{ fontSize: '0.84rem', color: '#64748b', marginTop: '4px' }}>
                A pasta de <strong>{itemEmConfiguracao?.nomeOriginal}</strong> pode ser criada agora automaticamente ou vinculada por link/ID.
              </p>
            </div>
          </div>

          <form
            onSubmit={salvarResolucaoPasta}
            style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}
          >
            <div className="choice-grid">
              <div
                className={`choice-card ${modoPasta === 'CRIAR' ? 'selected-nomeacao' : ''}`}
                onClick={() => setModoPasta('CRIAR')}
              >
                <input
                  type="radio"
                  checked={modoPasta === 'CRIAR'}
                  onChange={() => setModoPasta('CRIAR')}
                />
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>Criar Nova Pasta</div>
                  <div style={{ fontSize: '0.76rem', color: '#64748b' }}>
                    Cria automaticamente no Drive
                  </div>
                </div>
              </div>

              <div
                className={`choice-card ${modoPasta === 'VINCULAR' ? 'selected-nomeacao' : ''}`}
                onClick={() => setModoPasta('VINCULAR')}
              >
                <input
                  type="radio"
                  checked={modoPasta === 'VINCULAR'}
                  onChange={() => setModoPasta('VINCULAR')}
                />
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>Indicar Link / ID</div>
                  <div style={{ fontSize: '0.76rem', color: '#64748b' }}>
                    Usar pasta que já existe
                  </div>
                </div>
              </div>
            </div>

            <div className="field">
              <label htmlFor="nome-func-pasta">Nome Padronizado do Funcionário</label>
              <input
                id="nome-func-pasta"
                type="text"
                className="input"
                required
                value={nomeEditavel}
                onChange={(e) => setNomeEditavel(e.target.value)}
              />
            </div>

            {modoPasta === 'CRIAR' ? (
              <>
                <div className="field">
                  <label htmlFor="select-destino-base">Onde criar a pasta do funcionário?</label>
                  <select
                    id="select-destino-base"
                    className="select"
                    value={destinoCriacao}
                    onChange={(e) =>
                      setDestinoCriacao(
                        e.target.value as 'SERVIDORES' | 'VEREADORES' | 'CUSTOM'
                      )
                    }
                  >
                    <option value="SERVIDORES">Pasta Oficial — Servidores</option>
                    <option value="VEREADORES">Pasta Oficial — Vereadores</option>
                    <option value="CUSTOM">Outra pasta-pai (colar link/ID abaixo)</option>
                  </select>
                </div>

                {destinoCriacao === 'CUSTOM' && (
                  <div className="field">
                    <label htmlFor="link-parent-custom">Link ou ID da Pasta-Pai no Drive</label>
                    <input
                      id="link-parent-custom"
                      type="text"
                      className="input mono"
                      placeholder="https://drive.google.com/drive/folders/..."
                      required
                      value={linkPastaFuncionario}
                      onChange={(e) => setLinkPastaFuncionario(e.target.value)}
                    />
                  </div>
                )}
              </>
            ) : (
              <div className="field">
                <label htmlFor="link-pasta-existente">
                  Cole o Link ou ID da Pasta do Funcionário no Google Drive
                </label>
                <input
                  id="link-pasta-existente"
                  type="text"
                  className="input mono"
                  placeholder="https://drive.google.com/drive/folders/..."
                  required
                  autoFocus
                  value={linkPastaFuncionario}
                  onChange={(e) => setLinkPastaFuncionario(e.target.value)}
                />
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '4px' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => dialogPastaRef.current?.close()}
              >
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary" disabled={salvandoPasta}>
                {salvandoPasta
                  ? 'Salvando no Drive...'
                  : modoPasta === 'CRIAR'
                    ? 'Criar Pasta e Vincular'
                    : 'Vincular Pasta'}
              </button>
            </div>
          </form>
        </div>
      </dialog>

      {/* Modal <dialog> de Alerta de Pastas Pendentes */}
      <dialog ref={dialogPendentesRef} aria-labelledby="modal-pendentes-title">
        <div className="dialog-body">
          <h1 id="modal-pendentes-title" className="dialog-title">
            Existem {totalSemPasta} funcionário(s) sem pasta no Drive
          </h1>
          <p style={{ fontSize: '0.88rem', color: '#475569', marginTop: '8px', marginBottom: '18px' }}>
            Deseja voltar para criar ou indicar o link das pastas faltantes antes de arquivar, ou arquivar agora os <strong>{totalProntos}</strong> que já possuem pasta?
          </p>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setFiltroStatus('SEM_PASTA');
                dialogPendentesRef.current?.close();
              }}
            >
              Resolver Pastas Faltantes Primeiro
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={executarArquivamentoNoDrive}
            >
              Arquivar os {totalProntos} Prontos Agora
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
