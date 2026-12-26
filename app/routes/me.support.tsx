import type { Route } from "./+types/me.support";
import {
  fail,
  mutationGuard,
  ok,
  readJson,
  requireStudent,
  zodFieldErrors,
} from "~/.server/guards";
import { clientIp } from "~/.server/session";
import { consumeRateLimit } from "~/.server/realtime/rate-limit";
import {
  supportTicketCreateSchema,
  supportTicketReplySchema,
} from "~/shared/schemas";
import { PageHeader } from "~/components/ui";
import { SupportDesk } from "~/components/SupportDesk";

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireStudent(request);
  const { listTicketsForStudent } = await import(
    "~/.server/services/support-tickets"
  );
  const tickets = await listTicketsForStudent(user.studentId);
  return {
    tickets,
  };
}

export async function action({ request }: Route.ActionArgs) {
  const user = await requireStudent(request);
  const guard = mutationGuard(request);
  if (guard) return guard;

  const body = await readJson(request);
  if (!body) return fail("درخواست نامعتبر است.");
  const intent =
    typeof (body as { intent?: unknown }).intent === "string"
      ? (body as { intent: string }).intent
      : "";

  // Opening a ticket clears its unread badge; it is a read marker, not a
  // message, so it does not count against the posting rate limit.
  if (intent === "read") {
    const ticketId =
      typeof (body as { ticketId?: unknown }).ticketId === "string"
        ? (body as { ticketId: string }).ticketId
        : "";
    if (!ticketId) return fail("تیکت مشخص نشده است.");
    const { markTicketAsRead } = await import(
      "~/.server/services/support-tickets"
    );
    const marked = await markTicketAsRead({ ticketId, student: user });
    return marked ? ok() : fail("تیکت پیدا نشد.");
  }

  const ip = clientIp(request);
  const limit = await consumeRateLimit(
    `support-ticket:${user.studentId}:${ip}`,
    20,
    10 * 60 * 1000,
  );
  if (!limit.allowed) {
    return fail(
      "تعداد پیام‌های اخیر شما زیاد است. چند دقیقه بعد دوباره تلاش کنید.",
    );
  }

  if (intent === "create") {
    const parsed = supportTicketCreateSchema.safeParse(body);
    if (!parsed.success) {
      return fail("اطلاعات تیکت معتبر نیست.", zodFieldErrors(parsed.error));
    }
    const { createTicket } = await import("~/.server/services/support-tickets");
    await createTicket({
      student: user,
      category: parsed.data.category,
      subject: parsed.data.subject,
      body: parsed.data.body,
      ip,
    });
    return ok("تیکت شما ارسال شد.");
  }

  if (intent === "reply") {
    const parsed = supportTicketReplySchema.safeParse(body);
    if (!parsed.success) {
      return fail("پیام معتبر نیست.", zodFieldErrors(parsed.error));
    }
    const { replyToTicket } = await import(
      "~/.server/services/support-tickets"
    );
    const result = await replyToTicket({
      ticketId: parsed.data.ticketId,
      body: parsed.data.body,
      attachments: parsed.data.attachments,
      student: user,
      ip,
    });
    return result.ok ? ok("پاسخ شما ارسال شد.") : fail(result.error);
  }

  return fail("عملیات نامعتبر است.");
}

export function meta() {
  return [{ title: "تیکت پشتیبانی | سرو" }];
}

export default function MemberSupport({ loaderData }: Route.ComponentProps) {
  const { tickets } = loaderData;
  return (
    <div>
      <PageHeader
        title="تیکت پشتیبانی"
        description="ارسال و پیگیری درخواست‌های پشتیبانی"
      />
      <SupportDesk tickets={tickets} role="student" />
    </div>
  );
}
