import { randomBytes } from "node:crypto";

import { expect, test, type Browser, type Page } from "@playwright/test";
import { Pool } from "pg";

import { latestCode } from "./mailpit";

/*
 * Close friends on the local stack: A and B become friends, A stars B and posts a "Close friends" hangout, B sees
 * it on Discover and joins (no "Invite friends" for a guest), A unstars B and B (already in) can still open it,
 * and C, a plain friend of A, never sees it. Handles are the generated ones, read from the You sheet.
 * Phone-sized pages so the bottom tabs (and their You sheet) are the shell.
 */

const rand = () => randomBytes(4).toString("hex");
const LOCAL_SUPERUSER_URL =
  "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

test.afterAll(async () => {
  const db = new Pool({ connectionString: LOCAL_SUPERUSER_URL, max: 1 });
  try {
    await db.query(
      "delete from auth.users where email like 'e2e-%@example.test'",
    );
  } finally {
    await db.end();
  }
});

type User = { page: Page; handle: string };

async function newUser(browser: Browser): Promise<User> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 800 },
    baseURL: "http://localhost:3000",
  });
  const page = await context.newPage();
  const email = `e2e-${rand()}@example.test`;
  await page.goto("/");
  const you = page
    .getByRole("navigation", { name: "Main" })
    .getByRole("button", { name: "You" });
  await you.click();
  const dialog = page.getByRole("dialog", { name: "Sign in to Hangout" });
  await dialog.getByLabel("Email").fill(email);
  await dialog.getByRole("button", { name: "Send code" }).click();
  await dialog.getByLabel("Code").fill(await latestCode(email));
  await dialog.getByRole("button", { name: "Verify" }).click();
  await expect(dialog).toBeHidden();
  await you.click();
  const handleLine = page
    .getByRole("menu", { name: "Account" })
    .getByText(/^@\S+$/);
  await expect(handleLine).toBeVisible();
  const text = await handleLine.innerText();
  const handle = /^@(\S+)$/.exec(text.trim())?.[1];
  expect(handle, `handle from "${text}"`).toBeTruthy();
  await you.click();
  return { page, handle: handle as string };
}

async function befriend(a: User, b: User) {
  await a.page.goto("/friends");
  await a.page.getByLabel("Friend handle").fill(`@${b.handle}`);
  await a.page.getByRole("button", { name: "Add friend" }).click();
  await b.page.goto("/friends");
  await b.page
    .getByRole("list", { name: "Friend requests" })
    .getByRole("button", { name: "Accept" })
    .click();
  await expect(
    b.page.getByRole("list", { name: "Friends" }).getByText(`@${a.handle}`),
  ).toBeVisible();
}

test("a close friend sees and joins a Close friends hangout; unstarring keeps them in; a plain friend never sees it", async ({
  browser,
}) => {
  const a = await newUser(browser);
  const b = await newUser(browser);
  const c = await newUser(browser);
  try {
    await befriend(a, b);
    await befriend(a, c);

    // A stars B.
    await a.page.goto("/friends");
    const star = a.page.getByRole("button", {
      name: `Add @${b.handle} to close friends`,
    });
    await star.click();
    await expect(
      a.page.getByRole("button", {
        name: `Remove @${b.handle} from close friends`,
      }),
    ).toHaveAttribute("aria-pressed", "true");

    // A posts a Close friends hangout.
    const title = `E2E close ${rand()}`;
    await a.page.goto("/create");
    await a.page.getByLabel(/What.s happening/).fill(title);
    await a.page.getByRole("button", { name: /Coffee/ }).click();
    await a.page
      .locator("label.form-radio", { hasText: "Close friends" })
      .click();
    await expect(
      a.page.getByRole("radio", { name: "Close friends" }),
    ).toBeChecked();
    await a.page.getByRole("button", { name: "Post hangout" }).click();
    await expect(a.page).toHaveURL(/\/e\/[0-9a-f-]{36}/);
    await expect(
      a.page.getByRole("heading", { level: 1, name: title }),
    ).toBeVisible();
    await expect(
      a.page.getByRole("button", { name: "Invite friends" }),
    ).toBeVisible();

    // B finds it on Discover, opens it, joins, and gets no Invite friends.
    await b.page.goto("/");
    const card = b.page.locator("article.discover-card", { hasText: title });
    await expect(card).toBeVisible();
    await card.getByRole("link").click();
    await expect(b.page).toHaveURL(/\/e\/[0-9a-f-]{36}/);
    const eventUrl = b.page.url();
    await expect(
      b.page.getByRole("heading", { level: 1, name: title }),
    ).toBeVisible();
    await expect(
      b.page.getByRole("button", { name: "Invite friends" }),
    ).toHaveCount(0);
    await b.page.getByRole("button", { name: "I'm in!" }).click();
    await expect(b.page.getByRole("button", { name: "Leave" })).toBeVisible();
    await expect(
      b.page.getByRole("button", { name: "Invite friends" }),
    ).toHaveCount(0);

    // C, a plain friend, does not see it on Discover.
    await c.page.goto("/");
    await expect(
      c.page
        .locator("article.discover-card")
        .first()
        .or(c.page.getByText(/Nothing|No hangouts|Create one/i).first()),
    ).toBeVisible();
    await c.page.waitForTimeout(1500);
    await expect(
      c.page.locator("article.discover-card", { hasText: title }),
    ).toHaveCount(0);

    // A unstars B: B, already joined, still opens it.
    await a.page.goto("/friends");
    await a.page
      .getByRole("button", { name: `Remove @${b.handle} from close friends` })
      .click();
    await expect(
      a.page.getByRole("button", { name: `Add @${b.handle} to close friends` }),
    ).toBeVisible();
    await b.page.goto(eventUrl);
    await expect(
      b.page.getByRole("heading", { level: 1, name: title }),
    ).toBeVisible();
    await expect(b.page.getByRole("button", { name: "Leave" })).toBeVisible();
  } finally {
    await Promise.all(
      [a, b, c].map((u) =>
        u.page
          .context()
          .close()
          .catch(() => {}),
      ),
    );
  }
});
