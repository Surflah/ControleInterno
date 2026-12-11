'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ArquivoGeralItemRegistro,
  ArquivoMemoriaIARegistro,
  ArquivoPastaCriadaRegistro,
  MetodoClassificacaoArquivo,
} from '@/core/types';

interface PastaCatalogoOption {
  key: string;
  id: string;
  caminho: string;
}

interface PainelArquivoGeralData {
  automacaoAtiva: boolean;
  intervaloMinutos: number;
  agendaDescricao?: string;
  emHorarioComercialAgora?: boolean;
  proximaVerificacaoEm?: string | null;
  emExecucaoAgora: boolean;
  ultimaVerificacaoEm: string | null;
  ultimoErro: string | null;
  totalCiclos: number;
  processandoAPartirDe: string;
  gmailStatus: {
    autorizado: boolean;
    email?: string;
    motivo?: string;
  };
  geminiAtiva: boolean;
  itensArquivados: ArquivoGeralItemRegistro[];
  pastasCriadas: ArquivoPastaCriadaRegistro[];
  memoriaIA: ArquivoMemoriaIARegistro[];
  catalogoPastas: PastaCatalogoOption[];
}

type AbaId = 'relatorio' | 'pastas' | 'memoria' | 'config';

const ABAS: Array<{ id: AbaId; rotulo: string }> = [
  { id: 'relatorio', rotulo: 'Relatório de Arquivos Salvos' },
  { id: 'pastas', rotulo: 'Pastas Criadas no Drive' },
  { id: 'memoria', rotulo: 'Memória de Decisões da IA' },
  { id: 'config', rotulo: 'Testar Classificador & Configurações' },
];

function formatarDataHora(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function renderMetodoBadge(metodo: MetodoClassificacaoArquivo) {
  switch (metodo) {
    case 'REGRA_EXATA':
      return <span className="badge badge-ok">Regra Oficial</span>;
    case 'ENSINADO_HUMANO':
      return (
        <span
          className="badge"
          style={{
            background: '#eff6ff',
            color: '#1d4ed8',
            borderColor: '#bfdbfe',
          }}
        >
          Ensinado à IA
        </span>
      );
    case 'MEMORIA_IA':
      return (
        <span
          className="badge"
          style={{
            background: '#f5f3ff',
            color: '#6d28d9',
            borderColor: '#ddd6fe',
          }}
        >
          Memória da IA
        </span>
      );
    case 'GEMINI_IA':
      return (
        <span
          className="badge"
          style={{
            background: '#ecfeff',
            color: '#0e7490',
            borderColor: '#a5f3fc',
          }}
        >
          IA Gemini
        </span>
      );
    default:
      return <span className="badge badge-warn">Heurística</span>;
  }
}

export default function GmailModule() {
  const [painel, setPainel] = useState<PainelArquivoGeralData | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [abaAtiva, setAbaAtiva] = useState<AbaId>('relatorio');
  const [erro, setErro] = useState<string | null>(null);
  const [avisoSucesso, setAvisoSucesso] = useState<string | null>(null);

  // Estado OAuth2 Gmail
  const [abrindoUrlOAuth, setAbrindoUrlOAuth] = useState(false);
  const [urlOAuthGerada, setUrlOAuthGerada] = useState<string | null>(null);
  const [codigoOAuthInput, setCodigoOAuthInput] = useState('');
  const [concluindoOAuth, setConcluindoOAuth] = useState(false);

  // Estado Execução manual / Pausa
  const [verificandoAgora, setVerificandoAgora] = useState(false);
  const [alterandoAutomacao, setAlterandoAutomacao] = useState(false);

  // Filtros do Relatório
  const [buscaRelatorio, setBuscaRelatorio] = useState('');
  const [filtroMetodo, setFiltroMetodo] = useState<string>('TODOS');

  // Teste de Upload Avulso
  const [arquivoTeste, setArquivoTeste] = useState<File | null>(null);
  const [assuntoTeste, setAssuntoTeste] = useState('');
  const [enviandoTeste, setEnviandoTeste] = useState(false);

  // Configurações
  const [dataCorteInput, setDataCorteInput] = useState('');
  const [salvandoDataCorte, setSalvandoDataCorte] = useState(false);
  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [salvandoGeminiKey, setSalvandoGeminiKey] = useState(false);

  // Modal nativo <dialog> Mover & Ensinar IA
  const dialogMoverRef = useRef<HTMLDialogElement | null>(null);
  const tabRefs = useRef<Record<AbaId, HTMLButtonElement | null>>({
    relatorio: null,
    pastas: null,
    memoria: null,
    config: null,
  });
  const [itemEmEdicao, setItemEmEdicao] =
    useState<ArquivoGeralItemRegistro | null>(null);
  const [pastaCatalogoSelecionada, setPastaCatalogoSelecionada] = useState('');
  const [pastaLinkPersonalizado, setPastaLinkPersonalizado] = useState('');
  const [subpastasExtras, setSubpastasExtras] = useState('');
  const [categoriaPersonalizada, setCategoriaPersonalizada] = useState('');
  const [descricaoMemoria, setDescricaoMemoria] = useState('');
  const [memorizarPadrao, setMemorizarPadrao] = useState(true);
  const [salvandoMovimentacao, setSalvandoMovimentacao] = useState(false);

  const carregarPainel = useCallback(async (silencioso = false) => {
    if (!silencioso) setCarregando(true);
    try {
      const res = await fetch('/api/arquivo/geral', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (!silencioso) {
          setErro(data.error || 'Falha ao carregar painel do Arquivo Geral.');
        }
        return;
      }
      setPainel(data);
      if (data.processandoAPartirDe) {
        setDataCorteInput(data.processandoAPartirDe.slice(0, 16));
      }
    } catch {
      if (!silencioso) {
        setErro('Falha de comunicação ao consultar o Arquivo Geral.');
      }
    } finally {
      if (!silencioso) setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void carregarPainel(false);
    // Atualiza silenciosamente a cada 5 minutos apenas se a aba estiver visível
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void carregarPainel(true);
      }
    }, 5 * 60 * 1000);
    return () => clearInterval(timer);
  }, [carregarPainel]);

  async function iniciarAutorizacaoGmail() {
    setAbrindoUrlOAuth(true);
    setErro(null);
    try {
      const res = await fetch('/api/arquivo/geral', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'GERAR_URL_OAUTH_GMAIL' }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.authUrl) {
        setErro(data.error || 'Não foi possível gerar o link de autorização.');
        return;
      }
      setUrlOAuthGerada(data.authUrl);
      window.open(data.authUrl, '_blank', 'noopener,noreferrer');
    } catch {
      setErro('Falha ao solicitar URL de autorização Google.');
    } finally {
      setAbrindoUrlOAuth(false);
    }
  }

  async function concluirAutorizacaoGmail(e: React.FormEvent) {
    e.preventDefault();
    if (!codigoOAuthInput.trim()) return;
    setConcluindoOAuth(true);
    setErro(null);
    setAvisoSucesso(null);
    try {
      const res = await fetch('/api/arquivo/geral', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'CONCLUIR_OAUTH_GMAIL',
          codigoOuUrl: codigoOAuthInput.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErro(
          data.error || 'Falha ao validar código OAuth2 do Gmail.'
        );
        return;
      }
      setPainel(data);
      setCodigoOAuthInput('');
      setUrlOAuthGerada(null);
      const arq = data.resultadoCiclo?.arquivosArquivados ?? 0;
      setAvisoSucesso(
        `Gmail autorizado com sucesso! Monitoramento automático 24/7 ativado (${arq} arquivo(s) arquivado(s) na verificação inicial).`
      );
    } catch {
      setErro('Falha de rede ao concluir autorização do Gmail.');
    } finally {
      setConcluindoOAuth(false);
    }
  }

  async function verificarCaixaAgora() {
    setVerificandoAgora(true);
    setErro(null);
    setAvisoSucesso(null);
    try {
      const res = await fetch('/api/arquivo/geral', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'EXECUTAR_VERIFICACAO_AGORA' }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErro(data.error || 'Erro ao verificar caixa do Gmail.');
        return;
      }
      setPainel(data);
      const c = data.resultadoCiclo;
      if (c?.ignoradoMotivo) {
        setErro(`Verificação não concluída: ${c.ignoradoMotivo}`);
      } else {
        setAvisoSucesso(
          `Caixa verificada: ${c?.mensagensVerificadas ?? 0} e-mail(s) novo(s) analisado(s), ${c?.arquivosArquivados ?? 0} arquivo(s) salvo(s) no Drive e ${c?.pastasCriadas ?? 0} pasta(s) criada(s).`
        );
      }
    } catch {
      setErro('Falha ao acionar verificação imediata.');
    } finally {
      setVerificandoAgora(false);
    }
  }

  async function alternarAutomacao() {
    if (!painel) return;
    setAlterandoAutomacao(true);
    setErro(null);
    try {
      const res = await fetch('/api/arquivo/geral', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ALTERAR_STATUS_AUTOMACAO',
          ativa: !painel.automacaoAtiva,
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setPainel(data);
      } else {
        setErro(data.error || 'Erro ao alterar status da automação.');
      }
    } catch {
      setErro('Falha ao atualizar status da automação.');
    } finally {
      setAlterandoAutomacao(false);
    }
  }

  async function testarUploadClassificador(e: React.FormEvent) {
    e.preventDefault();
    if (!arquivoTeste) return;
    setEnviandoTeste(true);
    setErro(null);
    setAvisoSucesso(null);
    try {
      const fd = new FormData();
      fd.append('file', arquivoTeste);
      if (assuntoTeste.trim()) {
        fd.append('assunto', assuntoTeste.trim());
      }
      const res = await fetch('/api/arquivo/geral', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErro(data.error || 'Falha ao classificar e arquivar documento.');
        return;
      }
      setPainel(data);
      setArquivoTeste(null);
      setAssuntoTeste('');
      setAvisoSucesso(
        `Arquivo "${data.item.nomeArquivo}" classificado (${data.item.categoria}) e salvo em: ${data.item.caminhoPastaDrive}`
      );
      setAbaAtiva('relatorio');
    } catch {
      setErro('Falha de rede ao enviar arquivo para classificação.');
    } finally {
      setEnviandoTeste(false);
    }
  }

  async function salvarDataCorte(e: React.FormEvent) {
    e.preventDefault();
    if (!dataCorteInput) return;
    setSalvandoDataCorte(true);
    setErro(null);
    setAvisoSucesso(null);
    try {
      const res = await fetch('/api/arquivo/geral', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'DEFINIR_DATA_CORTE',
          dataCorte: new Date(dataCorteInput).toISOString(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErro(data.error || 'Erro ao atualizar data inicial.');
        return;
      }
      setPainel(data);
      setAvisoSucesso('Data/hora inicial de leitura do Gmail atualizada.');
    } catch {
      setErro('Falha ao salvar data de corte.');
    } finally {
      setSalvandoDataCorte(false);
    }
  }

  async function salvarChaveGemini(e: React.FormEvent) {
    e.preventDefault();
    if (!geminiKeyInput.trim()) return;
    setSalvandoGeminiKey(true);
    setErro(null);
    setAvisoSucesso(null);
    try {
      const res = await fetch('/api/arquivo/geral', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'SALVAR_GEMINI_KEY',
          geminiKey: geminiKeyInput.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErro(data.error || 'Erro ao salvar chave Gemini.');
        return;
      }
      setPainel(data);
      setGeminiKeyInput('');
      setAvisoSucesso('Chave de API Gemini atualizada e ativada com sucesso.');
    } catch {
      setErro('Falha ao salvar chave Gemini.');
    } finally {
      setSalvandoGeminiKey(false);
    }
  }

  async function excluirMemoria(id: number) {
    setErro(null);
    try {
      const res = await fetch('/api/arquivo/geral', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'REMOVER_MEMORIA_IA', id }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setPainel(data);
      } else {
        setErro(data.error || 'Erro ao remover memória.');
      }
    } catch {
      setErro('Falha ao remover item da memória da IA.');
    }
  }

  function abrirModalMoverEEnsinar(item: ArquivoGeralItemRegistro) {
    setItemEmEdicao(item);
    setPastaCatalogoSelecionada(item.folderIdDrive);
    setPastaLinkPersonalizado('');
    setSubpastasExtras('');
    setCategoriaPersonalizada(item.categoria);
    setDescricaoMemoria(`Arquivos semelhantes a ${item.nomeArquivo}`);
    setMemorizarPadrao(true);
    if (dialogMoverRef.current && !dialogMoverRef.current.open) {
      dialogMoverRef.current.returnValue = '';
      dialogMoverRef.current.showModal();
    }
  }

  function fecharModalMover() {
    if (dialogMoverRef.current?.open) {
      dialogMoverRef.current.returnValue = '';
      dialogMoverRef.current.close();
    }
    setItemEmEdicao(null);
  }

  async function confirmarMoverEEnsinar(e: React.FormEvent) {
    e.preventDefault();
    if (!itemEmEdicao) return;
    const destinoEscolhido =
      pastaLinkPersonalizado.trim() || pastaCatalogoSelecionada.trim();
    if (!destinoEscolhido) {
      setErro('Selecione uma pasta do catálogo ou cole o link da pasta do Drive.');
      return;
    }

    setSalvandoMovimentacao(true);
    setErro(null);
    setAvisoSucesso(null);
    try {
      const res = await fetch('/api/arquivo/geral', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'MOVER_E_ENSINAR_IA',
          itemId: itemEmEdicao.id,
          novoBaseFolderIdOuLink: destinoEscolhido,
          subpastasExtras: subpastasExtras.trim() || undefined,
          categoriaPersonalizada: categoriaPersonalizada.trim() || undefined,
          descricaoPadraoMemoria: descricaoMemoria.trim() || undefined,
          memorizarParaFuturos: memorizarPadrao,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErro(data.error || 'Erro ao mover arquivo no Google Drive.');
        return;
      }
      setPainel(data);
      fecharModalMover();
      setAvisoSucesso(
        memorizarPadrao
          ? 'Arquivo movido no Google Drive e decisão gravada na Memória da IA para arquivos futuros semelhantes!'
          : 'Arquivo movido para a nova pasta do Google Drive.'
      );
    } catch {
      setErro('Falha de rede ao mover arquivo e ensinar a IA.');
    } finally {
      setSalvandoMovimentacao(false);
    }
  }

  function handleTabKeyDown(
    e: React.KeyboardEvent<HTMLButtonElement>,
    idxAtual: number
  ) {
    let novoIdx = idxAtual;
    if (e.key === 'ArrowRight') {
      novoIdx = (idxAtual + 1) % ABAS.length;
    } else if (e.key === 'ArrowLeft') {
      novoIdx = (idxAtual - 1 + ABAS.length) % ABAS.length;
    } else if (e.key === 'Home') {
      novoIdx = 0;
    } else if (e.key === 'End') {
      novoIdx = ABAS.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    const proxAba = ABAS[novoIdx].id;
    setAbaAtiva(proxAba);
    const btn = tabRefs.current[proxAba];
    btn?.focus();
    btn?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  const itensFiltrados = useMemo(() => {
    const lista = painel?.itensArquivados || [];
    const termo = buscaRelatorio.trim().toLowerCase();
    return lista.filter((it) => {
      if (filtroMetodo !== 'TODOS' && it.metodoClassificacao !== filtroMetodo) {
        return false;
      }
      if (!termo) return true;
      return (
        it.nomeArquivo.toLowerCase().includes(termo) ||
        it.caminhoPastaDrive.toLowerCase().includes(termo) ||
        it.categoria.toLowerCase().includes(termo) ||
        it.assuntoEmail.toLowerCase().includes(termo)
      );
    });
  }, [painel?.itensArquivados, buscaRelatorio, filtroMetodo]);

  if (carregando && !painel) {
    return (
      <div className="surface-card">
        <p style={{ color: 'var(--ink-500)', fontWeight: 500 }}>
          Carregando painel do Arquivo Geral (E-mail &amp; IA)...
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Cabeçalho Operacional 24/7 */}
      <div
        className="surface-card"
        style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '14px',
          }}
        >
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '8px',
                marginBottom: '6px',
              }}
            >
              <h2 style={{ fontSize: '1.16rem', fontWeight: 800 }}>
                Arquivo Geral Automático — Classificador Inteligente &amp; IA
              </h2>
              {painel?.automacaoAtiva ? (
                <span className="badge badge-ok">
                  Automático ({painel.agendaDescricao || 'Seg a Sex, 08h às 17h • a cada 1h'})
                </span>
              ) : (
                <span className="badge badge-warn">Automação Pausada</span>
              )}
              {painel?.geminiAtiva ? (
                <span
                  className="badge"
                  style={{
                    background: '#ecfeff',
                    color: '#0e7490',
                    borderColor: '#a5f3fc',
                  }}
                >
                  IA Gemini Ativa
                </span>
              ) : (
                <span className="badge badge-warn">IA Gemini Sem Chave</span>
              )}
            </div>
            <p style={{ fontSize: '0.86rem', color: 'var(--ink-500)' }}>
              Monitora automaticamente os anexos (<code>.pdf</code>,{' '}
              <code>.odt</code>, <code>.docx</code>) recebidos em{' '}
              <strong>arquivo@camaraitapoa.sc.gov.br</strong>, lê o conteúdo em
              memória, aplica as regras oficiais + IA com memória de decisões e
              cria subpastas faltantes no Google Drive sem armazenar arquivos na
              VPS.
            </p>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={
                verificandoAgora ||
                painel?.emExecucaoAgora ||
                !painel?.gmailStatus.autorizado
              }
              onClick={verificarCaixaAgora}
            >
              {verificandoAgora || painel?.emExecucaoAgora
                ? 'Verificando E-mails...'
                : 'Verificar Caixa Agora'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={alterandoAutomacao}
              onClick={alternarAutomacao}
            >
              {painel?.automacaoAtiva ? 'Pausar Robô' : 'Ativar Robô (Seg–Sex 08h–17h)'}
            </button>
          </div>
        </div>

        {/* Alerta de Autorização Inicial do Escopo Gmail OAuth2 */}
        {!painel?.gmailStatus.autorizado && (
          <div
            style={{
              padding: '18px 20px',
              borderRadius: '14px',
              background: '#fffbeb',
              border: '1px solid #fde68a',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div>
              <div
                style={{
                  fontWeight: 800,
                  color: '#92400e',
                  fontSize: '0.96rem',
                }}
              >
                Autorização única necessária para leitura automática do Gmail (
                <code>arquivo@camaraitapoa.sc.gov.br</code>)
              </div>
              <p
                style={{
                  fontSize: '0.84rem',
                  color: '#78350f',
                  marginTop: '4px',
                }}
              >
                O Google Drive já está conectado, mas o token atual ainda não
                possui a permissão de leitura do Gmail. Autorize uma única vez
                em 2 passos rápidos:
              </p>
            </div>

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: '10px',
              }}
            >
              <button
                type="button"
                className="btn btn-cyan"
                disabled={abrindoUrlOAuth}
                onClick={iniciarAutorizacaoGmail}
              >
                {abrindoUrlOAuth
                  ? 'Gerando Link Google...'
                  : '1. Autorizar Conta arquivo@camaraitapoa.sc.gov.br ↗'}
              </button>
              {urlOAuthGerada && (
                <a
                  href={urlOAuthGerada}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    fontSize: '0.82rem',
                    color: '#0284c7',
                    fontWeight: 600,
                  }}
                >
                  Abrir link novamente ↗
                </a>
              )}
            </div>

            <form
              onSubmit={concluirAutorizacaoGmail}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <label
                htmlFor="oauth-gmail-code"
                style={{
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  color: '#78350f',
                }}
              >
                2. Após clicar em &ldquo;Permitir&rdquo; no Google, o navegador
                abrirá uma página <code>http://localhost/?code=...</code> (mesmo
                que dê &ldquo;site não acessível&rdquo;, é normal). Copie o
                endereço completo da barra do navegador e cole aqui:
              </label>
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '10px',
                }}
              >
                <input
                  id="oauth-gmail-code"
                  type="text"
                  className="input mono"
                  style={{ flex: '1 1 320px', fontSize: '0.84rem' }}
                  placeholder="Cole aqui http://localhost/?code=4/0A...&scope=..."
                  value={codigoOAuthInput}
                  onChange={(e) => setCodigoOAuthInput(e.target.value)}
                  required
                />
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={concluindoOAuth || !codigoOAuthInput.trim()}
                >
                  {concluindoOAuth
                    ? 'Validando e Ativando...'
                    : 'Concluir e Ativar Arquivamento Automático'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Mensagens de retorno */}
        {erro && (
          <div
            role="alert"
            style={{
              padding: '12px 14px',
              borderRadius: '10px',
              background: 'var(--err-bg)',
              border: '1px solid var(--err-border)',
              color: 'var(--err)',
              fontSize: '0.88rem',
              fontWeight: 600,
            }}
          >
            {erro}
          </div>
        )}

        {avisoSucesso && (
          <div
            role="status"
            style={{
              padding: '12px 14px',
              borderRadius: '10px',
              background: 'var(--ok-bg)',
              border: '1px solid var(--ok-border)',
              color: 'var(--ok)',
              fontSize: '0.88rem',
              fontWeight: 600,
            }}
          >
            {avisoSucesso}
          </div>
        )}

        {/* KPIs Resumo */}
        <div className="kpi-grid">
          <div className="kpi-card" style={{ padding: '16px' }}>
            <span className="kpi-label">Arquivos Salvos no Drive</span>
            <span className="kpi-value mono">
              {painel?.itensArquivados.length ?? 0}
            </span>
            <span style={{ fontSize: '0.78rem', color: 'var(--ink-500)' }}>
              A partir de {formatarDataHora(painel?.processandoAPartirDe)}
            </span>
          </div>

          <div className="kpi-card" style={{ padding: '16px' }}>
            <span className="kpi-label">Novas Pastas Criadas</span>
            <span className="kpi-value mono">
              {painel?.pastasCriadas.length ?? 0}
            </span>
            <span style={{ fontSize: '0.78rem', color: 'var(--ink-500)' }}>
              Subpastas criadas automaticamente
            </span>
          </div>

          <div className="kpi-card" style={{ padding: '16px' }}>
            <span className="kpi-label">Memória da IA</span>
            <span className="kpi-value mono">
              {painel?.memoriaIA.length ?? 0}
            </span>
            <span style={{ fontSize: '0.78rem', color: 'var(--ink-500)' }}>
              Decisões aprendidas e ensinadas
            </span>
          </div>

          <div className="kpi-card" style={{ padding: '16px' }}>
            <span className="kpi-label">Status Caixa Gmail</span>
            <span
              style={{
                fontSize: '0.96rem',
                fontWeight: 800,
                color: painel?.gmailStatus.autorizado
                  ? 'var(--ok)'
                  : 'var(--warn)',
              }}
            >
              {painel?.gmailStatus.autorizado
                ? painel.gmailStatus.email || 'Conectado'
                : 'Aguardando Autorização'}
            </span>
            <span style={{ fontSize: '0.78rem', color: 'var(--ink-500)' }}>
              {painel?.proximaVerificacaoEm
                ? `Próxima: ${formatarDataHora(painel.proximaVerificacaoEm)}`
                : `Última: ${formatarDataHora(painel?.ultimaVerificacaoEm)}`}
            </span>
          </div>
        </div>
      </div>

      {/* Área de Abas (Modern Web Guidance: tablist sem quebra de linha + sublinhado ::after) */}
      <div
        className="surface-card"
        style={{ padding: 0, overflow: 'hidden' }}
      >
        <div
          role="tablist"
          aria-label="Seções do Arquivo Geral"
          className="tablist-scroll"
          style={{ padding: '6px 16px 0' }}
        >
          {ABAS.map((aba, idx) => {
            const selecionada = abaAtiva === aba.id;
            return (
              <button
                key={aba.id}
                ref={(el) => {
                  tabRefs.current[aba.id] = el;
                }}
                id={`tab-${aba.id}`}
                type="button"
                role="tab"
                aria-selected={selecionada}
                tabIndex={selecionada ? 0 : -1}
                className="tab-btn"
                onClick={() => setAbaAtiva(aba.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
              >
                <span>{aba.rotulo}</span>
                {aba.id === 'relatorio' && (
                  <span className="badge badge-neutral mono">
                    {painel?.itensArquivados.length ?? 0}
                  </span>
                )}
                {aba.id === 'pastas' && (
                  <span className="badge badge-neutral mono">
                    {painel?.pastasCriadas.length ?? 0}
                  </span>
                )}
                {aba.id === 'memoria' && (
                  <span className="badge badge-neutral mono">
                    {painel?.memoriaIA.length ?? 0}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* ABA 1: RELATÓRIO DE ARQUIVOS SALVOS */}
        <div
          role="tabpanel"
          aria-labelledby="tab-relatorio"
          hidden={abaAtiva !== 'relatorio'}
        >
          <div
            style={{
              padding: '22px 24px',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '12px',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <input
                type="search"
                className="input"
                style={{ flex: '1 1 280px', maxWidth: '460px' }}
                placeholder="Filtrar por nome do arquivo, pasta do Drive, assunto ou tipo..."
                aria-label="Filtrar arquivos arquivados"
                value={buscaRelatorio}
                onChange={(e) => setBuscaRelatorio(e.target.value)}
              />
              <select
                className="select"
                style={{ width: 'auto', minWidth: '210px' }}
                aria-label="Filtrar por método de classificação"
                value={filtroMetodo}
                onChange={(e) => setFiltroMetodo(e.target.value)}
              >
                <option value="TODOS">Todos os métodos</option>
                <option value="REGRA_EXATA">Regra Oficial</option>
                <option value="GEMINI_IA">IA Gemini</option>
                <option value="MEMORIA_IA">Memória da IA</option>
                <option value="ENSINADO_HUMANO">Ensinado Manualmente</option>
              </select>
            </div>

            {itensFiltrados.length === 0 ? (
              <div
                style={{
                  padding: '32px 20px',
                  textAlign: 'center',
                  background: 'var(--bg-subtle)',
                  borderRadius: '14px',
                  border: '1px dashed var(--border-strong)',
                  color: 'var(--ink-500)',
                }}
              >
                Nenhum arquivo arquivado encontrado neste filtro. Assim que um
                e-mail com anexo chegar em{' '}
                <strong>arquivo@camaraitapoa.sc.gov.br</strong> (ou você enviar
                um documento na aba &ldquo;Testar Classificador&rdquo;), o
                relatório aparecerá aqui com o link exato da pasta do Drive.
              </div>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label="Relatório de arquivos salvos no Google Drive"
                className="table-region"
              >
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Data / Hora</th>
                      <th>Arquivo Recebido</th>
                      <th>Classificação</th>
                      <th>Pasta Salva no Google Drive</th>
                      <th>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {itensFiltrados.map((item) => (
                      <tr key={item.id}>
                        <td
                          data-label="Data"
                          className="mono"
                          style={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}
                        >
                          {formatarDataHora(item.criadoEm)}
                        </td>
                        <td data-label="Arquivo" style={{ maxWidth: '300px' }}>
                          <a
                            href={item.fileUrlDrive}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              fontWeight: 700,
                              color: 'var(--ink-900)',
                              textDecoration: 'none',
                              wordBreak: 'break-word',
                            }}
                          >
                            {item.nomeArquivo} ↗
                          </a>
                          <div
                            style={{
                              fontSize: '0.76rem',
                              color: 'var(--ink-500)',
                              marginTop: '2px',
                            }}
                          >
                            Assunto: {item.assuntoEmail || '(sem assunto)'}
                          </div>
                        </td>
                        <td data-label="Tipo">
                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '4px',
                              alignItems: 'flex-start',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                flexWrap: 'wrap',
                                gap: '6px',
                                alignItems: 'center',
                              }}
                            >
                              {renderMetodoBadge(item.metodoClassificacao)}
                              <span
                                className="mono"
                                style={{
                                  fontSize: '0.75rem',
                                  fontWeight: 700,
                                  color: 'var(--ink-700)',
                                }}
                              >
                                {item.categoria}
                              </span>
                            </div>
                            <span
                              style={{
                                fontSize: '0.76rem',
                                color: 'var(--ink-500)',
                              }}
                            >
                              {item.justificativa}
                            </span>
                          </div>
                        </td>
                        <td data-label="Pasta Drive">
                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '4px',
                              alignItems: 'flex-start',
                            }}
                          >
                            <a
                              href={`https://drive.google.com/drive/folders/${item.folderIdDrive}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{
                                color: 'var(--emerald-700)',
                                fontWeight: 700,
                                fontSize: '0.84rem',
                                textDecoration: 'none',
                                wordBreak: 'break-word',
                              }}
                            >
                              📁 {item.caminhoPastaDrive} ↗
                            </a>
                            {item.pastaNovaCriada && (
                              <span className="badge badge-warn">
                                + Nova Pasta Criada
                              </span>
                            )}
                          </div>
                        </td>
                        <td data-label="Ações">
                          <div style={{ display: 'flex', gap: '6px' }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => abrirModalMoverEEnsinar(item)}
                            >
                              Mover / Ensinar IA
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* ABA 2: PASTAS CRIADAS NO GOOGLE DRIVE */}
        <div
          role="tabpanel"
          aria-labelledby="tab-pastas"
          hidden={abaAtiva !== 'pastas'}
        >
          <div
            style={{
              padding: '22px 24px',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <p style={{ fontSize: '0.86rem', color: 'var(--ink-500)' }}>
              Histórico completo de todas as subpastas anuais ou temáticas (como{' '}
              <code>PLO 83-2026</code>, <code>Escola do Legislativo/2026/camara mirim</code>{' '}
              ou processos administrativos novos) criadas automaticamente no
              Google Drive durante o arquivamento.
            </p>

            {(painel?.pastasCriadas.length ?? 0) === 0 ? (
              <div
                style={{
                  padding: '28px 20px',
                  textAlign: 'center',
                  background: 'var(--bg-subtle)',
                  borderRadius: '14px',
                  border: '1px dashed var(--border-strong)',
                  color: 'var(--ink-500)',
                }}
              >
                Nenhuma pasta nova precisou ser criada ainda (os documentos
                arquivados usaram pastas já existentes).
              </div>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label="Relatório de pastas criadas no Google Drive"
                className="table-region"
              >
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Criada em</th>
                      <th>Caminho Completo da Nova Pasta</th>
                      <th>Categoria</th>
                      <th>Originada pelo Arquivo</th>
                      <th>Abrir</th>
                    </tr>
                  </thead>
                  <tbody>
                    {painel?.pastasCriadas.map((p) => (
                      <tr key={p.id}>
                        <td
                          data-label="Data"
                          className="mono"
                          style={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}
                        >
                          {formatarDataHora(p.criadoEm)}
                        </td>
                        <td
                          data-label="Caminho"
                          style={{ fontWeight: 700, color: 'var(--emerald-700)' }}
                        >
                          📁 {p.caminhoCompleto}
                        </td>
                        <td data-label="Categoria" className="mono">
                          {p.categoria}
                        </td>
                        <td
                          data-label="Arquivo"
                          style={{ fontSize: '0.82rem', color: 'var(--ink-700)' }}
                        >
                          {p.motivoArquivo}
                        </td>
                        <td data-label="Abrir">
                          <a
                            href={`https://drive.google.com/drive/folders/${p.folderId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-secondary btn-sm"
                          >
                            Abrir no Drive ↗
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* ABA 3: MEMÓRIA DE DECISÕES DA IA */}
        <div
          role="tabpanel"
          aria-labelledby="tab-memoria"
          hidden={abaAtiva !== 'memoria'}
        >
          <div
            style={{
              padding: '22px 24px',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <div
              style={{
                padding: '14px 16px',
                borderRadius: '12px',
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border)',
                fontSize: '0.85rem',
                color: 'var(--ink-700)',
              }}
            >
              <strong>Como funciona a Memória da IA:</strong> Sempre que um
              documento fora das 20 regras fixas é classificado pela IA Gemini
              com alta confiança — ou quando você clica em{' '}
              <strong>&ldquo;Mover / Ensinar IA&rdquo;</strong> em qualquer
              arquivo do relatório — o padrão de palavras-chave e a pasta
              escolhida ficam gravados aqui. Assim, documentos parecidos que
              chegarem nas próximas semanas serão arquivados exatamente na mesma
              pasta.
            </div>

            {(painel?.memoriaIA.length ?? 0) === 0 ? (
              <div
                style={{
                  padding: '28px 20px',
                  textAlign: 'center',
                  background: 'var(--bg-subtle)',
                  borderRadius: '14px',
                  border: '1px dashed var(--border-strong)',
                  color: 'var(--ink-500)',
                }}
              >
                A memória da IA ainda está vazia. Ela será preenchida
                automaticamente conforme documentos atípicos forem analisados
                ou quando você usar o botão &ldquo;Mover / Ensinar IA&rdquo;.
              </div>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label="Memória persistente de decisões da IA"
                className="table-region"
              >
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Origem</th>
                      <th>Tipo / Documento Exemplo</th>
                      <th>Palavras-Chave</th>
                      <th>Pasta Destino Memorizada</th>
                      <th>Usos</th>
                      <th>Ação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {painel?.memoriaIA.map((m) => (
                      <tr key={m.id}>
                        <td data-label="Origem">
                          {m.origem === 'ENSINADO_HUMANO' ? (
                            <span
                              className="badge"
                              style={{
                                background: '#eff6ff',
                                color: '#1d4ed8',
                                borderColor: '#bfdbfe',
                              }}
                            >
                              Ensinado por Você
                            </span>
                          ) : (
                            <span
                              className="badge"
                              style={{
                                background: '#f5f3ff',
                                color: '#6d28d9',
                                borderColor: '#ddd6fe',
                              }}
                            >
                              Aprendido pela IA
                            </span>
                          )}
                        </td>
                        <td data-label="Descrição">
                          <div style={{ fontWeight: 700 }}>
                            {m.descricaoTipo}
                          </div>
                          <div
                            style={{
                              fontSize: '0.76rem',
                              color: 'var(--ink-500)',
                            }}
                          >
                            Ex.: {m.exemploArquivo}
                          </div>
                        </td>
                        <td
                          data-label="Palavras-Chave"
                          className="mono"
                          style={{ fontSize: '0.78rem', color: 'var(--ink-700)' }}
                        >
                          {m.palavrasChave}
                        </td>
                        <td
                          data-label="Pasta Destino"
                          style={{
                            fontWeight: 700,
                            color: 'var(--emerald-700)',
                            fontSize: '0.84rem',
                          }}
                        >
                          📁 {m.caminhoDestinoTemplate}
                        </td>
                        <td data-label="Usos" className="mono">
                          {m.vezesUsado}x
                        </td>
                        <td data-label="Ação">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => excluirMemoria(m.id)}
                          >
                            Remover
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

        {/* ABA 4: TESTAR CLASSIFICADOR & CONFIGURAÇÕES */}
        <div
          role="tabpanel"
          aria-labelledby="tab-config"
          hidden={abaAtiva !== 'config'}
        >
          <div
            style={{
              padding: '22px 24px',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
              gap: '20px',
            }}
          >
            {/* Card 1: Testar e Arquivar um Documento Agora */}
            <form
              onSubmit={testarUploadClassificador}
              style={{
                padding: '20px',
                borderRadius: '14px',
                border: '1px solid var(--border)',
                background: 'var(--bg-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
              }}
            >
              <div>
                <h3 style={{ fontSize: '1rem', fontWeight: 800 }}>
                  Testar e Arquivar Documento Agora (.pdf / .odt)
                </h3>
                <p
                  style={{
                    fontSize: '0.82rem',
                    color: 'var(--ink-500)',
                    marginTop: '3px',
                  }}
                >
                  Envie qualquer PDF ou ODT para testar a classificação
                  inteligente: o arquivo já será salvo na pasta oficial correta
                  do Google Drive e registrado no relatório.
                </p>
              </div>

              <div className="field">
                <label htmlFor="arquivo-teste-input">
                  Documento (.pdf, .odt, .docx)
                </label>
                <input
                  id="arquivo-teste-input"
                  type="file"
                  accept=".pdf,.odt,.docx,.doc,.xlsx,.ods,.txt"
                  className="input"
                  onChange={(e) =>
                    setArquivoTeste(e.target.files?.[0] || null)
                  }
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="assunto-teste-input">
                  Assunto do E-mail (opcional, ajuda no contexto)
                </label>
                <input
                  id="assunto-teste-input"
                  type="text"
                  className="input"
                  placeholder="Ex.: Encaminha Parecer PLO 83/2026 ou Compra Direta 18/2026"
                  value={assuntoTeste}
                  onChange={(e) => setAssuntoTeste(e.target.value)}
                />
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                disabled={enviandoTeste || !arquivoTeste}
              >
                {enviandoTeste
                  ? 'Lendo Conteúdo, Classificando e Salvando...'
                  : 'Classificar e Salvar no Google Drive'}
              </button>
            </form>

            {/* Card 2: Ajustes da Automação & Chave IA */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '16px',
              }}
            >
              <form
                onSubmit={salvarDataCorte}
                style={{
                  padding: '18px',
                  borderRadius: '14px',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <h3 style={{ fontSize: '0.95rem', fontWeight: 800 }}>
                  Processar E-mails Recebidos a Partir de
                </h3>
                <p style={{ fontSize: '0.8rem', color: 'var(--ink-500)' }}>
                  Evita reprocessar milhares de e-mails antigos já arquivados
                  em anos anteriores. Você pode retroceder essa data se quiser
                  reprocessar os e-mails dos últimos dias.
                </p>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <input
                    type="datetime-local"
                    className="input mono"
                    style={{ flex: '1 1 200px' }}
                    aria-label="Data e hora inicial de leitura"
                    value={dataCorteInput}
                    onChange={(e) => setDataCorteInput(e.target.value)}
                    required
                  />
                  <button
                    type="submit"
                    className="btn btn-secondary"
                    disabled={salvandoDataCorte}
                  >
                    {salvandoDataCorte ? 'Salvando...' : 'Atualizar Data'}
                  </button>
                </div>
              </form>

              <form
                onSubmit={salvarChaveGemini}
                style={{
                  padding: '18px',
                  borderRadius: '14px',
                  border: '1px solid var(--border)',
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
                    gap: '8px',
                  }}
                >
                  <h3 style={{ fontSize: '0.95rem', fontWeight: 800 }}>
                    Chave de API Gemini (Google AI)
                  </h3>
                  {painel?.geminiAtiva ? (
                    <span className="badge badge-ok">Configurada na VPS</span>
                  ) : (
                    <span className="badge badge-warn">Pendente</span>
                  )}
                </div>
                <p style={{ fontSize: '0.8rem', color: 'var(--ink-500)' }}>
                  Usada para ler o texto interno de documentos fora do padrão e
                  escolher a melhor pasta temática do Google Drive.
                </p>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <input
                    type="password"
                    className="input mono"
                    style={{ flex: '1 1 200px' }}
                    placeholder={
                      painel?.geminiAtiva
                        ? '•••••••••••••••••••••••• (substituir chave)'
                        : 'AIzaSy...'
                    }
                    aria-label="Chave API Gemini"
                    autoComplete="off"
                    value={geminiKeyInput}
                    onChange={(e) => setGeminiKeyInput(e.target.value)}
                    required
                  />
                  <button
                    type="submit"
                    className="btn btn-secondary"
                    disabled={salvandoGeminiKey || !geminiKeyInput.trim()}
                  >
                    {salvandoGeminiKey ? 'Salvando...' : 'Salvar Chave'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>

      {/* Modal Nativo <dialog> (Modern Web Guidance: sem role/aria-modal redundantes, h1 rotulado por aria-labelledby) */}
      <dialog
        ref={dialogMoverRef}
        aria-labelledby="titulo-modal-mover-ia"
        {...({ closedby: 'any' } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      >
        <div className="dialog-body">
          <div className="dialog-header">
            <div>
              <h1 id="titulo-modal-mover-ia" className="dialog-title">
                Mover Arquivo no Drive &amp; Ensinar IA
              </h1>
              {itemEmEdicao && (
                <p
                  style={{
                    fontSize: '0.82rem',
                    color: 'var(--ink-500)',
                    marginTop: '4px',
                    wordBreak: 'break-word',
                  }}
                >
                  Arquivo: <strong>{itemEmEdicao.nomeArquivo}</strong>
                </p>
              )}
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              aria-label="Fechar janela"
              onClick={fecharModalMover}
            >
              ✕
            </button>
          </div>

          <form
            onSubmit={confirmarMoverEEnsinar}
            style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
          >
            <div className="field">
              <label htmlFor="select-pasta-catalogo">
                Escolher Pasta Oficial do Catálogo do Drive
              </label>
              <select
                id="select-pasta-catalogo"
                className="select"
                value={pastaCatalogoSelecionada}
                onChange={(e) => setPastaCatalogoSelecionada(e.target.value)}
              >
                <option value="">— Selecione uma pasta oficial —</option>
                {(painel?.catalogoPastas || []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.caminho}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="input-link-pasta-drive">
                Ou colar Link / ID de qualquer outra pasta do Google Drive
              </label>
              <span className="hint">
                Se preenchido, substitui a seleção acima.
              </span>
              <input
                id="input-link-pasta-drive"
                type="text"
                className="input mono"
                placeholder="https://drive.google.com/drive/folders/..."
                value={pastaLinkPersonalizado}
                onChange={(e) => setPastaLinkPersonalizado(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="input-subpastas-extras">
                Subpastas internas (criadas automaticamente se não existirem)
              </label>
              <span className="hint">
                Ex.: <code>2026</code> ou <code>2026/Dispensa 14-2026</code>
              </span>
              <input
                id="input-subpastas-extras"
                type="text"
                className="input"
                placeholder="Opcional: 2026/Subpasta"
                value={subpastasExtras}
                onChange={(e) => setSubpastasExtras(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="input-categoria-ia">Nome da Categoria</label>
              <input
                id="input-categoria-ia"
                type="text"
                className="input mono"
                value={categoriaPersonalizada}
                onChange={(e) => setCategoriaPersonalizada(e.target.value)}
              />
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px',
                padding: '12px',
                borderRadius: '10px',
                background: 'var(--emerald-soft)',
                border: '1px solid var(--emerald-border)',
                cursor: 'pointer',
                fontSize: '0.84rem',
              }}
            >
              <input
                type="checkbox"
                checked={memorizarPadrao}
                onChange={(e) => setMemorizarPadrao(e.target.checked)}
                style={{ marginTop: '3px' }}
              />
              <span>
                <strong>Memorizar decisão na IA:</strong> arquivar
                automaticamente futuros documentos parecidos nesta mesma
                estrutura de pasta (substituindo o ano automaticamente).
              </span>
            </label>

            {memorizarPadrao && (
              <div className="field">
                <label htmlFor="input-desc-memoria">
                  Descrição desta regra na Memória da IA
                </label>
                <input
                  id="input-desc-memoria"
                  type="text"
                  className="input"
                  value={descricaoMemoria}
                  onChange={(e) => setDescricaoMemoria(e.target.value)}
                />
              </div>
            )}

            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '10px',
                marginTop: '6px',
              }}
            >
              <button
                type="button"
                className="btn btn-secondary"
                onClick={fecharModalMover}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={salvandoMovimentacao}
              >
                {salvandoMovimentacao
                  ? 'Movendo no Drive...'
                  : 'Mover no Drive & Salvar'}
              </button>
            </div>
          </form>
        </div>
      </dialog>
    </div>
  );
}
