'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { MODULOS_CONTROLE_INTERNO } from '@/core/modules-registry';
import type { SessaoUsuario } from '@/core/types';
import DashboardModule from '@/components/modules/DashboardModule';
import AlertasModule from '@/components/modules/AlertasModule';
import RelatorioDiarioModule from '@/components/modules/RelatorioDiarioModule';
import ParecerRhModule from '@/components/modules/ParecerRhModule';
import DivisorPdfModule from '@/components/modules/DivisorPdfModule';
import GmailModule from '@/components/modules/GmailModule';
import AdminModule from '@/components/modules/AdminModule';
import { registrarServiceWorkerPWA } from '@/lib/push-client';
import {
  getModuleIcon,
  IconBell,
  IconDashboard,
  IconExternalLink,
  IconFileText,
  IconLogout,
  IconMenu,
} from '@/components/ui/Icons';

interface Props {
  sessaoInicial: SessaoUsuario;
}

export default function ControleInternoApp({ sessaoInicial }: Props) {
  const router = useRouter();
  const [moduloAtivo, setModuloAtivo] = useState<string>('dashboard');
  const [competenciaInicialPdf, setCompetenciaInicialPdf] = useState<string>('');
  const [sidebarAberta, setSidebarAberta] = useState(false);
  const [googleEmail, setGoogleEmail] = useState<string | null>(null);
  const [googleConectado, setGoogleConectado] = useState<boolean | null>(null);
  const [alertasPendentes, setAlertasPendentes] = useState<number>(0);

  useEffect(() => {
    void registrarServiceWorkerPWA();
    const params = new URLSearchParams(window.location.search);
    const modParam = params.get('modulo');
    if (modParam && MODULOS_CONTROLE_INTERNO.some((m) => m.id === modParam)) {
      setModuloAtivo(modParam);
    }

    fetch('/api/dashboard')
      .then((r) => r.json())
      .then((d) => {
        if (d.ok && d.googleStatus) {
          setGoogleConectado(Boolean(d.googleStatus.conectado));
          setGoogleEmail(d.googleStatus.email || null);
        }
      })
      .catch(() => {});

    fetch('/api/alertas?resumo=1')
      .then((r) => r.json())
      .then((d) => {
        if (d.ok && typeof d.pendentesTotal === 'number') {
          setAlertasPendentes(d.pendentesTotal);
        }
      })
      .catch(() => {});
  }, []);

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.replace('/login');
    router.refresh();
  }

  function navegarPara(id: string, competenciaSugerida?: string) {
    if (competenciaSugerida) {
      setCompetenciaInicialPdf(competenciaSugerida);
    } else if (id !== moduloAtivo) {
      setCompetenciaInicialPdf('');
    }
    setModuloAtivo(id);
    setSidebarAberta(false);
  }

  const defAtiva =
    MODULOS_CONTROLE_INTERNO.find((m) => m.id === moduloAtivo) ||
    MODULOS_CONTROLE_INTERNO[0];

  const grupos = [
    'VISAO_GERAL',
    'RECURSOS_HUMANOS',
    'ARQUIVO_OFICIAL',
    'ADMINISTRACAO',
  ] as const;

  return (
    <div className="app-shell">
      {sidebarAberta && (
        <div
          className="mobile-backdrop"
          onClick={() => setSidebarAberta(false)}
          aria-hidden="true"
        />
      )}

      <aside className={`sidebar ${sidebarAberta ? 'open' : ''}`}>
        <div>
          <div className="sidebar-brand">
            <img
              src="/brasao-camara.png"
              alt="Brasão da Câmara Municipal de Itapoá"
            />
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: '0.68rem',
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: '#34d399',
                }}
              >
                Unidade Operacional
              </div>
              <div
                style={{
                  fontSize: '1.02rem',
                  fontWeight: 800,
                  color: '#f8fafc',
                  lineHeight: 1.25,
                }}
              >
                Controle Interno
              </div>
              <div style={{ fontSize: '0.73rem', color: '#94a3b8' }}>
                Câmara Municipal de Itapoá
              </div>
            </div>
          </div>

          <nav aria-label="Módulos do Controle Interno">
            {grupos.map((grupoKey) => {
              const itens = MODULOS_CONTROLE_INTERNO.filter(
                (m) => m.grupo === grupoKey
              );
              if (itens.length === 0) return null;
              return (
                <div key={grupoKey}>
                  <div className="sidebar-group-label">
                    {itens[0].grupoTitulo}
                  </div>
                  {itens.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`nav-item ${moduloAtivo === item.id ? 'active' : ''}`}
                      onClick={() => navegarPara(item.id)}
                    >
                      <span className="nav-item-main">
                        <span className="nav-icon">{getModuleIcon(item.id, 18)}</span>
                        <span>{item.titulo}</span>
                      </span>
                      {item.id === 'alertas' && alertasPendentes > 0 ? (
                        <span
                          className="nav-pill"
                          style={{ background: '#ef4444', color: '#ffffff' }}
                        >
                          {alertasPendentes}
                        </span>
                      ) : (
                        item.badge && <span className="nav-pill">{item.badge}</span>
                      )}
                    </button>
                  ))}
                </div>
              );
            })}
          </nav>
        </div>

        <div
          style={{
            marginTop: '20px',
            padding: '14px',
            borderRadius: '14px',
            background: 'var(--bg-sidebar-card)',
            border: '1px solid rgba(148, 163, 184, 0.14)',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span
              style={{
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                background:
                  googleConectado === false
                    ? '#ef4444'
                    : googleConectado
                      ? '#10b981'
                      : '#f59e0b',
                boxShadow: googleConectado ? '0 0 8px #10b981' : 'none',
                flexShrink: 0,
              }}
            />
            <span
              style={{
                fontSize: '0.74rem',
                color: '#cbd5e1',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={googleEmail || 'Google Drive OAuth2'}
            >
              {googleEmail || 'Google Drive conectado'}
            </span>
          </div>

          <div
            style={{
              paddingTop: '10px',
              borderTop: '1px solid rgba(148, 163, 184, 0.14)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  color: '#f8fafc',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {sessaoInicial.nome}
              </div>
              <div style={{ fontSize: '0.7rem', color: '#94a3b8' }}>
                @{sessaoInicial.username}
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="sidebar-logout-btn"
            >
              <IconLogout size={14} />
              <span>Sair</span>
            </button>
          </div>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm mobile-menu-btn"
              onClick={() => setSidebarAberta(true)}
              aria-label="Abrir menu de módulos"
            >
              <IconMenu size={16} />
              <span>Menu</span>
            </button>
            <div style={{ minWidth: 0 }}>
              <h1 style={{ fontSize: '1.22rem', fontWeight: 800, color: '#0f172a', lineHeight: 1.25 }}>
                {defAtiva.titulo}
              </h1>
              <p className="topbar-subtitle">
                {defAtiva.subtitulo}
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <a
              href="https://sistemas.camaraitapoa.sc.gov.br"
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary btn-sm"
            >
              <span>Portal de Sistemas</span>
              <IconExternalLink size={14} />
            </a>
          </div>
        </header>

        <main className="content-wrap">
          <div key={moduloAtivo} className="fade-in-panel">
            {moduloAtivo === 'dashboard' && (
              <DashboardModule onSelectModule={navegarPara} />
            )}
            {moduloAtivo === 'alertas' && (
              <AlertasModule onPendentesChange={setAlertasPendentes} />
            )}
            {moduloAtivo === 'relatorio-diario' && <RelatorioDiarioModule />}
            {moduloAtivo === 'parecer-rh' && <ParecerRhModule />}
            {moduloAtivo === 'holerites' && (
              <DivisorPdfModule
                key={`HOLERITE-${competenciaInicialPdf}`}
                tipo="HOLERITE"
                competenciaInicial={competenciaInicialPdf}
              />
            )}
            {moduloAtivo === 'espelho-ponto' && (
              <DivisorPdfModule
                key={`ESPELHO_PONTO-${competenciaInicialPdf}`}
                tipo="ESPELHO_PONTO"
                competenciaInicial={competenciaInicialPdf}
              />
            )}
            {moduloAtivo === 'anexos-gmail' && <GmailModule />}
            {moduloAtivo === 'configuracoes' && <AdminModule />}
          </div>
        </main>
      </div>

      {/* Barra Inferior Mobile PWA (estilo app de celular) */}
      <nav className="mobile-bottom-nav" aria-label="Navegação rápida mobile">
        <button
          type="button"
          className={`mobile-bottom-btn ${moduloAtivo === 'dashboard' ? 'active' : ''}`}
          onClick={() => navegarPara('dashboard')}
        >
          <IconDashboard size={19} />
          <span>Início</span>
        </button>
        <button
          type="button"
          className={`mobile-bottom-btn ${moduloAtivo === 'alertas' ? 'active' : ''}`}
          onClick={() => navegarPara('alertas')}
        >
          <IconBell size={19} />
          <span>Alertas</span>
          {alertasPendentes > 0 && (
            <span className="mobile-bottom-badge">{alertasPendentes}</span>
          )}
        </button>
        <button
          type="button"
          className={`mobile-bottom-btn ${moduloAtivo === 'relatorio-diario' ? 'active' : ''}`}
          onClick={() => navegarPara('relatorio-diario')}
        >
          <IconFileText size={19} />
          <span>Relatório</span>
        </button>
        <button
          type="button"
          className="mobile-bottom-btn"
          onClick={() => setSidebarAberta(true)}
        >
          <IconMenu size={19} />
          <span>Menu</span>
        </button>
      </nav>
    </div>
  );
}
