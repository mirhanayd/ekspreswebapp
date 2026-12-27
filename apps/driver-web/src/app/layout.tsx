import type { Metadata, Viewport } from 'next';
import { Archivo } from 'next/font/google';
import './globals.css';
import { DriverProvider } from '@/components/DriverProvider';
import { PwaRegister } from '@/components/PwaRegister';
import { currentDriver } from '@/lib/session';

// The width axis powers the wide clock figures.
const archivo = Archivo({
  subsets: ['latin', 'latin-ext'],
  axes: ['wdth'],
  variable: '--font-archivo',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Siirt Kurtalan Ekspres | Şoför',
  description: 'Sefer, yolcu ve canlı konum yönetimi',
  applicationName: 'SKE Şoför',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'SKE Şoför', statusBarStyle: 'black-translucent' },
  icons: {
    icon: [
      { url: '/icons/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/icons/apple-touch-icon.png',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0D0E11',
  colorScheme: 'dark',
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Without a session the pages still render: the provider answers a 401 with the login page.
  const user = await currentDriver().catch(() => null);
  const driver = user && {
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
  };
  return (
    <html lang="tr">
      <body className={archivo.variable}>
        <DriverProvider driver={driver}>{children}</DriverProvider>
        <PwaRegister />
      </body>
    </html>
  );
}
