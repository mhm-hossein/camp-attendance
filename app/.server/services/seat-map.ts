import { env } from "~/.server/env";
import { autoCloseExpiredSessions } from "./attendance";

export type SeatMapStudent = {
  id: string;
  firstName: string;
  lastName: string;
  seatNo: number;
};

export type SeatMapData = {
  students: SeatMapStudent[];
  presentIds: string[];
};

export async function getSeatMapData(date: string): Promise<SeatMapData> {
  await autoCloseExpiredSessions();
  const students = await env.DB.prepare(
    `SELECT id, first_name, last_name, seat_no
     FROM students
     WHERE is_active = 1 AND seat_no > 0
     ORDER BY seat_no`,
  ).all<{
    id: string;
    first_name: string;
    last_name: string;
    seat_no: number;
  }>();

  const attendance = await env.DB.prepare(
    `SELECT a.student_id
     FROM attendance_sessions a
     WHERE a.local_date = ?
       AND a.entry_at IS NOT NULL
       AND a.entry_status = 'approved'
       AND (a.exit_at IS NULL OR a.exit_status = 'pending')
       AND a.slot = (
         SELECT MAX(b.slot) FROM attendance_sessions b
         WHERE b.student_id = a.student_id
           AND b.local_date = a.local_date
           AND b.entry_at IS NOT NULL
           AND b.entry_status = 'approved'
       )`,
  )
    .bind(date)
    .all<{ student_id: string }>();

  return {
    students: students.results.map((row) => ({
      id: row.id,
      firstName: row.first_name,
      lastName: row.last_name,
      seatNo: row.seat_no,
    })),
    presentIds: attendance.results.map((row) => row.student_id),
  };
}

export type PublicSeatMap = {
  /** Seats reserved by active members. */
  occupied: number[];
  /** Seats whose member has entered today. */
  present: number[];
  /** Display names keyed by seat number, for the public seat layout. */
  names: Record<number, string>;
};

/**
 * Occupancy for the public home page. The seat layout labels each seat with the
 * member name so visitors can recognise whose seat is reserved or occupied.
 */
export async function getPublicSeatMap(date: string): Promise<PublicSeatMap> {
  await autoCloseExpiredSessions();
  const [students, present] = await Promise.all([
    env.DB.prepare(
      `SELECT seat_no, first_name, last_name FROM students
       WHERE is_active = 1 AND seat_no > 0
       ORDER BY seat_no`,
    ).all<{ seat_no: number; first_name: string; last_name: string }>(),
    env.DB.prepare(
      `SELECT DISTINCT s.seat_no
       FROM attendance_sessions a
       JOIN students s ON s.id = a.student_id
       WHERE a.local_date = ? AND a.entry_at IS NOT NULL
         AND a.entry_status = 'approved'
         AND (a.exit_at IS NULL OR a.exit_status = 'pending')
         AND a.slot = (
           SELECT MAX(b.slot) FROM attendance_sessions b
           WHERE b.student_id = a.student_id
             AND b.local_date = a.local_date
             AND b.entry_at IS NOT NULL
             AND b.entry_status = 'approved'
         )
         AND s.is_active = 1 AND s.seat_no > 0`,
    )
      .bind(date)
      .all<{ seat_no: number }>(),
  ]);

  const names: Record<number, string> = {};
  for (const row of students.results) {
    names[row.seat_no] = `${row.first_name} ${row.last_name}`;
  }

  return {
    occupied: students.results.map((row) => row.seat_no),
    present: present.results.map((row) => row.seat_no),
    names,
  };
}
