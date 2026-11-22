import { randomBytes } from "node:crypto";

import { expect, test, type Browser, type Page } from "@playwright/test";
import { Pool } from "pg";

import { latestCode } from "./mailpit";

/*
 * Profiles and blocking on the local stack: A sets a new handle on /you, A and B become friends, A opens B's
 * profile from /friends ("Friends ✓"), blocks B (only Unblock left), B opening A's profile gets "This profile isn't
 * available.", and A unblocks from the Blocked users list on /you. Phone-sized pages.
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

async function setHandle(page: Page, handle: string) {
  await page.goto("/you");
  await page.getByLabel("Handle", { exact: true }).fill(handle);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
}

async function newUser(browser: Browser, handle: string): Promise<User> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 800 },
    baseURL: "http://localhost:3000",
  });
  const page = await context.newPage();
  const email = `e2e-${rand()}@example.test`;
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "You" })
    .or(
      page
        .getByRole("navigation", { name: "Main" })
        .getByRole("button", { name: "You" }),
    )
    .click();
  const dialog = page.getByRole("dialog", { name: "Sign in to Hangout" });
  await dialog.getByLabel("Email").fill(email);
  await dialog.getByRole("button", { name: "Send code" }).click();
  await dialog.getByLabel("Code").fill(await latestCode(email));
  await dialog.getByRole("button", { name: "Verify" }).click();
  await expect(dialog).toBeHidden();
  await setHandle(page, handle);
  return { page, handle };
}

test("set a handle, befriend, view a profile, block, be hidden, unblock", async ({
  browser,
}) => {
  const suffix = rand();
  const a = await newUser(browser, `pa_${suffix}`);
  const b = await newUser(browser, `pb_${suffix}`);
  try {
    // A's new handle is persisted.
    await a.page.reload();
    await expect(a.page.getByLabel("Handle", { exact: true })).toHaveValue(
      a.handle,
    );

    // A adds B, B accepts.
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

    // B's link to A's profile (for later).
    const aHref = await b.page
      .getByRole("list", { name: "Friends" })
      .getByRole("link", { name: `@${a.handle}` })
      .getAttribute("href");
    expect(aHref).toMatch(/^\/user\/[0-9a-f-]{36}$/);

    // A opens B's profile from /friends.
    await a.page.goto("/friends");
    await a.page
      .getByRole("list", { name: "Friends" })
      .getByRole("link", { name: `@${b.handle}` })
      .click();
    await expect(a.page).toHaveURL(/\/user\/[0-9a-f-]{36}/);
    await expect(a.page.getByText(`@${b.handle}`).first()).toBeVisible();
    await expect(a.page.getByText("Friends ✓")).toBeVisible();

    // A blocks B: only the handle and Unblock remain.
    a.page.once("dialog", (d) => void d.accept());
    await a.page.getByRole("button", { name: "More actions" }).click();
    await a.page.getByRole("menuitem", { name: "Block user" }).click();
    await expect(a.page.getByRole("button", { name: "Unblock" })).toBeVisible();
    await expect(a.page.getByText("Friends ✓")).toHaveCount(0);
    await expect(
      a.page.getByRole("button", { name: "More actions" }),
    ).toHaveCount(0);

    // B opening A's profile sees it isn't available.
    await b.page.goto(aHref as string);
    await expect(
      b.page.getByText("This profile isn't available."),
    ).toBeVisible();
    await expect(b.page.getByText(`@${a.handle}`)).toHaveCount(0);

    // A unblocks from /you.
    await a.page.goto("/you");
    const blocked = a.page.getByRole("list", { name: "Blocked users" });
    await expect(blocked.getByText(`@${b.handle}`)).toBeVisible();
    await blocked
      .getByRole("button", { name: `Unblock @${b.handle}` })
      .click();
    await expect(blocked.getByText(`@${b.handle}`)).toHaveCount(0);
  } finally {
    await Promise.all(
      [a, b].map((u) =>
        u.page
          .context()
          .close()
          .catch(() => {}),
      ),
    );
  }
});
