import type { Route } from "./+types/admin.attendance";
import { useCallback, useState, useEffect, useId, useRef } from "react";
import {
  Link,
  useFetcher,
  useNavigate,
  useNavigation,
  useSearchParams,
} from "react-router";
import {
  requireAdmin,
  getParam,
  mutationGuard,
  adminMutationLimit,
  fail,
  zodFieldErrors,
} from "~/.server/guards";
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
import {
  getSettings,
  setAttendanceApproval,
} from "~/.server/services/settings";
import { logAudit } from "~/.server/services/audit";
import { clientIp } from "~/.server/session";
import {
  attendanceCreateSchema,
  attendanceUpdateSchema,
  punchReviewSchema,
} from "~/shared/schemas";
import {
  addDaysToDateString,
  formatJalali,
  isDateString,
  localTimeString,
  todayLocalDate,
} from "~/shared/date";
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
  Combobox,
  Spinner,
  Stat,
  TableSkeleton,
  Toast,
  toastKey,
  buttonClass,
  cn,
} from "~/components/ui";
import {
  Portal,
  useDismissable,
  useFloatingPosition,
} from "~/components/ui/overlay";
import { Icon } from "~/components/icons";
import { DangerHoverButton } from "~/components/animations";
import { useMorphPanelIn } from "~/components/animations/morph";
import { JalaliDatePicker } from "~/components/jalali-date-picker";
import {
  AttendanceTimePanel,
  type AttendanceTimeMode,
} from "~/components/attendance-time-panel";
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
    rows.find((row) => row.studentId === exitStudentIdParam && !row.exitAt)
      ?.id ?? null;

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
  const limited = await adminMutationLimit(admin);
  if (limited) return limited;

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
  return [{ title: "مدیریت حضور | سرو" }];
}

export default function AdminAttendance({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const {
    date,
    today,
    timeZone,
    q,
    rows,
    pending,
    students,
    presetStudentId,
    presetExitId,
    averageMinutes,
    presentCount,
    requireApproval,
  } = loaderData;
  const navigating = useNavigation().state !== "idle";
  const [params, setParams] = useSearchParams();
  const [createOpen, setCreateOpen] = useState(Boolean(presetStudentId));
  const [exitRowId, setExitRowId] = useState<string | null>(presetExitId);
  const [dateValue, setDateValue] = useState(date);
  const [searchValue, setSearchValue] = useState(q);
  const approvalFetcher = useFetcher<ActionResult>();
  const navigate = useNavigate();

  // Keep the picker in step with the loader when the date changes from a link
  // ("امروز", روز قبل/بعد), the sidebar or browser history.
  useEffect(() => {
    setDateValue(date);
  }, [date]);

  // Keep the search field in step with loader navigations (submit, clear).
  useEffect(() => {
    setSearchValue(q);
  }, [q]);

  // Clicking a record row (outside its controls) opens the member page.
  const openRow = (studentId: string) => (event: React.MouseEvent) => {
    if (!isRowNavigationClick(event)) return;
    navigate(`/admin/students/${studentId}`);
  };

  const exitRow = exitRowId
    ? (rows.find((row) => row.id === exitRowId && !row.exitAt) ?? null)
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
        actions={
          <>
            <Card
              className="w-full p-2.5 sm:w-auto sm:max-w-full"
              data-tour-id="attendance-approval"
            >
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={
                      requireApproval
                        ? "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-success-50 text-success-700 ring-1 ring-inset ring-success-200"
                        : "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-ink-100 text-ink-500 ring-1 ring-inset ring-ink-200"
                    }
                  >
                    <Icon name="shield" className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 sm:whitespace-nowrap">
                    <p
                      className="font-bold leading-4 text-ink-900"
                      style={{
                        fontSize:
                          "clamp(0.6875rem, 0.3vw + 0.55rem, 0.8125rem)",
                      }}
                    >
                      الزام تایید ورود و خروج توسط مدیر
                    </p>
                    <p
                      className="mt-0.5 leading-4 text-ink-500"
                      style={{
                        fontSize: "clamp(0.625rem, 0.28vw + 0.48rem, 0.75rem)",
                      }}
                    >
                      {requireApproval
                        ? "فعال است: ثبت ورود و خروج نیازمند تایید مدیر است."
                        : "غیرفعال است: ورود و خروج اعضا بلافاصله ثبت و در آمار لحاظ می‌شود."}
                    </p>
                  </div>
                </div>
                <approvalFetcher.Form method="post" className="shrink-0">
                  <input type="hidden" name="intent" value="toggle-approval" />
                  <Button
                    type="submit"
                    size="sm"
                    variant={requireApproval ? "outline" : "success"}
                    icon={requireApproval ? "x" : "check"}
                    loading={approvalFetcher.state !== "idle"}
                    className="gap-1! px-2! text-[0.625rem]!"
                  >
                    {requireApproval ? "غیرفعال کردن تایید" : "فعال کردن تایید"}
                  </Button>
                </approvalFetcher.Form>
              </div>
            </Card>
            <Button
              type="button"
              icon="plus"
              onClick={() => setCreateOpen(true)}
            >
              <span className="sm:hidden">ثبت حضور</span>
              <span className="max-sm:hidden">ثبت دستی حضور</span>
            </Button>
          </>
        }
      />

      {actionData?.ok ? (
        <Toast key={toastKey(actionData)} tone="success">
          {actionData.message ?? "عملیات انجام شد."}
        </Toast>
      ) : actionData && !actionData.ok ? (
        <Toast
          key={toastKey(actionData)}
          tone="error"
          position="bottom-left"
          autoHideMs={7000}
        >
          {actionData.error}
        </Toast>
      ) : null}

      {/* Pending approvals sit directly under the page title so a review
          request is the first thing an admin sees. */}
      {pending.length > 0 ? (
        <Card className="mb-4 overflow-hidden border-warning-200">
          <CardHeader
            title="در انتظار تایید"
            description={`${toPersianDigits(pending.length)} ثبت خودکار برای ${formatJalali(date, "weekday")}`}
            icon="warning"
            className="max-sm:[&_h2+p]:hidden"
          />
          <ul className="divide-y divide-ink-100">
            {pending.map((item) => (
              <PendingPunchRow
                key={`${item.id}:${item.action}`}
                item={item}
                timeZone={timeZone}
                date={date}
              />
            ))}
          </ul>
        </Card>
      ) : null}

      <Card className="mb-4 overflow-hidden">
        {/* Mobile: search on top, then «نمایش / امروز / پاک‌سازی» sharing the
            row width evenly — the date field stays in the DOM (its hidden
            input still submits) but is hidden below `sm`; the weekday line
            under the form opens the calendar instead. */}
        <form
          method="get"
          className="flex flex-wrap items-end gap-2 p-3.5 sm:p-4 max-sm:gap-1.5"
        >
          <Field label="تاریخ" className="w-52 max-sm:hidden">
            <JalaliDatePicker
              value={dateValue}
              onChange={setDateValue}
              name="date"
              today={today}
            />
          </Field>
          <Field
            label="جستجوی عضو"
            htmlFor="attendance-search"
            className="min-w-44 max-sm:order-1 max-sm:basis-full sm:flex-1"
          >
            <div className="relative">
              <Input
                id="attendance-search"
                name="q"
                value={searchValue}
                onChange={(event) => setSearchValue(event.target.value)}
                placeholder="نام، کد ملی یا صندلی"
                className="pl-10"
              />
              <Icon
                name="search"
                className="pointer-events-none absolute left-3 top-3 h-4.5 w-4.5 text-ink-500"
              />
            </div>
          </Field>
          <Button
            type="submit"
            icon="search"
            className="max-sm:order-2 max-sm:flex-1 max-sm:gap-1! max-sm:px-1.5! max-sm:text-[0.6875rem]!"
          >
            نمایش
          </Button>
          <Link
            to={queryFor({ date: today })}
            className={buttonClass({
              variant: "secondary",
              className:
                "max-sm:order-4 max-sm:flex-1 max-sm:gap-1! max-sm:px-1.5! max-sm:text-[0.6875rem]!",
            })}
          >
            امروز
          </Link>
          <Link
            to={queryFor({ date: dateValue, q: undefined })}
            onClick={() => setSearchValue("")}
            className={buttonClass({
              variant: "ghost",
              className:
                "max-sm:order-5 max-sm:flex-1 max-sm:gap-1! max-sm:px-1.5! max-sm:text-[0.6875rem]!",
            })}
          >
            پاک‌سازی
          </Link>
        </form>
        <div className="flex items-center justify-between gap-2 border-t border-ink-100 px-4 py-2.5">
          <Link
            to={queryFor({ date: addDaysToDateString(date, -1) })}
            className={buttonClass({ variant: "ghost", size: "xs" })}
          >
            <Icon name="chevron-right" className="h-3.5 w-3.5" />
            روز قبل
          </Link>
          {/* The weekday line doubles as a calendar trigger on every width. */}
          <JalaliDatePicker
            value={dateValue}
            onChange={(next) => {
              setDateValue(next);
              navigate(queryFor({ date: next }));
            }}
            today={today}
            triggerClassName="w-auto! border-0! bg-transparent! px-1.5! py-1! shadow-none! text-ink-800! font-bold max-sm:min-h-11!"
          />
          <Link
            to={queryFor({ date: addDaysToDateString(date, 1) })}
            className={buttonClass({ variant: "ghost", size: "xs" })}
          >
            روز بعد
            <Icon name="chevron-left" className="h-3.5 w-3.5" />
          </Link>
        </div>
      </Card>

      <div className="mb-4 hidden grid-cols-1 gap-3 min-[360px]:grid-cols-2 sm:grid sm:grid-cols-4">
        <Stat
          label="روز انتخابی"
          value={formatJalali(date, "weekday")}
          icon="calendar"
          tone="brand"
        />
        <Stat
          label="تعداد رکورد"
          value={toPersianDigits(rows.length)}
          icon="list"
          tone="sky"
        />
        <Stat
          label="میانگین مدت حضور"
          value={formatMinutes(averageMinutes)}
          hint={`در بین ${toPersianDigits(presentCount)} نفر`}
          icon="clock"
          tone="green"
        />
        <Stat
          label="اعضای فعال"
          value={toPersianDigits(students.length)}
          icon="users"
          tone="amber"
        />
      </div>

      <Card className="overflow-hidden" data-tour-id="attendance-records">
        <CardHeader
          title="رکوردهای حضور"
          description={formatJalali(date, "weekday")}
          icon="clock"
        />
        {pending.length > 0 ? (
          <div className="border-b border-warning-200 bg-warning-50 px-4 py-2 sm:hidden">
            <p className="text-[0.6875rem] font-semibold text-warning-800">
              {toPersianDigits(pending.length)} ثبت در انتظار تایید — بخش «در
              انتظار تایید» را در بالای صفحه ببینید.
            </p>
          </div>
        ) : null}
        {rows.length === 0 ? (
          <EmptyState
            title="رکوردی برای این روز نیست"
            icon="clock"
            action={
              <Button size="sm" icon="plus" onClick={() => setCreateOpen(true)}>
                ثبت دستی
              </Button>
            }
          />
        ) : navigating ? (
          <div className="p-4">
            <TableSkeleton rows={5} columns={6} />
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[44rem] border-separate border-spacing-0 text-sm">
                <thead>
                  <tr className="bg-ink-50/80 text-[0.6875rem] text-ink-500">
                    <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">
                      عضو
                    </th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                      صندلی
                    </th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                      ورود
                    </th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                      خروج
                    </th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                      مدت
                    </th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                      منبع
                    </th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                      عملیات
                    </th>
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
                        <Link
                          to={`/admin/students/${row.studentId}`}
                          className="text-xs font-bold text-ink-900 hover:text-brand-700"
                        >
                          {row.firstName} {row.lastName}
                        </Link>
                      </td>
                      <td className="border-b border-ink-100 px-3 py-2.5 text-center">
                        <Badge tone="brand">
                          {toPersianDigits(row.seatNo)}
                        </Badge>
                      </td>
                      <td className="border-b border-ink-100 px-3 py-2.5 text-center text-xs tabular">
                        {toPersianDigits(
                          localTimeString(row.entryAt, timeZone),
                        )}
                      </td>
                      <td className="border-b border-ink-100 px-3 py-2.5 text-center text-xs tabular">
                        {row.exitAt
                          ? toPersianDigits(
                              localTimeString(row.exitAt, timeZone),
                            )
                          : "—"}
                      </td>
                      <td className="border-b border-ink-100 px-3 py-2.5 text-center text-[0.6875rem] text-ink-600">
                        {formatMinutes(row.minutes)}
                      </td>
                      <td className="border-b border-ink-100 px-3 py-2.5 text-center">
                        {row.entryStatus === "pending" ||
                        row.exitStatus === "pending" ? (
                          <Badge tone="amber">در انتظار تایید</Badge>
                        ) : (
                          <Badge
                            tone={row.entrySource === "admin" ? "sky" : "slate"}
                          >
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

            <ul className="divide-y divide-ink-100 md:hidden">
              {rows.map((row) => {
                const pending =
                  row.entryStatus === "pending" || row.exitStatus === "pending";
                return (
                  <li
                    key={row.id}
                    onClick={openRow(row.studentId)}
                    className="flex cursor-pointer items-center gap-2 px-3 transition-colors hover:bg-brand-50/40"
                  >
                    <Link
                      to={`/admin/students/${row.studentId}`}
                      className="min-w-0 flex-1 truncate py-2.5 text-xs font-bold text-ink-900"
                    >
                      {row.firstName} {row.lastName}
                    </Link>
                    <span className="shrink-0 rounded-md bg-brand-50 px-1.5 py-0.5 text-[0.625rem] font-bold text-brand-700 tabular">
                      {toPersianDigits(row.seatNo)}
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-xs text-ink-600 tabular">
                      {toPersianDigits(localTimeString(row.entryAt, timeZone))}
                      <span className="mx-1.5 text-ink-400">تا</span>
                      {row.exitAt
                        ? toPersianDigits(localTimeString(row.exitAt, timeZone))
                        : "—"}
                    </span>
                    <span className="hidden shrink-0 whitespace-nowrap text-[0.625rem] text-ink-500 tabular min-[520px]:inline">
                      {formatMinutes(row.minutes)}
                    </span>
                    {pending ? (
                      <span
                        title="در انتظار تایید"
                        aria-label="در انتظار تایید"
                        className="h-2 w-2 shrink-0 rounded-full bg-warning-500"
                      />
                    ) : null}
                    <RowMenu
                      row={row}
                      timeZone={timeZone}
                      date={date}
                      onExit={() => setExitRowId(row.id)}
                    />
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Card>

      <CreateAttendanceModal
        open={createOpen}
        onClose={closeCreate}
        students={students}
        date={date}
        today={today}
        timeZone={timeZone}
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
  date,
}: {
  item: PendingPunch;
  timeZone: string;
  date: string;
}) {
  const fetcher = useFetcher<ActionResult>();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const busy = fetcher.state !== "idle";
  const [result, setResult] = useState<ActionResult | null>(null);
  const [submitting, setSubmitting] = useState<"approve" | "reject" | null>(
    null,
  );
  const awaiting = useRef(false);
  const baseline = useRef<ActionResult | undefined>(undefined);

  // The dialog closes only after a successful review; validation errors stay
  // visible inside it.
  useEffect(() => {
    if (!awaiting.current) return;
    const data = fetcher.data;
    if (fetcher.state !== "idle" || !data || data === baseline.current) return;
    awaiting.current = false;
    setResult(data);
    setSubmitting(null);
    if (data.ok) {
      setOpen(false);
      setResult(null);
    }
  }, [fetcher.state, fetcher.data]);

  const openReview = () => {
    setResult(null);
    awaiting.current = false;
    setSubmitting(null);
    setOpen(true);
  };

  const submit = (intent: "approve" | "reject") => {
    awaiting.current = true;
    baseline.current = fetcher.data;
    setResult(null);
    setSubmitting(intent);
    fetcher.submit(
      { intent, id: item.id, punchAction: item.action },
      { method: "post" },
    );
  };

  return (
    <li
      onClick={(event) => {
        // Dialog clicks bubble through the React tree (portal) — never
        // navigate while the review popup is open.
        if (open) return;
        if (!isRowNavigationClick(event)) return;
        navigate(`/admin/students/${item.studentId}`);
      }}
      className="flex items-center justify-between gap-2 px-4 py-3 transition-colors hover:bg-brand-50/40"
    >
      {/* The row itself only carries the member name plus the review trigger. */}
      <Link
        to={`/admin/students/${item.studentId}`}
        className="min-w-0 flex-1 truncate text-xs font-bold text-ink-800 hover:text-brand-700 hover:underline"
      >
        {item.firstName} {item.lastName}
      </Link>
      <Button
        type="button"
        variant="outline"
        size="sm"
        icon="eye"
        onClick={openReview}
      >
        بررسی
      </Button>

      <Modal
        open={open}
        onClose={() => {
          if (busy) return;
          setOpen(false);
        }}
        busy={busy}
        title="بررسی درخواست حضور"
        description={formatJalali(date, "weekday")}
        footer={
          <>
            <DangerHoverButton
              type="button"
              disabled={busy && submitting !== "reject"}
              onClick={() => submit("reject")}
            >
              {busy && submitting === "reject" ? (
                <Spinner className="h-4 w-4" />
              ) : (
                <Icon name="x" className="h-4 w-4" />
              )}
              رد
            </DangerHoverButton>
            <Button
              type="button"
              variant="success"
              icon="check"
              disabled={busy && submitting !== "approve"}
              loading={busy && submitting === "approve"}
              onClick={() => submit("approve")}
            >
              تایید
            </Button>
          </>
        }
      >
        <dl className="divide-y divide-ink-100 rounded-xl border border-ink-200 bg-card">
          {[
            {
              label: "نام و نام خانوادگی",
              value: `${item.firstName} ${item.lastName}`,
            },
            { label: "صندلی", value: toPersianDigits(item.seatNo) },
            { label: "نوع درخواست", value: PUNCH_STEP_LABELS[item.action] },
            {
              label: "ساعت",
              value: toPersianDigits(localTimeString(item.at, timeZone)),
            },
          ].map((row) => (
            <div
              key={row.label}
              className="flex items-center justify-between gap-3 px-3.5 py-2.5"
            >
              <dt className="text-[0.6875rem] text-ink-500">{row.label}</dt>
              <dd className="text-xs font-bold text-ink-900 tabular">
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
        {result && !result.ok ? (
          <Toast
            key={toastKey(result)}
            tone="error"
            position="bottom-left"
            autoHideMs={7000}
          >
            {result.error}
          </Toast>
        ) : null}
      </Modal>
    </li>
  );
}

const ACTION_MENU_ITEM =
  "flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-xs font-semibold outline-none transition-colors";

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
  const [entryTime, setEntryTime] = useState(
    localTimeString(row.entryAt, timeZone),
  );
  const [exitTime, setExitTime] = useState(
    row.exitAt ? localTimeString(row.exitAt, timeZone) : "",
  );
  const busy = fetcher.state !== "idle";
  const [result, setResult] = useState<ActionResult | null>(null);
  const awaiting = useRef(false);
  const baseline = useRef<ActionResult | undefined>(undefined);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  useDismissable({
    open: menuOpen,
    onClose: closeMenu,
    triggerRef: menuTriggerRef,
    floatingRef: menuRef,
  });
  const menuPosition = useFloatingPosition({
    open: menuOpen,
    triggerRef: menuTriggerRef,
    floatingRef: menuRef,
    offset: 6,
    align: "end",
    minWidth: 192,
    estimatedHeight: 160,
  });
  useMorphPanelIn({
    open: menuOpen,
    enabled: Boolean(menuPosition),
    panelRef: menuRef,
    triggerRef: menuTriggerRef,
  });

  useEffect(() => {
    if (!menuOpen) return;
    const raf = window.requestAnimationFrame(() => {
      menuRef.current
        ?.querySelector<HTMLElement>('[role="menuitem"]')
        ?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [menuOpen]);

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
    <>
      <div className="hidden items-center justify-center gap-1.5 md:flex">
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
      </div>

      {/* Phones fold row actions into a compact three-dot menu. */}
      <div className="md:hidden" data-row-ignore>
        <button
          ref={menuTriggerRef}
          type="button"
          onClick={() => setMenuOpen((value) => !value)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? menuId : undefined}
          aria-label={`عملیات ${row.firstName} ${row.lastName}`}
          className={cn(
            "inline-flex h-11 w-11 items-center justify-center rounded-xl text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-900",
            menuOpen && "bg-ink-100 text-ink-900",
          )}
        >
          <Icon name="more" className="h-5 w-5" />
        </button>
      </div>

      {menuOpen ? (
        <Portal>
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label={`عملیات ${row.firstName} ${row.lastName}`}
            dir="rtl"
            style={
              menuPosition ?? { position: "fixed", top: -9999, left: -9999 }
            }
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const items = Array.from(
                  menuRef.current?.querySelectorAll<HTMLElement>(
                    '[role="menuitem"]',
                  ) ?? [],
                );
                if (items.length === 0) return;
                const index = items.indexOf(
                  document.activeElement as HTMLElement,
                );
                const next =
                  event.key === "ArrowDown"
                    ? (index + 1 + items.length) % items.length
                    : (index - 1 + items.length) % items.length;
                items[next]?.focus({ preventScroll: true });
              } else if (event.key === "Tab") {
                setMenuOpen(false);
              }
            }}
            className="z-dropdown w-48 overflow-hidden rounded-xl border border-ink-200 bg-popover p-1.5 text-popover-foreground shadow-pop"
          >
            {!row.exitAt ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onExit();
                }}
                className={cn(
                  ACTION_MENU_ITEM,
                  "text-ink-700 hover:bg-success-50 hover:text-success-800 focus-visible:bg-success-50",
                )}
              >
                <Icon name="logout" className="h-4 w-4 text-ink-500" />
                ثبت خروج
              </button>
            ) : null}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                openEdit();
              }}
              className={cn(
                ACTION_MENU_ITEM,
                "text-ink-700 hover:bg-brand-50 hover:text-brand-800 focus-visible:bg-brand-50",
              )}
            >
              <Icon name="edit" className="h-4 w-4 text-ink-500" />
              ویرایش
            </button>
            <div aria-hidden="true" className="my-1 h-px bg-ink-100" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                openDelete();
              }}
              className={cn(
                ACTION_MENU_ITEM,
                "text-danger-600 hover:bg-danger-50 focus-visible:bg-danger-50",
              )}
            >
              <Icon name="trash" className="h-4 w-4" />
              حذف
            </button>
          </div>
        </Portal>
      ) : null}

      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="اصلاح رکورد حضور"
        description={`${row.firstName} ${row.lastName}`}
        footer={
          <>
            <DangerHoverButton type="button" onClick={() => setEditOpen(false)}>
              انصراف
            </DangerHoverButton>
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
                <DangerHoverButton
                  type="button"
                  size="xs"
                  onClick={() => setExitTime("")}
                >
                  پاک کردن
                </DangerHoverButton>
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
          <Toast
            key={toastKey(result)}
            tone="error"
            position="bottom-left"
            autoHideMs={7000}
          >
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
            <DangerHoverButton
              type="button"
              onClick={() => setDeleteOpen(false)}
            >
              انصراف
            </DangerHoverButton>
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
          این رکورد برای تاریخ {formatJalali(date)} حذف می‌شود. این عملیات قابل
          بازگشت نیست.
        </Alert>
        {result && !result.ok ? (
          <Toast
            key={toastKey(result)}
            tone="error"
            position="bottom-left"
            autoHideMs={7000}
          >
            {result.error}
          </Toast>
        ) : null}
      </Modal>
    </>
  );
}

type AttendanceDayRow = {
  id: string;
  slot: number;
  entryTime: string;
  exitTime: string | null;
  entryStatus: "approved" | "pending";
  exitStatus: "approved" | "pending" | null;
};

type AttendanceDayLookup =
  | {
      ok: true;
      studentId: string;
      date: string;
      rows: AttendanceDayRow[];
    }
  | { ok: false; error: string; studentId?: string; date?: string };

function CreateAttendanceModal({
  open,
  onClose,
  students,
  date,
  today,
  timeZone,
  presetStudentId,
}: {
  open: boolean;
  onClose: () => void;
  students: Array<{
    id: string;
    firstName: string;
    lastName: string;
    seatNo: number;
  }>;
  date: string;
  today: string;
  timeZone: string;
  presetStudentId?: string | null;
}) {
  const fetcher = useFetcher<ActionResult>();
  const lookupFetcher = useFetcher<AttendanceDayLookup>();
  const [dateValue, setDateValue] = useState(date);
  const [studentId, setStudentId] = useState(presetStudentId ?? "");
  const [mode, setMode] = useState<AttendanceTimeMode>("now");
  const [entryTime, setEntryTime] = useState("");
  const [exitTime, setExitTime] = useState("");
  const [currentTime, setCurrentTime] = useState("");
  const [entryCreated, setEntryCreated] = useState(false);
  const [reentry, setReentry] = useState(false);
  const busy = fetcher.state !== "idle";
  const [result, setResult] = useState<ActionResult | null>(null);
  const awaiting = useRef(false);
  const baseline = useRef<ActionResult | undefined>(undefined);
  const pendingIntent = useRef<"create" | "update" | null>(null);
  const previousSelection = useRef("");

  const safeClose = () => {
    if (busy) return;
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    const now = localTimeString(new Date(), timeZone);
    setDateValue(date);
    setStudentId(presetStudentId ?? "");
    setMode("now");
    setEntryTime(now);
    setExitTime(now);
    setCurrentTime(now);
    setEntryCreated(false);
    setReentry(false);
    setResult(null);
    awaiting.current = false;
    pendingIntent.current = null;
    previousSelection.current = "";
  }, [open, date, presetStudentId, timeZone]);

  const lookupQuery =
    open && studentId && dateValue
      ? `/api/admin/attendance-session?studentId=${encodeURIComponent(studentId)}&date=${encodeURIComponent(dateValue)}`
      : null;

  useEffect(() => {
    if (!lookupQuery) return;
    lookupFetcher.load(lookupQuery);
    // Only reload when the selected member or date changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookupQuery]);

  // The "now" preview follows the clock while the dialog is open.
  useEffect(() => {
    if (!open || mode !== "now") return;
    const tick = () => setCurrentTime(localTimeString(new Date(), timeZone));
    tick();
    const timer = window.setInterval(tick, 15_000);
    return () => window.clearInterval(timer);
  }, [open, mode, timeZone]);

  const selectionKey =
    open && studentId && dateValue ? `${studentId}|${dateValue}` : "";

  useEffect(() => {
    if (!open || !selectionKey) return;
    if (previousSelection.current === selectionKey) return;
    previousSelection.current = selectionKey;
    const now = localTimeString(new Date(), timeZone);
    setMode("now");
    setEntryTime(now);
    setExitTime(now);
    setCurrentTime(now);
    setEntryCreated(false);
    setReentry(false);
    setResult(null);
    awaiting.current = false;
    pendingIntent.current = null;
  }, [open, selectionKey, timeZone]);

  useEffect(() => {
    if (!awaiting.current) return;
    const data = fetcher.data;
    if (fetcher.state !== "idle" || !data || data === baseline.current) return;
    awaiting.current = false;
    setResult(data);
    const intent = pendingIntent.current;
    pendingIntent.current = null;
    if (!data.ok) return;
    if (intent === "create") {
      // Keep the dialog open so the admin can continue straight to the exit
      // form with the newly recorded entry.
      setEntryCreated(true);
      if (lookupQuery) lookupFetcher.load(lookupQuery);
    } else {
      onClose();
    }
  }, [fetcher.state, fetcher.data, onClose, lookupQuery]);

  const rawLookup = lookupFetcher.data;
  const lookupData =
    rawLookup &&
    rawLookup.ok &&
    rawLookup.studentId === studentId &&
    rawLookup.date === dateValue
      ? rawLookup
      : null;
  const lookupError =
    rawLookup &&
    !rawLookup.ok &&
    rawLookup.studentId === studentId &&
    rawLookup.date === dateValue
      ? rawLookup.error
      : null;
  const rows = lookupData?.rows ?? [];
  const sortedRows = [...rows].sort((a, b) => b.slot - a.slot);
  const openRow =
    sortedRows.find((row) => !row.exitTime && row.entryStatus !== "pending") ??
    null;
  const pendingEntry =
    sortedRows.find((row) => !row.exitTime && row.entryStatus === "pending") ??
    null;
  const completedRow =
    !openRow && !pendingEntry && sortedRows.length > 0 ? sortedRows[0] : null;
  const canReenter = Boolean(
    completedRow &&
      completedRow.slot === 1 &&
      !rows.some((row) => row.slot === 2),
  );

  let view:
    | "idle"
    | "loading"
    | "error"
    | "entry"
    | "exit"
    | "created"
    | "pending"
    | "complete" = "idle";
  if (!studentId) view = "idle";
  else if (lookupError) view = "error";
  else if (!lookupData || (lookupFetcher.state !== "idle" && !entryCreated))
    view = "loading";
  else if (entryCreated) view = "created";
  else if (openRow) view = "exit";
  else if (pendingEntry) view = "pending";
  else if (completedRow && !reentry) view = "complete";
  else view = "entry";

  const createdEntryTime = openRow?.entryTime ?? null;

  function startReentry() {
    const now = localTimeString(new Date(), timeZone);
    setReentry(true);
    setMode("now");
    setEntryTime(now);
    setCurrentTime(now);
    setResult(null);
  }

  function proceedToExit() {
    const now = localTimeString(new Date(), timeZone);
    setEntryCreated(false);
    setMode("now");
    setExitTime(now);
    setCurrentTime(now);
    setResult(null);
    if (lookupQuery) lookupFetcher.load(lookupQuery);
  }

  function submit() {
    if (busy) return;
    if (!lookupData) return;
    if (view === "entry") {
      if (mode === "manual" && !entryTime.trim()) {
        setResult({ ok: false, error: "ساعت ورود را وارد کنید." });
        return;
      }
      awaiting.current = true;
      pendingIntent.current = "create";
      baseline.current = fetcher.data;
      setResult(null);
      fetcher.submit(
        {
          intent: "create",
          studentId,
          date: dateValue,
          entryTime: mode === "now" ? "" : entryTime,
          exitTime: "",
        },
        { method: "post" },
      );
      return;
    }
    if (view === "exit" && openRow) {
      if (mode === "manual" && !exitTime.trim()) {
        setResult({ ok: false, error: "ساعت خروج را وارد کنید." });
        return;
      }
      awaiting.current = true;
      pendingIntent.current = "update";
      baseline.current = fetcher.data;
      setResult(null);
      if (mode === "now") {
        fetcher.submit(
          {
            intent: "update",
            id: openRow.id,
            entryTime: openRow.entryTime,
            exitTime: "",
            exitNow: "1",
          },
          { method: "post" },
        );
      } else {
        fetcher.submit(
          {
            intent: "update",
            id: openRow.id,
            entryTime: openRow.entryTime,
            exitTime: exitTime.trim(),
          },
          { method: "post" },
        );
      }
    }
  }

  const canSubmit = view === "entry" || view === "exit";

  return (
    <Modal
      open={open}
      onClose={safeClose}
      busy={busy}
      title="ثبت دستی حضور"
      description={formatJalali(dateValue, "weekday")}
      footer={
        <>
          <DangerHoverButton type="button" onClick={safeClose} disabled={busy}>
            {entryCreated ? "بستن" : "انصراف"}
          </DangerHoverButton>
          {canSubmit ? (
            <Button
              type="button"
              icon={view === "exit" ? "logout" : "check"}
              loading={busy}
              onClick={submit}
            >
              {view === "exit" ? "ثبت خروج" : "ثبت حضور"}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_11rem]">
          <Field label="عضو" htmlFor="att-student" required>
            <Combobox
              id="att-student"
              options={students.map((student) => ({
                value: student.id,
                label: `${student.firstName} ${student.lastName} — صندلی ${toPersianDigits(student.seatNo)}`,
              }))}
              value={studentId}
              onChange={setStudentId}
              placeholder="جست‌وجوی نام عضو…"
              emptyText="عضوی پیدا نشد"
              strict
              required
              disabled={busy}
            />
          </Field>
          <Field label="تاریخ" required>
            <JalaliDatePicker
              value={dateValue}
              onChange={setDateValue}
              today={today}
            />
          </Field>
        </div>

        {view === "idle" ? (
          <div className="rounded-xl border border-dashed border-ink-200 bg-ink-50/50 px-4 py-6 text-center text-xs leading-6 text-ink-500">
            ابتدا عضو را جست‌وجو و انتخاب کنید
          </div>
        ) : view === "loading" ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-ink-200 bg-ink-50/50 px-4 py-6 text-xs text-ink-500">
            <Spinner className="h-4 w-4" />
            در حال بررسی وضعیت حضور عضو…
          </div>
        ) : view === "error" ? (
          <Alert tone="error">{lookupError}</Alert>
        ) : view === "created" ? (
          <>
            <Alert tone="success" title="ورود ثبت شد">
              {result?.ok && result.message
                ? result.message
                : "حضور دستی ثبت شد."}
              {createdEntryTime ? (
                <>
                  {" "}
                  ساعت ورود:{" "}
                  <span className="font-bold tabular">
                    {toPersianDigits(createdEntryTime)}
                  </span>
                </>
              ) : null}
            </Alert>
            <Button
              type="button"
              icon="logout"
              variant="success"
              className="w-full"
              onClick={proceedToExit}
            >
              ثبت خروج
            </Button>
            <p className="text-center text-[0.625rem] leading-5 text-ink-500"></p>
          </>
        ) : view === "exit" && openRow ? (
          <AttendanceTimePanel
            isExit
            recordedEntryTime={openRow.entryTime}
            mode={mode}
            onModeChange={setMode}
            currentTime={currentTime}
            entryTime={entryTime}
            onEntryTimeChange={setEntryTime}
            exitTime={exitTime}
            onExitTimeChange={setExitTime}
            idPrefix="manual-attendance"
          />
        ) : view === "pending" ? (
          <Alert tone="warning" title="در انتظار تایید">
            درخواست ثبت این عضو در انتظار تایید است؛ پس از بررسی در بخش «در
            انتظار تایید» می‌توانید خروج را ثبت کنید.
          </Alert>
        ) : view === "complete" && completedRow ? (
          <>
            <Alert tone="success" title="حضور این عضو کامل ثبت شده است">
              ساعت ورود:{" "}
              <span className="font-bold tabular">
                {toPersianDigits(completedRow.entryTime)}
              </span>
              {" — "}
              ساعت خروج:{" "}
              <span className="font-bold tabular">
                {completedRow.exitTime
                  ? toPersianDigits(completedRow.exitTime)
                  : "—"}
              </span>
            </Alert>
            {canReenter ? (
              <Button
                type="button"
                variant="outline"
                icon="plus"
                className="w-full"
                onClick={startReentry}
              >
                ثبت ورود مجدد
              </Button>
            ) : null}
          </>
        ) : (
          <AttendanceTimePanel
            isExit={false}
            mode={mode}
            onModeChange={setMode}
            currentTime={currentTime}
            entryTime={entryTime}
            onEntryTimeChange={setEntryTime}
            exitTime={exitTime}
            onExitTimeChange={setExitTime}
            allowOptionalExit={false}
            idPrefix="manual-attendance"
          />
        )}

        {result && !result.ok ? (
          <Toast
            key={toastKey(result)}
            tone="error"
            position="bottom-left"
            autoHideMs={7000}
          >
            {result.error}
          </Toast>
        ) : null}
      </div>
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
          <DangerHoverButton type="button" onClick={onClose} disabled={busy}>
            انصراف
          </DangerHoverButton>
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
          <Toast
            key={toastKey(result)}
            tone="error"
            position="bottom-left"
            autoHideMs={7000}
          >
            {result.error}
          </Toast>
        ) : null}
      </div>
    </Modal>
  );
}
