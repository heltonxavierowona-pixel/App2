import type { Metadata, Viewport } from 'next';
import './globals.css';
import { ToastProvider } from '@/components/ui';

export const metadata: Metadata = {
  title: { default: 'Triade — trois cerveaux, un seul projet', template: '%s · Triade' },
  description: 'Un agent de codage en ligne à trois cerveaux : un Architecte, un Designer et un Codeur, chacun propulsé par le modèle de votre choix.',
  icons: { icon: '/favicon.svg' },
};

export const viewport: Viewport = {
  colorScheme: 'dark light',
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0b0d12' },
    { media: '(prefers-color-scheme: light)', color: '#f6f7fa' },
  ],
};

// Applique le thème mémorisé avant l'affichage (évite le flash).
const themeScript = `try{var t=localStorage.getItem('triade:theme');if(t)document.documentElement.dataset.theme=JSON.parse(t)}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
