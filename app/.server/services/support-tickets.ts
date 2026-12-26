import { env } from "~/.server/env";
import { DEFAULT_SUPPORT_TICKET_CATEGORY, MAX_MEMBER_ATTACHMENT_BYTES } from "~/shared/constants";
import { logAudit } from "./audit";
import { prepareSupportAttachments } from "./support-attachments";
import type {
  AdminSessionUser,
  StudentSessionUser,
  SupportAttachmentUpload,
  SupportSenderRole,
  SupportTicket,
  SupportTicketAttachment,
  SupportTicketMessage,
  SupportTicketStatus,
  SupportTicketStatusEvent,
} from "~/shared/types";

type TicketRow = {
  id: string;
  code: string;
  student_id: string;
  subject: string;
  category: string;
  status: string;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  student_read_at: string | null;
  admin_read_at: string | null;
  student_name: string;
  seat_no: number;
};

type MessageRow = {
  id: string;
  ticket_id: string;
  sender_role: string;
  sender_name: string;
  body: string;
  created_at: string;
};

type AttachmentRow = {
  id: string;
  ticket_id: string;
  message_id: string;
  file_name: string;
  mime: string;
  size: number;
};

type StatusEventRow = {
  id: string;
  ticket_id: string;
  event: string;
  created_at: string;
};

const TICKET_SELECT = `SELECT t.id, t.code, t.student_id, t.subject, t.category, t.status,
  t.created_at, t.updated_at, t.closed_at,
  t.student_read_at, t.admin_read_at,
  TRIM(COALESCE(s.first_name, '') || ' ' || COALESCE(s.last_name, '')) AS student_name,
  s.seat_no
  FROM support_tickets t
  JOIN students s ON s.id = t.student_id`;

async function withMessages(rows: TicketRow[]): Promise<SupportTicket[]> {
  if (rows.length === 0) return [];
  const placeholders = rows.map(() => "?").join(", ");
  const ids = rows.map((row) => row.id);
  const [messageResult, attachmentResult, eventResult] = await Promise.all([
    env.DB.prepare(
      `SELECT id, ticket_id, sender_role, sender_name, body, created_at
       FROM support_ticket_messages
       WHERE ticket_id IN (${placeholders})
       ORDER BY created_at ASC, rowid ASC`,
    )
      .bind(...ids)
      .all<MessageRow>(),
    env.DB.prepare(
      `SELECT id, ticket_id, message_id, file_name, mime, size
       FROM support_ticket_attachments
       WHERE ticket_id IN (${placeholders})
       ORDER BY created_at ASC, rowid ASC`,
    )
      .bind(...ids)
      .all<AttachmentRow>(),
    env.DB.prepare(
      `SELECT id, ticket_id, event, created_at
       FROM support_ticket_status_events
       WHERE ticket_id IN (${placeholders})
       ORDER BY created_at ASC, rowid ASC`,
    )
      .bind(...ids)
      .all<StatusEventRow>(),
  ]);

  const attachmentsByMessage = new Map<string, SupportTicketAttachment[]>();
  for (const row of attachmentResult.results) {
    const list = attachmentsByMessage.get(row.message_id) ?? [];
    list.push({
      id: row.id,
      name: row.file_name,
      mime: row.mime,
      size: row.size,
    });
    attachmentsByMessage.set(row.message_id, list);
  }

  const byTicket = new Map<string, SupportTicketMessage[]>();
  for (const row of messageResult.results) {
    const list = byTicket.get(row.ticket_id) ?? [];
    list.push({
      id: row.id,
      senderRole: row.sender_role as SupportSenderRole,
      senderName: row.sender_name,
      body: row.body,
      createdAt: row.created_at,
      attachments: attachmentsByMessage.get(row.id) ?? [],
    });
    byTicket.set(row.ticket_id, list);
  }

  const eventsByTicket = new Map<string, SupportTicketStatusEvent[]>();
  for (const row of eventResult.results) {
    const list = eventsByTicket.get(row.ticket_id) ?? [];
    list.push({
      id: row.id,
      type: row.event === "reopened" ? "reopened" : "closed",
      createdAt: row.created_at,
    });
    eventsByTicket.set(row.ticket_id, list);
  }

  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    studentId: row.student_id,
    studentName: row.student_name,
    seatNo: row.seat_no,
    subject: row.subject,
    category: row.category,
    status: row.status as SupportTicketStatus,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    closedAt: row.closed_at,
    studentReadAt: row.student_read_at,
    adminReadAt: row.admin_read_at,
    messages: byTicket.get(row.id) ?? [],
    statusEvents: eventsByTicket.get(row.id) ?? [],
  }));
}

export async function listTicketsForStudent(
  studentId: string,
): Promise<SupportTicket[]> {
  const result = await env.DB.prepare(
    `${TICKET_SELECT} WHERE t.student_id = ? ORDER BY t.updated_at DESC LIMIT 50`,
  )
    .bind(studentId)
    .all<TicketRow>();
  return withMessages(result.results);
}

export async function listTicketsForAdmin(
  filters: { category?: string; unread?: boolean } = {},
): Promise<SupportTicket[]> {
  const clauses: string[] = [];
  const params: string[] = [];
  if (filters.category) {
    clauses.push("t.category = ?");
    params.push(filters.category);
  }
  if (filters.unread) {
    clauses.push(
      "t.status = 'open' AND (t.admin_read_at IS NULL OR t.admin_read_at < t.updated_at)",
    );
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const stmt = env.DB.prepare(
    `${TICKET_SELECT}
     ${where}
     ORDER BY t.updated_at DESC, t.created_at DESC
     LIMIT 100`,
  );
  const result = await (
    params.length ? stmt.bind(...params) : stmt
  ).all<TicketRow>();
  return withMessages(result.results);
}

/**
 * Tickets waiting for an admin that the admin has not opened yet. Reading a
 * ticket stamps `admin_read_at`, so the nav badge drops as soon as it is seen;
 * a later member reply bumps `updated_at` and makes it unread again.
 */
export async function countOpenTickets(): Promise<number> {
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS count FROM support_tickets
     WHERE status = 'open'
       AND (admin_read_at IS NULL OR admin_read_at < updated_at)`,
  ).first<{ count: number }>();
  return Number(row?.count ?? 0);
}

/** Header counters for the admin support panel (all tickets, not the filtered view). */
export async function getAdminTicketCounts(): Promise<{
  open: number;
  unread: number;
}> {
  const row = await env.DB.prepare(
    `SELECT
       SUM(CASE WHEN status <> 'done' THEN 1 ELSE 0 END) AS open_count,
       SUM(CASE WHEN status = 'open' AND (admin_read_at IS NULL OR admin_read_at < updated_at) THEN 1 ELSE 0 END) AS unread_count
     FROM support_tickets`,
  ).first<{ open_count: number | null; unread_count: number | null }>();
  return {
    open: Number(row?.open_count ?? 0),
    unread: Number(row?.unread_count ?? 0),
  };
}

export async function countWaitingTicketsForStudent(
  studentId: string,
): Promise<number> {
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS count FROM support_tickets
     WHERE student_id = ? AND status = 'waiting'
       AND (student_read_at IS NULL OR student_read_at < updated_at)`,
  )
    .bind(studentId)
    .first<{ count: number }>();
  return Number(row?.count ?? 0);
}

/**
 * Marks a ticket's conversation as read for one side. Does not touch
 * `updated_at`, so the other side's badge is unaffected.
 */
export async function markTicketAsRead(input: {
  ticketId: string;
  student?: StudentSessionUser;
  admin?: AdminSessionUser;
}): Promise<boolean> {
  if (!input.student && !input.admin) return false;
  const ticket = await getTicket(input.ticketId);
  if (!ticket) return false;
  if (input.student && ticket.student_id !== input.student.studentId) {
    return false;
  }
  const column = input.admin ? "admin_read_at" : "student_read_at";
  const result = await env.DB.prepare(
    `UPDATE support_tickets SET ${column} = ? WHERE id = ?`,
  )
    .bind(new Date().toISOString(), ticket.id)
    .run();
  return (result.meta?.changes ?? 0) > 0;
}

type TicketStudent = Pick<
  StudentSessionUser,
  "studentId" | "username" | "firstName" | "lastName"
>;

async function insertTicketOnce(input: {
  student: TicketStudent;
  actor: AdminSessionUser | StudentSessionUser;
  category?: string;
  subject: string;
  body: string;
  ip?: string;
}): Promise<string> {
  const admin = input.actor.role === "admin" ? input.actor : null;
  const next = await env.DB.prepare(
    "SELECT COALESCE(MAX(CAST(code AS INTEGER)), 1000) + 1 AS code FROM support_tickets",
  ).first<{ code: number }>();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const senderName = admin
    ? admin.displayName
    : `${input.student.firstName} ${input.student.lastName}`.trim();
  const senderRole = admin ? "admin" : "student";
  const senderId = admin ? admin.adminId : input.student.studentId;
  // Admin-opened tickets start as waiting for the member's reply and are
  // already marked read by their creator.
  const status = admin ? "waiting" : "open";
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO support_tickets
       (id, code, student_id, subject, category, status, created_at, updated_at, closed_at, admin_read_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
    ).bind(
      id,
      String(next?.code ?? 1001),
      input.student.studentId,
      input.subject.trim(),
      input.category || DEFAULT_SUPPORT_TICKET_CATEGORY,
      status,
      now,
      now,
      admin ? now : null,
    ),
    env.DB.prepare(
      `INSERT INTO support_ticket_messages
       (id, ticket_id, sender_role, sender_id, sender_name, body, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      crypto.randomUUID(),
      id,
      senderRole,
      senderId,
      senderName,
      input.body.trim(),
      now,
    ),
  ]);
  const actor = admin
    ? admin
    : {
        role: "student" as const,
        studentId: input.student.studentId,
        username: input.student.username,
        displayName: senderName,
      };
  await logAudit({
    actor,
    action: "support_ticket.create",
    targetType: "support_ticket",
    targetId: id,
    after: { subject: input.subject.trim() },
    ip: input.ip,
  });
  return id;
}

// Two members opening a ticket at the same moment both read the same
// MAX(code) + 1; the loser hits the UNIQUE index on code and, uncaught,
// the member sees a 500. Read a fresh maximum and try again.
async function insertTicket(input: Parameters<typeof insertTicketOnce>[0]) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await insertTicketOnce(input);
    } catch (error) {
      lastError = error;
      const message = String((error as { message?: string })?.message ?? error);
      if (!/unique/i.test(message)) throw error;
    }
  }
  throw lastError;
}

export async function createTicket(input: {
  student: StudentSessionUser;
  category?: string;
  subject: string;
  body: string;
  ip?: string;
}): Promise<string> {
  return insertTicket({ ...input, actor: input.student });
}

/** An admin opens a ticket on behalf of a member; the first message is the admin's. */
export async function createAdminTicket(input: {
  student: TicketStudent;
  admin: AdminSessionUser;
  category?: string;
  subject: string;
  body: string;
  ip?: string;
}): Promise<string> {
  return insertTicket({
    student: input.student,
    actor: input.admin,
    category: input.category,
    subject: input.subject,
    body: input.body,
    ip: input.ip,
  });
}

async function getTicket(ticketId: string): Promise<{
  id: string;
  student_id: string;
  status: string;
  subject: string;
} | null> {
  return env.DB.prepare(
    "SELECT id, student_id, status, subject FROM support_tickets WHERE id = ?",
  )
    .bind(ticketId)
    .first<{
      id: string;
      student_id: string;
      status: string;
      subject: string;
    }>();
}

export async function replyToTicket(input: {
  ticketId: string;
  body: string;
  attachments?: SupportAttachmentUpload[];
  student?: StudentSessionUser;
  admin?: AdminSessionUser;
  ip?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const ticket = await getTicket(input.ticketId);
  if (!ticket) return { ok: false, error: "تیکت پیدا نشد." };
  if (input.student && ticket.student_id !== input.student.studentId) {
    return { ok: false, error: "امکان پاسخ به این تیکت را ندارید." };
  }
  if (ticket.status === "done") {
    return { ok: false, error: "این تیکت بسته شده است." };
  }

  const body = input.body.trim();
  const attachments = prepareSupportAttachments(input.attachments);
  if (!attachments.ok) return { ok: false, error: attachments.error };

  // Only replies carry files, and only a member's own uploads count against
  // them — an admin attaching a screenshot is not the member's budget.
  if (input.student && attachments.data.length > 0) {
    const incoming = attachments.data.reduce((sum, file) => sum + file.size, 0);
    const row = await env.DB.prepare(
      `SELECT COALESCE(SUM(a.size), 0) AS used
         FROM support_ticket_attachments a
         JOIN support_ticket_messages m ON m.id = a.message_id
         JOIN support_tickets t ON t.id = a.ticket_id
        WHERE t.student_id = ? AND m.sender_role = 'student'`,
    )
      .bind(input.student.studentId)
      .first<{ used: number }>();
    const used = row?.used ?? 0;
    if (used + incoming > MAX_MEMBER_ATTACHMENT_BYTES) {
      return {
        ok: false,
        error:
          "سهمیهٔ فایل شما پر شده است؛ برای ادامه با پشتیبانی تماس بگیرید.",
      };
    }
  }
  if (!body && attachments.data.length === 0) {
    return { ok: false, error: "متن پیام یا فایل پیوست الزامی است." };
  }

  const role: SupportSenderRole = input.admin ? "admin" : "student";
  const senderName = input.admin
    ? input.admin.displayName
    : `${input.student!.firstName} ${input.student!.lastName}`.trim();
  const senderId = input.admin ? input.admin.adminId : input.student!.studentId;
  const nextStatus: SupportTicketStatus = role === "admin" ? "waiting" : "open";
  const now = new Date().toISOString();
  const messageId = crypto.randomUUID();

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO support_ticket_messages
       (id, ticket_id, sender_role, sender_id, sender_name, body, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(messageId, ticket.id, role, senderId, senderName, body, now),
    ...attachments.data.map((attachment) =>
      env.DB.prepare(
        `INSERT INTO support_ticket_attachments
         (id, ticket_id, message_id, file_name, mime, size, data, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        crypto.randomUUID(),
        ticket.id,
        messageId,
        attachment.name,
        attachment.mime,
        attachment.size,
        attachment.data,
        now,
      ),
    ),
    input.admin
      ? env.DB.prepare(
          "UPDATE support_tickets SET status = ?, updated_at = ?, admin_read_at = ? WHERE id = ?",
        ).bind(nextStatus, now, now, ticket.id)
      : env.DB.prepare(
          "UPDATE support_tickets SET status = ?, updated_at = ?, student_read_at = ? WHERE id = ?",
        ).bind(nextStatus, now, now, ticket.id),
  ]);

  if (input.admin) {
    await logAudit({
      actor: input.admin,
      action: "support_ticket.reply",
      targetType: "support_ticket",
      targetId: ticket.id,
      ip: input.ip,
    });
  }
  return { ok: true };
}

/**
 * Permanently removes a closed ticket and every row it owns: messages,
 * attachments (including their inline base64 file data), status events and
 * earlier audit entries that mention the ticket. Only then is the ticket row
 * itself deleted, so no orphaned content can survive anywhere.
 */
export async function deleteTicket(input: {
  ticketId: string;
  admin: AdminSessionUser;
  ip?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const ticket = await env.DB.prepare(
    "SELECT id, code, status FROM support_tickets WHERE id = ?",
  )
    .bind(input.ticketId)
    .first<{ id: string; code: string; status: string }>();
  if (!ticket) return { ok: false, error: "تیکت پیدا نشد." };
  if (ticket.status !== "done") {
    return {
      ok: false,
      error: "ابتدا تیکت را ببندید، سپس آن را حذف کنید.",
    };
  }
  await env.DB.batch([
    env.DB.prepare(
      "DELETE FROM support_ticket_attachments WHERE ticket_id = ?",
    ).bind(ticket.id),
    env.DB.prepare(
      "DELETE FROM support_ticket_status_events WHERE ticket_id = ?",
    ).bind(ticket.id),
    env.DB.prepare("DELETE FROM support_ticket_messages WHERE ticket_id = ?").bind(
      ticket.id,
    ),
    env.DB.prepare(
      "DELETE FROM audit_logs WHERE target_type = 'support_ticket' AND target_id = ?",
    ).bind(ticket.id),
    env.DB.prepare("DELETE FROM support_tickets WHERE id = ?").bind(ticket.id),
  ]);
  await logAudit({
    actor: input.admin,
    action: "support_ticket.delete",
    targetType: "support_ticket",
    targetId: ticket.id,
    before: { code: ticket.code, status: ticket.status },
    ip: input.ip,
  });
  return { ok: true };
}

export async function setTicketStatus(input: {
  ticketId: string;
  status: SupportTicketStatus;
  admin: AdminSessionUser;
  ip?: string;
}): Promise<boolean> {
  const ticket = await getTicket(input.ticketId);
  if (!ticket) return false;
  const now = new Date().toISOString();
  const statusEvent =
    input.status === "done" && ticket.status !== "done"
      ? "closed"
      : input.status !== "done" && ticket.status === "done"
        ? "reopened"
        : null;
  // Status changes (closing or reopening) are admin actions on a ticket the
  // admin is already looking at, so they also clear its unread marker.
  const results = await env.DB.batch([
    env.DB.prepare(
      `UPDATE support_tickets
       SET status = ?, closed_at = ?, updated_at = ?, admin_read_at = ?
       WHERE id = ?`,
    ).bind(
      input.status,
      input.status === "done" ? now : null,
      now,
      now,
      ticket.id,
    ),
    ...(statusEvent
      ? [
          env.DB.prepare(
            `INSERT INTO support_ticket_status_events
             (id, ticket_id, event, created_at)
             VALUES (?, ?, ?, ?)`,
          ).bind(crypto.randomUUID(), ticket.id, statusEvent, now),
        ]
      : []),
  ]);
  if ((results[0]?.meta?.changes ?? 0) > 0) {
    await logAudit({
      actor: input.admin,
      action: "support_ticket.status",
      targetType: "support_ticket",
      targetId: ticket.id,
      before: { status: ticket.status },
      after: { status: input.status },
      ip: input.ip,
    });
  }
  return true;
}
