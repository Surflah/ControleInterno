import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Controle Interno (UCI) • Câmara Municipal de Itapoá - SC',
  description:
    'Sistema Integrado da Unidade de Controle Interno da Câmara Municipal de Itapoá - SC: Pareceres de RH, Divisão e Arquivamento Inteligente de Holerites e Espelhos Ponto.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
