import { LEGAL } from '@hangout/shared';
import type { Metadata } from 'next';

import { LegalPage } from '@/components/LegalPage';

export const metadata: Metadata = { title: 'Terms of Service' };

export default function Terms() {
  return <LegalPage title="Terms of Service" sections={LEGAL.terms} />;
}
