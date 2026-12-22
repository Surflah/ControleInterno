import { NextRequest, NextResponse } from 'next/server';
import { listarRelatoriosAprovadosAgendados } from '@/services/db';
import {
  confirmarEnvioRelatorioPelaExtensao,
  GOOGLE_FORMS_RESPONSE_URL,
  GOOGLE_FORMS_URL,
  isModoRecessoGeralAtivo,
  obterSchemaGoogleFormsCache,
  registrarErroEnvioPelaExtensao,
  registrarHeartbeatExtensaoChrome,
  salvarSchemaDeExtensao,
  validarTokenExtensaoForms,
  type SchemaGoogleFormsCache,
} from '@/services/relatorio-diario';

function extrairBearerToken(req: NextRequest): string {
  const auth = req.headers.get('authorization') || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || '';
}

function exigirTokenExtensao(req: NextRequest): boolean {
  const token = extrairBearerToken(req);
  return validarTokenExtensaoForms(token);
}

export async function GET(req: NextRequest) {
  if (!exigirTokenExtensao(req)) {
    return NextResponse.json(
      { ok: false, error: 'Token da extensão inválido ou ausente.' },
      { status: 401 }
    );
  }

  registrarHeartbeatExtensaoChrome();

  const recessoGeral = isModoRecessoGeralAtivo();
  const agoraMs = Date.now();
  const todosAgendados = recessoGeral ? [] : listarRelatoriosAprovadosAgendados();

  const pendentesParaEnvio = todosAgendados
    .filter((r) => {
      if (!r.horarioAgendadoIso) return true;
      const ms = Date.parse(r.horarioAgendadoIso);
      return Number.isNaN(ms) || agoraMs >= ms;
    })
    .map((r) => ({
      id: r.id,
      dataIso: r.dataIso,
      modalidade: r.modalidade,
      chefiaImediata: r.chefiaImediata || 'Presidente',
      textoRelatorio: r.textoRelatorio,
      horarioAgendadoIso: r.horarioAgendadoIso,
    }));

  const agendadosFuturos = todosAgendados
    .filter((r) => {
      if (!r.horarioAgendadoIso) return false;
      const ms = Date.parse(r.horarioAgendadoIso);
      return !Number.isNaN(ms) && agoraMs < ms;
    })
    .sort((a, b) => Date.parse(a.horarioAgendadoIso || '') - Date.parse(b.horarioAgendadoIso || ''))
    .map((r) => ({
      id: r.id,
      dataIso: r.dataIso,
      modalidade: r.modalidade,
      horarioAgendadoIso: r.horarioAgendadoIso,
    }));

  return NextResponse.json({
    ok: true,
    recessoGeral,
    schemaCacheado: Boolean(obterSchemaGoogleFormsCache()),
    googleFormsUrl: GOOGLE_FORMS_URL,
    googleFormsResponseUrl: GOOGLE_FORMS_RESPONSE_URL,
    pendentesParaEnvio,
    agendadosFuturos,
  });
}

export async function POST(req: NextRequest) {
  if (!exigirTokenExtensao(req)) {
    return NextResponse.json(
      { ok: false, error: 'Token da extensão inválido ou ausente.' },
      { status: 401 }
    );
  }

  try {
    const body = await req.json();
    const action = String(body.action || '');

    if (action === 'SYNC_SCHEMA') {
      const s = body.schema as Partial<SchemaGoogleFormsCache> | undefined;
      if (
        !s?.entryData ||
        !s?.entryModalidade ||
        !s?.entryChefia ||
        !s?.entryRelatorio ||
        !s?.entryAceite
      ) {
        return NextResponse.json(
          { ok: false, error: 'Schema incompleto enviado pela extensão.' },
          { status: 400 }
        );
      }
      const emailDetectado =
        typeof body.emailDetectado === 'string' ? body.emailDetectado.trim() : null;
      salvarSchemaDeExtensao(
        {
          entryData: String(s.entryData),
          entryModalidade: String(s.entryModalidade),
          entryChefia: String(s.entryChefia),
          entryRelatorio: String(s.entryRelatorio),
          entryAceite: String(s.entryAceite),
          opcoesChefia: Array.isArray(s.opcoesChefia)
            ? s.opcoesChefia.map((x) => String(x).trim()).filter(Boolean)
            : [],
          opcoesModalidade: Array.isArray(s.opcoesModalidade)
            ? s.opcoesModalidade.map((x) => String(x).trim()).filter(Boolean)
            : [],
          opcaoAceite: String(s.opcaoAceite || 'Concordo.'),
          atualizadoEm: new Date().toISOString(),
        },
        emailDetectado
      );
      return NextResponse.json({ ok: true });
    }

    if (action === 'CONFIRMAR_ENVIO') {
      const id = Number(body.id);
      if (!id) {
        return NextResponse.json({ ok: false, error: 'ID inválido.' }, { status: 400 });
      }
      const emailUsado =
        typeof body.emailUsado === 'string' ? body.emailUsado.trim() : null;
      const rel = await confirmarEnvioRelatorioPelaExtensao(id, emailUsado);
      return NextResponse.json({ ok: true, id: rel.id, status: rel.status });
    }

    if (action === 'REPORTAR_ERRO') {
      const id = Number(body.id);
      const erro = String(body.erro || 'Erro reportado pela extensão do Chrome.').slice(0, 400);
      if (!id) {
        return NextResponse.json({ ok: false, error: 'ID inválido.' }, { status: 400 });
      }
      await registrarErroEnvioPelaExtensao(id, erro);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ ok: false, error: 'Ação inválida.' }, { status: 400 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro interno no bridge da extensão.';
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
