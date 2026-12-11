export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { iniciarDaemonArquivoGeral } = await import(
      './services/arquivo-geral-daemon'
    );
    iniciarDaemonArquivoGeral();
  }
}
