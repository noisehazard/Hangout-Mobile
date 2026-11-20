import { LEGAL } from '@hangout/shared';
import type { Metadata } from 'next';

import { LegalPage } from '@/components/LegalPage';

export const metadata: Metadata = { title: 'Privacy Policy' };

export default function Privacy() {
  return <LegalPage title="Privacy Policy" sections={LEGAL.privacy} />;
}
