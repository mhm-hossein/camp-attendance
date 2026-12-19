import type { Route } from "./+types/admin.attendance";
import { useState, useEffect, useRef } from "react";
import { Link, useFetcher, useNavigate, useNavigation, useSearchParams } from "react-router";
import { requireAdmin, getParam, mutationGuard, fail, zodFieldErrors } from "~/.server/guards";
import {
  adminCreateAttendance,
  adminDeleteAttendance,
  adminUpdateAttendance,
  approvePunch,
  getAdminAttendance,
  listPendingPunches,
  rejectPunch,
} from "~/.server/services/attendance";
import { listStudentOptions } from "~/.server/services/students";
import { getSettings, setAttendanceApproval } from "~/.server/services/settings";
import { logAudit } from "~/.server/services/audit";
import { clientIp } from "~/.server/session";
import {
  attendanceCreateSchema,
  attendanceUpdateSchema,
  punchReviewSchema,
} from "~/shared/schemas";
import { addDaysToDateString, formatJalali, isDateString, localTimeString, todayLocalDate } from "~/shared/date";
import { PUNCH_STEP_LABELS } from "~/shared/attendance";
import { toPersianDigits } from "~/shared/persian";
import type { ActionResult, PendingPunch } from "~/shared/types";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Stat,
  TableSkeleton,
  Toast,
  buttonClass,
} from "~/components/ui";
import { Icon } from "~/components/icons";
import { JalaliDatePicker } from "~/components/jalali-date-picker";
import { TimeInput24 } from "~/components/time-input-24";
import { isRowNavigationClick } from "~/lib/row-click";
import { formatMinutes } from "~/lib/format";

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request);
  const url = new URL(request.url);
  const settings = await getSettings();
  const today = todayLocalDate(settings.timezone);
  const dateRaw = getParam(url, "date", today);
  const date = isDateString(dateRaw) ? dateRaw : today;
  const q = getParam(url, "q");
  const studentIdParam = getParam(url, "studentId");
  const exitStudentIdParam = getParam(url, "exitStudentId");

  const [rows, pending, students] = await Promise.all([
    getAdminAttendance(date, q),
    listPendingPunches(date),
    listStudentOptions(),
  ]);

  const activeStudents = students.filter((student) => student.isActive);
  const presetStudentId = activeStudents.some(
    (student) => student.id === studentIdParam,
  )
    ? studentIdParam
    : null;
  const presetExitId =
    rows.find(
      (row) => row.studentId === exitStudentIdParam && !row.exitAt,
    )?.id ?? null;

  const completedRows = rows.filter((row) => row.minutes !== null);
  const totalMinutes = completedRows.reduce(
    (sum, row) => sum + (row.minutes ?? 0),
    0,
  );
  const averageMinutes = completedRows.length
    ? Math.round(totalMinutes / completedRows.length)
    : 0;

  return {
    date,
    today,
    timeZone: settings.timezone,
    q,
    rows,
    pending,
    students: activeStudents,
    presetStudentId,
    presetExitId,
    averageMinutes,
    completedCount: completedRows.length,
    presentCount: new Set(rows.map((row) => row.studentId)).size,
    requireApproval: settings.requireAttendanceApproval,
  };
}

export async function action({ request }: Route.ActionArgs) {
  const admin = await requireAdmin(request);
  const guard = mutationGuard(request);
  if (guard) return guard;

  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const ip = clientIp(request);

  if (intent === "create") {
    const parsed = attendanceCreateSchema.safeParse({
      studentId: form.get("studentId"),
      date: form.get("date"),
      entryTime: form.get("entryTime") ?? "",
      exitTime: form.get("exitTime") ?? "",
    });
    if (!parsed.success) {
      return fail("اطلاعات حضور معتبر نیست.", zodFieldErrors(parsed.error));
    }
    const result = await adminCreateAttendance(
      {
        studentId: parsed.data.studentId,
        date: parsed.data.date,
        entryTime: parsed.data.entryTime,
        exitTime: parsed.data.exitTime || undefined,
      },
      admin,
      ip,
    );
    return result.ok
      ? { ok: true as const, message: "حضور دستی ثبت شد." }
      : fail(result.error);
  }

  if (intent === "update") {
    const exitNowRaw = String(form.get("exitNow") ?? "");
    const parsed = attendanceUpdateSchema.safeParse({
      id: form.get("id"),
      entryTime: form.get("entryTime"),
      exitTime: form.get("exitTime") ?? "",
      exitNow: exitNowRaw === "1" || exitNowRaw === "true",
    });
    if (!parsed.success) {
      return fail("اطلاعات حضور معتبر نیست.", zodFieldErrors(parsed.error));
    }
    const result = await adminUpdateAttendance(
      {
        id: parsed.data.id,
        entryTime: parsed.data.entryTime,
        exitTime: parsed.data.exitTime || undefined,
        exitNow: parsed.data.exitNow,
      },
      admin,
      ip,
    );
    return result.ok
      ? { ok: true as const, message: "رکورد حضور اصلاح شد." }
      : fail(result.error);
  }

  if (intent === "delete") {
    const id = String(form.get("id") ?? "");
    if (!id) return fail("رکورد مشخص نشده است.");
    const result = await adminDeleteAttendance(id, admin, ip);
    return result.ok
      ? { ok: true as const, message: "رکورد حضور حذف شد." }
      : fail(result.error);
  }

  if (intent === "approve" || intent === "reject") {
    const parsed = punchReviewSchema.safeParse({
      id: form.get("id"),
      action: form.get("punchAction"),
    });
    if (!parsed.success) {
      return fail("درخواست معتبر نیست.", zodFieldErrors(parsed.error));
    }
    const result =
      intent === "approve"
        ? await approvePunch(parsed.data.id, parsed.data.action, admin, ip)
        : await rejectPunch(parsed.data.id, parsed.data.action, admin, ip);
    const label = PUNCH_STEP_LABELS[parsed.data.action];
    return result.ok
      ? {
          ok: true as const,
          message:
            intent === "approve"
              ? `${label} تایید شد.`
              : `${label} رد شد و ثبت نشد.`,
        }
      : fail(result.error);
  }

  if (intent === "toggle-approval") {
    const settings = await getSettings(true);
    const next = !settings.requireAttendanceApproval;
    await setAttendanceApproval(next, admin.adminId);
    await logAudit({
      actor: admin,
      action: "settings.attendance_approval",
      targetType: "settings",
      targetId: "require_attendance_approval",
      before: { enabled: settings.requireAttendanceApproval },
      after: { enabled: next },
      ip,
    });
    return {
      ok: true as const,
      message: next
        ? "از این پس ورود و خروج اعضا باید توسط مدیر تایید شود."
        : "تایید مدیر برای ورود و خروج غیرفعال شد.",
    };
  }

  return fail("درخواست نامعتبر است.");
}

export function meta() {
  return [{ title: "مدیریت حضور | سامانه هوشمند حضور و غیاب" }];
}

export default function AdminAttendance({ loaderData, actionData }: Route.ComponentProps) {
  const { date, today, timeZone, q, rows, pending, students, presetStudentId, presetExitId, averageMinutes, presentCount, requireApproval } = loaderData;
  const navigating = useNavigation().state !== "idle";
  const [params, setParams] = useSearchParams();
  const [createOpen, setCreateOpen] = useState(Boolean(presetStudentId));
  const [exitRowId, setExitRowId] = useState<string | null>(presetExitId);
  const [dateValue, setDateValue] = useState(date);
  const approvalFetcher = useFetcher<ActionResult>();
  const navigate = useNavigate();

  // Clicking a record row (outside its controls) opens the member page.
  const openRow = (studentId: string) => (event: React.MouseEvent) => {
    if (!isRowNavigationClick(event)) return;
    navigate(`/admin/students/${studentId}`);
  };

  const exitRow = exitRowId
    ? rows.find((row) => row.id === exitRowId && !row.exitAt) ?? null
    : null;

  const closeCreate = () => {
    setCreateOpen(false);
    if (params.get("studentId")) {
      const next = new URLSearchParams(params);
      next.delete("studentId");
      setParams(next, { replace: true });
    }
  };

  const closeExit = () => {
    setExitRowId(null);
    if (params.get("exitStudentId")) {
      const next = new URLSearchParams(params);
      next.delete("exitStudentId");
      setParams(next, { replace: true });
    }
  };

  const queryFor = (updates: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(updates)) {
      if (!value) next.delete(key);
      else next.set(key, value);
    }
    return `?${next.toString()}`;
  };

  return (
    <div>
      <PageHeader
        title="مدیریت حضور"
        description="ثبت دستی، اصلاح و حذف رکوردهای حضور"
        actions={
          <Button type="button" icon="plus" onClick={() => setCreateOpen(true)}>
            ثبت دستی حضور
          </Button>
        }
      />

      {actionData?.ok ? (
        <Toast tone="success">{actionData.message ?? "عملیات انجام شد."}</Toast>
      ) : actionData && !actionData.ok ? (
        <Toast key={actionData.error} tone="error" position="bottom-left" autoHideMs={7000}>
          {actionData.error}
        </Toast>
      ) : null}

      <Card className="mb-4 flex flex-wrap items-center justify-between gap-3 p-3.5" data-tour-id="attendance-approval">
        <div className="flex items-start gap-3">
          <span
            className={
              requireApproval
                ? "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-success-50 text-success-700 ring-1 ring-inset ring-success-200"
                : "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ink-100 text-ink-500 ring-1 ring-inset ring-ink-200"
            }
          >
            <Icon name="shield" className="h-4.5 w-4.5" />
          </span>
          <div>
            <p className="text-xs font-bold text-ink-900">
              الزام تایید ورود و خروج توسط مدیر
            </p>
            <p className="mt-0.5 text-[0.6875rem] leading-5 text-ink-500">
              {requireApproval
                ? "فعال است: هر ثبت ورود یا خروج تا بررسی مدیر نهایی نمی‌شود و در آمار حاضرین شمرده نمی‌شود."
                : "غیرفعال است: ورود و خروج اعضا بلافاصله ثبت و در آمار لحاظ می‌شود."}
            </p>
          </div>
        </div>
        <approvalFetcher.Form method="post">
          <input type="hidden" name="intent" value="toggle-approval" />
          <Button
            type="submit"
            size="sm"
            variant={requireApproval ? "outline" : "success"}
            icon={requireApproval ? "x" : "check"}
            loading={approvalFetcher.state !== "idle"}
          >
            {requireApproval ? "غیرفعال کردن تایید" : "فعال کردن تایید"}
          </Button>
        </approvalFetcher.Form>
      </Card>

      <Card className="mb-4 overflow-hidden">
        <form method="get" className="flex flex-wrap items-end gap-2 p-3.5 sm:p-4">
          <Field label="تاریخ" className="w-52">
            <JalaliDatePicker value={dateValue} onChange={setDateValue} name="date" today={today} />
          </Field>
          <Field label="جستجوی عضو" htmlFor="attendance-search" className="min-w-44 flex-1">
            <div className="relative">
              <Input id="attendance-search" name="q" defaultValue={q} placeholder="نام، کد ملی یا صندلی" className="pl-10" />
              <Icon name="search" className="pointer-events-none absolute left-3 top-3 h-4.5 w-4.5 text-ink-500" />
            </div>
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" icon="search">
              نمایش
            </Button>
            <Link to={queryFor({ date: today })} className={buttonClass({ variant: "secondary" })}>
              امروز
            </Link>
            <Link to={queryFor({ date: dateValue })} className={buttonClass({ variant: "ghost" })}>
              پاک‌سازی
            </Link>
          </div>
        </form>
        <div className="flex items-center justify-between gap-2 border-t border-ink-100 px-4 py-2.5">
          <Link
            to={queryFor({ date: addDaysToDateString(date, -1) })}
            className={buttonClass({ variant: "ghost", size: "xs" })}
          >
            <Icon name="chevron-right" className="h-3.5 w-3.5" />
            روز قبل
          </Link>
          <span className="text-sm font-bold text-ink-800">{formatJalali(date, "weekday")}</span>
          <Link
            to={queryFor({ date: addDaysToDateString(date, 1) })}
            className={buttonClass({ variant: "ghost", size: "xs" })}
          >
            روز بعد
            <Icon name="chevron-left" className="h-3.5 w-3.5" />
          </Link>
        </div>
      </Card>

      <div className="mb-4 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 sm:grid-cols-4">
        <Stat label="روز انتخابی" value={formatJalali(date, "weekday")} icon="calendar" tone="brand" />
        <Stat label="تعداد رکورد" value={toPersianDigits(rows.length)} icon="list" tone="sky" />
        <Stat
          label="میانگین مدت حضور"
          value={formatMinutes(averageMinutes)}
          hint={`در بین ${toPersianDigits(presentCount)} نفر`}
          icon="clock"
          tone="green"
        />
        <Stat label="اعضای فعال" value={toPersianDigits(students.length)} icon="users" tone="amber" />
      </div>

      {pending.length > 0 ? (
        <Card className="mb-4 overflow-hidden border-warning-200">
          <CardHeader
            title="در انتظار تایید"
            description={`${toPersianDigits(pending.length)} ثبت خودکار برای ${formatJalali(date, "weekday")}`}
            icon="warning"
          />
          <ul className="divide-y divide-ink-100">
            {pending.map((item) => (
              <PendingPunchRow
                key={`${item.id}:${item.action}`}
                item={item}
                timeZone={timeZone}
              />
            ))}
          </ul>
        </Card>
      ) : null}

      <Card className="overflow-hidden" data-tour-id="attendance-records">
        <CardHeader title="رکوردهای حضور" description={formatJalali(date, "weekday")} icon="clock" />
        {pending.length > 0 ? (
          <div className="border-b border-warning-200 bg-warning-50 px-4 py-2 sm:hidden">
            <p className="text-[0.6875rem] font-semibold text-warning-800">
              {toPersianDigits(pending.length)} ثبت در انتظار تایید — بخش «در انتظار تایید» را در بالای صفحه ببینید.
            </p>
          </div>
        ) : null}
        {rows.length === 0 ? (
          <EmptyState
            title="رکوردی برای این روز نیست"
            description="می‌توانید حضور را به‌صورت دستی ثبت کنید."
            icon="clock"
            action={<Button size="sm" icon="plus" onClick={() => setCreateOpen(true)}>ثبت دستی</Button>}
          />
        ) : navigating ? (
          <div className="p-4">
            <TableSkeleton rows={5} columns={6} />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] border-separate border-spacing-0 text-sm">
              <thead>
                <tr className="bg-ink-50/80 text-[0.6875rem] text-ink-500">
                  <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">عضو</th>
                  <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">صندلی</th>
                  <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">ورود</th>
                  <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">خروج</th>
                  <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">مدت</th>
                  <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">منبع</th>
                  <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">عملیات</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={openRow(row.studentId)}
                    className="cursor-pointer odd:bg-card even:bg-ink-50/40 hover:bg-brand-50/40"
                  >
                    <td className="border-b border-ink-100 px-3 py-2.5">
                      <Link to={`/admin/students/${row.studentId}`} className="text-xs font-bold text-ink-900 hover:text-brand-700">
                        {row.firstName} {row.lastName}
                      </Link>
                    </td>
                    <td className="border-b border-ink-100 px-3 py-2.5 text-center">
                      <Badge tone="brand">{toPersianDigits(row.seatNo)}</Badge>
                    </td>
                    <td className="border-b border-ink-100 px-3 py-2.5 text-center text-xs tabular">
                      {toPersianDigits(localTimeString(row.entryAt, timeZone))}
                    </td>
                    <td className="border-b border-ink-100 px-3 py-2.5 text-center text-xs tabular">
                      {row.exitAt ? toPersianDigits(localTimeString(row.exitAt, timeZone)) : "—"}
                    </td>
                    <td className="border-b border-ink-100 px-3 py-2.5 text-center text-[0.6875rem] text-ink-600">
                      {formatMinutes(row.minutes)}
                    </td>
                    <td className="border-b border-ink-100 px-3 py-2.5 text-center">
                      {row.entryStatus === "pending" || row.exitStatus === "pending" ? (
                        <Badge tone="amber">در انتظار تایید</Badge>
                      ) : (
                        <Badge tone={row.entrySource === "admin" ? "sky" : "slate"}>
                          {row.entrySource === "admin" ? "مدیر" : "خودکار"}
                        </Badge>
                      )}
                    </td>
                    <td className="border-b border-ink-100 px-3 py-2.5">
                      <RowMenu
                        row={row}
                        timeZone={timeZone}
                        date={date}
                        onExit={() => setExitRowId(row.id)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <CreateAttendanceModal
        open={createOpen}
        onClose={closeCreate}
        students={students}
        date={date}
        today={today}
        presetStudentId={presetStudentId}
      />

      <ExitAttendanceModal
        row={exitRow}
        onClose={closeExit}
        timeZone={timeZone}
        date={date}
        today={today}
      />
    </div>
  );
}

function PendingPunchRow({
  item,
  timeZone,
}: {
  item: PendingPunch;
  timeZone: string;
}) {
  const fetcher = useFetcher<ActionResult>();
  const navigate = useNavigate();
  const busy = fetcher.state !== "idle";
  return (
    <li
      onClick={(event) => {
        if (!isRowNavigationClick(event)) return;
        navigate(`/admin/students/${item.studentId}`);
      }}
      className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-3 transition-colors hover:bg-brand-50/40"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-warning-100 text-[0.625rem] font-bold text-warning-800">
          {toPersianDigits(item.seatNo)}
        </span>
        <div className="min-w-0">
          <Link
            to={`/admin/students/${item.studentId}`}
            className="text-xs font-bold text-ink-800 hover:text-brand-700 hover:underline"
          >
            {item.firstName} {item.lastName}
          </Link>
          <p className="text-[0.625rem] text-ink-500">
            {PUNCH_STEP_LABELS[item.action]} • ساعت {toPersianDigits(localTimeString(item.at, timeZone))}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-1.5">
        <fetcher.Form method="post">
          <input type="hidden" name="intent" value="approve" />
          <input type="hidden" name="id" value={item.id} />
          <input type="hidden" name="punchAction" value={item.action} />
          <Button type="submit" size="sm" variant="success" icon="check" loading={busy}>
            تایید
          </Button>
        </fetcher.Form>
        <fetcher.Form method="post">
          <input type="hidden" name="intent" value="reject" />
          <input type="hidden" name="id" value={item.id} />
          <input type="hidden" name="punchAction" value={item.action} />
          <Button type="submit" size="sm" variant="ghost" icon="x" disabled={busy}>
            رد
          </Button>
        </fetcher.Form>
      </div>
      {fetcher.data && !fetcher.data.ok ? (
        <p className="w-full text-[0.625rem] font-semibold text-danger-600">
          {fetcher.data.error}
        </p>
      ) : null}
    </li>
  );
}

function RowMenu({
  row,
  timeZone,
  date,
  onExit,
}: {
  row: {
    id: string;
    entryAt: string;
    exitAt: string | null;
    firstName: string;
    lastName: string;
  };
  timeZone: string;
  date: string;
  onExit: () => void;
}) {
  const fetcher = useFetcher<ActionResult>();
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [entryTime, setEntryTime] = useState(localTimeString(row.entryAt, timeZone));
  const [exitTime, setExitTime] = useState(row.exitAt ? localTimeString(row.exitAt, timeZone) : "");
  const busy = fetcher.state !== "idle";
  const [result, setResult] = useState<ActionResult | null>(null);
  const awaiting = useRef(false);
  const baseline = useRef<ActionResult | undefined>(undefined);

  // فقط پس از پاسخ موفق سرور بسته می‌شود تا خطاهای اعتبارسنجی دیده شوند.
  useEffect(() => {
    if (!awaiting.current) return;
    const data = fetcher.data;
    if (fetcher.state !== "idle" || !data || data === baseline.current) return;
    awaiting.current = false;
    setResult(data);
    if (data.ok) {
      setEditOpen(false);
      setDeleteOpen(false);
      setResult(null);
    }
  }, [fetcher.state, fetcher.data]);

  const submit = (payload: Record<string, string>) => {
    awaiting.current = true;
    baseline.current = fetcher.data;
    setResult(null);
    fetcher.submit(payload, { method: "post" });
  };

  const openEdit = () => {
    setEntryTime(localTimeString(row.entryAt, timeZone));
    setExitTime(row.exitAt ? localTimeString(row.exitAt, timeZone) : "");
    setResult(null);
    awaiting.current = false;
    setEditOpen(true);
  };

  const openDelete = () => {
    setResult(null);
    awaiting.current = false;
    setDeleteOpen(true);
  };

  return (
    <div className="flex items-center justify-center gap-1.5">
      {!row.exitAt ? (
        <button
          type="button"
          onClick={onExit}
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-success-50 hover:text-success-700"
          aria-label="ثبت خروج"
          title="ثبت خروج"
        >
          <Icon name="logout" className="h-5 w-5" />
        </button>
      ) : null}
      <button
        type="button"
        onClick={openEdit}
        className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-ink-100 hover:text-brand-700"
        aria-label="ویرایش"
        title="ویرایش"
      >
        <Icon name="edit" className="h-5 w-5" />
      </button>
      <button
        type="button"
        onClick={openDelete}
        className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-danger-50 hover:text-danger-600"
        aria-label="حذف"
        title="حذف"
      >
        <Icon name="trash" className="h-5 w-5" />
      </button>

      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="اصلاح رکورد حضور"
        description={`${row.firstName} ${row.lastName}`}
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setEditOpen(false)}>
              انصراف
            </Button>
            <Button
              type="button"
              loading={busy}
              onClick={() => {
                submit({ intent: "update", id: row.id, entryTime, exitTime });
              }}
            >
              ذخیره
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="ساعت ورود" htmlFor="edit-entry">
            <TimeInput24
              id="edit-entry"
              value={entryTime}
              onChange={setEntryTime}
              ariaLabel="ساعت ورود"
            />
          </Field>
          <Field
            label="ساعت خروج"
            htmlFor="edit-exit"
            hint={exitTime ? "برای حذف خروج، پاک کردن را بزنید" : "بدون خروج"}
          >
            {exitTime ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <TimeInput24
                  id="edit-exit"
                  value={exitTime}
                  onChange={setExitTime}
                  ariaLabel="ساعت خروج"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => setExitTime("")}
                >
                  پاک کردن
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                icon="plus"
                onClick={() => setExitTime("00:00")}
              >
                افزودن خروج
              </Button>
            )}
          </Field>
        </div>
        {result && !result.ok ? (
          <Toast key={result.error} tone="error" position="bottom-left" autoHideMs={7000}>
            {result.error}
          </Toast>
        ) : null}
      </Modal>

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="حذف رکورد حضور"
        description={`${row.firstName} ${row.lastName}`}
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setDeleteOpen(false)}>
              انصراف
            </Button>
            <Button
              type="button"
              variant="danger"
              loading={busy}
              onClick={() => {
                submit({ intent: "delete", id: row.id });
              }}
            >
              حذف کن
            </Button>
          </>
        }
      >
        <Alert tone="warning">
          این رکورد برای تاریخ {formatJalali(date)} حذف می‌شود. این عملیات قابل بازگشت نیست.
        </Alert>
        {result && !result.ok ? (
          <Toast key={result.error} tone="error" position="bottom-left" autoHideMs={7000}>
            {result.error}
          </Toast>
        ) : null}
      </Modal>
    </div>
  );
}

function CreateAttendanceModal({
  open,
  onClose,
  students,
  date,
  today,
  presetStudentId,
}: {
  open: boolean;
  onClose: () => void;
  students: Array<{ id: string; firstName: string; lastName: string; seatNo: number }>;
  date: string;
  today: string;
  presetStudentId?: string | null;
}) {
  const fetcher = useFetcher<ActionResult>();
  const [dateValue, setDateValue] = useState(date);
  const [entryTime, setEntryTime] = useState("08:00");
  const [exitTime, setExitTime] = useState("");
  const busy = fetcher.state !== "idle";
  const [result, setResult] = useState<ActionResult | null>(null);
  const awaiting = useRef(false);
  const baseline = useRef<ActionResult | undefined>(undefined);

  useEffect(() => {
    if (!open) return;
    setDateValue(date);
    setResult(null);
    awaiting.current = false;
  }, [open, date]);

  useEffect(() => {
    if (!awaiting.current) return;
    const data = fetcher.data;
    if (fetcher.state !== "idle" || !data || data === baseline.current) return;
    awaiting.current = false;
    setResult(data);
    if (data.ok) onClose();
  }, [fetcher.state, fetcher.data, onClose]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="ثبت حضور"
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose}>
            انصراف
          </Button>
          <Button type="submit" form="attendance-form" loading={busy} icon="check">
            ثبت
          </Button>
        </>
      }
    >
      <fetcher.Form
        id="attendance-form"
        method="post"
        className="space-y-3.5"
        onSubmit={() => {
          awaiting.current = true;
          baseline.current = fetcher.data;
          setResult(null);
        }}
      >
        <input type="hidden" name="intent" value="create" />
        <Field label="عضو" htmlFor="att-student" required>
          <Select
            id="att-student"
            name="studentId"
            required
            defaultValue={presetStudentId ?? ""}
          >
            <option value="" disabled>
              انتخاب عضو
            </option>
            {students.map((student) => (
              <option key={student.id} value={student.id}>
                {student.firstName} {student.lastName} — صندلی {student.seatNo}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="تاریخ" required>
            <JalaliDatePicker value={dateValue} onChange={setDateValue} name="date" today={today} />
          </Field>
          <Field label="ساعت ورود" htmlFor="att-entry" required>
            <TimeInput24
              id="att-entry"
              name="entryTime"
              value={entryTime}
              onChange={setEntryTime}
              ariaLabel="ساعت ورود"
            />
          </Field>
          <Field
            label="ساعت خروج"
            htmlFor="att-exit"
            hint={exitTime ? "برای حذف خروج، «پاک کردن» را بزنید" : "اختیاری"}
          >
            {exitTime ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <TimeInput24
                  id="att-exit"
                  name="exitTime"
                  value={exitTime}
                  onChange={setExitTime}
                  ariaLabel="ساعت خروج"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => setExitTime("")}
                >
                  پاک کردن
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                icon="plus"
                onClick={() => setExitTime("00:00")}
              >
                افزودن خروج
              </Button>
            )}
          </Field>
        </div>
        {result && !result.ok ? (
          <Toast key={result.error} tone="error" position="bottom-left" autoHideMs={7000}>
            {result.error}
          </Toast>
        ) : null}
      </fetcher.Form>
    </Modal>
  );
}

function defaultExitTime(
  entryAt: string,
  timeZone: string,
  date: string,
  today: string,
): string {
  const entry = localTimeString(entryAt, timeZone);
  if (date === today) {
    const now = localTimeString(new Date().toISOString(), timeZone);
    if (now > entry) return now;
  }
  const [hour, minute] = entry.split(":").map((part) => Number(part));
  const total = Math.min(hour * 60 + minute + 60, 23 * 60 + 59);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function ExitAttendanceModal({
  row,
  onClose,
  timeZone,
  date,
  today,
}: {
  row: {
    id: string;
    entryAt: string;
    firstName: string;
    lastName: string;
  } | null;
  onClose: () => void;
  timeZone: string;
  date: string;
  today: string;
}) {
  const fetcher = useFetcher<ActionResult>();
  const [exitTime, setExitTime] = useState("00:00");
  const busy = fetcher.state !== "idle";
  const rowId = row?.id ?? null;
  const [result, setResult] = useState<ActionResult | null>(null);
  const awaiting = useRef(false);
  const baseline = useRef<ActionResult | undefined>(undefined);

  useEffect(() => {
    if (!row) return;
    setExitTime(defaultExitTime(row.entryAt, timeZone, date, today));
    setResult(null);
    awaiting.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowId]);

  useEffect(() => {
    if (!awaiting.current) return;
    const data = fetcher.data;
    if (fetcher.state !== "idle" || !data || data === baseline.current) return;
    awaiting.current = false;
    setResult(data);
    if (data.ok) onClose();
  }, [fetcher.state, fetcher.data, onClose]);

  if (!row) return null;

  const entryTime = localTimeString(row.entryAt, timeZone);

  return (
    <Modal
      open
      onClose={() => {
        if (busy) return;
        onClose();
      }}
      title="ثبت خروج عضو"
      description={`${row.firstName} ${row.lastName} — ${formatJalali(date, "weekday")}`}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            انصراف
          </Button>
          <Button
            type="button"
            icon="check"
            loading={busy}
            onClick={() => {
              awaiting.current = true;
              baseline.current = fetcher.data;
              setResult(null);
              fetcher.submit(
                { intent: "update", id: row.id, entryTime, exitTime },
                { method: "post" },
              );
            }}
          >
            ثبت خروج
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 rounded-xl border border-ink-200 bg-ink-50/60 px-3 py-2.5">
          <div>
            <p className="text-[0.625rem] text-ink-500">ساعت ورود ثبت‌شده</p>
            <p className="mt-0.5 text-sm font-extrabold text-ink-800 tabular">
              {toPersianDigits(entryTime)}
            </p>
          </div>
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-card text-success-600 ring-1 ring-ink-200">
            <Icon name="logout" className="h-4 w-4" />
          </span>
        </div>

        <Field label="ساعت خروج" htmlFor="exit-attendance" required>
          <TimeInput24
            id="exit-attendance"
            value={exitTime}
            onChange={setExitTime}
            ariaLabel="ساعت خروج"
          />
        </Field>

        <p className="text-[0.625rem] leading-5 text-ink-500">
          ساعت خروج باید بعد از ساعت ورود باشد. پس از ثبت، عضو از فهرست حاضران
          خارج می‌شود.
        </p>

        {result && !result.ok ? (
          <Toast key={result.error} tone="error" position="bottom-left" autoHideMs={7000}>
            {result.error}
          </Toast>
        ) : null}
      </div>
    </Modal>
  );
}
