import { NextRequest, NextResponse } from 'next/server';
import { auditarAcao, exigirSessaoServidor } from '@/lib/auth-server';
import {
  alterarSenhaUsuario,
  criarOuAtualizarUsuario,
  listarAuditLogs,
  listarPastasAnuaisParecer,
  listarUsuarios,
  listarVinculosPastasFuncionarios,
  obterTodasSettings,
  removerVinculoPastaFuncionario,
  salvarPastaAnoParecer,
  salvarSetting,
  salvarVinculoPastaFuncionario,
} from '@/services/db';
import { extrairIdPastaDrive } from '@/lib/text-utils';
import { validarPastaDrive, verificarConexaoGoogle } from '@/services/google-drive';

export async function GET() {
  try {
    await exigirSessaoServidor();
    const googleStatus = await verificarConexaoGoogle();
    return NextResponse.json({
      ok: true,
      googleStatus,
      settings: obterTodasSettings(),
      pastasAnuais: listarPastasAnuaisParecer(),
      vinculosFuncionarios: listarVinculosPastasFuncionarios(),
      usuarios: listarUsuarios(),
      auditoria: listarAuditLogs(80),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao carregar configurações.';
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

    if (action === 'SALVAR_PASTAS_BASE') {
      const idServidores = extrairIdPastaDrive(String(body.servidores || ''));
      const idVereadores = extrairIdPastaDrive(String(body.vereadores || ''));
      const idTemplate = String(body.templateDocId || '').trim();

      if (idServidores) {
        await validarPastaDrive(idServidores);
        salvarSetting('DRIVE_SERVIDORES_FOLDER_ID', idServidores);
      }
      if (idVereadores) {
        await validarPastaDrive(idVereadores);
        salvarSetting('DRIVE_VEREADORES_FOLDER_ID', idVereadores);
      }
      if (idTemplate) {
        salvarSetting('PARECER_TEMPLATE_DOC_ID', idTemplate);
      }

      await auditarAcao({
        usuario: sessao.username,
        modulo: 'ADMIN',
        acao: 'CONFIG_PASTAS_BASE',
        detalhes: 'IDs de pastas base / template atualizados',
      });
    } else if (action === 'SALVAR_PASTA_ANO') {
      const ano = Number(body.ano);
      const idPasta = extrairIdPastaDrive(String(body.pastaLinkOuId || ''));
      if (!ano || ano < 2020 || ano > 2100 || !idPasta) {
        return NextResponse.json(
          { ok: false, error: 'Informe um ano válido e o link/ID da pasta do Drive.' },
          { status: 400 }
        );
      }
      const info = await validarPastaDrive(idPasta);
      salvarPastaAnoParecer(ano, info.id, info.name, sessao.username);
      await auditarAcao({
        usuario: sessao.username,
        modulo: 'ADMIN',
        acao: 'PASTA_ANO_SALVA',
        detalhes: `Ano ${ano} -> ${info.name} (${info.id})`,
      });
    } else if (action === 'SALVAR_VINCULO_FUNCIONARIO') {
      const nome = String(body.nome || '').trim();
      const idPasta = extrairIdPastaDrive(String(body.pastaLinkOuId || ''));
      if (nome.length < 3 || !idPasta) {
        return NextResponse.json(
          { ok: false, error: 'Informe o nome do funcionário e o link/ID da pasta.' },
          { status: 400 }
        );
      }
      const info = await validarPastaDrive(idPasta);
      salvarVinculoPastaFuncionario({
        nomeExibicao: nome,
        folderId: info.id,
        origem: 'Cadastro Manual',
      });
      await auditarAcao({
        usuario: sessao.username,
        modulo: 'ADMIN',
        acao: 'VINCULO_PASTA_CRIADO',
        detalhes: `${nome} -> ${info.name} (${info.id})`,
      });
    } else if (action === 'REMOVER_VINCULO_FUNCIONARIO') {
      removerVinculoPastaFuncionario(Number(body.id));
      await auditarAcao({
        usuario: sessao.username,
        modulo: 'ADMIN',
        acao: 'VINCULO_PASTA_REMOVIDO',
        detalhes: `ID ${body.id}`,
      });
    } else if (action === 'ALTERAR_MINHA_SENHA') {
      const novaSenha = String(body.novaSenha || '');
      if (novaSenha.length < 6) {
        return NextResponse.json(
          { ok: false, error: 'A nova senha deve ter pelo menos 6 caracteres.' },
          { status: 400 }
        );
      }
      alterarSenhaUsuario(sessao.uid, novaSenha);
      await auditarAcao({
        usuario: sessao.username,
        modulo: 'ADMIN',
        acao: 'SENHA_ALTERADA',
        detalhes: `Senha alterada pelo próprio usuário (${sessao.username})`,
      });
    } else if (action === 'SALVAR_USUARIO') {
      const username = String(body.username || '').trim().toLowerCase();
      const nome = String(body.nome || '').trim();
      const cargo = String(body.cargo || 'Controle Interno').trim();
      const novaSenha = body.novaSenha ? String(body.novaSenha) : undefined;

      if (!username || !nome) {
        return NextResponse.json(
          { ok: false, error: 'Preencha usuário (login) e nome completo.' },
          { status: 400 }
        );
      }
      if (novaSenha && novaSenha.length < 6) {
        return NextResponse.json(
          { ok: false, error: 'A senha deve ter no mínimo 6 caracteres.' },
          { status: 400 }
        );
      }

      criarOuAtualizarUsuario({
        username,
        nome,
        cargo,
        novaSenha,
        ativo: body.ativo === 0 ? 0 : 1,
      });

      await auditarAcao({
        usuario: sessao.username,
        modulo: 'ADMIN',
        acao: 'USUARIO_SALVO',
        detalhes: `${username} (${nome})`,
      });
    } else {
      return NextResponse.json({ ok: false, error: 'Ação inválida.' }, { status: 400 });
    }

    return NextResponse.json({
      ok: true,
      settings: obterTodasSettings(),
      pastasAnuais: listarPastasAnuaisParecer(),
      vinculosFuncionarios: listarVinculosPastasFuncionarios(),
      usuarios: listarUsuarios(),
      auditoria: listarAuditLogs(80),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao salvar configuração.';
    return NextResponse.json(
      { ok: false, error: msg },
      { status: msg === 'NAO_AUTENTICADO' ? 401 : 400 }
    );
  }
}
