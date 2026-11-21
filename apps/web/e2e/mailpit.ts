const MAILPIT = 'http://127.0.0.1:54324/api/v1';

type Summary = { ID: string; Created: string; To: { Address: string }[] };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The 6-digit sign-in code from the newest local Mailpit message to `email`. Polls every 500 ms for up to 15 s. */
export async function latestCode(email: string): Promise<string> {
  const wanted = email.toLowerCase();
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const res = await fetch(`${MAILPIT}/messages`);
    if (res.ok) {
      const { messages = [] } = (await res.json()) as { messages?: Summary[] };
      const mine = messages
        .filter((m) => m.To.some((t) => t.Address.toLowerCase() === wanted))
        .sort((a, b) => Date.parse(b.Created) - Date.parse(a.Created));
      if (mine[0]) {
        const full = await fetch(`${MAILPIT}/message/${mine[0].ID}`);
        if (full.ok) {
          const { Text = '', HTML = '' } = (await full.json()) as { Text?: string; HTML?: string };
          const code = /\b(\d{6})\b/.exec(Text || HTML);
          if (code) return code[1];
        }
      }
    }
    await sleep(500);
  }
  throw new Error(`No sign-in code arrived in Mailpit for ${email} within 15 s`);
}
