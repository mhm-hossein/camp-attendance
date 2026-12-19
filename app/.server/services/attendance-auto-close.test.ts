import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Automatic exit at the end of working hours: an approved entry that is still
 * open when its day's window ends is closed with the window's end time, on the
 * next attendance read (including reports and the public board).
 */

let env: typeof import("../env").env;
let attendance: typeof import("./attendance");
let invalidateSettingsCache: typeof import("./settings").invalidateSettingsCache;
let getDailyReport: typeof import("./reports").getDailyReport;

let seq = 0;

async function setWorkHours(day: { enabled: boolean; start: string; end: string }) {
  const workHours = Object.fromEntries(
    ["sat", "sun", "mon", "tue", "wed", "thu", "fri"].map((key) => [key, day]),
  );
  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES ('work_hours', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  )
    .bind(JSON.stringify(workHours), new Date().toISOString())
    .run();
  invalidateSettingsCache();
}

async function makeStudent(): Promise<string> {
  seq += 1;
  const id = `auto-close-student-${seq}`;
  await env.DB.prepare(
    `INSERT INTO students
       (id, national_id, first_name, last_name, name_norm, name_sort_key,
        seat_no, is_active, created_at, updated_at, membership_end)
     VALUES (?, ?, 'تست', 'خروج خودکار', 'تست خروج خودکار', 'تست', ?, 1, ?, ?, '2027-12-31')`,
  )
    .bind(
      id,
      String(2000000000 + seq),
      800 + seq,
      new Date().toISOString(),
      new Date().toISOString(),
    )
    .run();
  return id;
}

async function insertOpen(
  studentId: string,
  date: string,
  entryAt: string,
  options: { entryStatus?: "approved" | "pending" } = {},
): Promise<string> {
  const id = `auto-close-row-${++seq}`;
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO attendance_sessions
       (id, student_id, local_date, slot, entry_at, entry_source,
        entry_status, created_at, updated_at)
     VALUES (?, ?, ?, 1, ?, 'self', ?, ?, ?)`,
  )
    .bind(id, studentId, date, entryAt, options.entryStatus ?? "approved", now, now)
    .run();
  return id;
}

async function row(id: string) {
  return env.DB.prepare(
    `SELECT exit_at, exit_source, exit_status FROM attendance_sessions WHERE id = ?`,
  )
    .bind(id)
    .first<{
      exit_at: string | null;
      exit_source: string | null;
      exit_status: string | null;
    }>();
}

beforeAll(async () => {
  process.env.DATABASE_PATH = ":memory:";
  ({ env } = await import("../env"));
  const { migrate } = await import("../db/migrate");
  await migrate(env.DB);
  attendance = await import("./attendance");
  ({ invalidateSettingsCache } = await import("./settings"));
  ({ getDailyReport } = await import("./reports"));
  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES ('timezone', 'UTC', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  )
    .bind(new Date().toISOString())
    .run();
});

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-18T10:00:00.000Z"));
  await setWorkHours({ enabled: true, start: "07:00", end: "20:00" });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("automatic exit at working-hours end", () => {
  it("closes an open approved entry at the window end once the boundary passes", async () => {
    const studentId = await makeStudent();
    const id = await insertOpen(studentId, "2026-12-18", "2026-12-18T08:00:00.000Z");

    vi.setSystemTime(new Date("2026-12-18T20:01:00.000Z"));
    const state = await attendance.loadStudentState(studentId, "2026-12-18");

    expect(state.entry1).toBe("2026-12-18T08:00:00.000Z");
    expect(state.exit1).toBe("2026-12-18T20:00:00.000Z");
    expect(await row(id)).toEqual({
      exit_at: "2026-12-18T20:00:00.000Z",
      exit_source: "self",
      exit_status: "approved",
    });

    const rows = await attendance.loadPublicRows("2026-12-18");
    expect(rows.find((item) => item.ref === studentId)?.exit1).toBe(
      "2026-12-18T20:00:00.000Z",
    );
  });

  it("keeps the entry open until the boundary and closes it on the first read after", async () => {
    const studentId = await makeStudent();
    const id = await insertOpen(studentId, "2026-12-18", "2026-12-18T08:00:00.000Z");

    vi.setSystemTime(new Date("2026-12-18T19:59:59.000Z"));
    expect(
      (await attendance.loadPublicRows("2026-12-18")).find(
        (item) => item.ref === studentId,
      )?.exit1,
    ).toBeNull();
    expect((await row(id))?.exit_at).toBeNull();

    vi.setSystemTime(new Date("2026-12-18T20:00:00.000Z"));
    expect(
      (await attendance.loadPublicRows("2026-12-18")).find(
        (item) => item.ref === studentId,
      )?.exit1,
    ).toBe("2026-12-18T20:00:00.000Z");
    expect((await row(id))?.exit_at).toBe("2026-12-18T20:00:00.000Z");
  });

  it("settles open sessions from earlier local days on any later read", async () => {
    const studentId = await makeStudent();
    const id = await insertOpen(studentId, "2026-12-18", "2026-12-18T09:00:00.000Z");

    vi.setSystemTime(new Date("2026-12-19T09:00:00.000Z"));
    const report = await getDailyReport("2026-12-18");

    expect((await row(id))?.exit_at).toBe("2026-12-18T20:00:00.000Z");
    const entry = report.find((item) => item.studentId === studentId);
    expect(entry?.minutes).toBe(11 * 60);
    expect(entry?.openSessions).toBe(0);
  });

  it("rolls a 24:00 window end over to midnight of the next day", async () => {
    await setWorkHours({ enabled: true, start: "07:00", end: "24:00" });
    const studentId = await makeStudent();
    const id = await insertOpen(studentId, "2026-12-18", "2026-12-18T08:00:00.000Z");

    vi.setSystemTime(new Date("2026-12-18T23:59:00.000Z"));
    await attendance.loadStudentState(studentId, "2026-12-18");
    expect((await row(id))?.exit_at).toBeNull();

    vi.setSystemTime(new Date("2026-12-19T00:00:00.000Z"));
    await attendance.loadStudentState(studentId, "2026-12-18");
    expect((await row(id))?.exit_at).toBe("2026-12-19T00:00:00.000Z");
  });

  it("does not touch pending entries or closed-day sessions", async () => {
    await setWorkHours({ enabled: false, start: "07:00", end: "20:00" });
    const pendingStudent = await makeStudent();
    const pendingId = await insertOpen(
      pendingStudent,
      "2026-12-18",
      "2026-12-18T08:00:00.000Z",
      { entryStatus: "pending" },
    );
    const closedDayStudent = await makeStudent();
    const closedDayId = await insertOpen(
      closedDayStudent,
      "2026-12-18",
      "2026-12-18T08:00:00.000Z",
    );

    vi.setSystemTime(new Date("2026-12-18T21:00:00.000Z"));
    const closed = await attendance.autoCloseExpiredSessions();
    expect(closed).toBe(0);
    expect((await row(pendingId))?.exit_at).toBeNull();
    expect((await row(closedDayId))?.exit_at).toBeNull();
  });

  it("leaves an already recorded exit untouched", async () => {
    const studentId = await makeStudent();
    const id = await insertOpen(studentId, "2026-12-18", "2026-12-18T08:00:00.000Z");
    await env.DB.prepare(
      `UPDATE attendance_sessions
       SET exit_at = ?, exit_source = 'admin', exit_status = 'approved'
       WHERE id = ?`,
    )
      .bind("2026-12-18T15:00:00.000Z", id)
      .run();

    vi.setSystemTime(new Date("2026-12-18T21:00:00.000Z"));
    await attendance.autoCloseExpiredSessions();
    expect(await row(id)).toEqual({
      exit_at: "2026-12-18T15:00:00.000Z",
      exit_source: "admin",
      exit_status: "approved",
    });
  });
});
