import { env } from "~/.server/env";
import {
  addDaysToDateString,
  lastNDays,
  localDateString,
  minutesBetween,
} from "~/shared/date";
import type {
  AdminAttendanceRow,
  AttendanceHistoryRow,
  DashboardStats,
} from "~/shared/types";
import { searchLikePattern } from "~/shared/persian";
import { autoCloseExpiredSessions, type RawAttendanceJoin } from "./common";

function mapAdminAttendanceRow(row: RawAttendanceJoin): AdminAttendanceRow {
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
    exitStatus: row.exit_at ? (exitPending ? "pending" : "approved") : null,
    firstName: row.first_name,
    lastName: row.last_name,
    seatNo: row.seat_no,
    minutes:
      entryPending || exitPending
        ? null
        : minutesBetween(row.entry_at, row.exit_at),
  };
}

const ADMIN_ATTENDANCE_SELECT = `SELECT a.id, a.student_id, a.local_date, a.slot, a.entry_at, a.exit_at,
            a.entry_source, a.exit_source, a.entry_status, a.exit_status,
            s.first_name, s.last_name, s.seat_no, s.name_sort_key
     FROM attendance_sessions a
     JOIN students s ON s.id = a.student_id`;

export async function getAdminAttendance(
  date: string,
  query = "",
): Promise<AdminAttendanceRow[]> {
  await autoCloseExpiredSessions();
  const q = query.trim();
  const like = searchLikePattern(q);
  const result = await env.DB.prepare(
    `${ADMIN_ATTENDANCE_SELECT}
     WHERE a.local_date = ?
       ${q ? "AND (s.name_norm LIKE ? ESCAPE '\\' OR s.national_id LIKE ? ESCAPE '\\' OR CAST(s.seat_no AS TEXT) LIKE ? ESCAPE '\\')" : ""}
     ORDER BY s.name_sort_key, s.seat_no, a.slot`,
  )
    .bind(date, ...(q ? [like, like, like] : []))
    .all<RawAttendanceJoin>();

  return result.results.map(mapAdminAttendanceRow);
}

/** Every session recorded for one student on one local date. */
export async function getAdminAttendanceForStudent(
  studentId: string,
  date: string,
): Promise<AdminAttendanceRow[]> {
  await autoCloseExpiredSessions();
  const result = await env.DB.prepare(
    `${ADMIN_ATTENDANCE_SELECT}
     WHERE a.student_id = ? AND a.local_date = ?
     ORDER BY a.slot`,
  )
    .bind(studentId, date)
    .all<RawAttendanceJoin>();

  return result.results.map(mapAdminAttendanceRow);
}

/** Total attendance sessions ever recorded for a student. */
export async function countStudentAttendance(
  studentId: string,
): Promise<number> {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM attendance_sessions WHERE student_id = ?",
  )
    .bind(studentId)
    .first<{ total: number }>();
  return row?.total ?? 0;
}

export async function getStudentHistory(
  studentId: string,
  options: {
    from?: string;
    to?: string;
    page?: number;
    pageSize?: number;
  } = {},
): Promise<{
  rows: AttendanceHistoryRow[];
  total: number;
  page: number;
  pageSize: number;
}> {
  await autoCloseExpiredSessions();
  const page = Math.max(1, Math.floor(options.page ?? 1));
  const pageSize = Math.min(
    100,
    Math.max(5, Math.floor(options.pageSize ?? 20)),
  );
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
        exitStatus: row.exit_at ? (exitPending ? "pending" : "approved") : null,
        minutes:
          entryPending || exitPending
            ? null
            : minutesBetween(row.entry_at, row.exit_at),
      };
    }),
  };
}

/** Average length (in minutes) of all completed, approved sessions of a student. */
export async function getStudentAverageAttendanceMinutes(
  studentId: string,
): Promise<number | null> {
  await autoCloseExpiredSessions();
  const row = await env.DB.prepare(
    `SELECT AVG((julianday(exit_at) - julianday(entry_at)) * 1440.0) AS average
     FROM attendance_sessions
     WHERE student_id = ?
       AND entry_at IS NOT NULL AND exit_at IS NOT NULL
       AND entry_status = 'approved' AND exit_status = 'approved'`,
  )
    .bind(studentId)
    .first<{ average: number | null }>();
  if (row?.average == null || !Number.isFinite(row.average)) return null;
  return Math.max(0, Math.round(row.average));
}

export async function getDashboardStats(date: string): Promise<DashboardStats> {
  await autoCloseExpiredSessions();
  // One round trip instead of five: each KPI is a scalar/subquery over the
  // same day. The predicates are copied verbatim from the old separate
  // queries so the numbers (and the pending-approval rules) stay identical.
  const stats = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM students) AS total,
       (SELECT COUNT(*) FROM students WHERE is_active = 1) AS active,
       (SELECT COUNT(*) FROM attendance_sessions a
          JOIN students s ON s.id = a.student_id
         WHERE a.local_date = ? AND a.entry_at IS NOT NULL
           AND a.entry_status = 'approved' AND s.is_active = 1) AS entries,
       (SELECT COUNT(DISTINCT a.student_id) FROM attendance_sessions a
          JOIN students s ON s.id = a.student_id
         WHERE a.local_date = ? AND a.entry_at IS NOT NULL
           AND a.entry_status = 'approved' AND s.is_active = 1) AS entrants,
       (SELECT COUNT(*) FROM (
          SELECT a.student_id FROM attendance_sessions a
            JOIN students s ON s.id = a.student_id
           WHERE a.local_date = ? AND s.is_active = 1
             AND a.entry_at IS NOT NULL AND a.entry_status = 'approved'
             AND (a.exit_at IS NULL OR a.exit_status = 'pending')
             AND a.slot = (
               SELECT MAX(b.slot) FROM attendance_sessions b
                WHERE b.student_id = a.student_id AND b.local_date = a.local_date
                  AND b.entry_at IS NOT NULL AND b.entry_status = 'approved'
             )
           GROUP BY a.student_id
        )) AS present,
       (SELECT COUNT(*) FROM (
          SELECT a.student_id FROM attendance_sessions a
            JOIN students s ON s.id = a.student_id
           WHERE a.local_date = ? AND s.is_active = 1
             AND a.entry_status = 'approved' AND a.exit_at IS NOT NULL
             AND (a.exit_status IS NULL OR a.exit_status = 'approved')
           GROUP BY a.student_id
          HAVING SUM(CASE WHEN a.slot = 2 THEN 1 ELSE 0 END) > 0
        )) AS complete`,
  )
    .bind(date, date, date, date)
    .first<{
      total: number;
      active: number | null;
      entries: number;
      entrants: number;
      present: number;
      complete: number;
    }>();

  const total = stats?.total ?? 0;
  const active = stats?.active ?? 0;
  const present = stats?.present ?? 0;
  const entrants = stats?.entrants ?? 0;
  const completeCount = stats?.complete ?? 0;

  return {
    totalStudents: total,
    activeStudents: active,
    inactiveStudents: total - active,
    todayEntries: stats?.entries ?? 0,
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
