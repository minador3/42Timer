import type { Metadata, Viewport } from 'next';
import { Inter, Space_Mono } from 'next/font/google';
import './globals.css';
import { ServiceWorkerRegister } from '@/components/ServiceWorkerRegister';

const inter = Inter({
  subsets: ['latin'],
  weight: ['300', '400', '500', '600'],
  variable: '--font-inter',
  display: 'swap',
});

const spaceMono = Space_Mono({
  subsets: ['latin'],
  weight: ['400', '700'],
  variable: '--font-space-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: '42Timer — Campus Logtime & Visa Quota',
  description:
    'Serene campus logtime and 100-hour monthly visa quota tracker for 42 coding school students.',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: '42Timer',
  },
  icons: {
    icon: '/icons/icon.svg',
    apple: '/icons/icon.svg',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  viewportFit: 'cover',
  themeColor: '#F5F0E6',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${spaceMono.variable}`}>
      <body className="min-h-screen bg-[#F5F0E6] font-sans text-[#18181B] selection:bg-[#34D399]/25">
        <ServiceWorkerRegister />
        <main className="mx-auto min-h-screen w-full max-w-[460px] px-4 pb-12 pt-4 sm:px-5 sm:pt-6 lg:max-w-[1120px] lg:px-8 lg:pb-16 lg:pt-8">
          {children}
        </main>
      </body>
    </html>
  );
}
