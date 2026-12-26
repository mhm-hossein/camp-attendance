import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminSessionUser, StudentSessionUser } from "~/shared/types";
import { MAX_MEMBER_ATTACHMENT_BYTES } from "~/shared/constants";

/**
 * Support tickets keep a member ↔ admin conversation. Members only ever see
 * their own tickets, replies move the ticket between the two queues, and a
 * closed ticket must be reopened before another message can be added.
 */

let env: typeof import("../env").env;
let createTicket: typeof import("./support-tickets").createTicket;
let listTicketsForStudent: typeof import("./support-tickets").listTicketsForStudent;
let listTicketsForAdmin: typeof import("./support-tickets").listTicketsForAdmin;
let countOpenTickets: typeof import("./support-tickets").countOpenTickets;
let countWaitingTicketsForStudent: typeof import("./support-tickets").countWaitingTicketsForStudent;
let markTicketAsRead: typeof import("./support-tickets").markTicketAsRead;
let replyToTicket: typeof import("./support-tickets").replyToTicket;
let setTicketStatus: typeof import("./support-tickets").setTicketStatus;
let deleteTicket: typeof import("./support-tickets").deleteTicket;
let getSupportAttachment: typeof import("./support-attachments").getSupportAttachment;
let prepareSupportAttachments: typeof import("./support-attachments").prepareSupportAttachments;
let getAdminNotifications: typeof import("./notifications").getAdminNotifications;
let getStudentNotifications: typeof import("./notifications").getStudentNotifications;

let seq = 0;

const admin: AdminSessionUser = {
  role: "admin",
  sessionId: "admin-session",
  adminId: "admin-1",
  username: "admin",
  displayName: "مدیر تست",
  adminRole: "owner",
  isPrimary: true,
};

function student(id: string): StudentSessionUser {
  return {
    role: "student",
    sessionId: `session-${id}`,
    studentId: id,
    username: id,
    firstName: "علی",
    lastName: "احمدی",
    nationalId: id,
    seatNo: 101,
    isDefaultPassword: false,
    membershipStart: null,
    membershipEnd: null,
    cardToken: null,
  };
}

async function makeStudent(): Promise<string> {
  seq += 1;
  const id = `support-student-${seq}`;
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO students
       (id, national_id, first_name, last_name, name_norm, name_sort_key,
        seat_no, is_active, created_at, updated_at)
     VALUES (?, ?, 'علی', 'احمدی', 'علی احمدی', 'احمدی علی', ?, 1, ?, ?)`,
  )
    .bind(id, String(3000000000 + seq), 100 + seq, now, now)
    .run();
  return id;
}

beforeAll(async () => {
  process.env.DATABASE_PATH = ":memory:";
  ({ env } = await import("../env"));
  const { migrate } = await import("../db/migrate");
  await migrate(env.DB);
  ({
    createTicket,
    listTicketsForStudent,
    listTicketsForAdmin,
    countOpenTickets,
    countWaitingTicketsForStudent,
    markTicketAsRead,
    replyToTicket,
    setTicketStatus,
    deleteTicket,
  } = await import("./support-tickets"));
  ({ getSupportAttachment, prepareSupportAttachments } = await import(
    "./support-attachments"
  ));
  ({ getAdminNotifications, getStudentNotifications } = await import(
    "./notifications"
  ));
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-22T10:00:00.000Z"));
});

describe("support tickets", () => {
  it("creates a ticket with its first message and an audit entry", async () => {
    const studentId = await makeStudent();
    const ticketId = await createTicket({
      student: student(studentId),
      subject: "  مشکل ورود  ",
      body: "  هنگام ثبت ورود خطا می‌دهد.  ",
      ip: "127.0.0.1",
    });

    const tickets = await listTicketsForStudent(studentId);
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toMatchObject({
      id: ticketId,
      subject: "مشکل ورود",
      status: "open",
      studentId,
      studentName: "علی احمدی",
    });
    expect(tickets[0].messages).toHaveLength(1);
    expect(tickets[0].messages[0]).toMatchObject({
      senderRole: "student",
      senderName: "علی احمدی",
      body: "هنگام ثبت ورود خطا می‌دهد.",
    });

    const audit = await env.DB.prepare(
      "SELECT action, target_id FROM audit_logs WHERE target_id = ?",
    )
      .bind(ticketId)
      .all<{ action: string; target_id: string }>();
    expect(audit.results).toEqual([
      { action: "support_ticket.create", target_id: ticketId },
    ]);
  });

  it("moves a ticket between queues as each side replies", async () => {
    const studentId = await makeStudent();
    const ticketId = await createTicket({
      student: student(studentId),
      subject: "سؤال",
      body: "سلام، یک سؤال دارم.",
    });
    expect(await countOpenTickets()).toBeGreaterThan(0);

    vi.setSystemTime(new Date("2026-12-22T10:05:00.000Z"));
    const adminReply = await replyToTicket({
      ticketId,
      body: "سلام، بفرمایید.",
      admin,
    });
    expect(adminReply).toEqual({ ok: true });
    expect(
      (await listTicketsForAdmin()).find((t) => t.id === ticketId)?.status,
    ).toBe("waiting");
    expect(await countWaitingTicketsForStudent(studentId)).toBe(1);

    vi.setSystemTime(new Date("2026-12-22T10:10:00.000Z"));
    const memberReply = await replyToTicket({
      ticketId,
      body: "ممنون، مشکل حل شد.",
      student: student(studentId),
    });
    expect(memberReply).toEqual({ ok: true });
    const ticket = (await listTicketsForStudent(studentId))[0];
    expect(ticket.status).toBe("open");
    expect(await countWaitingTicketsForStudent(studentId)).toBe(0);
    expect(ticket.messages.map((m) => m.senderRole)).toEqual([
      "student",
      "admin",
      "student",
    ]);
  });

  it("clears the unread badges when each side reads the ticket", async () => {
    const studentId = await makeStudent();
    const ticketId = await createTicket({
      student: student(studentId),
      subject: "وضعیت تیکت",
      body: "لطفا وضعیت تیکت من را بررسی کنید.",
    });

    const openBefore = await countOpenTickets();
    expect(openBefore).toBeGreaterThan(0);
    expect(await markTicketAsRead({ ticketId, admin })).toBe(true);
    expect(await countOpenTickets()).toBe(openBefore - 1);

    // The member still has nothing waiting until the admin answers.
    expect(await countWaitingTicketsForStudent(studentId)).toBe(0);
    await replyToTicket({ ticketId, body: "پاسخ مدیر", admin });
    expect(await countWaitingTicketsForStudent(studentId)).toBe(1);

    // Another member cannot clear this ticket's badge.
    const otherId = await makeStudent();
    const markRead = (id: string) =>
      markTicketAsRead({ ticketId, student: student(id) });
    expect(await markRead(otherId)).toBe(false);
    expect(await countWaitingTicketsForStudent(studentId)).toBe(1);

    expect(await markRead(studentId)).toBe(true);
    expect(await countWaitingTicketsForStudent(studentId)).toBe(0);

    // A new admin reply makes it unread for the member again.
    vi.setSystemTime(new Date("2026-12-22T10:20:00.000Z"));
    await replyToTicket({ ticketId, body: "پیگیری دوباره", admin });
    expect(await countWaitingTicketsForStudent(studentId)).toBe(1);
  });

  it("keeps tickets private to their owner", async () => {
    const ownerId = await makeStudent();
    const otherId = await makeStudent();
    const ticketId = await createTicket({
      student: student(ownerId),
      subject: "خصوصی",
      body: "این پیام فقط برای صاحب تیکت است.",
    });

    expect(await listTicketsForStudent(otherId)).toHaveLength(0);
    const denied = await replyToTicket({
      ticketId,
      body: "تلاش برای پاسخ",
      student: student(otherId),
    });
    expect(denied.ok).toBe(false);
    expect((await listTicketsForStudent(ownerId))[0].messages).toHaveLength(1);
  });

  it("closes a ticket and refuses replies until it is reopened", async () => {
    const studentId = await makeStudent();
    const ticketId = await createTicket({
      student: student(studentId),
      subject: "بسته شدن",
      body: "متن اولیه تیکت.",
    });

    expect(await setTicketStatus({ ticketId, status: "done", admin })).toBe(
      true,
    );
    const closed = (await listTicketsForStudent(studentId))[0];
    expect(closed.status).toBe("done");
    expect(closed.closedAt).not.toBeNull();

    const blocked = await replyToTicket({
      ticketId,
      body: "پاسخ بعد از بستن",
      admin,
    });
    expect(blocked).toEqual({ ok: false, error: "این تیکت بسته شده است." });

    expect(await setTicketStatus({ ticketId, status: "open", admin })).toBe(
      true,
    );
    const reopened = (await listTicketsForStudent(studentId))[0];
    expect(reopened.status).toBe("open");
    expect(reopened.closedAt).toBeNull();
  });

  it("records close and reopen events with their timestamps", async () => {
    const studentId = await makeStudent();
    const ticketId = await createTicket({
      student: student(studentId),
      subject: "رویداد وضعیت",
      body: "متن اولیه تیکت.",
    });

    await setTicketStatus({ ticketId, status: "done", admin });
    vi.setSystemTime(new Date("2026-12-22T10:30:00.000Z"));
    await setTicketStatus({ ticketId, status: "open", admin });
    vi.setSystemTime(new Date("2026-12-22T10:45:00.000Z"));
    await setTicketStatus({ ticketId, status: "done", admin });

    const ticket = (await listTicketsForStudent(studentId))[0];
    expect(ticket.statusEvents.map((event) => event.type)).toEqual([
      "closed",
      "reopened",
      "closed",
    ]);
    expect(ticket.statusEvents.map((event) => event.createdAt)).toEqual([
      "2026-12-22T10:00:00.000Z",
      "2026-12-22T10:30:00.000Z",
      "2026-12-22T10:45:00.000Z",
    ]);
  });

  it("stores attachments on replies and restricts oversized files", async () => {
    const studentId = await makeStudent();
    const ticketId = await createTicket({
      student: student(studentId),
      subject: "پیوست",
      body: "متن اولیه تیکت.",
    });
    const data = btoa("hello attachment");

    const result = await replyToTicket({
      ticketId,
      body: "",
      attachments: [{ name: "report.txt", mime: "text/plain", data }],
      student: student(studentId),
    });
    expect(result).toEqual({ ok: true });

    const ticket = (await listTicketsForStudent(studentId))[0];
    const message = ticket.messages[ticket.messages.length - 1];
    expect(message.body).toBe("");
    expect(message.attachments).toHaveLength(1);
    expect(message.attachments[0]).toMatchObject({
      name: "report.txt",
      mime: "text/plain",
      size: "hello attachment".length,
    });
    const stored = await getSupportAttachment(message.attachments[0].id);
    expect(stored).toMatchObject({
      studentId,
      name: "report.txt",
      data,
    });

    const oversized = prepareSupportAttachments([
      {
        name: "large.bin",
        mime: "application/octet-stream",
        data: "A".repeat(7_000_000),
      },
    ]);
    expect(oversized.ok).toBe(false);
  });

  it("stops a member once their stored attachments reach the quota", async () => {
    const studentId = await makeStudent();
    const ticketId = await createTicket({
      student: student(studentId),
      subject: "سهمیه",
      body: "متن اولیه تیکت.",
    });

    // The quota sums the size column, so the row only has to claim the
    // bytes — no need to allocate fifty megabytes to prove the boundary.
    const seed = async (bytes: number) => {
      const ticket = (await listTicketsForStudent(studentId))[0];
      await env.DB.prepare(
        `INSERT INTO support_ticket_attachments
           (id, ticket_id, message_id, file_name, mime, size, data, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          `seed-${bytes}`,
          ticketId,
          ticket.messages[0].id,
          "seed.bin",
          "application/octet-stream",
          bytes,
          "",
          new Date().toISOString(),
        )
        .run();
    };

    const data = btoa("small");
    const reply = (attachments: { name: string; mime: string; data: string }[]) =>
      replyToTicket({
        ticketId,
        body: "",
        attachments,
        student: student(studentId),
      });

    // one byte under: the incoming file still fits
    await seed(MAX_MEMBER_ATTACHMENT_BYTES - 8);
    expect(await reply([{ name: "ok.txt", mime: "text/plain", data }])).toEqual({
      ok: true,
    });

    // exactly at the cap: another upload must be refused, with a message
    // the caller can render rather than a thrown 500
    await seed(MAX_MEMBER_ATTACHMENT_BYTES);
    const refused = await reply([{ name: "more.txt", mime: "text/plain", data }]);
    expect(refused.ok).toBe(false);
    expect(refused.ok === false && refused.error).toContain("سهمیه");
  });

  it("labels member follow-ups on open tickets as replies, not new tickets", async () => {
    const studentId = await makeStudent();
    const subject = "پیگیری بدون پاسخ ادمین";
    const ticketId = await createTicket({
      student: student(studentId),
      subject,
      body: "ایجاد تیکت در پیام اول.",
    });

    const initial = await getAdminNotifications();
    expect(
      initial.find((item) => item.id.startsWith(`ticket:${ticketId}:`))?.title,
    ).toBe(`تیکت پشتیبانی جدید: ${subject}`);

    vi.setSystemTime(new Date("2026-12-22T10:10:00.000Z"));
    await replyToTicket({
      ticketId,
      body: "پیام دوم قبل از پاسخ ادمین",
      student: student(studentId),
    });

    const afterReply = await getAdminNotifications();
    expect(
      afterReply.find((item) => item.id.startsWith(`ticket:${ticketId}:`))
        ?.title,
    ).toBe(`پاسخ عضو به تیکت: ${subject}`);
  });

  it("does not notify the admin when they close and reopen a ticket", async () => {
    const studentId = await makeStudent();
    const subject = "بستن و بازگشایی";
    const ticketId = await createTicket({
      student: student(studentId),
      subject,
      body: "تیکت آزمایشی برای بستن و بازگشایی.",
    });

    const before = await getAdminNotifications();
    const beforeItem = before.find((item) =>
      item.id.startsWith(`ticket:${ticketId}:`),
    );
    expect(beforeItem?.title).toBe(`تیکت پشتیبانی جدید: ${subject}`);

    vi.setSystemTime(new Date("2026-12-22T10:05:00.000Z"));
    expect(await setTicketStatus({ ticketId, status: "done", admin })).toBe(
      true,
    );
    expect(
      (await getAdminNotifications()).some((item) =>
        item.id.startsWith(`ticket:${ticketId}:`),
      ),
    ).toBe(false);

    vi.setSystemTime(new Date("2026-12-22T10:10:00.000Z"));
    expect(await setTicketStatus({ ticketId, status: "open", admin })).toBe(
      true,
    );
    expect(
      (await getAdminNotifications()).some((item) =>
        item.id.startsWith(`ticket:${ticketId}:`),
      ),
    ).toBe(false);
    expect(
      (await listTicketsForAdmin({ unread: true })).some(
        (ticket) => ticket.id === ticketId,
      ),
    ).toBe(false);

    // A new member message still makes the reopened ticket unread/news.
    vi.setSystemTime(new Date("2026-12-22T10:15:00.000Z"));
    await replyToTicket({
      ticketId,
      body: "پیگیری بعد از بازگشایی",
      student: student(studentId),
    });
    expect(
      (await getAdminNotifications()).find((item) =>
        item.id.startsWith(`ticket:${ticketId}:`),
      )?.title,
    ).toBe(`پاسخ عضو به تیکت: ${subject}`);
  });

  it("does not create a new member notification for close/reopen events", async () => {
    const studentId = await makeStudent();
    const ticketId = await createTicket({
      student: student(studentId),
      subject: "رویداد بدون پاسخ جدید",
      body: "متن اولیه تیکت.",
    });

    vi.setSystemTime(new Date("2026-12-22T10:05:00.000Z"));
    await replyToTicket({ ticketId, body: "پاسخ مدیر", admin });

    const afterReply = await getStudentNotifications(studentId);
    const replyItem = afterReply.find((item) =>
      item.id.startsWith(`ticket:${ticketId}:`),
    );
    expect(replyItem?.title).toBe(`پاسخ پشتیبانی به «رویداد بدون پاسخ جدید»`);

    vi.setSystemTime(new Date("2026-12-22T10:10:00.000Z"));
    await setTicketStatus({ ticketId, status: "done", admin });
    vi.setSystemTime(new Date("2026-12-22T10:15:00.000Z"));
    await setTicketStatus({ ticketId, status: "open", admin });

    const afterReopen = await getStudentNotifications(studentId);
    const reopenedItems = afterReopen.filter((item) =>
      item.id.startsWith(`ticket:${ticketId}:`),
    );
    expect(reopenedItems).toHaveLength(1);
    expect(reopenedItems[0].id).toBe(replyItem?.id);
    expect(reopenedItems[0].date).toBe(replyItem?.date);

    // Once the member reads the ticket, close/reopen must not bring the
    // notification back as unread.
    await markTicketAsRead({ ticketId, student: student(studentId) });
    expect(
      (await getStudentNotifications(studentId)).some((item) =>
        item.id.startsWith(`ticket:${ticketId}:`),
      ),
    ).toBe(false);
    await setTicketStatus({ ticketId, status: "done", admin });
    await setTicketStatus({ ticketId, status: "open", admin });
    expect(
      (await getStudentNotifications(studentId)).some((item) =>
        item.id.startsWith(`ticket:${ticketId}:`),
      ),
    ).toBe(false);
  });

  it("deletes a closed ticket and every stored row, attachment and audit entry", async () => {
    const studentId = await makeStudent();
    const ticketId = await createTicket({
      student: student(studentId),
      subject: "حذف کامل تیکت",
      body: "متن اولیه تیکت برای حذف.",
      ip: "127.0.0.1",
    });
    const attachmentData = btoa("sensitive attachment");
    await replyToTicket({
      ticketId,
      body: "",
      attachments: [
        { name: "secret.txt", mime: "text/plain", data: attachmentData },
      ],
      student: student(studentId),
    });
    const attachmentId = (await listTicketsForStudent(studentId))[0].messages
      .flatMap((message) => message.attachments)[0]?.id;
    expect(attachmentId).toBeTruthy();

    const openResult = await deleteTicket({ ticketId, admin });
    expect(openResult.ok).toBe(false);

    await setTicketStatus({ ticketId, status: "done", admin });
    expect(await deleteTicket({ ticketId, admin, ip: "127.0.0.1" })).toEqual({
      ok: true,
    });

    expect((await listTicketsForAdmin()).some((t) => t.id === ticketId)).toBe(
      false,
    );
    expect(await listTicketsForStudent(studentId)).toEqual([]);
    expect(await getSupportAttachment(attachmentId)).toBeNull();
    for (const [table, column] of [
      ["support_ticket_attachments", "ticket_id"],
      ["support_ticket_messages", "ticket_id"],
      ["support_ticket_status_events", "ticket_id"],
      ["support_tickets", "id"],
    ] as const) {
      const row = await env.DB.prepare(
        `SELECT COUNT(*) AS count FROM ${table} WHERE ${column} = ?`,
      )
        .bind(ticketId)
        .first<{ count: number }>();
      expect(Number(row?.count ?? 0)).toBe(0);
    }
    const oldAudits = await env.DB.prepare(
      `SELECT COUNT(*) AS count FROM audit_logs
       WHERE target_type = 'support_ticket' AND target_id = ?
         AND action <> 'support_ticket.delete'`,
    )
      .bind(ticketId)
      .first<{ count: number }>();
    expect(Number(oldAudits?.count ?? 0)).toBe(0);
  });
});
