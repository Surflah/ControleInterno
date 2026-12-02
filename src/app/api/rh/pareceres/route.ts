import { NextRequest, NextResponse } from 'next/server';
import { auditarAcao, exigirSessaoServidor } from '@/lib/auth-server';
import {
  emitirParecerRH,
  obterEstadoInicialParecerRH,
  PastaAnoNaoConfiguradaError,
} from '@/services/parecer-rh';
import { extrairIdPastaDrive } from '@/lib/text-utils';
import { validarPastaDrive } from '@/services/google-drive';
import { definirSequencialAnoForcado, salvarPastaAnoParecer } from '@/services/db';
import type { TipoParecerRH } from '@/core/types';

export async function GET() {
  try {
    await exigirSessaoServidor();
    const estado = await obterEstadoInicialParecerRH();
    return NextResponse.json({ ok: true, ...estado });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao carregar pareceres.';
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

    // Ação auxiliar: configurar/atualizar pasta do ano sem emitir parecer
    if (body.action === 'CONFIGURAR_PASTA_ANO') {
      const ano = Number(body.ano || new Date().getFullYear());
      const rawUrl = String(body.pastaLinkOuId || '');
      const folderId = extrairIdPastaDrive(rawUrl);
      if (!folderId) {
        return NextResponse.json(
          { ok: false, error: 'Informe um link ou ID válido de pasta do Google Drive.' },
          { status: 400 }
        );
      }
      const pastaInfo = await validarPastaDrive(folderId);
      salvarPastaAnoParecer(ano, pastaInfo.id, pastaInfo.name, sessao.username);
      await auditarAcao({
        usuario: sessao.username,
        modulo: 'PARECER_RH',
        acao: 'PASTA_ANO_CONFIGURADA',
        detalhes: `Ano ${ano} -> ${pastaInfo.name} (${pastaInfo.id})`,
      });
      const estado = await obterEstadoInicialParecerRH();
      return NextResponse.json({ ok: true, pastaInfo, ...estado });
    }

    // Ação auxiliar: ajustar contador anual manualmente se necessário
    if (body.action === 'AJUSTAR_NUMERACAO_ANO') {
      const ano = Number(body.ano || new Date().getFullYear());
      const proximoDesejado = Number(body.proximoNumero || 1);
      if (Number.isNaN(proximoDesejado) || proximoDesejado < 1) {
        return NextResponse.json(
          { ok: false, error: 'Informe um número sequencial válido (>= 1).' },
          { status: 400 }
        );
      }
      definirSequencialAnoForcado(ano, proximoDesejado - 1);
      await auditarAcao({
        usuario: sessao.username,
        modulo: 'PARECER_RH',
        acao: 'NUMERACAO_AJUSTADA',
        detalhes: `Próximo número de ${ano} ajustado para ${String(proximoDesejado).padStart(2, '0')}-${ano}`,
      });
      const estado = await obterEstadoInicialParecerRH();
      return NextResponse.json({ ok: true, ...estado });
    }

    // Emissão de Parecer Nomeação / Exoneração
    const tipo: TipoParecerRH =
      body.tipo === 'EXONERACAO' ? 'EXONERACAO' : 'NOMEACAO';
    const nome = String(body.nome || '');
    const cpf = String(body.cpf || '');
    const cargo = body.cargo ? String(body.cargo) : '';
    const sequencialManual = body.sequencialManual
      ? Number(body.sequencialManual)
      : undefined;
    const pastaAnoLinkOuId = body.pastaAnoLinkOuId
      ? String(body.pastaAnoLinkOuId)
      : undefined;

    const parecer = await emitirParecerRH({
      nome,
      cpf,
      tipo,
      cargo,
      sequencialManual,
      pastaAnoLinkOuId,
      usuario: sessao.username,
    });

    await auditarAcao({
      usuario: sessao.username,
      modulo: 'PARECER_RH',
      acao: 'PARECER_EMITIDO',
      detalhes: `${parecer.numero} • ${parecer.tipo} • ${parecer.nomeServidor} (${parecer.cpf})`,
    });

    const estado = await obterEstadoInicialParecerRH();
    return NextResponse.json({ ok: true, parecer, ...estado });
  } catch (err) {
    if (err instanceof PastaAnoNaoConfiguradaError) {
      return NextResponse.json(
        {
          ok: false,
          code: 'YEAR_FOLDER_REQUIRED',
          ano: err.ano,
          error: err.message,
        },
        { status: 428 }
      );
    }
    const msg = err instanceof Error ? err.message : 'Erro ao emitir parecer.';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: msg === 'NAO_AUTENTICADO' ? 401 : 400 }
    );
  }
}
