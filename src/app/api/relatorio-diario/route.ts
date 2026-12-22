import { NextRequest, NextResponse } from 'next/server';
import { auditarAcao, exigirSessaoServidor } from '@/lib/auth-server';
import {
  adicionarNotaDiaRelatorio,
  coletarAtividadesReaisDoDia,
  limparNotasDiaRelatorio,
  listarNotasDiaRelatorio,
  listarRelatoriosDiariosRecentes,
  obterRelatorioDiarioPorData,
  obterRelatorioDiarioPorId,
  removerNotaDiaRelatorio,
  upsertRelatorioDiario,
} from '@/services/db';
import {
  definirFlagsRecesso,
  enviarRelatorioAoGoogleForms,
  gerarOuAtualizarRascunhoRelatorioDiario,
  GOOGLE_FORMS_URL,
  isModoRecessoGeralAtivo,
  isModoRecessoParlamentarAtivo,
  marcarStatusSessaoForms,
  modalidadePadraoPorDia,
  montarUrlFormularioPreenchido,
  obterDataAtualSP,
  obterDiaSemanaDeDataIso,
  obterOuCriarTokenExtensaoForms,
  obterSchemaGoogleFormsCache,
  obterStatusExtensaoChrome,
  obterStatusSessaoForms,
  regenerarTokenExtensaoForms,
  salvarCookieSessaoForms,
  sortearHorarioQuebradoDia,
  testarSessaoGoogleForms,
} from '@/services/relatorio-diario';
import type { ModalidadeJornada } from '@/core/types';

function montarEstado(dataIsoOverride?: string) {
  const hoje = obterDataAtualSP();
  const dataAlvo = dataIsoOverride || hoje.dataIso;
  const diaSemanaAlvo = obterDiaSemanaDeDataIso(dataAlvo);
  const recessoParlamentar = isModoRecessoParlamentarAtivo();
  const relatorioAtual = obterRelatorioDiarioPorData(dataAlvo);
  const sessaoForms = obterStatusSessaoForms();
  const schema = obterSchemaGoogleFormsCache();
  const modalidadeSugerida = modalidadePadraoPorDia(diaSemanaAlvo);
  const googleFormsPrefilledUrl = schema
    ? montarUrlFormularioPreenchido({
        dataIso: dataAlvo,
        modalidade: relatorioAtual?.modalidade || modalidadeSugerida,
        chefiaImediata: relatorioAtual?.chefiaImediata || 'Presidente',
        textoRelatorio: relatorioAtual?.textoRelatorio || '',
      })
    : null;

  return {
    hojeDataIso: hoje.dataIso,
    dataAlvo,
    diaSemanaAlvo,
    modalidadeSugerida,
    incluirTransmissaoSugerido: diaSemanaAlvo === 1 && !recessoParlamentar,
    incluirComissoesSugerido: diaSemanaAlvo === 2 && !recessoParlamentar,
    relatorioAtual,
    atividadesHoje: coletarAtividadesReaisDoDia(dataAlvo),
    notasDoDia: listarNotasDiaRelatorio(dataAlvo),
    historico: listarRelatoriosDiariosRecentes(30),
    recessoGeral: isModoRecessoGeralAtivo(),
    recessoParlamentar,
    sessaoFormsConfigurada: sessaoForms.configurada,
    sessaoFormsStatus: sessaoForms.status,
    sessaoFormsErro: sessaoForms.ultimoErro,
    opcoesChefia: schema?.opcoesChefia || [],
    schemaFormsCacheado: Boolean(schema),
    googleFormsPrefilledUrl,
    googleFormsUrl: GOOGLE_FORMS_URL,
    extensaoChrome: obterStatusExtensaoChrome(),
    tokenExtensao: obterOuCriarTokenExtensaoForms(),
  };
}

export async function GET(req: NextRequest) {
  try {
    await exigirSessaoServidor();
    const dataParam = req.nextUrl.searchParams.get('data') || undefined;
    return NextResponse.json({ ok: true, ...montarEstado(dataParam) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao carregar relatório diário.';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: msg === 'NAO_AUTENTICADO' ? 401 : 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessao = await exigirSessaoServidor();
    const body = await req.json();
    const action = String(body.action || '');
    const hoje = obterDataAtualSP();
    const dataIso =
      typeof body.dataIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dataIso)
        ? body.dataIso
        : hoje.dataIso;

    if (action === 'ADICIONAR_NOTA_DIA') {
      const texto = String(body.texto || '').trim();
      if (texto.length < 3) {
        return NextResponse.json(
          { ok: false, error: 'Escreva pelo menos 3 caracteres para salvar a anotação.' },
          { status: 400 }
        );
      }
      const agoraSP = obterDataAtualSP();
      const horaRegistro = `${String(agoraSP.hora).padStart(2, '0')}:${String(agoraSP.minuto).padStart(2, '0')}`;
      adicionarNotaDiaRelatorio(dataIso, horaRegistro, texto);
      return NextResponse.json({ ok: true, ...montarEstado(dataIso) });
    }

    if (action === 'REMOVER_NOTA_DIA') {
      const id = Number(body.id);
      if (id) removerNotaDiaRelatorio(id);
      return NextResponse.json({ ok: true, ...montarEstado(dataIso) });
    }

    if (action === 'LIMPAR_NOTAS_DIA') {
      limparNotasDiaRelatorio(dataIso);
      return NextResponse.json({ ok: true, ...montarEstado(dataIso) });
    }

    if (action === 'GERAR_RASCUNHO') {
      const modalidade: ModalidadeJornada | undefined =
        body.modalidade === 'Remota'
          ? 'Remota'
          : body.modalidade === 'Presencial'
            ? 'Presencial'
            : undefined;

      await gerarOuAtualizarRascunhoRelatorioDiario({
        dataIso,
        modalidade,
        chefiaImediata: body.chefiaImediata ? String(body.chefiaImediata) : undefined,
        incluirTransmissaoSessao:
          typeof body.incluirTransmissaoSessao === 'boolean'
            ? body.incluirTransmissaoSessao
            : undefined,
        incluirComissoes:
          typeof body.incluirComissoes === 'boolean' ? body.incluirComissoes : undefined,
        notasManuais:
          typeof body.notasManuais === 'string' ? body.notasManuais : undefined,
        notificarPush: false,
      });

      return NextResponse.json({ ok: true, ...montarEstado(dataIso) });
    }

    if (action === 'SALVAR_EDICAO' || action === 'APROVAR_AGENDAR') {
      const diaSemana = obterDiaSemanaDeDataIso(dataIso);
      const recessoParl = isModoRecessoParlamentarAtivo();
      const existente = obterRelatorioDiarioPorData(dataIso);
      const modalidade: ModalidadeJornada =
        body.modalidade === 'Remota' ? 'Remota' : 'Presencial';
      const texto = String(body.textoRelatorio || '').trim();
      if (action === 'APROVAR_AGENDAR' && texto.length < 15) {
        return NextResponse.json(
          { ok: false, error: 'Gere ou escreva o texto do relatório antes de aprovar.' },
          { status: 400 }
        );
      }

      const horarioAgendadoIso =
        typeof body.horarioAgendadoIso === 'string' && body.horarioAgendadoIso
          ? body.horarioAgendadoIso
          : existente?.horarioAgendadoIso ||
            sortearHorarioQuebradoDia(dataIso, diaSemana, recessoParl);

      const saved = upsertRelatorioDiario({
        dataIso,
        diaSemana,
        modalidade,
        chefiaImediata: String(body.chefiaImediata || 'Presidente').trim() || 'Presidente',
        incluirTransmissaoSessao: Boolean(body.incluirTransmissaoSessao),
        incluirComissoes: Boolean(body.incluirComissoes),
        atividadesColetadasJson:
          existente?.atividadesColetadasJson ||
          JSON.stringify(coletarAtividadesReaisDoDia(dataIso)),
        notasManuais: String(body.notasManuais || ''),
        textoRelatorio: texto,
        status:
          action === 'APROVAR_AGENDAR'
            ? 'APROVADO_AGENDADO'
            : existente?.status === 'ENVIADO'
              ? 'ENVIADO'
              : 'RASCUNHO',
        horarioAgendadoIso,
        aprovadoEm:
          action === 'APROVAR_AGENDAR' ? new Date().toISOString() : existente?.aprovadoEm,
        enviadoEm: existente?.enviadoEm ?? null,
        erroEnvio: null,
      });

      if (action === 'APROVAR_AGENDAR') {
        await auditarAcao({
          usuario: sessao.username,
          modulo: 'RELATORIO_DIARIO',
          acao: 'RELATORIO_APROVADO_AGENDADO',
          detalhes: `${dataIso} (${modalidade}) agendado para ${saved.horarioAgendadoIso}`,
        });
      }

      return NextResponse.json({ ok: true, ...montarEstado(dataIso) });
    }

    if (action === 'SORTEAR_HORARIO') {
      const diaSemana = obterDiaSemanaDeDataIso(dataIso);
      const recessoParl = isModoRecessoParlamentarAtivo();
      const novoHorario = sortearHorarioQuebradoDia(dataIso, diaSemana, recessoParl);
      const existente = obterRelatorioDiarioPorData(dataIso);
      if (existente) {
        upsertRelatorioDiario({
          ...existente,
          horarioAgendadoIso: novoHorario,
        });
      }
      return NextResponse.json({
        ok: true,
        novoHorario,
        ...montarEstado(dataIso),
      });
    }

    if (action === 'APROVAR_ENVIAR_AGORA') {
      const diaSemana = obterDiaSemanaDeDataIso(dataIso);
      const existente = obterRelatorioDiarioPorData(dataIso);
      const modalidade: ModalidadeJornada =
        body.modalidade === 'Remota' ? 'Remota' : 'Presencial';
      const texto = String(body.textoRelatorio || existente?.textoRelatorio || '').trim();
      if (texto.length < 15) {
        return NextResponse.json(
          { ok: false, error: 'Gere ou escreva o texto do relatório antes de enviar.' },
          { status: 400 }
        );
      }

      const nowIso = new Date().toISOString();
      upsertRelatorioDiario({
        dataIso,
        diaSemana,
        modalidade,
        chefiaImediata: String(body.chefiaImediata || 'Presidente').trim() || 'Presidente',
        incluirTransmissaoSessao: Boolean(body.incluirTransmissaoSessao),
        incluirComissoes: Boolean(body.incluirComissoes),
        atividadesColetadasJson:
          existente?.atividadesColetadasJson ||
          JSON.stringify(coletarAtividadesReaisDoDia(dataIso)),
        notasManuais: String(body.notasManuais || ''),
        textoRelatorio: texto,
        status: 'APROVADO_AGENDADO',
        horarioAgendadoIso: nowIso,
        aprovadoEm: nowIso,
        enviadoEm: existente?.enviadoEm ?? null,
        erroEnvio: null,
      });

      const ext = obterStatusExtensaoChrome();
      await auditarAcao({
        usuario: sessao.username,
        modulo: 'RELATORIO_DIARIO',
        acao: 'RELATORIO_FILA_IMEDIATA_EXTENSAO',
        detalhes: `${dataIso} (${modalidade}) colocado na fila imediata da extensão Chrome (online=${ext.online}).`,
      });

      return NextResponse.json({
        ok: true,
        filaExtensao: true,
        extensaoOnline: ext.online,
        ...montarEstado(dataIso),
      });
    }

    if (action === 'REGENERAR_TOKEN_EXTENSAO') {
      regenerarTokenExtensaoForms();
      await auditarAcao({
        usuario: sessao.username,
        modulo: 'RELATORIO_DIARIO',
        acao: 'TOKEN_EXTENSAO_REGENERADO',
        detalhes: 'Novo token gerado para a extensão do Chrome.',
      });
      return NextResponse.json({ ok: true, ...montarEstado(dataIso) });
    }

    if (action === 'REENVIAR_ID') {
      const id = Number(body.id);
      const existing = obterRelatorioDiarioPorId(id);
      if (!existing) {
        return NextResponse.json({ ok: false, error: 'Relatório não encontrado.' }, { status: 404 });
      }
      const rel = await enviarRelatorioAoGoogleForms(id);
      return NextResponse.json({ ok: true, enviado: rel, ...montarEstado(rel.dataIso) });
    }

    if (action === 'ATUALIZAR_RECESSO') {
      definirFlagsRecesso({
        recessoGeral:
          typeof body.recessoGeral === 'boolean' ? body.recessoGeral : undefined,
        recessoParlamentar:
          typeof body.recessoParlamentar === 'boolean'
            ? body.recessoParlamentar
            : undefined,
      });
      await auditarAcao({
        usuario: sessao.username,
        modulo: 'RELATORIO_DIARIO',
        acao: 'RECESSO_ATUALIZADO',
        detalhes: `recessoGeral=${isModoRecessoGeralAtivo()} | recessoParlamentar=${isModoRecessoParlamentarAtivo()}`,
      });
      return NextResponse.json({ ok: true, ...montarEstado(dataIso) });
    }

    if (action === 'MARCAR_ENVIADO_MANUAL') {
      const diaSemana = obterDiaSemanaDeDataIso(dataIso);
      const recessoParl = isModoRecessoParlamentarAtivo();
      const existente = obterRelatorioDiarioPorData(dataIso);
      const modalidade: ModalidadeJornada =
        body.modalidade === 'Remota'
          ? 'Remota'
          : body.modalidade === 'Presencial'
            ? 'Presencial'
            : existente?.modalidade || modalidadePadraoPorDia(diaSemana);
      const texto = String(body.textoRelatorio || existente?.textoRelatorio || '').trim();
      const nowIso = new Date().toISOString();

      upsertRelatorioDiario({
        dataIso,
        diaSemana,
        modalidade,
        chefiaImediata:
          String(body.chefiaImediata || existente?.chefiaImediata || 'Presidente').trim() ||
          'Presidente',
        incluirTransmissaoSessao:
          typeof body.incluirTransmissaoSessao === 'boolean'
            ? body.incluirTransmissaoSessao
            : existente?.incluirTransmissaoSessao ?? false,
        incluirComissoes:
          typeof body.incluirComissoes === 'boolean'
            ? body.incluirComissoes
            : existente?.incluirComissoes ?? false,
        atividadesColetadasJson:
          existente?.atividadesColetadasJson ||
          JSON.stringify(coletarAtividadesReaisDoDia(dataIso)),
        notasManuais: String(body.notasManuais ?? existente?.notasManuais ?? ''),
        textoRelatorio: texto,
        status: 'ENVIADO',
        horarioAgendadoIso:
          existente?.horarioAgendadoIso ||
          sortearHorarioQuebradoDia(dataIso, diaSemana, recessoParl),
        aprovadoEm: existente?.aprovadoEm || nowIso,
        enviadoEm: nowIso,
        erroEnvio: null,
      });

      limparNotasDiaRelatorio(dataIso);

      await auditarAcao({
        usuario: sessao.username,
        modulo: 'RELATORIO_DIARIO',
        acao: 'RELATORIO_ENVIADO_MANUAL',
        detalhes: `${dataIso} (${modalidade}) marcado como enviado manualmente.`,
      });

      return NextResponse.json({ ok: true, ...montarEstado(dataIso) });
    }

    if (action === 'SALVAR_COOKIE_FORMS') {
      const rawCookie = String(body.cookie || '');
      const teste = await testarSessaoGoogleForms(rawCookie);
      if (!teste.ok) {
        return NextResponse.json(
          { ok: false, error: teste.erro || 'Cookie inválido para o Google Forms.' },
          { status: 400 }
        );
      }
      salvarCookieSessaoForms(rawCookie);
      marcarStatusSessaoForms('OK', null);
      await auditarAcao({
        usuario: sessao.username,
        modulo: 'RELATORIO_DIARIO',
        acao: 'COOKIE_GOOGLE_FORMS_CONFIGURADO',
        detalhes: `Sessão validada (${teste.emailDetectado || 'flavio@camaraitapoa.sc.gov.br'})`,
      });
      return NextResponse.json({ ok: true, teste, ...montarEstado(dataIso) });
    }

    if (action === 'TESTAR_COOKIE_FORMS') {
      const teste = await testarSessaoGoogleForms();
      return NextResponse.json({ ok: true, teste, ...montarEstado(dataIso) });
    }

    return NextResponse.json({ ok: false, error: 'Ação inválida.' }, { status: 400 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro no relatório diário.';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: msg === 'NAO_AUTENTICADO' ? 401 : 400 }
    );
  }
}
