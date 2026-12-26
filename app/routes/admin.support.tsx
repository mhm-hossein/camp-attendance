import type { Route } from "./+types/admin.support";
import { useNavigate } from "react-router";
import { SUPPORT_TICKET_CATEGORIES } from "~/shared/constants";
import {
  adminMutationLimit,
  fail,
  mutationGuard,
  ok,
  readJson,
  requireAdmin,
  zodFieldErrors,
} from "~/.server/guards";
import { clientIp } from "~/.server/session";
import {
  adminTicketCreateSchema,
  supportTicketReplySchema,
  supportTicketStatusSchema,
} from "~/shared/schemas";
import { PageHeader } from "~/components/ui";
import { SupportDesk } from "~/components/SupportDesk";

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request);
  const { listTicketsForAdmin, getAdminTicketCounts } = await import(
    "~/.server/services/support-tickets"
  );
  const { listStudentOptions } = await import("~/.server/services/students");
  const url = new URL(request.url);
  const rawCategory = url.searchParams.get("category") ?? "all";
  const category =
    rawCategory === "unread" ||
    (SUPPORT_TICKET_CATEGORIES as readonly string[]).includes(rawCategory)
      ? rawCategory
      : "all";
  const [tickets, studentOptions, counts] = await Promise.all([
    listTicketsForAdmin(
      category === "all"
        ? {}
        : category === "unread"
          ? { unread: true }
          : { category },
    ),
    listStudentOptions(true),
    getAdminTicketCounts(),
  ]);
  return { tickets, category, studentOptions, counts };
}

export async function action({ request }: Route.ActionArgs) {
  const admin = await requireAdmin(request);
  const guard = mutationGuard(request);
  if (guard) return guard;

  const ip = clientIp(request);
  const body = await readJson(request);
  if (!body) return fail("درخواست نامعتبر است.");
  const intent =
    typeof (body as { intent?: unknown }).intent === "string"
      ? (body as { intent: string }).intent
      : "";

  // Opening a ticket clears its unread badge. It is a lightweight read marker,
  // so it bypasses the burst limit that guards admin replies and status edits.
  if (intent === "read") {
    const ticketId =
      typeof (body as { ticketId?: unknown }).ticketId === "string"
        ? (body as { ticketId: string }).ticketId
        : "";
    if (!ticketId) return fail("تیکت مشخص نشده است.");
    const { markTicketAsRead } = await import(
      "~/.server/services/support-tickets"
    );
    const marked = await markTicketAsRead({ ticketId, admin });
    return marked ? ok() : fail("تیکت پیدا نشد.");
  }

  const limited = await adminMutationLimit(admin);
  if (limited) return limited;

  if (intent === "create") {
    const parsed = adminTicketCreateSchema.safeParse(body);
    if (!parsed.success) {
      return fail("اطلاعات تیکت معتبر نیست.", zodFieldErrors(parsed.error));
    }
    const { getTicketStudent } = await import("~/.server/services/students");
    const student = await getTicketStudent(parsed.data.studentId);
    if (!student) return fail("عضو پیدا نشد.");
    const { createAdminTicket } = await import(
      "~/.server/services/support-tickets"
    );
    await createAdminTicket({
      student: {
        studentId: student.id,
        username: student.username,
        firstName: student.firstName,
        lastName: student.lastName,
      },
      admin,
      category: parsed.data.category,
      subject: parsed.data.subject,
      body: parsed.data.body,
      ip,
    });
    return ok("تیکت برای عضو ایجاد شد.");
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
      admin,
      ip,
    });
    return result.ok ? ok("پاسخ ارسال شد.") : fail(result.error);
  }

  if (intent === "status") {
    const parsed = supportTicketStatusSchema.safeParse(body);
    if (!parsed.success) {
      return fail("وضعیت انتخاب‌شده معتبر نیست.", zodFieldErrors(parsed.error));
    }
    const { setTicketStatus } = await import(
      "~/.server/services/support-tickets"
    );
    const changed = await setTicketStatus({
      ticketId: parsed.data.ticketId,
      status: parsed.data.status,
      admin,
      ip,
    });
    if (!changed) return fail("تیکت پیدا نشد.");
    return ok("وضعیت تیکت تغییر کرد.");
  }

  if (intent === "delete") {
    const ticketId =
      typeof (body as { ticketId?: unknown }).ticketId === "string"
        ? (body as { ticketId: string }).ticketId.trim()
        : "";
    if (!ticketId) return fail("تیکت مشخص نشده است.");
    const { deleteTicket } = await import(
      "~/.server/services/support-tickets"
    );
    const result = await deleteTicket({ ticketId, admin, ip });
    return result.ok
      ? ok("تیکت و همه محتوای آن حذف شد.")
      : fail(result.error);
  }

  return fail("عملیات نامعتبر است.");
}

export function meta() {
  return [{ title: "تیکت پشتیبانی | سرو" }];
}

export default function AdminSupport({ loaderData }: Route.ComponentProps) {
  const { tickets, category, studentOptions, counts } = loaderData;
  const navigate = useNavigate();
  return (
    <div>
      <PageHeader
        title="تیکت پشتیبانی"
        description="رسیدگی به تیکت‌های ارسالی اعضا"
      />
      <SupportDesk
        tickets={tickets}
        role="admin"
        studentOptions={studentOptions}
        category={category}
        onCategoryChange={(next) =>
          navigate(
            next === "all"
              ? "/admin/support"
              : `/admin/support?category=${encodeURIComponent(next)}`,
          )
        }
        openTotal={counts.open}
        unreadTotal={counts.unread}
      />
    </div>
  );
}
