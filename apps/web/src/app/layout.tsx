import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Providers } from '@/components/Providers';
import { PwaRegistrar } from '@/components/PwaRegistrar';

export const viewport: Viewport = {
  themeColor: '#050A32',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: 'Red Rush Resort OS — Hospitality Operating System',
  description: 'Multi-tenant Resort, Adventure Park, PMS, Accommodation Management, POS, KDS, Inventory, CRM & HRMS Platform',
  manifest: '/manifest.json',
  applicationName: 'Red Rush OS',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Red Rush OS',
  },
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen antialiased" suppressHydrationWarning>
        <Providers>
          {children}
          <PwaRegistrar />
        </Providers>
      </body>
    </html>
  );
}
