import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { BottomTabs } from '@/components/BottomTabs';
import { Header } from '@/components/Header';
import { SessionProvider } from '@/components/SessionProvider';

import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Hangout', template: '%s | Hangout' },
  description: 'Find spontaneous hangouts happening near you.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <SessionProvider>
          <Header />
          <div className="site-content">{children}</div>
          <footer className="site-footer">
            <div className="page">
              <nav aria-label="Legal">
                <Link href="/about">About</Link>
                <Link href="/privacy">Privacy</Link>
                <Link href="/terms">Terms</Link>
                <Link href="/delete-account">Delete account</Link>
              </nav>
            </div>
          </footer>
          <BottomTabs />
        </SessionProvider>
      </body>
    </html>
  );
}
