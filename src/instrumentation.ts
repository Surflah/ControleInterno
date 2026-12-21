export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { iniciarDaemonArquivoGeral } = await import(
      './services/arquivo-geral-daemon'
    );
    const { iniciarDaemonRotinaDiaria } = await import(
      './services/rotina-diaria-daemon'
    );
    iniciarDaemonArquivoGeral();
    iniciarDaemonRotinaDiaria();
  }
}
