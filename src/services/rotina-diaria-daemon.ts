import {
  listarRelatoriosAprovadosAgendados,
  obterRelatorioDiarioPorData,
  obterSegredoInterno,
  salvarSegredoInterno,
} from '@/services/db';
import { sincronizarAlertasDiarias } from '@/services/diarias-monitor';
import { executarTriagemEmailsIA } from '@/services/email-alertas-monitor';
import {
  enviarRelatorioAoGoogleForms,
  gerarOuAtualizarRascunhoRelatorioDiario,
  isModoRecessoGeralAtivo,
  isModoRecessoParlamentarAtivo,
  obterDataAtualSP,
  verificarEManterSessaoGoogleForms,
} from '@/services/relatorio-diario';

interface RotinaDaemonState {
  timer: ReturnType<typeof setInterval> | null;
  executandoSlot: boolean;
  ultimaTriagemEm: string | null;
  ultimoSlotTriagemKey: string | null;
  ultimoSlotRelatorioKey: string | null;
  ultimoKeepAliveFormsMs: number;
}

const g = globalThis as unknown as { __uciRotinaDiariaDaemon?: RotinaDaemonState };
if (!g.__uciRotinaDiariaDaemon) {
  g.__uciRotinaDiariaDaemon = {
    timer: null,
    executandoSlot: false,
    ultimaTriagemEm: null,
    ultimoSlotTriagemKey: null,
    ultimoSlotRelatorioKey: null,
    ultimoKeepAliveFormsMs: 0,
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
    // 1) Verifica se existe algum relatório diário já APROVADO aguardando o horário quebrado de envio
    const agendados = listarRelatoriosAprovadosAgendados();
    for (const rel of agendados) {
      if (!rel.horarioAgendadoIso) continue;
      const alvoMs = Date.parse(rel.horarioAgendadoIso);
      if (!Number.isNaN(alvoMs) && agora.getTime() >= alvoMs) {
        try {
          await enviarRelatorioAoGoogleForms(rel.id);
        } catch (err) {
          console.error(`Erro no envio agendado do relatório ${rel.dataIso}:`, err);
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

    // 4) Keep-alive leve da sessão Google Forms a cada 35 min (08:00–21:30, Seg–Sex)
    if (
      minutosAgora >= 8 * 60 &&
      minutosAgora <= 21 * 60 + 30 &&
      agora.getTime() - (st.ultimoKeepAliveFormsMs || 0) >= 35 * 60_000
    ) {
      st.ultimoKeepAliveFormsMs = agora.getTime();
      try {
        await verificarEManterSessaoGoogleForms();
      } catch (err) {
        console.error('Erro no keep-alive da sessão Google Forms:', err);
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
