import type { Metadata } from 'next';

import { DeleteAccountFlow } from './DeleteAccountFlow';

export const metadata: Metadata = { title: 'Delete your account' };

export default function DeleteAccount() {
  return (
    <main className="page">
      <h1>Delete your account</h1>
      <DeleteAccountFlow />
    </main>
  );
}
