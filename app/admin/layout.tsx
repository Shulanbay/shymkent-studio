import type { Metadata, Viewport } from 'next';
import '../globals.css';
import './admin.css';
import { onest } from '../fonts';
import { publicSiteUrl } from '@/lib/seo';
import { AdminI18nProvider } from '@/components/admin/i18n/AdminI18nProvider';
import { messagesFor, serverMessageIndex } from '@/lib/admin-i18n';
import { getAdminLocale } from '@/lib/admin-i18n/server';

export const metadata: Metadata = {
  metadataBase: new URL(publicSiteUrl()),
  title: { default: 'CRM | SHYMKENT STUDIO', template: '%s | CRM SHYMKENT STUDIO' },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#111827' };

// Every admin page depends on the signed-in user, so nothing here is cached.
export const dynamic = 'force-dynamic';

/** Root layout of the CRM (Russian, Kazakh or English — the user's choice; never indexed). */
export default async function AdminRootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getAdminLocale();
  return (
    <html lang={locale} className={onest.variable}>
      <body className="antialiased" data-admin-crm>
        <AdminI18nProvider locale={locale} messages={messagesFor(locale)} serverIndex={serverMessageIndex()}>
          <div className="min-h-screen bg-bg-light text-text-primary">{children}</div>
        </AdminI18nProvider>
      </body>
    </html>
  );
}
