import type { Metadata } from 'next';

import { EditView } from './EditView';

export const metadata: Metadata = { title: 'Edit hangout', robots: { index: false } };

type Props = { params: Promise<{ id: string }> };

export default async function EditPage({ params }: Props) {
  const { id } = await params;
  return <EditView id={id} />;
}
