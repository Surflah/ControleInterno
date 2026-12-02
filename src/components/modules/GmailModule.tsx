'use client';

import React, { useState } from 'react';

export default function GmailModule() {
  const [executando, setExecutando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [resultado, setResultado] = useState<{
    statusHttp: number;
    respostaTexto: string;
    ultimoRelatorio?: { id: string; name: string; webViewLink: string } | null;
  } | null>(null);

  async function dispararRotina() {
    setExecutando(true);
    setErro(null);
    try {
      const res = await fetch('/api/arquivo/gmail', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErro(data.error || 'Erro ao executar rotina de anexos do Gmail.');
        return;
      }
      setResultado(data);
    } catch {
      setErro('Falha de rede ao acionar o Google Apps Script.');
    } finally {
      setExecutando(false);
    }
  }

  return (
    <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div>
        <h2 style={{ fontSize: '1.1rem', fontWeight: 800 }}>
          Salvar Anexos do Gmail no Google Drive
        </h2>
        <p style={{ fontSize: '0.86rem', color: '#64748b', marginTop: '4px' }}>
          Executa a rotina autenticada no Google Apps Script da conta do Arquivo Oficial e localiza o relatório mais recente gerado no Google Docs.
        </p>
      </div>

      <div>
        <button
          type="button"
          className="btn btn-primary"
          disabled={executando}
          onClick={dispararRotina}
        >
          {executando ? 'Executando Rotina no Gmail / Drive...' : 'Executar Salvar Anexos do Gmail'}
        </button>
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
          }}
        >
          Erro: {erro}
        </div>
      )}

      {resultado && (
        <div
          style={{
            padding: '18px',
            borderRadius: '14px',
            background: '#f8fafc',
            border: '1px solid #cbd5e1',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
            <span className="badge badge-ok">Status HTTP {resultado.statusHttp}</span>
            {resultado.ultimoRelatorio && (
              <a
                href={resultado.ultimoRelatorio.webViewLink}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-cyan btn-sm"
              >
                Abrir Último Relatório ({resultado.ultimoRelatorio.name}) ↗
              </a>
            )}
          </div>
          {resultado.respostaTexto && (
            <pre
              className="mono"
              style={{
                fontSize: '0.78rem',
                whiteSpace: 'pre-wrap',
                background: '#0f172a',
                color: '#e2e8f0',
                padding: '12px',
                borderRadius: '10px',
                maxHeight: '240px',
                overflow: 'auto',
              }}
            >
              {resultado.respostaTexto}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
