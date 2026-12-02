'use client';

import React, { useEffect, useState } from 'react';
import type {
  AuditLogEntry,
  PastaAnualParecer,
  UsuarioSistema,
  VinculoPastaFuncionario,
} from '@/core/types';

export default function AdminModule() {
  const [aba, setAba] = useState<'PASTAS' | 'VINCULOS' | 'USUARIOS' | 'AUDITORIA'>('PASTAS');
  const [carregando, setCarregando] = useState(true);
  const [mensagem, setMensagem] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(null);

  const [servidoresId, setServidoresId] = useState('');
  const [vereadoresId, setVereadoresId] = useState('');
  const [templateDocId, setTemplateDocId] = useState('');

  const [pastasAnuais, setPastasAnuais] = useState<PastaAnualParecer[]>([]);
  const [novoAno, setNovoAno] = useState(String(new Date().getFullYear()));
  const [novoAnoLink, setNovoAnoLink] = useState('');

  const [vinculos, setVinculos] = useState<VinculoPastaFuncionario[]>([]);
  const [vincNome, setVincNome] = useState('');
  const [vincLink, setVincLink] = useState('');

  const [usuarios, setUsuarios] = useState<UsuarioSistema[]>([]);
  const [minhaNovaSenha, setMinhaNovaSenha] = useState('');
  const [novoUserLogin, setNovoUserLogin] = useState('');
  const [novoUserNome, setNovoUserNome] = useState('');
  const [novoUserCargo, setNovoUserCargo] = useState('Analista de Controle Interno');
  const [novoUserSenha, setNovoUserSenha] = useState('');

  const [auditoria, setAuditoria] = useState<AuditLogEntry[]>([]);

  async function carregar() {
    setCarregando(true);
    try {
      const res = await fetch('/api/admin');
      const d = await res.json();
      if (d.ok) {
        setServidoresId(d.settings.DRIVE_SERVIDORES_FOLDER_ID || '');
        setVereadoresId(d.settings.DRIVE_VEREADORES_FOLDER_ID || '');
        setTemplateDocId(d.settings.PARECER_TEMPLATE_DOC_ID || '');
        setPastasAnuais(d.pastasAnuais || []);
        setVinculos(d.vinculosFuncionarios || []);
        setUsuarios(d.usuarios || []);
        setAuditoria(d.auditoria || []);
      }
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    carregar();
  }, []);

  async function enviarAcao(payload: Record<string, unknown>, msgSucesso: string) {
    setMensagem(null);
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const d = await res.json();
    if (!res.ok || !d.ok) {
      setMensagem({ tipo: 'err', texto: d.error || 'Falha ao salvar.' });
      return false;
    }
    setPastasAnuais(d.pastasAnuais || []);
    setVinculos(d.vinculosFuncionarios || []);
    setUsuarios(d.usuarios || []);
    setAuditoria(d.auditoria || []);
    setMensagem({ tipo: 'ok', texto: msgSucesso });
    return true;
  }

  if (carregando) {
    return <div className="surface-card">Carregando configurações...</div>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* Sub-abas */}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`btn btn-sm ${aba === 'PASTAS' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setAba('PASTAS')}
        >
          Pastas Anuais & Drive Base
        </button>
        <button
          type="button"
          className={`btn btn-sm ${aba === 'VINCULOS' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setAba('VINCULOS')}
        >
          Vínculos de Servidores ({vinculos.length})
        </button>
        <button
          type="button"
          className={`btn btn-sm ${aba === 'USUARIOS' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setAba('USUARIOS')}
        >
          Usuários e Senhas ({usuarios.length})
        </button>
        <button
          type="button"
          className={`btn btn-sm ${aba === 'AUDITORIA' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setAba('AUDITORIA')}
        >
          Trilha de Auditoria
        </button>
      </div>

      {mensagem && (
        <div
          role="status"
          style={{
            padding: '12px 16px',
            borderRadius: '10px',
            background: mensagem.tipo === 'ok' ? '#ecfdf5' : '#fef2f2',
            border: `1px solid ${mensagem.tipo === 'ok' ? '#6ee7b7' : '#fecaca'}`,
            color: mensagem.tipo === 'ok' ? '#047857' : '#b91c1c',
            fontWeight: 600,
            fontSize: '0.88rem',
          }}
        >
          {mensagem.texto}
        </div>
      )}

      {aba === 'PASTAS' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div className="surface-card">
            <h2 style={{ fontSize: '1.04rem', fontWeight: 800, marginBottom: '12px' }}>
              Pastas Anuais de Pareceres RH
            </h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await enviarAcao(
                  {
                    action: 'SALVAR_PASTA_ANO',
                    ano: Number(novoAno),
                    pastaLinkOuId: novoAnoLink,
                  },
                  `Pasta do ano ${novoAno} configurada com sucesso!`
                );
                if (ok) setNovoAnoLink('');
              }}
              style={{
                display: 'grid',
                gridTemplateColumns: '120px minmax(220px, 1fr) auto',
                gap: '10px',
                alignItems: 'end',
                marginBottom: '16px',
              }}
            >
              <div className="field">
                <label htmlFor="adm-ano">Ano</label>
                <input
                  id="adm-ano"
                  type="number"
                  className="input mono"
                  value={novoAno}
                  onChange={(e) => setNovoAno(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="adm-ano-link">Link ou ID da Pasta no Google Drive</label>
                <input
                  id="adm-ano-link"
                  type="text"
                  className="input mono"
                  placeholder="https://drive.google.com/drive/folders/..."
                  value={novoAnoLink}
                  onChange={(e) => setNovoAnoLink(e.target.value)}
                  required
                />
              </div>
              <button type="submit" className="btn btn-primary">
                Salvar Ano
              </button>
            </form>

            <div className="table-region" tabIndex={0} role="region" aria-label="Pastas anuais cadastradas">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Ano</th>
                    <th>Pasta</th>
                    <th>ID Google Drive</th>
                    <th>Link</th>
                  </tr>
                </thead>
                <tbody>
                  {pastasAnuais.map((p) => (
                    <tr key={p.ano}>
                      <td data-label="Ano" className="mono" style={{ fontWeight: 800 }}>
                        {p.ano}
                      </td>
                      <td data-label="Pasta">{p.folderName || `Pareceres ${p.ano}`}</td>
                      <td data-label="ID" className="mono" style={{ fontSize: '0.78rem' }}>
                        {p.folderId}
                      </td>
                      <td data-label="Link">
                        <a
                          href={`https://drive.google.com/drive/folders/${p.folderId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ color: '#0284c7', fontWeight: 600 }}
                        >
                          Abrir no Drive ↗
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="surface-card">
            <h2 style={{ fontSize: '1.04rem', fontWeight: 800, marginBottom: '12px' }}>
              IDs Base do Google Drive & Modelo de Parecer
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                enviarAcao(
                  {
                    action: 'SALVAR_PASTAS_BASE',
                    servidores: servidoresId,
                    vereadores: vereadoresId,
                    templateDocId,
                  },
                  'IDs base atualizados com sucesso!'
                );
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              <div className="field">
                <label htmlFor="cfg-servidores">Pasta Base — Servidores (Link ou ID)</label>
                <input
                  id="cfg-servidores"
                  type="text"
                  className="input mono"
                  value={servidoresId}
                  onChange={(e) => setServidoresId(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="cfg-vereadores">Pasta Base — Vereadores (Link ou ID)</label>
                <input
                  id="cfg-vereadores"
                  type="text"
                  className="input mono"
                  value={vereadoresId}
                  onChange={(e) => setVereadoresId(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="cfg-template">ID do Google Doc Modelo (Parecer RH)</label>
                <input
                  id="cfg-template"
                  type="text"
                  className="input mono"
                  value={templateDocId}
                  onChange={(e) => setTemplateDocId(e.target.value)}
                />
              </div>
              <div>
                <button type="submit" className="btn btn-primary">
                  Salvar Configurações Base
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {aba === 'VINCULOS' && (
        <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div>
            <h2 style={{ fontSize: '1.04rem', fontWeight: 800 }}>
              Vínculos Diretos de Pastas de Funcionários
            </h2>
            <p style={{ fontSize: '0.84rem', color: '#64748b' }}>
              Útil quando a pasta de um servidor/vereador estiver fora de Servidores/Vereadores ou tiver grafia diferente.
            </p>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await enviarAcao(
                {
                  action: 'SALVAR_VINCULO_FUNCIONARIO',
                  nome: vincNome,
                  pastaLinkOuId: vincLink,
                },
                'Vínculo de pasta salvo com sucesso!'
              );
              if (ok) {
                setVincNome('');
                setVincLink('');
              }
            }}
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '12px',
              alignItems: 'end',
            }}
          >
            <div className="field">
              <label htmlFor="vinc-nome">Nome do Funcionário (como no PDF)</label>
              <input
                id="vinc-nome"
                type="text"
                className="input"
                placeholder="Ex: MARCIO JOSE PUGLIA DE MELO"
                value={vincNome}
                onChange={(e) => setVincNome(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="vinc-link">Link ou ID da Pasta no Google Drive</label>
              <input
                id="vinc-link"
                type="text"
                className="input mono"
                placeholder="https://drive.google.com/drive/folders/..."
                value={vincLink}
                onChange={(e) => setVincLink(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary">
              Adicionar Vínculo
            </button>
          </form>

          {vinculos.length > 0 ? (
            <div className="table-region" tabIndex={0} role="region" aria-label="Vínculos cadastrados">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Funcionário</th>
                    <th>Origem</th>
                    <th>Pasta Drive</th>
                    <th>Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {vinculos.map((v) => (
                    <tr key={v.id}>
                      <td data-label="Funcionário" style={{ fontWeight: 700 }}>
                        {v.nomeExibicao}
                      </td>
                      <td data-label="Origem">{v.origem}</td>
                      <td data-label="Pasta">
                        <a
                          href={`https://drive.google.com/drive/folders/${v.folderId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ color: '#0284c7' }}
                        >
                          Abrir Pasta ↗
                        </a>
                      </td>
                      <td data-label="Ação">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            enviarAcao(
                              { action: 'REMOVER_VINCULO_FUNCIONARIO', id: v.id },
                              'Vínculo removido.'
                            )
                          }
                        >
                          Remover
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p style={{ fontSize: '0.85rem', color: '#64748b' }}>
              Nenhum vínculo extra cadastrado no momento (todos os nomes compatíveis com Servidores e Vereadores já são encontrados automaticamente).
            </p>
          )}
        </div>
      )}

      {aba === 'USUARIOS' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div className="surface-card">
            <h2 style={{ fontSize: '1.04rem', fontWeight: 800, marginBottom: '12px' }}>
              Alterar Minha Senha
            </h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await enviarAcao(
                  { action: 'ALTERAR_MINHA_SENHA', novaSenha: minhaNovaSenha },
                  'Sua senha foi alterada com sucesso!'
                );
                if (ok) setMinhaNovaSenha('');
              }}
              style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'end' }}
            >
              <div className="field" style={{ flex: '1 1 260px' }}>
                <label htmlFor="minha-nova-senha">Nova Senha (mínimo 6 caracteres)</label>
                <input
                  id="minha-nova-senha"
                  type="password"
                  autoComplete="new-password"
                  minLength={6}
                  required
                  className="input"
                  value={minhaNovaSenha}
                  onChange={(e) => setMinhaNovaSenha(e.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-primary">
                Atualizar Senha
              </button>
            </form>
          </div>

          <div className="surface-card">
            <h2 style={{ fontSize: '1.04rem', fontWeight: 800, marginBottom: '12px' }}>
              Cadastrar ou Atualizar Usuário
            </h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await enviarAcao(
                  {
                    action: 'SALVAR_USUARIO',
                    username: novoUserLogin,
                    nome: novoUserNome,
                    cargo: novoUserCargo,
                    novaSenha: novoUserSenha || undefined,
                  },
                  `Usuário "${novoUserLogin}" salvo com sucesso!`
                );
                if (ok) {
                  setNovoUserLogin('');
                  setNovoUserNome('');
                  setNovoUserSenha('');
                }
              }}
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: '12px',
                alignItems: 'end',
                marginBottom: '18px',
              }}
            >
              <div className="field">
                <label htmlFor="nu-login">Login</label>
                <input
                  id="nu-login"
                  type="text"
                  className="input"
                  placeholder="Ex: rh"
                  required
                  value={novoUserLogin}
                  onChange={(e) => setNovoUserLogin(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="nu-nome">Nome Completo</label>
                <input
                  id="nu-nome"
                  type="text"
                  className="input"
                  placeholder="Nome do servidor"
                  required
                  value={novoUserNome}
                  onChange={(e) => setNovoUserNome(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="nu-cargo">Cargo / Setor</label>
                <input
                  id="nu-cargo"
                  type="text"
                  className="input"
                  value={novoUserCargo}
                  onChange={(e) => setNovoUserCargo(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="nu-senha">Senha</label>
                <input
                  id="nu-senha"
                  type="password"
                  autoComplete="new-password"
                  className="input"
                  placeholder="Mínimo 6 caracteres"
                  value={novoUserSenha}
                  onChange={(e) => setNovoUserSenha(e.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-primary">
                Salvar Usuário
              </button>
            </form>

            <div className="table-region" tabIndex={0} role="region" aria-label="Usuários cadastrados">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Login</th>
                    <th>Nome</th>
                    <th>Cargo</th>
                    <th>Último Acesso</th>
                  </tr>
                </thead>
                <tbody>
                  {usuarios.map((u) => (
                    <tr key={u.id}>
                      <td data-label="Login" className="mono" style={{ fontWeight: 700 }}>
                        {u.username}
                      </td>
                      <td data-label="Nome">{u.nome}</td>
                      <td data-label="Cargo">{u.cargo}</td>
                      <td data-label="Último Acesso" className="mono" style={{ fontSize: '0.8rem' }}>
                        {u.ultimoLoginEm || 'Nunca'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {aba === 'AUDITORIA' && (
        <div className="surface-card">
          <h2 style={{ fontSize: '1.04rem', fontWeight: 800, marginBottom: '12px' }}>
            Trilha de Auditoria da Unidade de Controle Interno
          </h2>
          <div className="table-region" tabIndex={0} role="region" aria-label="Logs de auditoria">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Data/Hora (UTC)</th>
                  <th>Usuário</th>
                  <th>Módulo</th>
                  <th>Ação</th>
                  <th>Detalhes</th>
                </tr>
              </thead>
              <tbody>
                {auditoria.map((a) => (
                  <tr key={a.id}>
                    <td data-label="Data/Hora" className="mono" style={{ fontSize: '0.78rem' }}>
                      {a.criadoEm}
                    </td>
                    <td data-label="Usuário" className="mono">
                      @{a.usuario}
                    </td>
                    <td data-label="Módulo">{a.modulo}</td>
                    <td data-label="Ação" style={{ fontWeight: 700 }}>
                      {a.acao}
                    </td>
                    <td data-label="Detalhes">{a.detalhes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
