'use client';

import type { EventInput } from '@hangout/shared';
import { useRouter } from 'next/navigation';

import { EventForm } from '@/components/EventForm';
import { SignInRequired } from '@/components/SignInRequired';
import { api } from '@/lib/api';

export function CreateView() {
  const router = useRouter();
  const create = async (input: EventInput) => {
    const { id } = await api.createEvent(input);
    router.push(`/e/${id}`);
  };
  return (
    <SignInRequired prompt="Sign in to post a hangout">
      <main className="event-page">
        <h1 className="event-page-title">Create a hangout</h1>
        <p className="event-page-sub">Say what&apos;s happening, when and where. People nearby can join in.</p>
        <EventForm onSubmit={create} />
      </main>
    </SignInRequired>
  );
}
