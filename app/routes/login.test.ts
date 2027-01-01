import { beforeAll, describe, expect, it } from "vitest";

/**
 * Admin announcements are intentionally kept off the auth screens; they are
 * still listed for the home/member surfaces where members expect them.
 */

let env: typeof import("../.server/env").env;
let loader: typeof import("./login").loader;
let listActiveMessages: typeof import("../.server/services/messages").listActiveMessages;

beforeAll(async () => {
  process.env.DATABASE_PATH = ":memory:";
  ({ env } = await import("../.server/env"));
  const { migrate } = await import("../.server/db/migrate");
  await migrate(env.DB);
  ({ loader } = await import("./login"));
  ({ listActiveMessages } = await import("../.server/services/messages"));
});

describe("login loader announcements", () => {
  it("does not expose admin announcements to the login page", async () => {
    const now = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO admin_messages
           (id, body, label, audience, user_ids, is_active, created_at, updated_at)
         VALUES (?, ?, 'important', 'all', NULL, 1, ?, ?)`,
      ).bind("login-msg-public", "کمپ فردا تعطیل است.", now, now),
      env.DB.prepare(
        `INSERT INTO admin_messages
           (id, body, label, audience, user_ids, is_active, created_at, updated_at)
         VALUES (?, ?, 'important', 'members', NULL, 1, ?, ?)`,
      ).bind("login-msg-members", "فقط برای اعضا", now, now),
      env.DB.prepare(
        `INSERT INTO admin_messages
           (id, body, label, audience, user_ids, is_active, created_at, updated_at)
         VALUES (?, ?, 'important', 'all', NULL, 0, ?, ?)`,
      ).bind("login-msg-inactive", "غیرفعال", now, now),
    ]);

    const data = await loader({
      request: new Request("http://localhost/login"),
      params: {},
      context: {},
    } as never);

    expect("messages" in data).toBe(false);

    // Public announcements still belong on the home surface.
    const homeMessages = await listActiveMessages({ surface: "home" });
    expect(homeMessages.map((message) => message.id)).toEqual([
      "login-msg-public",
    ]);
  });
});
