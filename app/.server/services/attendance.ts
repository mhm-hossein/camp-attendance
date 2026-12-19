import { env } from "~/.server/env";
import {
  addDaysToDateString,
  isFutureLocalDateTime,
  lastNDays,
  localDateString,
  localTimeString,
  minutesBetween,
  persianWeekdayIndex,
  zonedDateTimeToUtcIso,
} from "~/shared/date";
import { WORK_DAYS } from "~/shared/constants";
import { clockToMinutes } from "~/shared/time";
import type {
  AdminAttendanceRow,
  AttendanceHistoryRow,
  AttendanceState,
  DashboardStats,
  PendingPunch,
  PublicAttendanceRow,
  PunchAction,
  AdminSessionUser,
  AppSettings,
  WorkHoursDay,
} from "~/shared/types";
import {
  ACTION_ORDER,
  PUNCH_STEP_LABELS,
  buildState,
  isPresentNow,
  isWithinWorkHours,
  type SlotRow,
  stateToPublicRow,
} from "~/shared/attendance";
import { getSettings } from "./settings";
import { publishLive } from "../realtime/publish";
import { searchLikePattern } from "~/shared/persian";
import { logAudit } from "./audit";

type BasicStudent = {
  id: string;
  firstName: string;
  lastName: string;
  seatNo: number;
  sortKey: string;
  isActive: boolean;
};

type RawAttendanceJoin = {
  id: string;
  student_id: string;
  local_date: string;
  slot: number;
  entry_at: string;
  exit_at: string | null;
  entry_source: string;
  exit_source: string | null;
  entry_status: string;
  exit_status: string | null;
  first_name: string;
  last_name: string;
  seat_no: number;
  name_sort_key: string;
  is_active: number;
};

export type PunchResult = {
  state: AttendanceState;
  date: string;
  timeZone: string;
  already: boolean;
};

function sortKeyOf(row: { sortKey: string; seatNo: number }): string {
  return `${row.sortKey}#${String(row.seatNo).padStart(4, "0")}`;
}

export function workDayFor(settings: AppSettings, date: string): WorkHoursDay {
  const key = WORK_DAYS[persianWeekdayIndex(date)]?.key ?? "sat";
  return (
    settings.workHours[key] ?? {
      enabled: false,
      start: "00:00",
      end: "23:59",
    }
  );
}

function toSlotRows(rows: Array<{
  slot: number;
  entry_at: string;
  exit_at: string | null;
  entry_status?: string | null;
  exit_status?: string | null;
}>): SlotRow[] {
  return rows.map((row) => ({
    slot: row.slot,
    entryAt: row.entry_at,
    exitAt: row.exit_at,
    entryStatus: row.entry_status === "pending" ? "pending" : "approved",
    exitStatus: row.exit_at
      ? row.exit_status === "pending" ? "pending" : "approved"
      : null,
  }));
}

export async function loadStudentState(
  studentId: string,
  date: string,
): Promise<AttendanceState> {
  await autoCloseExpiredSessions();
  const rows = await env.DB.prepare(
    "SELECT slot, entry_at, exit_at, entry_status, exit_status FROM attendance_sessions WHERE student_id = ? AND local_date = ? ORDER BY slot",
  )
    .bind(studentId, date)
    .all<{
      slot: number;
      entry_at: string;
      exit_at: string | null;
      entry_status: string;
      exit_status: string | null;
    }>();
  return buildState(toSlotRows(rows.results));
}

export async function loadPublicRows(
  date: string,
): Promise<PublicAttendanceRow[]> {
  await autoCloseExpiredSessions();
  const result = await env.DB.prepare(
    `SELECT s.id, s.first_name, s.last_name, s.seat_no, s.name_sort_key,
            a.slot, a.entry_at, a.exit_at, a.entry_status, a.exit_status
     FROM attendance_sessions a
     JOIN students s ON s.id = a.student_id
     WHERE a.local_date = ? AND a.entry_at IS NOT NULL AND a.entry_status = 'approved' AND s.is_active = 1
     ORDER BY s.name_sort_key, s.seat_no, a.slot`,
  )
    .bind(date)
    .all<{
      id: string;
      first_name: string;
      last_name: string;
      seat_no: number;
      name_sort_key: string;
      slot: number;
      entry_at: string;
      exit_at: string | null;
      entry_status: string;
      exit_status: string | null;
    }>();

  const map = new Map<
    string,
    {
      ref: string;
      firstName: string;
      lastName: string;
      seatNo: number;
      sortKey: string;
      rows: Array<{
        slot: number;
        entry_at: string;
        exit_at: string | null;
        entry_status: string;
        exit_status: string | null;
      }>;
    }
  >();

  for (const row of result.results) {
    let entry = map.get(row.id);
    if (!entry) {
      entry = {
        ref: row.id,
        firstName: row.first_name,
        lastName: row.last_name,
        seatNo: row.seat_no,
        sortKey: row.name_sort_key,
        rows: [],
      };
      map.set(row.id, entry);
    }
    entry.rows.push(row);
  }

  const rows: PublicAttendanceRow[] = [];
  for (const entry of map.values()) {
    const state = buildState(toSlotRows(entry.rows));
    // The public list shows everyone who recorded an approved entry today,
    // including members who have already left. Presence is counted separately.
    if (!state.entry1) continue;
    rows.push(
      stateToPublicRow(
        {
          ref: entry.ref,
          firstName: entry.firstName,
          lastName: entry.lastName,
          seatNo: entry.seatNo,
          sortKey: entry.sortKey,
        },
        state,
      ),
    );
  }

  return rows.sort((a, b) => sortKeyOf(a).localeCompare(sortKeyOf(b)));
}

export async function getPublicPayload() {
  const settings = await getSettings();
  const date = localDateString(new Date(), settings.timezone);
  return {
    date,
    timeZone: settings.timezone,
    campName: settings.campName,
    // The public-board toggle is a privacy gate, not just a display switch:
    // when it is off the rows are not served to anyone through public paths.
    rows: settings.showPublicAttendance ? await loadPublicRows(date) : [],
  };
}

export async function refreshPublicRowForToday(
  studentId: string,
): Promise<void> {
  const settings = await getSettings();
  const date = localDateString(new Date(), settings.timezone);
  await publishStudentRow(studentId, date);
}

async function getBasicStudent(
  studentId: string,
): Promise<BasicStudent | null> {
  const row = await env.DB.prepare(
    "SELECT id, first_name, last_name, seat_no, name_sort_key, is_active FROM students WHERE id = ?",
  )
    .bind(studentId)
    .first<{
      id: string;
      first_name: string;
      last_name: string;
      seat_no: number;
      name_sort_key: string;
      is_active: number;
    }>();
  if (!row) return null;
  return {
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    seatNo: row.seat_no,
    sortKey: row.name_sort_key,
    isActive: Boolean(row.is_active),
  };
}

async function publishStudentRow(
  studentId: string,
  date: string,
): Promise<void> {
  const student = await getBasicStudent(studentId);
  if (!student || !student.isActive) {
    await publishLive({ kind: "remove", date, ref: studentId });
    return;
  }
  const rows = await env.DB.prepare(
    "SELECT slot, entry_at, exit_at, entry_status, exit_status FROM attendance_sessions WHERE student_id = ? AND local_date = ? ORDER BY slot",
  )
    .bind(studentId, date)
    .all<{ slot: number; entry_at: string; exit_at: string | null; entry_status: string; exit_status: string | null }>();
  const state = buildState(toSlotRows(rows.results));
  if (!state.entry1) {
    await publishLive({ kind: "remove", date, ref: studentId });
    return;
  }
  await publishLive({
    kind: "upsert",
    date,
    row: stateToPublicRow(
      {
        ref: student.id,
        firstName: student.firstName,
        lastName: student.lastName,
        seatNo: student.seatNo,
        sortKey: student.sortKey,
      },
      state,
    ),
  });
}


let autoCloseSweepInFlight: Promise<number> | null = null;

/**
 * Stamp the end of the working window as the exit time for approved sessions
 * that are still open after their day's working hours end (today past the end
 * boundary, or an earlier local day). Runs from attendance reads so the first
 * view after the boundary settles the records; concurrent reads share one
 * sweep.
 */
export async function autoCloseExpiredSessions(): Promise<number> {
  if (autoCloseSweepInFlight) return autoCloseSweepInFlight;

  const run = (async () => {
    const settings = await getSettings();
    const now = new Date();
    const today = localDateString(now, settings.timezone);
    const nowIso = now.toISOString();
    const open = await env.DB.prepare(
      `SELECT id, student_id, local_date, slot, entry_at, created_at
       FROM attendance_sessions
       WHERE exit_at IS NULL AND entry_at IS NOT NULL
         AND entry_status = 'approved' AND local_date <= ?`,
    )
      .bind(today)
      .all<{
        id: string;
        student_id: string;
        local_date: string;
        slot: number;
        entry_at: string;
        created_at: string;
      }>();

    let closed = 0;
    const touched = new Set<string>();
    for (const row of open.results) {
      const workDay = workDayFor(settings, row.local_date);
      // A closed day has no working-hours end to stamp.
      if (!workDay.enabled) continue;
      const exitIso = zonedDateTimeToUtcIso(
        row.local_date,
        workDay.end,
        settings.timezone,
      );
      const exitMs = Date.parse(exitIso);
      if (!Number.isFinite(exitMs) || exitMs > now.getTime()) continue;
      if (exitMs <= Date.parse(row.entry_at)) continue;
      // A backdated record created after the boundary was not open when work
      // hours ended; leave it for the admin to complete.
      if (Date.parse(row.created_at) > exitMs) continue;
      const result = await env.DB.prepare(
        `UPDATE attendance_sessions
         SET exit_at = ?, exit_source = 'self', exit_status = 'approved',
             updated_at = ?
         WHERE id = ? AND exit_at IS NULL`,
      )
        .bind(exitIso, nowIso, row.id)
        .run();
      if ((result.meta?.changes ?? 0) > 0) {
        closed += 1;
        touched.add(`${row.student_id}\u0000${row.local_date}`);
      }
    }
    for (const entry of touched) {
      const [studentId, date] = entry.split("\u0000");
      await publishStudentRow(studentId, date);
    }
    return closed;
  })();

  autoCloseSweepInFlight = run;
  try {
    return await run;
  } finally {
    if (autoCloseSweepInFlight === run) autoCloseSweepInFlight = null;
  }
}

export type PunchOptions = {
  /**
   * Set when the punch comes from an admin rather than from the member —
   * today that means the card scanner. Approval exists to double-check what
   * members record themselves; an admin recording it in front of the student
   * is already that check, so it lands approved instead of queued, and it is
   * attributed to `admin` in `entry_source`.
   */
  byAdmin?: boolean;
};

export async function punchStudent(
  studentId: string,
  action: PunchAction,
  timeInput?: string,
  options: PunchOptions = {},
): Promise<
  | { ok: true; data: PunchResult }
  | { ok: false; error: string; state: AttendanceState; date: string }
> {
  const settings = await getSettings();
  const now = new Date();
  const date = localDateString(now, settings.timezone);
  const nowIso = now.toISOString();
  const approvalStatus =
    settings.requireAttendanceApproval && !options.byAdmin
      ? "pending"
      : "approved";
  const source = options.byAdmin ? "admin" : "self";
  const id = crypto.randomUUID();

  const before = await loadStudentState(studentId, date);

  const membership = await env.DB.prepare(
    "SELECT seat_no, membership_end FROM students WHERE id = ? AND is_active = 1",
  )
    .bind(studentId)
    .first<{ seat_no: number; membership_end: string | null }>();

  if (!membership) {
    return {
      ok: false,
      error: "حساب شما فعال نیست. برای پیگیری با مدیر کمپ تماس بگیرید.",
      state: before,
      date,
    };
  }

  if (membership.seat_no <= 0) {
    return {
      ok: false,
      error: "ثبت‌نام شما هنوز تایید نشده است. پس از تایید مدیر و تعیین صندلی می‌توانید ورود و خروج ثبت کنید.",
      state: before,
      date,
    };
  }

  if (!membership.membership_end && !options.byAdmin) {
    return {
      ok: false,
      error: "اعتبار عضویت شما تعیین نشده است. برای پیگیری با مدیر کمپ تماس بگیرید.",
      state: before,
      date,
    };
  }

  if (membership.membership_end && date > membership.membership_end) {
    return {
      ok: false,
      error: "اعتبار عضویت شما به پایان رسیده است. برای تمدید از بخش «ثبت نام / تمدید عضویت» اقدام کنید.",
      state: before,
      date,
    };
  }

  if (before.nextAction !== action) {
    if (before.pendingAction && before.pendingAction !== action) {
      return {
        ok: false,
        error:
          "ثبت قبلی شما در انتظار تایید مدیر است؛ بعد از تایید می‌توانید مرحله بعدی را ثبت کنید.",
        state: before,
        date,
      };
    }
    const nextOrder = before.nextAction ? ACTION_ORDER[before.nextAction] : 5;
    if (nextOrder > ACTION_ORDER[action]) {
      return {
        ok: true,
        data: {
          state: before,
          date,
          timeZone: settings.timezone,
          already: true,
        },
      };
    }
    return {
      ok: false,
      error: "این عملیات در ترتیب مجاز امروز قرار ندارد.",
      state: before,
      date,
    };
  }

  const workDay = workDayFor(settings, date);
  const currentTime = localTimeString(now, settings.timezone);
  const manual = Boolean(timeInput);
  const chosenTime = manual ? timeInput! : currentTime;

  if (action.startsWith("entry") && chosenTime === "24:00") {
    return {
      ok: false,
      error: "ساعت ورود نمی‌تواند ۲۴:۰۰ باشد.",
      state: before,
      date,
    };
  }

  // A day the camp is closed accepts no self-service punch at all — not even
  // with a manually entered time. Only an admin at the desk (byAdmin) can
  // record attendance on such a day.
  if (!options.byAdmin && !workDay.enabled) {
    return {
      ok: false,
      error: "کمپ مطالعاتی در این روز فعال نیست؛ ثبت ورود و خروج بسته است.",
      state: before,
      date,
    };
  }

  // On an active day every self-service punch must land inside the working
  // window. This applies to manual corrections as well; an admin at the desk
  // (byAdmin) is the only one exempt.
  if (!options.byAdmin) {
    if (manual && !isWithinWorkHours(workDay, chosenTime)) {
      return {
        ok: false,
        error: `زمان ثبت باید داخل بازه ساعت کاری امروز (${workDay.start} تا ${workDay.end}) باشد.`,
        state: before,
        date,
      };
    }
    if (!manual) {
      const nowMinutes = clockToMinutes(currentTime);
      if (nowMinutes < clockToMinutes(workDay.start)) {
        return {
          ok: false,
          error: "ساعت کاری امروز هنوز شروع نشده است.",
          state: before,
          date,
        };
      }
      if (nowMinutes >= clockToMinutes(workDay.end)) {
        return {
          ok: false,
          error: "ساعت کاری امروز به اتمام رسیده است.",
          state: before,
          date,
        };
      }
    }
  }

  if (manual && isFutureLocalDateTime(date, chosenTime, settings.timezone, now)) {
    return {
      ok: false,
      error: "زمان ثبت نمی‌تواند بعد از زمان فعلی باشد.",
      state: before,
      date,
    };
  }

  const chosenIso = manual
    ? zonedDateTimeToUtcIso(date, chosenTime, settings.timezone)
    : nowIso;

  const previousExit = await env.DB.prepare(
    `SELECT slot, entry_at, exit_at, entry_status, exit_status FROM attendance_sessions
     WHERE student_id = ? AND local_date = ? ORDER BY slot DESC LIMIT 1`,
  )
    .bind(studentId, date)
    .first<{ slot: number; entry_at: string; exit_at: string | null }>();

  if (action === "exit1" && previousExit?.entry_at) {
    if (chosenIso <= previousExit.entry_at) {
      return {
        ok: false,
        error: "ساعت خروج باید بعد از ساعت ورود باشد.",
        state: before,
        date,
      };
    }
  }

  if (action === "entry2") {
    if (!previousExit?.exit_at) {
      return {
        ok: false,
        error: "پیش از ثبت ورود مجدد، ابتدا خروج قبلی را ثبت کنید.",
        state: before,
        date,
      };
    }
    if (chosenIso <= previousExit.exit_at) {
      return {
        ok: false,
        error: "ساعت ورود مجدد باید بعد از خروج قبلی باشد.",
        state: before,
        date,
      };
    }
  }

  if (action === "exit2" && previousExit?.entry_at) {
    if (chosenIso <= previousExit.entry_at) {
      return {
        ok: false,
        error: "ساعت خروج باید بعد از ساعت ورود باشد.",
        state: before,
        date,
      };
    }
  }

  let changes = 0;

  if (action === "entry1") {
    const result = await env.DB.prepare(
      `INSERT OR IGNORE INTO attendance_sessions
       (id, student_id, local_date, slot, entry_at, entry_source, entry_status, created_at, updated_at)
       VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?)`,
    )
      .bind(id, studentId, date, chosenIso, source, approvalStatus, nowIso, nowIso)
      .run();
    changes = result.meta?.changes ?? 0;
  } else if (action === "exit1") {
    const result = await env.DB.prepare(
      `UPDATE attendance_sessions
       SET exit_at = ?, exit_source = ?, exit_status = ?, updated_at = ?
       WHERE student_id = ? AND local_date = ? AND slot = 1
         AND entry_at IS NOT NULL AND exit_at IS NULL`,
    )
      .bind(chosenIso, source, approvalStatus, nowIso, studentId, date)
      .run();
    changes = result.meta?.changes ?? 0;
  } else if (action === "entry2") {
    const result = await env.DB.prepare(
      `INSERT OR IGNORE INTO attendance_sessions
       (id, student_id, local_date, slot, entry_at, entry_source, entry_status, created_at, updated_at)
       SELECT ?, ?, ?, 2, ?, ?, ?, ?, ?
       WHERE EXISTS (
         SELECT 1 FROM attendance_sessions
         WHERE student_id = ? AND local_date = ? AND slot = 1 AND exit_at IS NOT NULL
       )`,
    )
      .bind(
        id,
        studentId,
        date,
        chosenIso,
        source,
        approvalStatus,
        nowIso,
        nowIso,
        studentId,
        date,
      )
      .run();
    changes = result.meta?.changes ?? 0;
  } else {
    const result = await env.DB.prepare(
      `UPDATE attendance_sessions
       SET exit_at = ?, exit_source = ?, exit_status = ?, updated_at = ?
       WHERE student_id = ? AND local_date = ? AND slot = 2
         AND entry_at IS NOT NULL AND exit_at IS NULL
         AND EXISTS (
           SELECT 1 FROM attendance_sessions s1
           WHERE s1.student_id = ? AND s1.local_date = ?
             AND s1.slot = 1 AND s1.exit_at IS NOT NULL
         )`,
    )
      .bind(
        chosenIso,
        source,
        approvalStatus,
        nowIso,
        studentId,
        date,
        studentId,
        date,
      )
      .run();
    changes = result.meta?.changes ?? 0;
  }

  const state = await loadStudentState(studentId, date);

  if (changes > 0) {
    await publishStudentRow(studentId, date);
    return {
      ok: true,
      data: { state, date, timeZone: settings.timezone, already: false },
    };
  }

  const nextOrder = state.nextAction ? ACTION_ORDER[state.nextAction] : 5;
  if (nextOrder > ACTION_ORDER[action]) {
    return {
      ok: true,
      data: { state, date, timeZone: settings.timezone, already: true },
    };
  }

  return {
    ok: false,
    error: "این عملیات در ترتیب مجاز امروز قرار ندارد.",
    state,
    date,
  };
}

export async function getTodayForStudent(studentId: string) {
  const settings = await getSettings();
  const now = new Date();
  const date = localDateString(now, settings.timezone);
  const state = await loadStudentState(studentId, date);
  const workDay = workDayFor(settings, date);
  const nowTime = localTimeString(now, settings.timezone);
  return {
    date,
    timeZone: settings.timezone,
    state,
    settings,
    workDay,
    nowTime,
    withinWorkHours: isWithinWorkHours(workDay, nowTime),
  };
}

export async function adminCreateAttendance(
  input: {
    studentId: string;
    date: string;
    entryTime: string;
    exitTime?: string;
  },
  admin: AdminSessionUser,
  ip?: string,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (input.entryTime === "24:00") {
    return { ok: false, error: "ساعت ورود نمی‌تواند ۲۴:۰۰ باشد." };
  }
  const settings = await getSettings();
  const student = await getBasicStudent(input.studentId);
  if (!student) return { ok: false, error: "عضو پیدا نشد." };
  if (!student.isActive) {
    return { ok: false, error: "این عضو غیرفعال است." };
  }

  const state = await loadStudentState(input.studentId, input.date);
  let slot: number;
  if (!state.entry1) {
    slot = 1;
  } else if (!state.exit1) {
    return {
      ok: false,
      error: "برای این عضو یک ورود بدون خروج ثبت شده است؛ ابتدا خروج را ثبت یا اصلاح کنید.",
    };
  } else if (!state.entry2) {
    slot = 2;
  } else if (!state.exit2) {
    return {
      ok: false,
      error: "برای این عضو یک ورود بدون خروج ثبت شده است؛ ابتدا خروج را ثبت یا اصلاح کنید.",
    };
  } else {
    return {
      ok: false,
      error: "برای این عضو حداکثر ورود و خروج روزانه ثبت شده است.",
    };
  }

  const existing = await env.DB.prepare(
    "SELECT slot FROM attendance_sessions WHERE student_id = ? AND local_date = ? AND slot = ?",
  )
    .bind(input.studentId, input.date, slot)
    .first<{ slot: number }>();
  if (existing) {
    return { ok: false, error: "برای این مرحله قبلاً رکورد ثبت شده است." };
  }

  if (slot === 2) {
    const slot1 = await env.DB.prepare(
      "SELECT entry_at, exit_at FROM attendance_sessions WHERE student_id = ? AND local_date = ? AND slot = 1",
    )
      .bind(input.studentId, input.date)
      .first<{ entry_at: string; exit_at: string | null }>();
    if (!slot1 || !slot1.exit_at) {
      return {
        ok: false,
        error: "پیش از ثبت ورود مجدد، ابتدا خروج قبلی را ثبت کنید.",
      };
    }
  }

  const now = new Date();
  // "Now" is resolved from the server clock, never from the browser's. The
  // selected date is still honored, so a manual record for an earlier day gets
  // the current clock time on that day.
  const entryTime = input.entryTime || localTimeString(now, settings.timezone);
  const entryIso = zonedDateTimeToUtcIso(
    input.date,
    entryTime,
    settings.timezone,
  );
  const exitIso = input.exitTime
    ? zonedDateTimeToUtcIso(input.date, input.exitTime, settings.timezone)
    : null;

  // Admin entries can be recorded for any day and outside working hours, but a
  // timestamp later than the server clock would poison present/minutes stats.
  if (
    isFutureLocalDateTime(input.date, entryTime, settings.timezone, now) ||
    (input.exitTime &&
      isFutureLocalDateTime(input.date, input.exitTime, settings.timezone, now))
  ) {
    return {
      ok: false,
      error: "زمان ثبت نمی‌تواند بعد از زمان فعلی باشد.",
    };
  }

  if (exitIso && exitIso <= entryIso) {
    return { ok: false, error: "ساعت خروج باید بعد از ساعت ورود باشد." };
  }

  if (slot === 1) {
    const slot2 = await env.DB.prepare(
      "SELECT entry_at FROM attendance_sessions WHERE student_id = ? AND local_date = ? AND slot = 2",
    )
      .bind(input.studentId, input.date)
      .first<{ entry_at: string }>();
    if (slot2 && (!exitIso || slot2.entry_at <= exitIso)) {
      return {
        ok: false,
        error: "زمان‌ها با رکورد ثبت‌شده تداخل دارند.",
      };
    }
  }

  if (slot === 2) {
    const slot1 = await env.DB.prepare(
      "SELECT exit_at FROM attendance_sessions WHERE student_id = ? AND local_date = ? AND slot = 1",
    )
      .bind(input.studentId, input.date)
      .first<{ exit_at: string | null }>();
    if (slot1?.exit_at && entryIso <= slot1.exit_at) {
      return { ok: false, error: "ورود مجدد باید بعد از خروج قبلی باشد." };
    }
  }

  const id = crypto.randomUUID();
  const nowIso = now.toISOString();
  try {
    await env.DB.prepare(
      `INSERT INTO attendance_sessions
     (id, student_id, local_date, slot, entry_at, exit_at, entry_source, exit_source, created_by, updated_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'admin', ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      input.studentId,
      input.date,
      slot,
      entryIso,
      exitIso,
      exitIso ? "admin" : null,
      admin.adminId,
      admin.adminId,
        nowIso,
        nowIso,
      )
      .run();
  } catch (error) {
    if (String(error).includes("attendance_sessions")) {
      return {
        ok: false,
        error: "برای این عضو در این روز رکوردی ثبت شده است؛ صفحه را تازه کنید.",
      };
    }
    throw error;
  }

  await logAudit({
    actor: admin,
    action: "attendance.create",
    targetType: "attendance",
    targetId: id,
    after: { ...input, entryTime, entryIso, exitIso },
    ip,
  });
  await publishStudentRow(input.studentId, input.date);
  return { ok: true, id };
}

export async function adminUpdateAttendance(
  input: {
    id: string;
    entryTime: string;
    exitTime?: string;
    /** Stamp the exit with the server's current camp-local time. */
    exitNow?: boolean;
  },
  admin: AdminSessionUser,
  ip?: string,
): Promise<{ ok: true; studentId: string; date: string } | { ok: false; error: string }> {
  if (input.entryTime === "24:00") {
    return { ok: false, error: "ساعت ورود نمی‌تواند ۲۴:۰۰ باشد." };
  }
  const settings = await getSettings();
  const row = await env.DB.prepare(
    "SELECT id, student_id, local_date, slot, entry_at, exit_at, exit_source FROM attendance_sessions WHERE id = ?",
  )
    .bind(input.id)
    .first<{
      id: string;
      student_id: string;
      local_date: string;
      slot: number;
      entry_at: string;
      exit_at: string | null;
      exit_source: string | null;
    }>();
  if (!row) return { ok: false, error: "رکورد پیدا نشد." };

  const now = new Date();
  const exitTime = input.exitNow
    ? localTimeString(now, settings.timezone)
    : input.exitTime;
  const entryIso = zonedDateTimeToUtcIso(
    row.local_date,
    input.entryTime,
    settings.timezone,
  );
  const exitIso = exitTime
    ? zonedDateTimeToUtcIso(row.local_date, exitTime, settings.timezone)
    : null;

  // Historical records are already in the past and stay editable; only the
  // timestamps that would move into the future are rejected.
  if (
    isFutureLocalDateTime(
      row.local_date,
      input.entryTime,
      settings.timezone,
      now,
    ) ||
    (exitTime &&
      isFutureLocalDateTime(
        row.local_date,
        exitTime,
        settings.timezone,
        now,
      ))
  ) {
    return {
      ok: false,
      error: "زمان ثبت نمی‌تواند بعد از زمان فعلی باشد.",
    };
  }

  if (exitIso && exitIso <= entryIso) {
    return { ok: false, error: "ساعت خروج باید بعد از ساعت ورود باشد." };
  }

  if (row.slot === 1) {
    const slot2 = await env.DB.prepare(
      "SELECT entry_at FROM attendance_sessions WHERE student_id = ? AND local_date = ? AND slot = 2",
    )
      .bind(row.student_id, row.local_date)
      .first<{ entry_at: string }>();
    if (slot2) {
      if (!exitIso) {
        return {
          ok: false,
          error: "برای این ورود، خروج ثبت نشده است؛ ابتدا خروج را ثبت کنید.",
        };
      }
      if (slot2.entry_at <= exitIso) {
        return {
          ok: false,
          error: "زمان‌ها با رکورد بعدی تداخل دارند.",
        };
      }
    }
  } else {
    const slot1 = await env.DB.prepare(
      "SELECT exit_at FROM attendance_sessions WHERE student_id = ? AND local_date = ? AND slot = 1",
    )
      .bind(row.student_id, row.local_date)
      .first<{ exit_at: string | null }>();
    if (!slot1?.exit_at || entryIso <= slot1.exit_at) {
      return { ok: false, error: "ورود مجدد باید بعد از خروج قبلی باشد." };
    }
  }

  const nowIso = now.toISOString();
  const updated = await env.DB.prepare(
    `UPDATE attendance_sessions
     SET entry_at = ?, exit_at = ?, exit_source = ?,
         entry_status = 'approved', exit_status = ?,
         updated_by = ?, updated_at = ?
     WHERE id = ?`,
  )
    .bind(
      entryIso,
      exitIso,
      exitIso ? row.exit_source ?? "admin" : null,
      exitIso ? "approved" : null,
      admin.adminId,
      nowIso,
      row.id,
    )
    .run();
  if ((updated.meta?.changes ?? 0) === 0) {
    return { ok: false, error: "رکورد پیدا نشد؛ شاید هم‌زمان حذف شده باشد." };
  }

  await logAudit({
    actor: admin,
    action: "attendance.update",
    targetType: "attendance",
    targetId: row.id,
    before: { entryAt: row.entry_at, exitAt: row.exit_at },
    after: { entryAt: entryIso, exitAt: exitIso },
    ip,
  });
  await publishStudentRow(row.student_id, row.local_date);
  return { ok: true, studentId: row.student_id, date: row.local_date };
}

export async function adminDeleteAttendance(
  id: string,
  admin: AdminSessionUser,
  ip?: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const row = await env.DB.prepare(
    "SELECT id, student_id, local_date, slot, entry_at, exit_at FROM attendance_sessions WHERE id = ?",
  )
    .bind(id)
    .first<{
      id: string;
      student_id: string;
      local_date: string;
      slot: number;
      entry_at: string;
      exit_at: string | null;
    }>();
  if (!row) return { ok: false, error: "رکورد پیدا نشد." };

  if (row.slot === 1) {
    const slot2 = await env.DB.prepare(
      "SELECT id FROM attendance_sessions WHERE student_id = ? AND local_date = ? AND slot = 2",
    )
      .bind(row.student_id, row.local_date)
      .first<{ id: string }>();
    if (slot2) {
      return {
        ok: false,
        error:
          "ابتدا رکورد ورود مجدد (نوبت دوم) را حذف کنید؛ حذف نوبت اول به‌تنهایی وضعیت روز را ناسازگار می‌کند.",
      };
    }
  }

  const deleted = await env.DB.prepare(
    "DELETE FROM attendance_sessions WHERE id = ?",
  )
    .bind(id)
    .run();
  if ((deleted.meta?.changes ?? 0) === 0) {
    return { ok: false, error: "رکورد پیدا نشد؛ شاید هم‌زمان حذف شده باشد." };
  }

  await logAudit({
    actor: admin,
    action: "attendance.delete",
    targetType: "attendance",
    targetId: id,
    before: {
      studentId: row.student_id,
      date: row.local_date,
      slot: row.slot,
      entryAt: row.entry_at,
      exitAt: row.exit_at,
    },
    ip,
  });
  await publishStudentRow(row.student_id, row.local_date);
  return { ok: true };
}

function punchActionFor(
  slot: number,
  kind: "entry" | "exit",
): PunchAction {
  if (slot === 1) return kind === "entry" ? "entry1" : "exit1";
  return kind === "entry" ? "entry2" : "exit2";
}

type PendingRow = {
  id: string;
  student_id: string;
  local_date: string;
  slot: number;
  entry_at: string;
  exit_at: string | null;
  entry_status: string;
  exit_status: string | null;
  updated_at: string;
  first_name: string;
  last_name: string;
  seat_no: number;
};

type PunchRow = {
  id: string;
  student_id: string;
  local_date: string;
  slot: number;
  entry_at: string;
  exit_at: string | null;
  entry_status: string;
  exit_status: string | null;
};

export async function listPendingPunches(
  date: string,
): Promise<PendingPunch[]> {
  const result = await env.DB.prepare(
    `SELECT a.id, a.student_id, a.local_date, a.slot, a.entry_at, a.exit_at,
            a.entry_status, a.exit_status, a.updated_at,
            s.first_name, s.last_name, s.seat_no
     FROM attendance_sessions a
     JOIN students s ON s.id = a.student_id
     WHERE a.local_date = ?
       AND (a.entry_status = 'pending' OR a.exit_status = 'pending')
     ORDER BY a.updated_at, s.name_sort_key, s.seat_no, a.slot`,
  )
    .bind(date)
    .all<PendingRow>();

  return result.results.map((row) => {
    // A row can hold at most one pending punch: the state machine only offers the
    // next action, so an entry is accepted before its exit can be requested.
    const action =
      row.entry_status === "pending"
        ? punchActionFor(row.slot, "entry")
        : punchActionFor(row.slot, "exit");
    return {
      id: row.id,
      studentId: row.student_id,
      localDate: row.local_date,
      action,
      at: action.startsWith("entry") ? row.entry_at : row.exit_at ?? row.entry_at,
      firstName: row.first_name,
      lastName: row.last_name,
      seatNo: row.seat_no,
      requestedAt: row.updated_at,
    };
  });
}

export async function getPendingPunchCount(date: string): Promise<number> {
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS total FROM attendance_sessions
     WHERE local_date = ? AND (entry_status = 'pending' OR exit_status = 'pending')`,
  )
    .bind(date)
    .first<{ total: number }>();
  return row?.total ?? 0;
}

export async function approvePunch(
  id: string,
  action: PunchAction,
  admin: AdminSessionUser,
  ip?: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const row = await env.DB.prepare(
    `SELECT id, student_id, local_date, slot, entry_at, exit_at,
            entry_status, exit_status
     FROM attendance_sessions WHERE id = ?`,
  )
    .bind(id)
    .first<PunchRow>();

  if (!row) return { ok: false, error: "رکورد حضور پیدا نشد." };

  const expected = punchActionFor(row.slot, action.startsWith("entry") ? "entry" : "exit");
  if (expected !== action) {
    return { ok: false, error: "این عمل با مرحله رکورد هم‌خوانی ندارد." };
  }

  const isEntry = action.startsWith("entry");
  if (isEntry ? row.entry_status !== "pending" : row.exit_status !== "pending") {
    return { ok: false, error: "این مرحله در انتظار تایید نیست." };
  }

  const nowIso = new Date().toISOString();
  const sql = isEntry
    ? `UPDATE attendance_sessions SET entry_status = 'approved', updated_by = ?, updated_at = ?
       WHERE id = ? AND entry_status = 'pending'`
    : `UPDATE attendance_sessions SET exit_status = 'approved', updated_by = ?, updated_at = ?
       WHERE id = ? AND exit_status = 'pending'`;
  const result = await env.DB.prepare(sql)
    .bind(admin.adminId, nowIso, id)
    .run();
  if ((result.meta?.changes ?? 0) === 0) {
    return { ok: false, error: "این مرحله دیگر در انتظار تایید نیست." };
  }

  await logAudit({
    actor: admin,
    action: "attendance.approve",
    targetType: "attendance",
    targetId: id,
    before: { action, status: "pending" },
    after: { action, status: "approved" },
    ip,
  });
  await publishStudentRow(row.student_id, row.local_date);
  return { ok: true };
}

export async function rejectPunch(
  id: string,
  action: PunchAction,
  admin: AdminSessionUser,
  ip?: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const row = await env.DB.prepare(
    `SELECT id, student_id, local_date, slot, entry_at, exit_at,
            entry_status, exit_status
     FROM attendance_sessions WHERE id = ?`,
  )
    .bind(id)
    .first<PunchRow>();

  if (!row) return { ok: false, error: "رکورد حضور پیدا نشد." };

  const expected = punchActionFor(row.slot, action.startsWith("entry") ? "entry" : "exit");
  if (expected !== action) {
    return { ok: false, error: "این عمل با مرحله رکورد هم‌خوانی ندارد." };
  }

  const isEntry = action.startsWith("entry");
  if (isEntry ? row.entry_status !== "pending" : row.exit_status !== "pending") {
    return { ok: false, error: "این مرحله در انتظار تایید نیست." };
  }

  // A rejected entry removes the whole slot row (it has no exit yet); a rejected
  // exit clears the exit fields so the member can punch again in order.
  const nowIso = new Date().toISOString();
  if (isEntry) {
    const result = await env.DB.prepare(
      `DELETE FROM attendance_sessions WHERE id = ? AND entry_status = 'pending'`,
    )
      .bind(id)
      .run();
    if ((result.meta?.changes ?? 0) === 0) {
      return { ok: false, error: "این مرحله دیگر در انتظار تایید نیست." };
    }
  } else {
    const result = await env.DB.prepare(
      `UPDATE attendance_sessions
       SET exit_at = NULL, exit_source = NULL, exit_status = NULL,
           updated_by = ?, updated_at = ?
       WHERE id = ? AND exit_status = 'pending'`,
    )
      .bind(admin.adminId, nowIso, id)
      .run();
    if ((result.meta?.changes ?? 0) === 0) {
      return { ok: false, error: "این مرحله دیگر در انتظار تایید نیست." };
    }
  }

  await logAudit({
    actor: admin,
    action: "attendance.reject",
    targetType: "attendance",
    targetId: id,
    before: { action, status: "pending" },
    after: { action, status: "rejected" },
    ip,
  });
  await publishStudentRow(row.student_id, row.local_date);
  return { ok: true };
}

export async function getAdminAttendance(
  date: string,
  query = "",
): Promise<AdminAttendanceRow[]> {
  await autoCloseExpiredSessions();
  const q = query.trim();
  const like = searchLikePattern(q);
  const result = await env.DB.prepare(
    `SELECT a.id, a.student_id, a.local_date, a.slot, a.entry_at, a.exit_at,
            a.entry_source, a.exit_source, a.entry_status, a.exit_status,
            s.first_name, s.last_name, s.seat_no, s.name_sort_key
     FROM attendance_sessions a
     JOIN students s ON s.id = a.student_id
     WHERE a.local_date = ?
       ${q ? "AND (s.name_norm LIKE ? ESCAPE '\\' OR s.national_id LIKE ? ESCAPE '\\' OR CAST(s.seat_no AS TEXT) LIKE ? ESCAPE '\\')" : ""}
     ORDER BY s.name_sort_key, s.seat_no, a.slot`,
  )
    .bind(
      date,
      ...(q ? [like, like, like] : []),
    )
    .all<RawAttendanceJoin>();

  return result.results.map((row) => {
    const entryPending = row.entry_status === "pending";
    const exitPending = row.exit_status === "pending";
    return {
      id: row.id,
      studentId: row.student_id,
      localDate: row.local_date,
      slot: row.slot,
      entryAt: row.entry_at,
      exitAt: row.exit_at,
      entrySource: row.entry_source,
      exitSource: row.exit_source,
      entryStatus: entryPending ? "pending" : "approved",
      exitStatus: row.exit_at
        ? exitPending
          ? "pending"
          : "approved"
        : null,
      firstName: row.first_name,
      lastName: row.last_name,
      seatNo: row.seat_no,
      minutes:
        entryPending || exitPending
          ? null
          : minutesBetween(row.entry_at, row.exit_at),
    };
  });
}


/** Total attendance sessions ever recorded for a student. */
export async function countStudentAttendance(studentId: string): Promise<number> {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM attendance_sessions WHERE student_id = ?",
  )
    .bind(studentId)
    .first<{ total: number }>();
  return row?.total ?? 0;
}

export async function getStudentHistory(
  studentId: string,
  options: { from?: string; to?: string; page?: number; pageSize?: number } = {},
): Promise<{ rows: AttendanceHistoryRow[]; total: number; page: number; pageSize: number }> {
  await autoCloseExpiredSessions();
  const page = Math.max(1, Math.floor(options.page ?? 1));
  const pageSize = Math.min(100, Math.max(5, Math.floor(options.pageSize ?? 20)));
  const conditions = ["student_id = ?"];
  const params: Array<string | number> = [studentId];
  if (options.from) {
    conditions.push("local_date >= ?");
    params.push(options.from);
  }
  if (options.to) {
    conditions.push("local_date <= ?");
    params.push(options.to);
  }
  const where = conditions.join(" AND ");

  const count = await env.DB.prepare(
    `SELECT COUNT(*) AS total FROM attendance_sessions WHERE ${where}`,
  )
    .bind(...params)
    .first<{ total: number }>();

  const result = await env.DB.prepare(
    `SELECT id, local_date, slot, entry_at, exit_at, entry_source, exit_source, entry_status, exit_status
     FROM attendance_sessions WHERE ${where}
     ORDER BY local_date DESC, slot DESC
     LIMIT ? OFFSET ?`,
  )
    .bind(...params, pageSize, (page - 1) * pageSize)
    .all<{
      id: string;
      local_date: string;
      slot: number;
      entry_at: string;
      exit_at: string | null;
      entry_source: string;
      exit_source: string | null;
      entry_status: string;
      exit_status: string | null;
    }>();

  return {
    total: count?.total ?? 0,
    page,
    pageSize,
    rows: result.results.map((row) => {
      const entryPending = row.entry_status === "pending";
      const exitPending = row.exit_status === "pending";
      return {
        id: row.id,
        localDate: row.local_date,
        slot: row.slot,
        entryAt: row.entry_at,
        // The member sees their own submitted time (with a "pending" badge) but
        // it does not count toward minutes until it is approved.
        exitAt: row.exit_at,
        entrySource: row.entry_source,
        exitSource: row.exit_source,
        entryStatus: entryPending ? "pending" : "approved",
        exitStatus: row.exit_at
          ? exitPending
            ? "pending"
            : "approved"
          : null,
        minutes:
          entryPending || exitPending
            ? null
            : minutesBetween(row.entry_at, row.exit_at),
      };
    }),
  };
}

export async function getDashboardStats(date: string): Promise<DashboardStats> {
  await autoCloseExpiredSessions();
  const students = await env.DB.prepare(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active
     FROM students`,
  ).first<{ total: number; active: number | null }>();

  const entries = await env.DB.prepare(
    `SELECT COUNT(*) AS entries, COUNT(DISTINCT a.student_id) AS entrants
     FROM attendance_sessions a
     JOIN students s ON s.id = a.student_id
     WHERE a.local_date = ? AND a.entry_at IS NOT NULL AND a.entry_status = 'approved' AND s.is_active = 1`,
  )
    .bind(date)
    .first<{ entries: number; entrants: number }>();

  const inside = await env.DB.prepare(
    `SELECT COUNT(*) AS present FROM (
       SELECT a.student_id
       FROM attendance_sessions a
       JOIN students s ON s.id = a.student_id
       WHERE a.local_date = ? AND s.is_active = 1
         AND a.entry_at IS NOT NULL AND a.entry_status = 'approved'
         AND (a.exit_at IS NULL OR a.exit_status = 'pending')
         AND a.slot = (
           SELECT MAX(b.slot) FROM attendance_sessions b
           WHERE b.student_id = a.student_id
             AND b.local_date = a.local_date
             AND b.entry_at IS NOT NULL
             AND b.entry_status = 'approved'
         )
       GROUP BY a.student_id
     )`,
  )
    .bind(date)
    .first<{ present: number }>();

  const complete = await env.DB.prepare(
    `SELECT COUNT(*) AS complete FROM (
       SELECT a.student_id
       FROM attendance_sessions a
       JOIN students s ON s.id = a.student_id
       WHERE a.local_date = ? AND s.is_active = 1
         AND a.entry_status = 'approved'
         AND a.exit_at IS NOT NULL
         AND (a.exit_status IS NULL OR a.exit_status = 'approved')
       GROUP BY a.student_id
       HAVING SUM(CASE WHEN a.slot = 2 THEN 1 ELSE 0 END) > 0
     )`,
  )
    .bind(date)
    .first<{ complete: number }>();

  const total = students?.total ?? 0;
  const active = students?.active ?? 0;
  const present = inside?.present ?? 0;
  const entrants = entries?.entrants ?? 0;
  const completeCount = complete?.complete ?? 0;

  return {
    totalStudents: total,
    activeStudents: active,
    inactiveStudents: total - active,
    todayEntries: entries?.entries ?? 0,
    present,
    complete: completeCount,
    incomplete: Math.max(0, entrants - completeCount),
    absent: Math.max(0, active - entrants),
  };
}

/**
 * Distinct members with an approved entry on each of the last `days` local
 * days, oldest first. Days nobody attended come back as zero so a chart axis
 * never skips a date.
 */
export async function getDailyEntrantTrend(
  timezone: string,
  days = 7,
): Promise<Array<{ date: string; count: number }>> {
  const today = localDateString(new Date(), timezone);
  const { from } = lastNDays(today, days);

  const rows = await env.DB.prepare(
    `SELECT local_date AS date, COUNT(DISTINCT student_id) AS count
     FROM attendance_sessions
     WHERE local_date >= ? AND local_date <= ?
       AND entry_at IS NOT NULL AND entry_status = 'approved'
     GROUP BY local_date`,
  )
    .bind(from, today)
    .all<{ date: string; count: number }>();

  const counts = new Map(rows.results.map((row) => [row.date, row.count]));
  const series: Array<{ date: string; count: number }> = [];
  for (let day = from; day <= today; day = addDaysToDateString(day, 1)) {
    series.push({ date: day, count: counts.get(day) ?? 0 });
  }
  return series;
}
