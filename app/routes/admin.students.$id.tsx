import type { Route } from "./+types/admin.students.$id";
import { useEffect, useRef, useState } from "react";
import { Link, redirect, useFetcher, useLocation, useNavigate, useRevalidator } from "react-router";
import { requireAdmin, mutationGuard, adminMutationLimit, fail, zodFieldErrors } from "~/.server/guards";
import { clientIp } from "~/.server/session";
import { publicOrigin } from "~/.server/origin";
import {
  deleteStudent,
  getStudent,
  getStudentAttendanceDays,
  resetStudentPassword,
  setStudentActive,
  updateStudent,
} from "~/.server/services/students";
import {
  getStudentAverageAttendanceMinutes,
  getStudentHistory,
} from "~/.server/services/attendance";
import { createPayment, getStudentPayments } from "~/.server/services/payments";
import { getSettings } from "~/.server/services/settings";
import {
  ensureCardToken,
  regenerateCardToken,
  updateStudentMembership,
} from "~/.server/services/registrations";
import {
  membershipEndSchema,
  paymentSchema,
  studentUpdateSchema,
} from "~/shared/schemas";
import { formatJalali, localTimeString, todayLocalDate } from "~/shared/date";
import {
  renewalDefaultMembershipEnd,
  membershipEndText,
  membershipState,
} from "~/shared/membership";
import { toPersianDigits } from "~/shared/persian";
import type { ActionResult } from "~/shared/types";
import {
  Alert,
  BackButton,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  LinkButton,
  MobileStatTable,
  Modal,
  Stat,
  Textarea,
  Toast,
  toastKey,
  cn,
} from "~/components/ui";
import { Icon } from "~/components/icons";
import { DangerHoverButton } from "~/components/animations";
import { JalaliDatePicker } from "~/components/jalali-date-picker";
import { MoneyInput } from "~/components/money-input";
import { StudentForm, type StudentFormValues } from "~/components/student-form";
import { formatDurationFa } from "~/shared/date";
import { formatMinutes, formatNationalId, formatToman } from "~/lib/format";
import { PhoneNumber } from "~/components/phone-number";
import { PasswordReveal } from "~/components/password-reveal";
import { MembershipCard } from "~/components/membership-card";
import { buildState } from "~/shared/attendance";
import { QuickAttendanceModal } from "~/components/quick-attendance";

export async function loader({ request, params }: Route.LoaderArgs) {
  const admin = await requireAdmin(request);
  const id = params.id;
  const url = new URL(request.url);
  const [
    student,
    settings,
    history,
    payments,
    attendanceDays,
    averageAttendanceMinutes,
  ] = await Promise.all([
    getStudent(id),
    getSettings(),
    getStudentHistory(id, { pageSize: 10 }),
    getStudentPayments(id),
    getStudentAttendanceDays(id),
    getStudentAverageAttendanceMinutes(id),
  ]);
  if (!student) throw new Response("عضو پیدا نشد", { status: 404 });
  const cardToken =
    student.seatNo > 0 ? await ensureCardToken(student.id) : null;
  const origin = publicOrigin(request);
  return {
    // Only the primary admin may see a member's initial password.
    student: admin.isPrimary
      ? student
      : { ...student, passwordPlain: null },
    settings,
    history: history.rows,
    historyTotal: history.total,
    payments,
    totalPaid: payments.reduce((sum, p) => sum + p.amount, 0),
    lastPayment: payments[0] ?? null,
    attendanceDays,
    averageAttendanceMinutes,
    created: url.searchParams.get("created") === "1",
    today: todayLocalDate(settings.timezone),
    cardToken,
    passUrl: cardToken ? `${origin}/pass/${cardToken}` : null,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const admin = await requireAdmin(request);
  const guard = mutationGuard(request);
  if (guard) return guard;
  const limited = await adminMutationLimit(admin);
  if (limited) return limited;
  const id = params.id;

  const form = await request.formData();
  const intent = String(form.get("intent") ?? "update");
  const ip = clientIp(request);

  if (intent === "update") {
    const values: StudentFormValues = {
      firstName: String(form.get("firstName") ?? ""),
      lastName: String(form.get("lastName") ?? ""),
      phone: String(form.get("phone") ?? ""),
      grade: String(form.get("grade") ?? ""),
      school: String(form.get("school") ?? ""),
      seatNo: String(form.get("seatNo") ?? ""),
    };
    const parsed = studentUpdateSchema.safeParse(values);
    if (!parsed.success) {
      return {
        ...fail("اطلاعات واردشده معتبر نیست.", zodFieldErrors(parsed.error)),
        values,
        intent,
      };
    }
    const result = await updateStudent(
      id,
      {
        ...parsed.data,
        phone: parsed.data.phone ?? null,
        grade: parsed.data.grade ?? null,
        school: parsed.data.school ?? null,
      },
      admin,
      ip,
    );
    if (!result.ok) {
      return {
        ...fail(result.error, result.field ? { [result.field]: result.error } : undefined),
        values,
        intent,
      };
    }
    return { ok: true as const, message: "تغییرات عضو ذخیره شد.", intent } satisfies ActionResult & {
      intent: string;
    };
  }

  if (intent === "delete") {
    const result = await deleteStudent(id, admin, ip);
    if (!result.ok) return { ...fail(result.error), intent };
    return redirect("/admin/students");
  }

  if (intent === "toggle") {
    const active = String(form.get("active") ?? "") === "true";
    const result = await setStudentActive(id, active, admin, ip);
    return result.ok
      ? { ok: true as const, message: active ? "عضو فعال شد." : "عضو غیرفعال شد.", intent }
      : { ...fail(result.error), intent };
  }

  if (intent === "reset-password") {
    const result = await resetStudentPassword(id, admin, ip);
    return result.ok
      ? { ok: true as const, message: "رمز عبور به کد ملی بازنشانی شد.", intent }
      : { ...fail(result.error), intent };
  }

  if (intent === "add-payment") {
    const parsed = paymentSchema.safeParse({
      studentId: id,
      amount: form.get("amount"),
      paidOn: form.get("paidOn"),
      note: form.get("note") ?? "",
    });
    if (!parsed.success) {
      return {
        ...fail("اطلاعات پرداخت معتبر نیست.", zodFieldErrors(parsed.error)),
        intent,
      };
    }
    const result = await createPayment(parsed.data, admin, ip);
    return result.ok
      ? { ok: true as const, message: "پرداخت ثبت شد.", intent }
      : { ...fail(result.error), intent };
  }

  if (intent === "membership") {
    const parsed = membershipEndSchema.safeParse({
      end: form.get("end"),
    });
    if (!parsed.success) {
      return {
        ...fail("تاریخ پایان عضویت معتبر نیست.", zodFieldErrors(parsed.error)),
        intent,
      };
    }
    const result = await updateStudentMembership(id, parsed.data, admin, ip);
    return result.ok
      ? { ok: true as const, message: "تاریخ پایان عضویت ذخیره شد.", intent }
      : { ...fail(result.error), intent };
  }

  if (intent === "regenerate-card") {
    const result = await regenerateCardToken(id, admin, ip);
    return result.ok
      ? {
          ok: true as const,
          message:
            "توکن جدید کارت صادر شد؛ کارت چاپ‌شده و لینک قبلی دیگر معتبر نیستند.",
          intent,
        }
      : { ...fail(result.error), intent };
  }

  return fail("درخواست نامعتبر است.");
}

export function meta() {
  return [{ title: "جزئیات عضو | سرو" }];
}

export default function StudentDetail({ loaderData, actionData }: Route.ComponentProps) {
  const {
    student,
    settings,
    history,
    historyTotal,
    payments,
    totalPaid,
    lastPayment,
    attendanceDays,
    averageAttendanceMinutes,
    created,
    today,
    cardToken,
    passUrl,
  } = loaderData;
  const lastPaymentValue = lastPayment ? (
    <span className="inline-flex flex-wrap items-baseline gap-x-1 gap-y-0">
      <span className="whitespace-nowrap text-[0.9375rem] font-bold leading-6">
        {formatToman(lastPayment.amount)}
      </span>
      <span className="whitespace-nowrap text-[0.625rem] font-medium text-ink-500">
        {formatJalali(lastPayment.paidOn)}
      </span>
    </span>
  ) : (
    "—"
  );
  const [confirm, setConfirm] = useState<
    null | "toggle" | "reset" | "delete" | "card-token"
  >(null);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [membershipOpen, setMembershipOpen] = useState(false);
  const [punchOpen, setPunchOpen] = useState(false);
  const revalidator = useRevalidator();
  const location = useLocation();
  const navigate = useNavigate();
  const accountFetcher = useFetcher<ActionResult>();
  const accountBusy = accountFetcher.state !== "idle";
  const [accountResult, setAccountResult] = useState<ActionResult | null>(null);
  const [accountNotice, setAccountNotice] = useState<{ id: number; text: string } | null>(null);
  const accountNoticeSeq = useRef(0);
  const awaitingAccount = useRef(false);
  const baselineAccount = useRef<ActionResult | undefined>(undefined);
  const membershipInfo = membershipState(
    student.membershipStart,
    student.membershipEnd,
    today,
  );
  const defaultEnd = renewalDefaultMembershipEnd(today, student.membershipEnd);

  const values: StudentFormValues = {
    firstName: student.firstName,
    lastName: student.lastName,
    phone: student.phone ?? "",
    grade: student.grade ?? "",
    school: student.school ?? "",
    seatNo: student.seatNo > 0 ? String(student.seatNo) : "",
  };

  const todayState = buildState(
    history
      .filter((row) => row.localDate === today)
      .map((row) => ({
        slot: row.slot,
        entryAt: row.entryAt,
        exitAt: row.exitAt,
        // Statuses decide the pending/review state — dropping them here made
        // queued punches look like ordinary open days.
        entryStatus: row.entryStatus,
        exitStatus: row.exitStatus,
      })),
  );

  const openRow = history
    .filter(
      (row) =>
        row.localDate === today &&
        !row.exitAt &&
        row.entryStatus !== "pending",
    )
    .sort((a, b) => b.slot - a.slot)[0];
  const openSession = openRow
    ? {
        id: openRow.id,
        entryTime: localTimeString(openRow.entryAt, settings.timezone),
      }
    : null;
  const punchBlocked =
    todayState.completed || Boolean(todayState.pendingAction);
  // With approval turned on, a queued entry/exit request turns the punch
  // button into a shortcut to reviewing it on the attendance page.
  const pendingReview = Boolean(
    settings.requireAttendanceApproval && todayState.pendingAction,
  );

  const actionMessage =
    actionData && actionData.ok ? actionData.message : undefined;
  const actionError =
    actionData &&
    !actionData.ok &&
    !("intent" in actionData && actionData.intent === "update")
      ? actionData.error
      : undefined;
  const [actionSeq, setActionSeq] = useState(0);
  useEffect(() => {
    if (actionData) setActionSeq((value) => value + 1);
  }, [actionData]);

  useEffect(() => {
    if (location.hash !== "#student-edit") return;
    const target = document.getElementById("student-edit");
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [location.hash, location.key]);

  useEffect(() => {
    // A different member is a different page: drop any dialog state that
    // belongs to the previous one.
    setConfirm(null);
    setPaymentOpen(false);
    setMembershipOpen(false);
    setPunchOpen(false);
    setAccountResult(null);
    setAccountNotice(null);
  }, [student.id]);

  useEffect(() => {
    if (!awaitingAccount.current) return;
    const data = accountFetcher.data;
    if (accountFetcher.state !== "idle" || !data || data === baselineAccount.current) return;
    awaitingAccount.current = false;
    setAccountResult(data);
    if (data.ok) {
      setConfirm(null);
      setAccountResult(null);
      setAccountNotice({
        id: ++accountNoticeSeq.current,
        text: data.message ?? "ذخیره شد.",
      });
      revalidator.revalidate();
    }
  }, [accountFetcher.state, accountFetcher.data, revalidator]);

  const openConfirm = (kind: "toggle" | "reset" | "delete" | "card-token") => {
    setAccountResult(null);
    setAccountNotice(null);
    awaitingAccount.current = false;
    setConfirm(kind);
  };

  return (
    <div className="space-y-3">
      {/* One header row on every width: back button to the right of the
          member name, the active status right beside the name, and the punch
          action pinned to the opposite end. Flex-nowrap + truncate keep long
          names on a single line down to 320px. */}
      <div className="flex flex-nowrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 max-sm:gap-1.5">
          <BackButton
            fallback="/admin/students"
            label="بازگشت به لیست اعضا"
          />
          <div className="relative min-w-0 sm:ps-4">
            <span
              aria-hidden="true"
              className="absolute inset-y-1 start-0 hidden w-1 rounded-full bg-cypress-600 sm:block"
            />
            <div className="flex min-w-0 items-center gap-1.5 sm:gap-2.5">
              <h1 className="truncate text-[clamp(0.6875rem,3.6vw,0.9375rem)] font-extrabold tracking-tight text-ink-900 sm:text-[1.625rem] sm:leading-9">
                {student.firstName} {student.lastName}
              </h1>
              <Badge
                tone={student.isActive ? "green" : "red"}
                dot
                className="shrink-0 max-sm:px-1.5 max-sm:text-[0.625rem]"
              >
                {student.isActive ? "فعال" : "غیرفعال"}
              </Badge>
            </div>
          </div>
        </div>
        <Button
          type="button"
          onClick={() => {
            if (pendingReview) {
              navigate(`/admin/attendance?date=${today}`);
              return;
            }
            setPunchOpen(true);
          }}
          disabled={!pendingReview && punchBlocked}
          variant={pendingReview ? "outline" : openSession ? "danger" : "success"}
          size="sm"
          icon={pendingReview ? "clock" : openSession ? "logout" : "clock"}
          className="max-sm:gap-1! max-sm:px-2! max-sm:text-[0.625rem]!"
          title={
            pendingReview
              ? "درخواست ثبت ورود یا خروج این عضو در انتظار بررسی است."
              : todayState.pendingAction
                ? "ثبت ورود یا خروج این عضو در انتظار تایید است."
                : todayState.completed
                  ? "تعداد دفعات مجاز شما برای ثبت ورود یا خروج در این روز به پایان رسیده است."
                  : undefined
          }
        >
          {pendingReview
            ? todayState.pendingAction?.startsWith("exit")
              ? "بررسی درخواست خروج"
              : "بررسی درخواست ورود"
            : openSession
              ? "ثبت خروج"
              : "ثبت حضور"}
        </Button>
      </div>

      {created ? (
        <Toast tone="success">
          عضو جدید با موفقیت ثبت شد. نام کاربری و رمز عبور اولیه برابر کد ملی است.
        </Toast>
      ) : null}
      {actionMessage ? (
        <Toast key={`${actionSeq}-${actionMessage}`} tone="success">{actionMessage}</Toast>
      ) : null}
      {actionError ? (
        <Toast key={toastKey(actionData)} tone="error" position="bottom-left" autoHideMs={7000}>
          {actionError}
        </Toast>
      ) : null}
      {accountNotice ? (
        <Toast key={`account-notice-${accountNotice.id}`} tone="success">{accountNotice.text}</Toast>
      ) : null}

      <div>
        <MobileStatTable
          items={[
            { label: "وضعیت حضور امروز", value: stateText(todayState) },
            { label: "آخرین پرداخت", value: lastPaymentValue },
            {
              label: "مجموع روزهای حضور",
              value: `${toPersianDigits(attendanceDays)} روز`,
            },
            {
              label: "میانگین مدت حضور",
              value: formatMinutes(averageAttendanceMinutes),
            },
            {
              label: "آخرین ورود",
              value: student.lastLoginAt ? formatJalali(student.lastLoginAt.slice(0, 10)) : "—",
            },
          ]}
        />
        <div className="hidden auto-rows-fr grid-cols-2 gap-2.5 sm:grid xl:grid-cols-5">
          <Stat label="وضعیت حضور امروز" value={<span className="text-base">{stateText(todayState)}</span>} icon="clock" tone="brand" />
          <Stat
            label="آخرین پرداخت"
            value={lastPaymentValue}
            icon="card"
            tone="green"
          />
          <Stat label="مجموع روزهای حضور" value={`${toPersianDigits(attendanceDays)} روز`} icon="calendar" tone="sky" />
          <Stat
            label="میانگین مدت حضور"
            value={formatMinutes(averageAttendanceMinutes)}
            icon="clock"
            tone="sky"
          />
          <Stat label="آخرین ورود" value={student.lastLoginAt ? formatJalali(student.lastLoginAt.slice(0, 10)) : "—"} icon="lock" tone="amber" />
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-[1.6fr_1fr]">
        <Card className="flex min-w-0 flex-col overflow-hidden">
          <CardHeader
            title="اطلاعات عضو"
            icon="user"
            className="max-sm:px-3.5 max-sm:py-2.5"
          />
          {/* Compact three-row layout on >=sm: name/national ID/phone,
              seat/grade/school, membership/last edit. The 12-column split
              gives the school extra width so it stays on one line, and the
              rows fill the shared card height beside the account panel. */}
          <dl className="grid flex-1 grid-cols-2 gap-px bg-ink-100 sm:grid-cols-12 md:auto-rows-fr">
            {[
              {
                label: "نام و نام خانوادگی",
                value: `${student.firstName} ${student.lastName}`,
                span: "col-span-2 sm:col-span-5",
                truncate: false,
              },
              {
                label: "کد ملی",
                value: formatNationalId(student.nationalId),
                span: "sm:col-span-3",
                truncate: false,
              },
              {
                label: "شماره تماس",
                value: <PhoneNumber value={student.phone} />,
                span: "sm:col-span-4",
                truncate: false,
              },
              {
                label: "صندلی",
                value: toPersianDigits(student.seatNo),
                span: "sm:col-span-2",
                truncate: false,
              },
              {
                label: "پایه تحصیلی",
                value: student.grade ?? "—",
                span: "sm:col-span-3",
                truncate: false,
              },
              {
                label: "مدرسه",
                value: student.school ?? "—",
                span: "col-span-2 sm:col-span-7",
                truncate: true,
              },
              {
                label: "تاریخ عضویت",
                value: formatJalali(student.createdAt.slice(0, 10)),
                span: "sm:col-span-6",
                truncate: false,
              },
              {
                label: "آخرین ویرایش",
                value: formatJalali(student.updatedAt.slice(0, 10)),
                span: "sm:col-span-6",
                truncate: false,
              },
            ].map((row) => (
              <div
                key={row.label}
                className={cn(
                  "flex min-w-0 content-center items-center justify-between gap-x-1 gap-y-0.5 bg-card px-3 py-1.5 sm:px-3 sm:py-2 md:py-1 xl:px-2",
                  row.truncate ? "flex-nowrap" : "flex-wrap",
                  row.span,
                )}
              >
                <dt className="shrink-0 text-[0.6875rem] leading-4 text-ink-500 md:leading-[0.8125rem]">
                  {row.label}
                </dt>
                <dd
                  title={
                    row.truncate && typeof row.value === "string"
                      ? row.value
                      : undefined
                  }
                  className={cn(
                    "text-[0.8125rem] font-bold leading-5 text-ink-800 tabular sm:text-sm md:leading-[1.125rem]",
                    row.truncate
                      ? "min-w-0 truncate"
                      : "max-w-full shrink-0 break-words",
                  )}
                >
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card className="flex min-w-0 flex-col overflow-hidden">
          <CardHeader
            title="حساب کاربری"
            icon="shield"
            className="max-sm:px-3.5 max-sm:py-2.5"
          />
          {/* Fields and actions wrap by their own minimum width, and the
              action area absorbs any shared height so both cards match. */}
          <div className="flex flex-1 flex-col bg-ink-100">
            <div className="flex flex-wrap gap-px">
              <div className="flex min-w-0 flex-1 basis-[10rem] items-center justify-between gap-2 bg-card px-3 py-1.5 sm:px-3.5 sm:py-2">
                <span className="text-[0.6875rem] text-ink-500">
                  نام کاربری
                </span>
                <span className="truncate text-xs font-bold text-ink-800 tabular">
                  {formatNationalId(student.username)}
                </span>
              </div>
              <div className="flex min-w-0 flex-1 basis-[10rem] items-center justify-between gap-2 bg-card px-3 py-1.5 sm:px-3.5 sm:py-2">
                <span className="text-[0.6875rem] text-ink-500">رمز عبور</span>
                <PasswordReveal password={student.passwordPlain} />
              </div>
            </div>
            <div className="mt-px flex flex-1 flex-wrap content-center gap-1.5 bg-card p-2 sm:gap-2 sm:p-2.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-w-0 flex-1 basis-[9.5rem]"
                icon="lock"
                onClick={() => openConfirm("reset")}
              >
                بازنشانی رمز عبور
              </Button>
              <Button
                type="button"
                variant={student.isActive ? "danger" : "success"}
                size="sm"
                className="min-w-0 flex-1 basis-[9.5rem]"
                icon={student.isActive ? "x" : "check"}
                onClick={() => openConfirm("toggle")}
              >
                {student.isActive ? "غیرفعال‌سازی عضو" : "فعال‌سازی عضو"}
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                className="min-w-0 flex-1 basis-[9.5rem]"
                icon="trash"
                onClick={() => openConfirm("delete")}
              >
                حذف کاربر
              </Button>
            </div>
          </div>
        </Card>
      </div>

      {/* Latest attendance sits beside the membership card: the two boxes
          complement each other and together take one row instead of two. */}
      <div className="grid gap-3 lg:grid-cols-2">
        <Card className="min-w-0 overflow-hidden">
        <CardHeader
          title="آخرین سوابق حضور"
          description={`${toPersianDigits(historyTotal)} رکورد`}
          icon="calendar"
          action={
            <Link
              to={`/admin/attendance?q=${encodeURIComponent(student.lastName)}&date=${today}`}
              className="text-[0.6875rem] font-bold text-brand-700 hover:underline"
            >
              مدیریت حضور
            </Link>
          }
        />
        {history.length === 0 ? (
          <EmptyState
            title="سابقهای ثبت نشده"
            description="با ثبت حضور، سوابق این عضو در این بخش نمایش داده میشود."
            icon="calendar"
            action={
              <Button type="button" size="sm" variant="outline" icon="clock" onClick={() => setPunchOpen(true)}>
                ثبت حضور
              </Button>
            }
          />
        ) : (
          <ul className="divide-y divide-ink-100">
            {history.slice(0, 6).map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-2 px-3.5 py-2">
                <div>
                  <p className="text-[0.6875rem] font-bold text-ink-800">
                    {formatJalali(row.localDate, "weekday")}
                  </p>
                </div>
                <span className="text-[0.625rem] text-ink-500">{formatDurationFa(row.minutes)}</span>
              </li>
            ))}
          </ul>
        )}
        </Card>

        {cardToken && passUrl ? (
        <Card className="min-w-0 overflow-hidden">
          <CardHeader
            title="کارت عضویت"
            description={membershipEndText(student.membershipEnd)}
            icon="card"
            inlineDescription
          />
          <div className="p-3">
            <div className="mx-auto w-full max-w-md">
              <MembershipCard
                student={{
                  firstName: student.firstName,
                  lastName: student.lastName,
                  nationalId: student.nationalId,
                  seatNo: student.seatNo,
                  grade: student.grade,
                  school: student.school,
                  membershipStart: student.membershipStart,
                  membershipEnd: student.membershipEnd,
                  token: cardToken,
                }}
                passUrl={passUrl}
                orgName={settings.orgName}
                orgLogo={settings.orgLogo}
              />
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
              <LinkButton
                to={`/admin/students/${student.id}/card`}
                variant="outline"
                size="sm"
                icon="printer"
              >
                چاپ کارت
              </LinkButton>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                icon="refresh"
                onClick={() => openConfirm("card-token")}
              >
                بازتولید توکن کارت
              </Button>
            </div>
            <p className="mt-2 text-center text-[0.625rem] leading-5 text-ink-500">
              با بازتولید توکن، کارت و لینک ثبت سریع قبلی فوراً باطل می‌شوند.
            </p>
          </div>
        </Card>
      ) : (
        <Card className="min-w-0 overflow-hidden">
          <CardHeader title="کارت عضویت" icon="card" />
          <EmptyState
            title="کارت عضویت صادر نشده"
            description="برای صدور کارت، ابتدا شماره صندلی را در بخش «ویرایش اطلاعات» ثبت کنید، سپس اعتبار عضویت را تعیین کنید."
            icon="card"
          action={
            <Button type="button" size="sm" variant="outline" icon="seat" onClick={() => setMembershipOpen(true)}>
              تعیین تاریخ پایان عضویت
            </Button>
          }
          />
        </Card>
      )}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card className="min-w-0 overflow-hidden">
        <CardHeader
          title="اعتبار عضویت"
          icon="ticket"
          className="max-sm:flex-nowrap max-sm:items-center max-sm:gap-2 max-sm:px-3 max-sm:py-2.5 max-sm:[&>div:first-child>span]:hidden"
          action={
            <Button
              type="button"
              size="xs"
              variant="outline"
              icon="calendar"
              className="max-sm:gap-0.5! max-sm:px-2! max-sm:text-[0.625rem]! max-sm:[&_[data-icon]]:hidden"
              onClick={() => setMembershipOpen(true)}
            >
              تعیین / ویرایش تاریخ پایان
            </Button>
          }
        />
        <div className="grid grid-cols-2 gap-2 p-3">
          <div className="min-w-0 rounded-lg border border-ink-200 bg-ink-50/60 px-2 py-2 sm:px-2.5">
            <p className="text-[0.625rem] text-ink-500">تاریخ پایان عضویت</p>
            <p className="mt-0.5 text-xs font-bold text-ink-800 tabular">
              {student.membershipEnd
                ? formatJalali(student.membershipEnd, "numeric")
                : "—"}
            </p>
          </div>
          <div className="min-w-0 rounded-lg border border-ink-200 bg-ink-50/60 px-2 py-2 sm:px-2.5">
            <p className="text-[0.625rem] text-ink-500">وضعیت</p>
            <p className="mt-0.5 text-xs font-bold text-ink-800">
              {membershipInfo.state === "active"
                ? `${toPersianDigits(membershipInfo.daysLeft ?? 0)} روز باقی مانده`
                : membershipInfo.state === "expired"
                  ? "اعتبار تمام شده"
                  : "تعیین نشده"}
            </p>
          </div>
        </div>
        </Card>

        <Card className="min-w-0 overflow-hidden">
          <CardHeader
            title="پرداخت‌ها"
          description={`مجموع ${formatToman(totalPaid)}`}
          icon="card"
          action={
            <Button type="button" size="xs" icon="plus" onClick={() => setPaymentOpen(true)}>
              ثبت پرداخت
            </Button>
          }
        />
        {payments.length === 0 ? (
          <EmptyState
            title="پرداختی ثبت نشده"
            description="برای ثبت اولین پرداخت از دکمه بالا استفاده کنید."
            icon="card"
            action={
              <Button type="button" size="sm" variant="outline" icon="plus" onClick={() => setPaymentOpen(true)}>
                ثبت پرداخت
              </Button>
            }
          />
        ) : (
          <ul className="divide-y divide-ink-100">
            {payments.slice(0, 3).map((payment) => (
              <li key={payment.id} className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                <div>
                  <p className="text-xs font-bold text-ink-800">{formatToman(payment.amount)}</p>
                  <p className="text-[0.625rem] text-ink-500">{formatJalali(payment.paidOn)}</p>
                </div>
                {payment.note ? (
                  <p className="max-w-40 truncate text-[0.625rem] text-ink-500">{payment.note}</p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        <div className="border-t border-ink-100 px-3.5 py-2 text-center">
          <Link to={`/admin/payments?studentId=${student.id}`} className="text-[0.6875rem] font-bold text-brand-700 hover:underline">
            مشاهده همه پرداخت‌های این عضو
          </Link>
        </div>
        </Card>
      </div>

      <Card className="min-w-0 scroll-mt-24 overflow-hidden" id="student-edit">
        <CardHeader title="ویرایش اطلاعات" icon="edit" />
        <div className="p-3 sm:p-4">
          <StudentForm
            key={`${student.id}:${JSON.stringify(values)}`}
            mode="edit"
            values={values}
            settings={settings}
            fieldErrors={
              actionData && !actionData.ok && "intent" in actionData && actionData.intent === "update"
                ? actionData.fieldErrors
                : undefined
            }
            error={
              actionData && !actionData.ok && "intent" in actionData && actionData.intent === "update"
                ? actionData.error
                : undefined
            }
            errorKey={actionData ? toastKey(actionData) : undefined}
          />
        </div>
      </Card>


      <Modal
        open={confirm !== null}
        onClose={() => {
          if (accountBusy) return;
          setConfirm(null);
        }}
        busy={accountBusy}
        title={
          confirm === "card-token"
            ? "بازتولید توکن کارت عضویت"
            : confirm === "reset"
              ? "بازنشانی رمز عبور"
              : confirm === "delete"
                ? "حذف کاربر"
                : student.isActive
                  ? "غیرفعال‌سازی عضو"
                  : "فعال‌سازی عضو"
        }
        description={`${student.firstName} ${student.lastName}`}
        footer={
          <>
            <DangerHoverButton
              type="button"
              onClick={() => setConfirm(null)}
              disabled={accountBusy}
            >
              انصراف
            </DangerHoverButton>
            <Button
              type="button"
              variant={
                confirm === "reset" || confirm === "card-token"
                  ? "primary"
                  : confirm === "delete"
                    ? "danger"
                    : student.isActive
                      ? "danger"
                      : "success"
              }
              loading={accountBusy}
              onClick={() => {
                if (!confirm) return;
                awaitingAccount.current = true;
                baselineAccount.current = accountFetcher.data;
                setAccountResult(null);
                accountFetcher.submit(
                  {
                    intent:
                      confirm === "reset"
                        ? "reset-password"
                        : confirm === "card-token"
                          ? "regenerate-card"
                          : confirm === "delete"
                            ? "delete"
                            : "toggle",
                    active: String(!student.isActive),
                  },
                  { method: "post" },
                );
              }}
            >
              {confirm === "delete"
                ? "حذف قطعی"
                : confirm === "card-token"
                  ? "بازتولید توکن"
                  : confirm === "reset"
                    ? "بازنشانی"
                    : student.isActive
                      ? "غیرفعال کن"
                      : "فعال کن"}
            </Button>
          </>
        }
      >
        {confirm === "card-token" ? (
          <Alert tone="warning">
            توکن فعلی کارت و لینک ثبت سریع آن فوراً باطل می‌شوند و بارکد ها و لینک‌های قبلی دیگر کار نمی‌کنند.
          </Alert>
        ) : confirm === "reset" ? (
          <Alert tone="warning">
            رمز عبور این عضو به کد ملی بازنشانی می‌شود و نشست‌های فعال او بسته می‌شود. عضو می‌تواند با همان رمز پیش‌فرض وارد شود؛ تغییر رمز اختیاری است.
          </Alert>
        ) : confirm === "delete" ? (
          <Alert tone="warning">
            این عضو همراه با تمام سوابق حضور، پرداخت‌ها، درخواست‌ها و رسیدهایش برای همیشه حذف می‌شود. این عملیات قابل بازگشت نیست.
          </Alert>
        ) : (
          <Alert tone={student.isActive ? "warning" : "info"}>
            {student.isActive
              ? "با غیرفعال‌سازی، این عضو نمی‌تواند وارد شود و از فهرست حضور حذف می‌شود."
              : "با فعال‌سازی، عضو می‌تواند دوباره وارد شود. شماره صندلی نباید توسط عضو فعال دیگری استفاده شود."}
          </Alert>
        )}
        {accountResult && !accountResult.ok ? (
          <Toast key={toastKey(accountResult)} tone="error" position="bottom-left" autoHideMs={7000}>
            {accountResult.error}
          </Toast>
        ) : null}
      </Modal>

      <AddPaymentModal
        open={paymentOpen}
        onClose={() => setPaymentOpen(false)}
        today={today}
        studentId={student.id}
        name={`${student.firstName} ${student.lastName}`}
      />

      <MembershipModal
        open={membershipOpen}
        onClose={() => setMembershipOpen(false)}
        today={today}
        initialEnd={student.membershipEnd ?? defaultEnd}
        name={`${student.firstName} ${student.lastName}`}
      />

      <QuickAttendanceModal
        open={punchOpen}
        onClose={() => setPunchOpen(false)}
        student={{
          id: student.id,
          firstName: student.firstName,
          lastName: student.lastName,
        }}
        date={today}
        timeZone={settings.timezone}
        openSession={openSession}
        onDone={() => revalidator.revalidate()}
      />
    </div>
  );
}

function stateText(state: ReturnType<typeof buildState>): string {
  if (!state.entry1) return "ثبت نشده";
  if (state.completed) return "تکمیل شده";
  return "ناقص";
}

function AddPaymentModal({
  open,
  onClose,
  today,
  studentId,
  name,
}: {
  open: boolean;
  onClose: () => void;
  today: string;
  studentId: string;
  name: string;
}) {
  const fetcher = useFetcher<ActionResult>();
  const [paidOn, setPaidOn] = useState(today);

  const busy = fetcher.state !== "idle";
  const data = fetcher.data;
  const handled = useRef<ActionResult | null>(null);

  useEffect(() => {
    if (!data || data === handled.current) return;
    handled.current = data;
    if (data.ok) onClose();
  }, [data, onClose]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="ثبت پرداخت"
      description={name}
      footer={
        <>
          <DangerHoverButton type="button" onClick={onClose}>
            انصراف
          </DangerHoverButton>
          <Button
            type="submit"
            form="add-payment-form"
            loading={busy}
            icon="check"
          >
            ثبت پرداخت
          </Button>
        </>
      }
    >
      <fetcher.Form id="add-payment-form" method="post" className="space-y-3.5">
        <input type="hidden" name="intent" value="add-payment" />
        <input type="hidden" name="studentId" value={studentId} />
        <Field label="مبلغ (تومان)" htmlFor="amount" required>
          <MoneyInput
            id="amount"
            name="amount"
            placeholder="2,000,000"
            required
          />
        </Field>
        <Field label="تاریخ پرداخت" required>
          <JalaliDatePicker value={paidOn} onChange={setPaidOn} name="paidOn" today={today} />
        </Field>
        <Field label="توضیحات" htmlFor="note">
          <Textarea id="note" name="note" placeholder="اختیاری" />
        </Field>
        {fetcher.data && !fetcher.data.ok ? (
          <Toast key={toastKey(fetcher.data)} tone="error" position="bottom-left" autoHideMs={7000}>
            {fetcher.data.error}
          </Toast>
        ) : null}
      </fetcher.Form>
    </Modal>
  );
}

function MembershipModal({
  open,
  onClose,
  today,
  initialEnd,
  name,
}: {
  open: boolean;
  onClose: () => void;
  today: string;
  initialEnd: string;
  name: string;
}) {
  const fetcher = useFetcher<ActionResult>();
  const [endDate, setEndDate] = useState(initialEnd);
  const handled = useRef<ActionResult | null>(null);
  const busy = fetcher.state !== "idle";

  useEffect(() => {
    if (!open) return;
    setEndDate(initialEnd);
  }, [open, initialEnd]);

  useEffect(() => {
    const data = fetcher.data;
    if (!data || data === handled.current) return;
    handled.current = data;
    if (data.ok) onClose();
  }, [fetcher.data, onClose]);

  return (
    <Modal
      open={open}
      onClose={() => {
        if (busy) return;
        onClose();
      }}
      title="تعیین تاریخ پایان عضویت"
      description={name}
      footer={
        <>
          <DangerHoverButton
            type="button"
            onClick={onClose}
            disabled={busy}
          >
            انصراف
          </DangerHoverButton>
          <Button
            type="button"
            icon="check"
            loading={busy}
            onClick={() =>
              fetcher.submit(
                {
                  intent: "membership",
                  end: endDate,
                },
                { method: "post" },
              )
            }
          >
            ذخیره تاریخ پایان
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {fetcher.data && !fetcher.data.ok ? (
          <Toast key={toastKey(fetcher.data)} tone="error" position="bottom-left" autoHideMs={7000}>
            {fetcher.data.error}
          </Toast>
        ) : null}
        <Field label="تاریخ پایان عضویت" required>
          <JalaliDatePicker value={endDate} onChange={setEndDate} today={today} />
        </Field>
        <p className="text-[0.6875rem] leading-5 text-ink-500">
          عضویت عضو تا این تاریخ فعال است؛ پیش‌فرض ۳۰ روز از امروز است و
          می‌توانید آن را دلخواه تغییر دهید.
        </p>
      </div>
    </Modal>
  );
}
