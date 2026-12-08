import type { Metadata, Viewport } from 'next';
import { Alegreya, Manrope, Onest } from 'next/font/google';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { BottomTabs } from '@/components/BottomTabs';
import { Header } from '@/components/Header';
import { SessionProvider } from '@/components/SessionProvider';

import './globals.css';

const head = Alegreya({
  weight: ['500', '700'],
  subsets: ['latin', 'latin-ext', 'cyrillic'],
  display: 'swap',
  variable: '--font-head',
});
const body = Onest({
  weight: ['400', '500', '600', '700'],
  subsets: ['latin', 'latin-ext', 'cyrillic'],
  display: 'swap',
  variable: '--font-body',
});

// Discover's Evening glow look. Not preloaded: only Discover uses it so far.
const glow = Manrope({
  weight: ['500', '600', '700', '800'],
  subsets: ['latin', 'latin-ext', 'cyrillic'],
  display: 'swap',
  preload: false,
  variable: '--font-glow',
});

export const metadata: Metadata = {
  title: { default: 'Hangout', template: '%s | Hangout' },
  description: 'Find spontaneous hangouts happening near you.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${head.variable} ${body.variable} ${glow.variable}`}>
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
