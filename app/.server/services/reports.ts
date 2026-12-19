import { env } from "~/.server/env";
import { minutesBetween } from "~/shared/date";
import { buildState, type SlotRow } from "~/shared/attendance";
import type { AttendanceState, StudentSummaryRow } from "~/shared/types";
import { autoCloseExpiredSessions } from "./attendance";

export type ReportStudentRow = {
  studentId: string;
  firstName: string;
  lastName: string;
  seatNo: number;
  grade: string | null;
  school: string | null;
  state: AttendanceState;
  minutes: number;
  openSessions: number;
};

export type RangeDetailRow = {
  id: string;
  localDate: string;
  slot: number;
  entryAt: string;
  exitAt: string | null;
  minutes: number | null;
  studentId: string;
  firstName: string;
  lastName: string;
  seatNo: number;
};

export type PaymentReportRow = {
  id: string;
  paidOn: string;
  amount: number;
  note: string | null;
  studentId: string;
  firstName: string;
  lastName: string;
  seatNo: number;
};

type RawStudentDay = {
  id: string;
  first_name: string;
  last_name: string;
  seat_no: number;
  grade: string | null;
  school: string | null;
  slot: number | null;
  entry_at: string | null;
  exit_at: string | null;
  entry_status: string | null;
  exit_status: string | null;
};

export async function getDailyReport(date: string): Promise<ReportStudentRow[]> {
  await autoCloseExpiredSessions();
  const result = await env.DB.prepare(
    `SELECT s.id, s.first_name, s.last_name, s.seat_no, s.grade, s.school,
            a.slot, a.entry_at, a.exit_at, a.entry_status, a.exit_status
     FROM students s
     LEFT JOIN attendance_sessions a
       ON a.student_id = s.id AND a.local_date = ?
     WHERE s.is_active = 1 OR a.id IS NOT NULL
     ORDER BY s.name_sort_key, s.seat_no, a.slot`,
  )
    .bind(date)
    .all<RawStudentDay>();

  const map = new Map<
    string,
    {
      student: RawStudentDay;
      slots: SlotRow[];
      minutes: number;
      open: number;
    }
  >();

  for (const row of result.results) {
    let entry = map.get(row.id);
    if (!entry) {
      entry = { student: row, slots: [], minutes: 0, open: 0 };
      map.set(row.id, entry);
    }
    if (row.slot && row.entry_at) {
      // Pending self-punches are not real attendance yet: keep the minutes out
      // of the day totals and let buildState mark the member as waiting.
      const entryPending = row.entry_status === "pending";
      const exitPending = row.exit_status === "pending";
      entry.slots.push({
        slot: row.slot,
        entryAt: row.entry_at,
        exitAt: row.exit_at,
        entryStatus: entryPending ? "pending" : "approved",
        exitStatus: row.exit_at
          ? exitPending
            ? "pending"
            : "approved"
          : null,
      });
      if (!entryPending) {
        const minutes = exitPending
          ? null
          : minutesBetween(row.entry_at, row.exit_at);
        if (minutes === null) entry.open += 1;
        else entry.minutes += minutes;
      }
    }
  }

  return [...map.values()].map((entry) => ({
    studentId: entry.student.id,
    firstName: entry.student.first_name,
    lastName: entry.student.last_name,
    seatNo: entry.student.seat_no,
    grade: entry.student.grade,
    school: entry.student.school,
    state: buildState(entry.slots),
    minutes: entry.minutes,
    openSessions: entry.open,
  }));
}

export async function getAttendanceRange(
  from: string,
  to: string,
  studentId?: string,
): Promise<RangeDetailRow[]> {
  await autoCloseExpiredSessions();
  const conditions = [
    "a.local_date >= ?",
    "a.local_date <= ?",
    "a.entry_status = 'approved'",
  ];
  const params: string[] = [from, to];
  if (studentId) {
    conditions.push("a.student_id = ?");
    params.push(studentId);
  }

  const result = await env.DB.prepare(
    `SELECT a.id, a.local_date, a.slot, a.entry_at, a.exit_at,
            a.exit_status,
            s.id AS student_id, s.first_name, s.last_name, s.seat_no
     FROM attendance_sessions a
     JOIN students s ON s.id = a.student_id
     WHERE ${conditions.join(" AND ")}
     ORDER BY a.local_date, s.name_sort_key, s.seat_no, a.slot`,
  )
    .bind(...params)
    .all<{
      id: string;
      local_date: string;
      slot: number;
      entry_at: string;
      exit_at: string | null;
      exit_status: string | null;
      student_id: string;
      first_name: string;
      last_name: string;
      seat_no: number;
    }>();

  return result.results.map((row) => {
    const exitAt = row.exit_status === "pending" ? null : row.exit_at;
    return {
      id: row.id,
      localDate: row.local_date,
      slot: row.slot,
      entryAt: row.entry_at,
      exitAt,
      minutes: minutesBetween(row.entry_at, exitAt),
      studentId: row.student_id,
      firstName: row.first_name,
      lastName: row.last_name,
      seatNo: row.seat_no,
    };
  });
}

export async function getStudentSummaries(
  from: string,
  to: string,
): Promise<StudentSummaryRow[]> {
  await autoCloseExpiredSessions();
  const students = await env.DB.prepare(
    `SELECT id, first_name, last_name, seat_no, name_sort_key, is_active
     FROM students
     ORDER BY name_sort_key, seat_no`,
  ).all<{
    id: string;
    first_name: string;
    last_name: string;
    seat_no: number;
    name_sort_key: string;
    is_active: number;
  }>();

  const sessions = await env.DB.prepare(
    `SELECT student_id, local_date, entry_at, exit_at, exit_status
     FROM attendance_sessions
     WHERE local_date >= ? AND local_date <= ?
       AND entry_status = 'approved'`,
  )
    .bind(from, to)
    .all<{
      student_id: string;
      local_date: string;
      entry_at: string;
      exit_at: string | null;
      exit_status: string | null;
    }>();

  const aggregates = new Map<
    string,
    { days: Set<string>; sessions: number; minutes: number; open: number }
  >();

  for (const row of sessions.results) {
    let entry = aggregates.get(row.student_id);
    if (!entry) {
      entry = { days: new Set(), sessions: 0, minutes: 0, open: 0 };
      aggregates.set(row.student_id, entry);
    }
    entry.days.add(row.local_date);
    entry.sessions += 1;
    const minutes =
      row.exit_status === "pending"
        ? null
        : minutesBetween(row.entry_at, row.exit_at);
    if (minutes === null) entry.open += 1;
    else entry.minutes += minutes;
  }

  // Inactive members keep their historical rows so summary totals reconcile
  // with the detail and payments tabs for the same range.
  return students.results
    .filter((student) => student.is_active === 1 || aggregates.has(student.id))
    .map((student) => {
    const aggregate = aggregates.get(student.id);
    return {
      studentId: student.id,
      firstName: student.first_name,
      lastName: student.last_name,
      seatNo: student.seat_no,
      days: aggregate?.days.size ?? 0,
      sessions: aggregate?.sessions ?? 0,
      minutes: aggregate?.minutes ?? 0,
      openSessions: aggregate?.open ?? 0,
    };
  });
}

export async function getPaymentsRange(
  from: string,
  to: string,
): Promise<PaymentReportRow[]> {
  const result = await env.DB.prepare(
    `SELECT p.id, p.paid_on, p.amount, p.note,
            s.id AS student_id, s.first_name, s.last_name, s.seat_no
     FROM payments p
     JOIN students s ON s.id = p.student_id
     WHERE p.paid_on >= ? AND p.paid_on <= ?
     ORDER BY p.paid_on, s.name_sort_key, s.seat_no`,
  )
    .bind(from, to)
    .all<{
      id: string;
      paid_on: string;
      amount: number;
      note: string | null;
      student_id: string;
      first_name: string;
      last_name: string;
      seat_no: number;
    }>();

  return result.results.map((row) => ({
    id: row.id,
    paidOn: row.paid_on,
    amount: row.amount,
    note: row.note,
    studentId: row.student_id,
    firstName: row.first_name,
    lastName: row.last_name,
    seatNo: row.seat_no,
  }));
}
