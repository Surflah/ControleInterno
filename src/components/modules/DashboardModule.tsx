'use client';

import React, { useEffect, useState } from 'react';
import type {
  AuditLogEntry,
  CompetenciaEnvioStatus,
  ParecerRHRegistro,
} from '@/core/types';

interface DashboardData {
  anoAtual: number;
  hoje: { extenso: string };
  ultimoSequencialParecer: number;
  proximoNumeroParecer: string;
  pastaAnoConfigurada: boolean;
  pastaAno: { folderId: string; folderName: string | null } | null;
  googleStatus: { conectado: boolean; email?: string; nome?: string; erro?: string };
  competenciasEnvio: CompetenciaEnvioStatus[];
  pareceresRecentes: ParecerRHRegistro[];
  auditoriaRecente: AuditLogEntry[];
}

export default function DashboardModule({
  onSelectModule,
}: {
  onSelectModule: (id: string, competenciaSugerida?: string) => void;
}) {
  const [dados, setDados] = useState<DashboardData | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [sincronizandoDrive, setSincronizandoDrive] = useState(false);

  useEffect(() => {
    fetch('/api/dashboard')
      .then((r) => r.json())
      .then((d) => {
        if (d.ok) setDados(d);
      })
      .finally(() => setCarregando(false));
  }, []);

  async function atualizarCompetenciasNoDrive() {
    setSincronizandoDrive(true);
    try {
      const res = await fetch('/api/arquivo/competencias', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forcarRefresh: true }),
      });
      const d = await res.json();
      if (d.ok && Array.isArray(d.competencias)) {
        setDados((prev) =>
          prev ? { ...prev, competenciasEnvio: d.competencias } : prev
        );
      }
    } finally {
      setSincronizandoDrive(false);
    }
  }

  if (carregando) {
    return (
      <div className="surface-card" style={{ textAlign: 'center', padding: '44px' }}>
        Carregando indicadores do Controle Interno...
      </div>
    );
  }

  const comps = dados?.competenciasEnvio || [];
  const holeritesFaltandoFechados = comps.filter(
    (c) => !c.isMesAtual && !c.holeritesEnviados
  );
  const espelhosFaltandoFechados = comps.filter(
    (c) => !c.isMesAtual && !c.espelhosEnviados
  );
  const temPendenciaFechada =
    holeritesFaltandoFechados.length > 0 || espelhosFaltandoFechados.length > 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
      {/* KPIs */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">Próximo Parecer RH ({dados?.anoAtual})</span>
          <span className="kpi-value mono" style={{ color: '#047857' }}>
            Nº {dados?.proximoNumeroParecer || '—'}
          </span>
          <span style={{ fontSize: '0.8rem', color: '#64748b' }}>
            {dados?.ultimoSequencialParecer || 0} emitidos em {dados?.anoAtual}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Data Oficial de Emissão</span>
          <span className="kpi-value" style={{ fontSize: '1.22rem', marginTop: '4px' }}>
            {dados?.hoje?.extenso || '—'}
          </span>
          <span style={{ fontSize: '0.8rem', color: '#64748b' }}>
            Fuso horário oficial (Brasília)
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Pasta Pareceres {dados?.anoAtual}</span>
          <div>
            {dados?.pastaAnoConfigurada ? (
              <span className="badge badge-ok">Configurada no Drive</span>
            ) : (
              <span className="badge badge-warn">Solicitará no 1º envio</span>
            )}
          </div>
          {dados?.pastaAno?.folderId && (
            <a
              href={`https://drive.google.com/drive/folders/${dados.pastaAno.folderId}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{ fontSize: '0.8rem', color: '#0284c7', fontWeight: 600, marginTop: '4px' }}
            >
              Abrir pasta {dados.anoAtual} no Drive ↗
            </a>
          )}
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Integração Google Drive & Docs</span>
          <div>
            {dados?.googleStatus?.conectado ? (
              <span className="badge badge-ok">OAuth2 Ativo</span>
            ) : (
              <span className="badge badge-err">Verificar Credencial</span>
            )}
          </div>
          <span style={{ fontSize: '0.8rem', color: '#64748b' }}>
            {dados?.googleStatus?.email || dados?.googleStatus?.erro || '—'}
          </span>
        </div>
      </div>

      {/* Painel de Controle Mensal: Holerites & Espelho Ponto enviados vs faltando enviar */}
      <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div>
            <h2 style={{ fontSize: '1.06rem', fontWeight: 800 }}>
              Controle Mensal no Google Drive — Holerites e Espelho Ponto
            </h2>
            <p style={{ fontSize: '0.84rem', color: '#64748b' }}>
              Conferência automática nas pastas dos servidores e vereadores para saber na hora quais competências já foram enviadas e quais faltam enviar.
            </p>
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={sincronizandoDrive}
            onClick={atualizarCompetenciasNoDrive}
          >
            {sincronizandoDrive ? 'Conferindo no Drive...' : '↻ Conferir no Google Drive'}
          </button>
        </div>

        {/* Alerta Resumo de Pendências de Meses Fechados */}
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '12px',
            background: temPendenciaFechada ? '#fffbeb' : '#ecfdf5',
            border: `1px solid ${temPendenciaFechada ? '#fde68a' : '#a7f3d0'}`,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            fontSize: '0.87rem',
          }}
        >
          {temPendenciaFechada ? (
            <div style={{ color: '#92400e' }}>
              <strong>⚠ Atenção — Competências fechadas pendentes de envio: </strong>
              {holeritesFaltandoFechados.length > 0 && (
                <span style={{ marginRight: '12px' }}>
                  Holerites:{' '}
                  <strong>
                    {holeritesFaltandoFechados.map((c) => c.mesAnoExibicao).join(', ')}
                  </strong>
                </span>
              )}
              {espelhosFaltandoFechados.length > 0 && (
                <span>
                  Espelho Ponto:{' '}
                  <strong>
                    {espelhosFaltandoFechados.map((c) => c.mesAnoExibicao).join(', ')}
                  </strong>
                </span>
              )}
            </div>
          ) : (
            <div style={{ color: '#065f46', fontWeight: 600 }}>
              ✓ Todos os meses fechados recentes já foram enviados para o Google Drive!
            </div>
          )}
        </div>

        {/* Grade dos Últimos Meses */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(168px, 1fr))',
            gap: '12px',
          }}
        >
          {comps.map((c) => {
            const faltaAlgoFechado =
              !c.isMesAtual && (!c.holeritesEnviados || !c.espelhosEnviados);
            return (
              <div
                key={c.competencia}
                style={{
                  padding: '14px',
                  borderRadius: '14px',
                  border: `1px solid ${
                    faltaAlgoFechado
                      ? '#fcd34d'
                      : c.holeritesEnviados && c.espelhosEnviados
                        ? '#a7f3d0'
                        : '#e2e8f0'
                  }`,
                  background: faltaAlgoFechado
                    ? '#fffef7'
                    : c.holeritesEnviados && c.espelhosEnviados
                      ? '#f8fefa'
                      : '#f8fafc',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '6px',
                  }}
                >
                  <span style={{ fontWeight: 800, fontSize: '0.96rem', color: '#0f172a' }}>
                    {c.mesAnoExibicao}
                  </span>
                  <span className="mono" style={{ fontSize: '0.72rem', color: '#64748b' }}>
                    {c.isMesAtual ? 'Mês atual' : c.competencia}
                  </span>
                </div>

                {/* Linha Holerites */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '6px',
                    fontSize: '0.78rem',
                  }}
                >
                  <span style={{ color: '#475569', fontWeight: 600 }}>Holerites</span>
                  {c.holeritesEnviados ? (
                    <span className="badge badge-ok" style={{ padding: '2px 8px', fontSize: '0.72rem' }}>
                      ✓ {c.qtdHolerites} arq.
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectModule('holerites', c.competencia)}
                      className={`badge ${c.isMesAtual ? 'badge-neutral' : 'badge-warn'}`}
                      style={{
                        padding: '2px 8px',
                        fontSize: '0.72rem',
                        cursor: 'pointer',
                      }}
                      title={`Ir para Holerites (${c.competencia})`}
                    >
                      {c.isMesAtual ? 'Pendente →' : '⚠ Falta enviar →'}
                    </button>
                  )}
                </div>

                {/* Linha Espelho Ponto */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '6px',
                    fontSize: '0.78rem',
                  }}
                >
                  <span style={{ color: '#475569', fontWeight: 600 }}>Ponto</span>
                  {c.espelhosEnviados ? (
                    <span className="badge badge-ok" style={{ padding: '2px 8px', fontSize: '0.72rem' }}>
                      ✓ {c.qtdEspelhos} arq.
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectModule('espelho-ponto', c.competencia)}
                      className={`badge ${c.isMesAtual ? 'badge-neutral' : 'badge-warn'}`}
                      style={{
                        padding: '2px 8px',
                        fontSize: '0.72rem',
                        cursor: 'pointer',
                      }}
                      title={`Ir para Espelho Ponto (${c.competencia})`}
                    >
                      {c.isMesAtual ? 'Pendente →' : '⚠ Falta enviar →'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Atalhos Rápidos dos Módulos */}
      <div className="surface-card">
        <h2 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: '14px' }}>
          Acesso Rápido aos Módulos
        </h2>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
            gap: '14px',
          }}
        >
          <button
            type="button"
            onClick={() => onSelectModule('alertas')}
            style={{
              textAlign: 'left',
              padding: '18px',
              borderRadius: '14px',
              border: '1px solid #fecaca',
              background: '#fef2f2',
              cursor: 'pointer',
            }}
          >
            <div style={{ fontWeight: 800, color: '#991b1b', fontSize: '0.98rem' }}>
              Alertas & Tarefas (E-mails & Diárias) →
            </div>
            <p style={{ fontSize: '0.82rem', color: '#b91c1c', marginTop: '4px' }}>
              Triagem automática com IA de flavio@ e controleinterno@ (somente leitura) + Diárias 2.0 + Push no celular.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onSelectModule('relatorio-diario')}
            style={{
              textAlign: 'left',
              padding: '18px',
              borderRadius: '14px',
              border: '1px solid #a7f3d0',
              background: '#f0fdfa',
              cursor: 'pointer',
            }}
          >
            <div style={{ fontWeight: 800, color: '#115e59', fontSize: '0.98rem' }}>
              Relatório Diário IA (Google Forms) →
            </div>
            <p style={{ fontSize: '0.82rem', color: '#0f766e', marginTop: '4px' }}>
              Gera minuta com base na Resolução nº 7/2014 e Arquivo Geral, com modo recesso e envio após aprovação.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onSelectModule('parecer-rh')}
            style={{
              textAlign: 'left',
              padding: '18px',
              borderRadius: '14px',
              border: '1px solid #a7f3d0',
              background: '#ecfdf5',
              cursor: 'pointer',
            }}
          >
            <div style={{ fontWeight: 800, color: '#065f46', fontSize: '0.98rem' }}>
              Emitir Parecer RH (Nomeação / Exoneração) →
            </div>
            <p style={{ fontSize: '0.82rem', color: '#047857', marginTop: '4px' }}>
              Digite apenas Nome e CPF. Numeração {dados?.proximoNumeroParecer} e assinatura integrada ao Itapoá Sign.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onSelectModule('holerites')}
            style={{
              textAlign: 'left',
              padding: '18px',
              borderRadius: '14px',
              border: '1px solid #bae6fd',
              background: '#f0f9ff',
              cursor: 'pointer',
            }}
          >
            <div style={{ fontWeight: 800, color: '#075985', fontSize: '0.98rem' }}>
              Dividir & Arquivar Holerites →
            </div>
            <p style={{ fontSize: '0.82rem', color: '#0369a1', marginTop: '4px' }}>
              Reconhece acentos (ex: Márcio), agrupa 2+ páginas e arquiva em Servidores e Vereadores.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onSelectModule('espelho-ponto')}
            style={{
              textAlign: 'left',
              padding: '18px',
              borderRadius: '14px',
              border: '1px solid #ddd6fe',
              background: '#f5f3ff',
              cursor: 'pointer',
            }}
          >
            <div style={{ fontWeight: 800, color: '#5b21b6', fontSize: '0.98rem' }}>
              Dividir & Arquivar Espelho Ponto →
            </div>
            <p style={{ fontSize: '0.82rem', color: '#6d28d9', marginTop: '4px' }}>
              Une múltiplas folhas por servidor e permite criar ou vincular pastas ausentes na hora.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onSelectModule('anexos-gmail')}
            style={{
              textAlign: 'left',
              padding: '18px',
              borderRadius: '14px',
              border: '1px solid #fde68a',
              background: '#fffbeb',
              cursor: 'pointer',
            }}
          >
            <div style={{ fontWeight: 800, color: '#92400e', fontSize: '0.98rem' }}>
              Arquivo Geral Automático (E-mail & IA) →
            </div>
            <p style={{ fontSize: '0.82rem', color: '#b45309', marginTop: '4px' }}>
              Classifica automaticamente PDFs e ODTs de arquivo@camaraitapoa.sc.gov.br com IA Gemini, relatórios e memória de decisões.
            </p>
          </button>
        </div>
      </div>

      {/* Últimos Pareceres + Auditoria */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
          gap: '18px',
        }}
      >
        <div className="surface-card">
          <h2 style={{ fontSize: '1rem', fontWeight: 700, marginBottom: '12px' }}>
            Últimos Pareceres Emitidos no Sistema
          </h2>
          {dados?.pareceresRecentes && dados.pareceresRecentes.length > 0 ? (
            <div className="table-region" tabIndex={0} role="region" aria-label="Últimos pareceres">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Nº</th>
                    <th>Tipo</th>
                    <th>Servidor</th>
                    <th>Documento</th>
                  </tr>
                </thead>
                <tbody>
                  {dados.pareceresRecentes.map((p) => (
                    <tr key={p.id}>
                      <td data-label="Número" className="mono" style={{ fontWeight: 700 }}>
                        {p.numero}
                      </td>
                      <td data-label="Tipo">
                        <span
                          className={`badge ${p.tipo === 'NOMEACAO' ? 'badge-ok' : 'badge-warn'}`}
                        >
                          {p.tipo === 'NOMEACAO' ? 'Nomeação' : 'Exoneração'}
                        </span>
                      </td>
                      <td data-label="Servidor">{p.nomeServidor}</td>
                      <td data-label="Documento">
                        {p.statusFluxo === 'ASSINADO' ? (
                          <a
                            href={`/api/rh/pareceres/download?id=${p.id}`}
                            style={{ color: '#047857', fontWeight: 700 }}
                          >
                            ⬇ PDF Assinado
                          </a>
                        ) : (
                          <a
                            href={p.docUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ color: '#0284c7', fontWeight: 600 }}
                          >
                            Abrir Doc ↗
                          </a>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p style={{ fontSize: '0.86rem', color: '#64748b' }}>
              Nenhum parecer emitido pelo painel web ainda. Os 30 pareceres anteriores de 2026 já estão contabilizados e o próximo será o <strong>{dados?.proximoNumeroParecer}</strong>.
            </p>
          )}
        </div>

        <div className="surface-card">
          <h2 style={{ fontSize: '1rem', fontWeight: 700, marginBottom: '12px' }}>
            Atividade Recente (Auditoria)
          </h2>
          {dados?.auditoriaRecente && dados.auditoriaRecente.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {dados.auditoriaRecente.slice(0, 8).map((log) => (
                <div
                  key={log.id}
                  style={{
                    padding: '9px 12px',
                    borderRadius: '10px',
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    fontSize: '0.82rem',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                    <strong>
                      {log.modulo} • {log.acao}
                    </strong>
                    <span className="mono" style={{ color: '#64748b', fontSize: '0.74rem' }}>
                      @{log.usuario}
                    </span>
                  </div>
                  {log.detalhes && (
                    <div style={{ color: '#475569', marginTop: '2px' }}>{log.detalhes}</div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p style={{ fontSize: '0.86rem', color: '#64748b' }}>
              Sem eventos registrados até o momento.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
