import { createHmac, randomBytes } from 'node:crypto';

import { expect, test } from '@playwright/test';
import { Pool } from 'pg';

import { latestCode } from './mailpit';

/*
 * The whole loop on the local stack: a seeded public hangout is found logged out, the visitor signs in with an
 * emailed code, the queued join completes, chat works, and a hangout created on /create shows up on Discover.
 * LOCAL-ONLY: the keys below are the Supabase CLI's well-known local secret.
 */

const SUPABASE = 'http://127.0.0.1:54321';
const API = 'http://localhost:4000';
const LOCAL_JWT_SECRET = 'super-secret-jwt-token-with-at-least-32-characters-long';
const CENTRE = { lat: 47.0105, lng: 28.8638 };

const rand = () => randomBytes(4).toString('hex');
const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');

function localKey(role: 'anon' | 'service_role'): string {
  const head = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss: 'supabase-demo', role, exp: Math.floor(Date.now() / 1000) + 3600 })}`;
  return `${head}.${createHmac('sha256', LOCAL_JWT_SECRET).update(head).digest('base64url')}`;
}

async function auth(path: string, key: 'anon' | 'service_role', body: unknown, method = 'POST') {
  const k = localKey(key);
  const res = await fetch(`${SUPABASE}/auth/v1${path}`, {
    method,
    headers: { apikey: k, Authorization: `Bearer ${k}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Local Auth ${path} failed (${res.status}): ${text}`);
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

/** A verified host created through the local Auth admin API; returns its access token. */
async function seedHost(): Promise<{ id: string; token: string }> {
  const email = `e2e-host-${rand()}@example.test`;
  const password = `pw-${randomBytes(12).toString('hex')}`;
  const created = await auth('/admin/users', 'service_role', { email, password, email_confirm: true });
  const session = await auth('/token?grant_type=password', 'anon', { email, password });
  return { id: created.id as string, token: session.access_token as string };
}

/*
 * The local Auth admin API cannot list users here ("Database error finding users"), so cleanup goes straight
 * to the local database as the superuser: every `e2e-...@example.test` user (this run's host and signed-in
 * visitor, plus leftovers from earlier crashed runs). Deleting an auth user cascades to its profile, hangouts
 * and messages.
 */
const LOCAL_SUPERUSER_URL = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

test.afterAll(async () => {
  const db = new Pool({ connectionString: LOCAL_SUPERUSER_URL, max: 1 });
  try {
    await db.query("delete from auth.users where email like 'e2e-%@example.test'");
  } finally {
    await db.end();
  }
});

test('seed, find, sign in, join, chat, create', async ({ page }) => {
  const seededTitle = `E2E seeded ${rand()}`;
  const host = await seedHost();
  const created = await fetch(`${API}/v1/events`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${host.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: seededTitle,
      description: 'Seeded by the e2e smoke test.',
      vibe: 'Coffee',
      latitude: CENTRE.lat,
      longitude: CENTRE.lng,
      locationName: null,
      startsAt: new Date(Date.now() - 60_000).toISOString(),
      endsAt: new Date(Date.now() + 3 * 3600_000).toISOString(),
      photoUrl: null,
      precision: 'approx',
      visibility: 'public',
    }),
  });
  expect(created.status, await created.clone().text()).toBeLessThan(300);
  const { id: eventId } = (await created.json()) as { id: string };
  const key = localKey('service_role');
  const profile = await fetch(`${SUPABASE}/rest/v1/profiles?select=handle&id=eq.${host.id}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  const [{ handle: hostHandle }] = (await profile.json()) as { handle: string }[];
  expect(hostHandle).toBeTruthy();

  // 2. Logged out: the card is on Discover and shows no host.
  await page.goto('/');
  const card = page.locator('article.discover-card', { hasText: seededTitle });
  await expect(card).toBeVisible();
  await expect(card.getByTestId('host')).toHaveCount(0);
  await expect(page.getByTestId('host')).toHaveCount(0);
  expect(await page.content()).not.toContain(hostHandle);

  // 3. The public view offers sign-in.
  await card.getByRole('link').click();
  await expect(page).toHaveURL(new RegExp(`/e/${eventId}`));
  await expect(page.getByRole('heading', { level: 1, name: seededTitle })).toBeVisible();
  const signInToJoin = page.getByRole('button', { name: 'Sign in to join' });
  await expect(signInToJoin).toBeVisible();
  expect(await page.content()).not.toContain(hostHandle);

  // 4. Sign in with an emailed code.
  const email = `e2e-${rand()}@example.test`;
  await signInToJoin.click();
  const dialog = page.getByRole('dialog', { name: 'Sign in to Hangout' });
  await dialog.getByLabel('Email').fill(email);
  await dialog.getByRole('button', { name: 'Send code' }).click();
  const code = await latestCode(email);
  await dialog.getByLabel('Code').fill(code);
  await dialog.getByRole('button', { name: 'Verify' }).click();

  // 5. The queued join completes by itself.
  await expect(page.getByRole('button', { name: 'Leave' })).toBeVisible();

  // 6. Chat: the message appears exactly once.
  const message = `hello from e2e ${rand()}`;
  await page.getByLabel('Message').fill(message);
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('log', { name: 'Messages' }).getByText(message)).toHaveCount(1);
  await page.waitForTimeout(1500); // a duplicate from Realtime would arrive by now
  await expect(page.getByRole('log', { name: 'Messages' }).getByText(message)).toHaveCount(1);

  // 7. Create a hangout, land on its page, and find its card on Discover.
  const title = `E2E hangout ${rand()}`;
  await page.goto('/create');
  await page.getByLabel(/What.s happening/).fill(title);
  await page.getByRole('button', { name: /Coffee/ }).click();
  await page.getByRole('button', { name: 'Post hangout' }).click();
  await expect(page).toHaveURL(/\/e\/[0-9a-f-]{36}/);
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();

  await page.goto('/');
  await expect(page.locator('article.discover-card', { hasText: title })).toBeVisible();
});
