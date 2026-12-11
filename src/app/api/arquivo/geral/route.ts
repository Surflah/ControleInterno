import { NextRequest, NextResponse } from 'next/server';
import { auditarAcao, exigirSessaoServidor } from '@/lib/auth-server';
import {
  concluirAutorizacaoOAuthComCodigoOuUrl,
  gerarUrlAutorizacaoGmailEDrive,
} from '@/services/google-drive';
import {
  arquivarUploadAvulsoArquivoGeral,
  definirAutomacaoArquivoGeralAtiva,
  definirDataCorteInicialArquivoGeral,
  executarCicloArquivamentoAutomaticoGmail,
  iniciarDaemonArquivoGeral,
  moverItemEEnsinarIA,
  obterPainelArquivoGeral,
} from '@/services/arquivo-geral-daemon';
import {
  removerMemoriaIAArquivoGeral,
  salvarSegredoInterno,
} from '@/services/db';

export async function GET() {
  try {
    await exigirSessaoServidor();
    const painel = await obterPainelArquivoGeral();
    return NextResponse.json({ ok: true, ...painel });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Erro ao carregar Arquivo Geral.';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: msg === 'NAO_AUTENTICADO' ? 401 : 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessao = await exigirSessaoServidor();
    const contentType = req.headers.get('content-type') || '';

    // Upload direto para testar/arquivar um PDF/ODT com o classificador + IA
    if (contentType.includes('multipart/form-data')) {
      const fd = await req.formData();
      const file = fd.get('file');
      const assunto = String(fd.get('assunto') || '').trim();
      if (!file || !(file instanceof File)) {
        return NextResponse.json(
          { ok: false, error: 'Selecione um arquivo (.pdf, .odt, .docx, etc.).' },
          { status: 400 }
        );
      }

      const buffer = Buffer.from(await file.arrayBuffer());
      const item = await arquivarUploadAvulsoArquivoGeral({
        nomeArquivo: file.name,
        mimeType: file.type || 'application/octet-stream',
        buffer,
        assuntoContexto: assunto || undefined,
        usuario: sessao.username,
      });

      await auditarAcao({
        usuario: sessao.username,
        modulo: 'ARQUIVO_GERAL_IA',
        acao: 'ARQUIVO_CLASSIFICADO_MANUAL',
        detalhes: `${item.nomeArquivo} -> ${item.caminhoPastaDrive} (${item.metodoClassificacao})`,
      });

      const painel = await obterPainelArquivoGeral();
      return NextResponse.json({ ok: true, item, ...painel });
    }

    const body = await req.json();
    const action = String(body.action || '');

    if (action === 'GERAR_URL_OAUTH_GMAIL') {
      const authUrl = gerarUrlAutorizacaoGmailEDrive();
      return NextResponse.json({ ok: true, authUrl });
    }

    if (action === 'CONCLUIR_OAUTH_GMAIL') {
      const codigoOuUrl = String(body.codigoOuUrl || '');
      const info = await concluirAutorizacaoOAuthComCodigoOuUrl(codigoOuUrl);
      definirAutomacaoArquivoGeralAtiva(true);
      iniciarDaemonArquivoGeral();

      await auditarAcao({
        usuario: sessao.username,
        modulo: 'ARQUIVO_GERAL_IA',
        acao: 'GMAIL_OAUTH_AUTORIZADO',
        detalhes: `Conta autorizada: ${info.email || 'arquivo@camaraitapoa.sc.gov.br'}`,
      });

      // Dispara a primeira verificação em segundo plano para responder na hora sem timeout no navegador
      void executarCicloArquivamentoAutomaticoGmail({
        origem: 'POS_AUTORIZACAO',
      }).catch((err) => {
        console.error('Erro no ciclo pós-autorização Gmail:', err);
      });
      const painel = await obterPainelArquivoGeral();
      return NextResponse.json({
        ok: true,
        iniciouEmSegundoPlano: true,
        ...painel,
      });
    }

    if (action === 'EXECUTAR_VERIFICACAO_AGORA') {
      const resultadoCiclo = await executarCicloArquivamentoAutomaticoGmail({
        origem: 'DISPARO_PAINEL',
        maxMensagens: 25,
      });
      const painel = await obterPainelArquivoGeral();
      return NextResponse.json({ ok: true, resultadoCiclo, ...painel });
    }

    if (action === 'ALTERAR_STATUS_AUTOMACAO') {
      const ativa = Boolean(body.ativa);
      definirAutomacaoArquivoGeralAtiva(ativa);
      await auditarAcao({
        usuario: sessao.username,
        modulo: 'ARQUIVO_GERAL_IA',
        acao: ativa ? 'AUTOMACAO_ATIVADA' : 'AUTOMACAO_PAUSADA',
      });
      const painel = await obterPainelArquivoGeral();
      return NextResponse.json({ ok: true, ...painel });
    }

    if (action === 'DEFINIR_DATA_CORTE') {
      const dataCorte = String(body.dataCorte || '');
      definirDataCorteInicialArquivoGeral(dataCorte);
      await auditarAcao({
        usuario: sessao.username,
        modulo: 'ARQUIVO_GERAL_IA',
        acao: 'DATA_CORTE_ATUALIZADA',
        detalhes: dataCorte,
      });
      const painel = await obterPainelArquivoGeral();
      return NextResponse.json({ ok: true, ...painel });
    }

    if (action === 'SALVAR_GEMINI_KEY') {
      const chave = String(body.geminiKey || '').trim();
      if (chave.length < 15) {
        return NextResponse.json(
          { ok: false, error: 'Informe uma chave de API Gemini válida.' },
          { status: 400 }
        );
      }
      salvarSegredoInterno('GEMINI_API_KEY_SECRET', chave);
      await auditarAcao({
        usuario: sessao.username,
        modulo: 'ARQUIVO_GERAL_IA',
        acao: 'GEMINI_KEY_ATUALIZADA',
      });
      const painel = await obterPainelArquivoGeral();
      return NextResponse.json({ ok: true, ...painel });
    }

    if (action === 'MOVER_E_ENSINAR_IA') {
      await moverItemEEnsinarIA({
        itemId: Number(body.itemId),
        novoBaseFolderIdOuLink: String(body.novoBaseFolderIdOuLink || ''),
        subpastasExtras: body.subpastasExtras
          ? String(body.subpastasExtras)
          : undefined,
        categoriaPersonalizada: body.categoriaPersonalizada
          ? String(body.categoriaPersonalizada)
          : undefined,
        descricaoPadraoMemoria: body.descricaoPadraoMemoria
          ? String(body.descricaoPadraoMemoria)
          : undefined,
        memorizarParaFuturos: body.memorizarParaFuturos !== false,
      });

      await auditarAcao({
        usuario: sessao.username,
        modulo: 'ARQUIVO_GERAL_IA',
        acao: 'ITEM_MOVIDO_IA_ENSINADA',
        detalhes: `Item #${body.itemId} reclassificado e memorizado`,
      });

      const painel = await obterPainelArquivoGeral();
      return NextResponse.json({ ok: true, ...painel });
    }

    if (action === 'REMOVER_MEMORIA_IA') {
      removerMemoriaIAArquivoGeral(Number(body.id));
      const painel = await obterPainelArquivoGeral();
      return NextResponse.json({ ok: true, ...painel });
    }

    return NextResponse.json(
      { ok: false, error: 'Ação desconhecida.' },
      { status: 400 }
    );
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Erro ao processar operação no Arquivo Geral.';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: msg === 'NAO_AUTENTICADO' ? 401 : 400 }
    );
  }
}
