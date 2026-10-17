import type { Metadata, Viewport } from 'next';
import '../globals.css';
import { onest } from '../fonts';
import { publicSiteUrl } from '@/lib/seo';

export const metadata: Metadata = {
  metadataBase: new URL(publicSiteUrl()),
  title: { default: 'CRM | SHYMKENT STUDIO', template: '%s | CRM SHYMKENT STUDIO' },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#000000' };

// Every admin page depends on the signed-in user, so nothing here is cached.
export const dynamic = 'force-dynamic';

/** Root layout of the CRM (Russian only, never indexed). */
export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" className={onest.variable}>
      <body className="antialiased">
        <div className="min-h-screen bg-bg-light text-text-primary">{children}</div>
      </body>
    </html>
  );
}
