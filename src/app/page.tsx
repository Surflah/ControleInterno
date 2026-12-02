import { redirect } from 'next/navigation';
import { obterSessaoServidor } from '@/lib/auth-server';
import ControleInternoApp from '@/components/ControleInternoApp';

export default async function HomePage() {
  const sessao = await obterSessaoServidor();
  if (!sessao) {
    redirect('/login');
  }
  return <ControleInternoApp sessaoInicial={sessao} />;
}
