import {
  listarRelatoriosAprovadosAgendados,
  obterRelatorioDiarioPorData,
  obterSegredoInterno,
  salvarSegredoInterno,
} from '@/services/db';
import { sincronizarAlertasDiarias } from '@/services/diarias-monitor';
import { executarTriagemEmailsIA } from '@/services/email-alertas-monitor';
import {
  gerarOuAtualizarRascunhoRelatorioDiario,
  isModoRecessoGeralAtivo,
  isModoRecessoParlamentarAtivo,
  obterDataAtualSP,
  obterStatusExtensaoChrome,
} from '@/services/relatorio-diario';
import { enviarPushParaTodosDispositivos } from '@/services/web-push';

interface RotinaDaemonState {
  timer: ReturnType<typeof setInterval> | null;
  executandoSlot: boolean;
  ultimaTriagemEm: string | null;
  ultimoSlotTriagemKey: string | null;
  ultimoSlotRelatorioKey: string | null;
  alertasOfflineEnviados: string[];
}

const g = globalThis as unknown as { __uciRotinaDiariaDaemon?: RotinaDaemonState };
if (!g.__uciRotinaDiariaDaemon) {
  g.__uciRotinaDiariaDaemon = {
    timer: null,
    executandoSlot: false,
    ultimaTriagemEm: null,
    ultimoSlotTriagemKey: null,
    ultimoSlotRelatorioKey: null,
    alertasOfflineEnviados: [],
  };
}

// 3 verificações diárias em horário comercial (Seg–Sex): 09:00, 13:30 e 16:30
const SLOTS_TRIAGEM: Array<{ hora: number; minuto: number; id: string }> = [
  { hora: 9, minuto: 0, id: '0900' },
  { hora: 13, minuto: 30, id: '1330' },
  { hora: 16, minuto: 30, id: '1630' },
];

export function obterUltimaVerificacaoAlertasEm(): string | null {
  return (
    g.__uciRotinaDiariaDaemon?.ultimaTriagemEm ||
    obterSegredoInterno('ULTIMA_VERIFICACAO_ALERTAS_EM')
  );
}

export async function executarCicloVerificacaoAlertas(): Promise<{
  diarias: Awaited<ReturnType<typeof sincronizarAlertasDiarias>>;
  emails: Awaited<ReturnType<typeof executarTriagemEmailsIA>>;
}> {
  const diarias = await sincronizarAlertasDiarias();
  const emails = await executarTriagemEmailsIA();
  const agoraIso = new Date().toISOString();
  if (g.__uciRotinaDiariaDaemon) {
    g.__uciRotinaDiariaDaemon.ultimaTriagemEm = agoraIso;
  }
  salvarSegredoInterno('ULTIMA_VERIFICACAO_ALERTAS_EM', agoraIso);
  return { diarias, emails };
}

async function tickRotinaDiaria(): Promise<void> {
  const st = g.__uciRotinaDiariaDaemon!;
  if (st.executandoSlot) return;

  // Modo Recesso Geral: pausa toda a automação (alertas, e-mails, diárias e relatório diário)
  if (isModoRecessoGeralAtivo()) return;

  const agora = new Date();
  const sp = obterDataAtualSP(agora);
  // Apenas Segunda (1) a Sexta (5)
  if (sp.diaSemana < 1 || sp.diaSemana > 5) return;

  st.executandoSlot = true;
  try {
    // 1) Lembrete inteligente: se houver relatório APROVADO aguardando > 15 min e a extensão do Chrome estiver offline, envia 1 Push para envio em 2 cliques pelo link pré-preenchido
    const agendados = listarRelatoriosAprovadosAgendados();
    const extStatus = obterStatusExtensaoChrome();
    if (!extStatus.online) {
      for (const rel of agendados) {
        if (!rel.horarioAgendadoIso) continue;
        const alvoMs = Date.parse(rel.horarioAgendadoIso);
        const keyAviso = `${rel.id}::${rel.horarioAgendadoIso}`;
        if (!Array.isArray(st.alertasOfflineEnviados)) st.alertasOfflineEnviados = [];
        if (
          !Number.isNaN(alvoMs) &&
          agora.getTime() - alvoMs >= 15 * 60_000 &&
          !st.alertasOfflineEnviados.includes(keyAviso)
        ) {
          st.alertasOfflineEnviados.push(keyAviso);
          await enviarPushParaTodosDispositivos({
            title: 'Relatório pronto — Chrome offline',
            body: `Toque para abrir o Google Forms pré-preenchido (${rel.dataIso.split('-').reverse().join('/')}) e enviar em 2 cliques.`,
            url: '/?modulo=relatorio-diario',
            tag: `relatorio-offline-${rel.dataIso}`,
          });
        }
      }
    }

    // 2) Slots das 3 verificações diárias (E-mails + Diárias 2.0): 09:00, 13:30 e 16:30
    const minutosAgora = sp.hora * 60 + sp.minuto;
    for (const slot of SLOTS_TRIAGEM) {
      const slotMin = slot.hora * 60 + slot.minuto;
      const key = `${sp.dataIso}::${slot.id}`;
      if (
        minutosAgora >= slotMin &&
        minutosAgora <= slotMin + 8 &&
        st.ultimoSlotTriagemKey !== key
      ) {
        st.ultimoSlotTriagemKey = key;
        await executarCicloVerificacaoAlertas();
      }
    }

    // 3) Geração automática da minuta do Relatório Diário (Segunda normal às 20:15; Ter–Sex ou Seg em recesso parlamentar às 16:00)
    const recessoParl = isModoRecessoParlamentarAtivo();
    const minRelatorio = sp.diaSemana === 1 && !recessoParl ? 20 * 60 + 15 : 16 * 60;
    const relKey = `${sp.dataIso}::RELATORIO`;
    if (
      minutosAgora >= minRelatorio &&
      minutosAgora <= minRelatorio + 15 &&
      st.ultimoSlotRelatorioKey !== relKey
    ) {
      st.ultimoSlotRelatorioKey = relKey;
      const existente = obterRelatorioDiarioPorData(sp.dataIso);
      if (!existente) {
        await gerarOuAtualizarRascunhoRelatorioDiario({
          dataIso: sp.dataIso,
          notificarPush: true,
        });
      }
    }
  } catch (err) {
    console.error('Erro no tick da rotina diária UCI:', err);
  } finally {
    st.executandoSlot = false;
  }
}

export function iniciarDaemonRotinaDiaria(): void {
  const st = g.__uciRotinaDiariaDaemon!;
  if (st.timer) return;

  // Verifica relógio de Brasília a cada 60s (consumo praticamente zero)
  st.timer = setInterval(() => {
    void tickRotinaDiaria();
  }, 60_000);
}
