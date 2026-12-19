import type { Route } from "./+types/admin.settings";
import { useEffect, useLayoutEffect, useState } from "react";
import { Form, useFetcher, useRevalidator } from "react-router";
import { requireAdmin, mutationGuard, fail, zodFieldErrors } from "~/.server/guards";
import { getSettings, saveSettings } from "~/.server/services/settings";
import { listStudentOptions } from "~/.server/services/students";
import {
  getDataCounts,
  purgeData,
  type PurgeKind,
} from "~/.server/services/maintenance";
import { logAudit } from "~/.server/services/audit";
import { clientIp } from "~/.server/session";
import { publishLive } from "~/.server/realtime/publish";
import { todayLocalDate } from "~/shared/date";
import { settingsSchema } from "~/shared/schemas";
import { TIMEZONE_OPTIONS, WORK_DAYS } from "~/shared/constants";
import { SEAT_HALLS, isHallId, type HallId } from "~/shared/seat-layout";
import { toPersianDigits } from "~/shared/persian";
import { GooSwitch } from "~/components/dui/goo-switch";
import type { ActionResult } from "~/shared/types";
import {
  Alert,
  Button,
  Card,
  CardHeader,
  Field,
  Input,
  LinkButton,
  Modal,
  PageHeader,
  Select,
  Textarea,
  Toast,
  cn,
} from "~/components/ui";
import { Icon } from "~/components/icons";
import { TimeInput24 } from "~/components/time-input-24";

export async function loader({ request }: Route.LoaderArgs) {
  const admin = await requireAdmin(request);
  const [settings, students, counts] = await Promise.all([
    getSettings(true),
    listStudentOptions(),
    getDataCounts(),
  ]);
  return { settings, students, counts, isPrimary: admin.isPrimary };
}

export async function action({ request }: Route.ActionArgs) {
  const admin = await requireAdmin(request);
  const guard = mutationGuard(request);
  if (guard) return guard;

  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const ip = clientIp(request);
  if (intent === "purge") {
    if (!admin.isPrimary) {
      return fail("حذف دسته‌ای داده‌ها فقط توسط مدیر اصلی امکان‌پذیر است.");
    }
    const kindRaw = String(form.get("kind") ?? "");
    if (kindRaw !== "payments" && kindRaw !== "attendance" && kindRaw !== "students") {
      return fail("دسته داده انتخاب‌شده معتبر نیست.");
    }
    const studentId = String(form.get("studentId") ?? "") || null;
    const result = await purgeData(
      kindRaw as PurgeKind,
      studentId,
      admin,
      ip,
    );
    return result.ok
      ? {
          ok: true as const,
          message: `${toPersianDigits(result.deleted)} رکورد حذف شد.`,
          purged: true,
          deleted: result.deleted,
        }
      : fail(result.error);
  }

  const grades = String(form.get("grades") ?? "")
    .split(/[\n,،]/)
    .map((grade) => grade.trim())
    .filter(Boolean);

  const workHours = Object.fromEntries(
    WORK_DAYS.map((day) => [
      day.key,
      {
        enabled: String(form.get(`wh_${day.key}_enabled`)) === "on",
        start: String(form.get(`wh_${day.key}_start`) ?? "07:00"),
        end: String(form.get(`wh_${day.key}_end`) ?? "20:00"),
      },
    ]),
  );

  const parsed = settingsSchema.safeParse({
    campName: form.get("campName"),
    timezone: form.get("timezone"),
    grades,
    requireAttendanceApproval: String(form.get("requireAttendanceApproval")) === "true",
    studentSessionDays: form.get("studentSessionDays"),
    adminSessionHours: form.get("adminSessionHours"),
    workHours,
    disabledSeatHalls: form
      .getAll("disabledSeatHalls")
      .map(String)
      .filter(isHallId),
    showPublicAttendance: String(form.get("showPublicAttendance")) !== "false",
    showPublicSeats: String(form.get("showPublicSeats")) !== "false",
  });

  if (!parsed.success) {
    return fail("تنظیمات واردشده معتبر نیست.", zodFieldErrors(parsed.error));
  }

  const before = await getSettings(true);
  await saveSettings(parsed.data, admin.adminId);
  // Push a fresh (possibly empty) snapshot so toggling the public board off
  // clears already-open boards instead of leaving stale rows on screen.
  await publishLive({
    kind: "remove",
    date: todayLocalDate(parsed.data.timezone),
    ref: "__settings__",
  });
  await logAudit({
    actor: admin,
    action: "settings.update",
    targetType: "settings",
    before,
    after: parsed.data,
    ip,
  });
  return { ok: true as const, message: "تنظیمات با موفقیت ذخیره شد." };
}

export function meta() {
  return [{ title: "تنظیمات | سامانه هوشمند حضور و غیاب" }];
}

export default function AdminSettings({ loaderData, actionData }: Route.ComponentProps) {
  const { settings, students, counts, isPrimary } = loaderData;
  const [workDraft, setWorkDraft] = useState<Record<string, { start: string; end: string }>>(
    () => {
      const draft: Record<string, { start: string; end: string }> = {};
      for (const day of WORK_DAYS) {
        const value = settings.workHours[day.key];
        draft[day.key] = {
          start: value?.start ?? "07:00",
          end: value?.end ?? "20:00",
        };
      }
      return draft;
    },
  );
  const fieldErrors = actionData && !actionData.ok ? actionData.fieldErrors : undefined;
  const [disabledHalls, setDisabledHalls] = useState<HallId[]>(
    () => settings.disabledSeatHalls,
  );
  const [approvalRequired, setApprovalRequired] = useState(
    settings.requireAttendanceApproval,
  );
  const [showAttendance, setShowAttendance] = useState(
    settings.showPublicAttendance,
  );
  const [showSeats, setShowSeats] = useState(settings.showPublicSeats);
  const [dirty, setDirty] = useState(false);
  const markDirty = () => setDirty(true);

  useLayoutEffect(() => {
    if (actionData?.ok) setDirty(false);
  }, [actionData]);

  return (
    <div>
      <PageHeader title="تنظیمات سامانه" />

      {actionData?.ok ? (
        <Toast tone="success">{actionData.message}</Toast>
      ) : actionData && !actionData.ok ? (
        <Toast key={actionData.error} tone="error" position="bottom-left" autoHideMs={7000}>
          {actionData.error}
        </Toast>
      ) : null}

      {dirty ? (
        <Toast
          key="unsaved-settings"
          tone="warning"
          position="bottom-left"
          autoHideMs={0}
        >
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-bold">تغییرات تنظیمات ذخیره نشده است.</span>
            <Button
              type="button"
              size="xs"
              variant="outline"
              icon="check"
              onClick={() => {
                const form = document.getElementById(
                  "settings-form",
                ) as HTMLFormElement | null;
                form?.requestSubmit();
              }}
            >
              ذخیره تنظیمات
            </Button>
          </span>
        </Toast>
      ) : null}

      <Form
        id="settings-form"
        method="post"
        onChange={markDirty}
        onInput={markDirty}
        className="grid gap-4 lg:grid-cols-2"
      >
        <div className="grid gap-4 lg:row-span-2 lg:grid-rows-subgrid">
          <Card className="overflow-hidden">
            <CardHeader title="مشخصات کمپ" description="در عنوان‌ها و صفحه اصلی نمایش داده می‌شود" icon="home" />
            <div className="space-y-3.5 p-4 sm:p-5">
              <Field label="نام کمپ" htmlFor="campName" required error={fieldErrors?.campName}>
                <Input
                  id="campName"
                  name="campName"
                  defaultValue={settings.campName}
                  invalid={Boolean(fieldErrors?.campName)}
                  required
                />
              </Field>
              <Field
                label="منطقه زمانی"
                htmlFor="timezone"
                required
                error={fieldErrors?.timezone}
                hint="تاریخ و ساعت سرور بر اساس این منطقه محاسبه می‌شود."
              >
                <Select id="timezone" name="timezone" defaultValue={settings.timezone}>
                  {TIMEZONE_OPTIONS.map((zone) => (
                    <option key={zone} value={zone}>
                      {zone}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="پایه‌های تحصیلی"
                htmlFor="grades"
                required
                error={fieldErrors?.grades}
                hint="هر پایه در یک خط یا جدا شده با کاما."
              >
                <Textarea
                  id="grades"
                  name="grades"
                  defaultValue={settings.grades.join("\n")}
                  rows={5}
                  invalid={Boolean(fieldErrors?.grades)}
                />
              </Field>
            </div>
          </Card>

          <Card className="overflow-hidden" data-tour-id="settings-public">
            <CardHeader
              title="صفحه عمومی"
              description="نمایش یا پنهان‌کردن بخش‌های صفحه اصلی برای همه بازدیدکنندگان"
              icon="eye"
            />
            <div className="divide-y divide-ink-100">
              <input type="hidden" name="showPublicAttendance" value={showAttendance ? "true" : "false"} />
              <div className="flex items-start gap-3 px-4 py-3.5 text-xs sm:px-5">
                <GooSwitch
                  checked={showAttendance}
                  onCheckedChange={(checked) => {
                    setShowAttendance(checked);
                    markDirty();
                  }}
                  size="md"
                  className="mt-0.5 shrink-0"
                  aria-label="نمایش فهرست حاضرین امروز در صفحه اصلی"
                />
                <div className="min-w-0">
                  <span className="block font-bold text-ink-800">فهرست حاضرین امروز</span>
                  <span className="mt-1 block leading-5 text-ink-500">
                    فهرست اعضایی که امروز ورود تاییدشده دارند در صفحه اصلی نمایش
                    داده می‌شود.
                  </span>
                </div>
              </div>
              <input type="hidden" name="showPublicSeats" value={showSeats ? "true" : "false"} />
              <div className="flex items-start gap-3 px-4 py-3.5 text-xs sm:px-5">
                <GooSwitch
                  checked={showSeats}
                  onCheckedChange={(checked) => {
                    setShowSeats(checked);
                    markDirty();
                  }}
                  size="md"
                  className="mt-0.5 shrink-0"
                  aria-label="نمایش چیدمان صندلی‌های سالن در صفحه اصلی"
                />
                <div className="min-w-0">
                  <span className="block font-bold text-ink-800">چیدمان صندلی‌های سالن</span>
                  <span className="mt-1 block leading-5 text-ink-500">
                    نقشه صندلی‌ها و وضعیت حاضر/رزرو آن‌ها در صفحه اصلی نمایش
                    داده می‌شود.
                  </span>
                </div>
              </div>
            </div>
            <p className="border-t border-ink-100 bg-ink-50/50 px-4 py-2.5 text-[0.625rem] leading-5 text-ink-500 sm:px-5">
              با خاموش‌کردن هر گزینه، باکس مربوط به آن در صفحه اصلی به‌طور کامل
              نمایش داده نمی‌شود. ثبت‌های در انتظار تایید، اطلاعات تماس و اطلاعات
              مالی هرگز عمومی نمی‌شوند.
            </p>
          </Card>
        </div>

        <div className="grid gap-4 lg:row-span-2 lg:grid-rows-subgrid">
          <Card
            className="flex flex-col overflow-hidden"
            data-tour-id="settings-halls"
          >
            <CardHeader
              title="دسترسی سالن‌ها"
              description="سالن غیرفعال در نقشه دیده می‌شود اما انتخاب صندلی در آن موقتاً بسته است."
              icon="seat"
            />
            <div className="flex flex-1 flex-col divide-y divide-ink-100">
              {SEAT_HALLS.map((hall) => {
                const disabled = disabledHalls.includes(hall.id);
                return (
                  <label
                    key={hall.id}
                    className="flex flex-1 cursor-pointer items-center justify-between gap-3 px-4 py-4 transition hover:bg-ink-50/60 sm:px-5"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={cn(
                          "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset",
                          disabled
                            ? "bg-danger-50 text-danger-600 ring-danger-200"
                            : "bg-brand-50 text-brand-700 ring-brand-100",
                        )}
                      >
                        <Icon name="seat" className="h-4 w-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-xs font-bold text-ink-800">
                          {hall.name}
                        </span>
                        <span
                          className={cn(
                            "mt-0.5 block text-[0.625rem]",
                            disabled ? "text-danger-600" : "text-ink-500",
                          )}
                        >
                          {disabled
                            ? "انتخاب صندلی بسته است"
                            : "باز برای انتخاب صندلی"}
                        </span>
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span
                        className={cn(
                          "hidden rounded-full px-2 py-0.5 text-[0.625rem] font-bold ring-1 ring-inset sm:inline-flex",
                          disabled
                            ? "bg-danger-50 text-danger-700 ring-danger-200"
                            : "bg-success-50 text-success-700 ring-success-200",
                        )}
                      >
                        {disabled ? "غیرفعال" : "فعال"}
                      </span>
                      <input
                        type="checkbox"
                        name="disabledSeatHalls"
                        value={hall.id}
                        checked={disabled}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setDisabledHalls((current) =>
                            checked
                              ? [...new Set([...current, hall.id])]
                              : current.filter((id) => id !== hall.id),
                          );
                        }}
                        className="sr-only"
                      />
                      <span
                        aria-hidden="true"
                        className={cn(
                          "relative inline-flex h-5 w-9 items-center rounded-full transition",
                          disabled ? "bg-danger-500" : "bg-ink-300",
                        )}
                      >
                        <span
                          className={cn(
                            "absolute h-4 w-4 rounded-full bg-card shadow transition-all",
                            disabled ? "start-4" : "start-0.5",
                          )}
                        />
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
            <p className="border-t border-ink-100 bg-ink-50/50 px-4 py-2.5 text-[0.625rem] leading-5 text-ink-500 sm:px-5">
              پیام محدودیت هنگام باز کردن سالن به اعضا نمایش داده می‌شود؛ خود سالن از نقشه حذف نمی‌شود.
            </p>
          </Card>

          <Card className="overflow-hidden" data-tour-id="settings-approval">
            <CardHeader title="امنیت و نشست‌ها" icon="shield" />
            <div className="border-b border-ink-100 px-4 py-3 sm:px-5">
              {/* The action reads `=== "true"`, so the value travels in its own
                  hidden field — the switch is type="button" and never submits. */}
              <input
                type="hidden"
                name="requireAttendanceApproval"
                value={approvalRequired ? "true" : "false"}
              />
              <div className="flex items-start gap-3 text-xs">
                <GooSwitch
                  checked={approvalRequired}
                  onCheckedChange={(checked) => {
                    setApprovalRequired(checked);
                    markDirty();
                  }}
                  size="md"
                  className="mt-0.5 shrink-0"
                  aria-label="الزام تایید ورود و خروج توسط مدیر"
                />
                <div className="min-w-0">
                  <span className="block font-bold text-ink-800">الزام تایید ورود و خروج توسط مدیر</span>
                  <span className="mt-1 block leading-5 text-ink-500">ورود و خروج اعضا تا زمان بررسی مدیر، نهایی و در فهرست حاضران نمایش داده نمی‌شود.</span>
                </div>
              </div>
            </div>
            <div className="grid gap-3.5 p-4 sm:grid-cols-2 sm:p-5">
              <Field
                label="اعتبار ورود اعضا (روز)"
                htmlFor="studentSessionDays"
                error={fieldErrors?.studentSessionDays}
              >
                <Input
                  id="studentSessionDays"
                  name="studentSessionDays"
                  type="number"
                  min={1}
                  max={90}
                  defaultValue={settings.studentSessionDays}
                  dir="ltr"
                  className="text-left tabular"
                />
              </Field>
              <Field
                label="اعتبار ورود مدیر (ساعت)"
                htmlFor="adminSessionHours"
                error={fieldErrors?.adminSessionHours}
              >
                <Input
                  id="adminSessionHours"
                  name="adminSessionHours"
                  type="number"
                  min={1}
                  max={720}
                  defaultValue={settings.adminSessionHours}
                  dir="ltr"
                  className="text-left tabular"
                />
              </Field>
            </div>
          </Card>
        </div>

        <Card className="overflow-hidden lg:col-span-2" data-tour-id="settings-workhours">
            <CardHeader
              title="ساعت کاری"
              description="روز فعال یعنی ثبت اعضا (چه با زمان فعلی و چه با ورود دستی زمان) فقط داخل این بازه ممکن است. در روز غیرفعال، ثبت ورود و خروج اعضا به‌طور کامل بسته است؛ فقط مدیر می‌تواند ثبت کند. پایان ۲۴:۰۰ به معنی نیمه‌شب است."
              icon="clock"
            />
            <div className="divide-y divide-ink-100">
              {WORK_DAYS.map((day) => {
                const value = settings.workHours[day.key];
                return (
                  <div
                    key={day.key}
                    className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5"
                  >
                    <label className="flex min-w-24 items-center gap-2 text-xs font-bold text-ink-800">
                      <input
                        type="checkbox"
                        name={`wh_${day.key}_enabled`}
                        defaultChecked={value?.enabled}
                        className="h-4 w-4 accent-brand-600"
                      />
                      {day.label}
                    </label>
                    <span className="text-[0.6875rem] text-ink-500">از</span>
                    <TimeInput24
                      name={`wh_${day.key}_start`}
                      value={workDraft[day.key].start}
                      onChange={(next) =>
                        setWorkDraft((draft) => ({
                          ...draft,
                          [day.key]: { ...draft[day.key], start: next },
                        }))
                      }
                      ariaLabel={`${day.label} — شروع`}
                    />
                    <span className="text-[0.6875rem] text-ink-500">تا</span>
                    <TimeInput24
                      name={`wh_${day.key}_end`}
                      value={workDraft[day.key].end}
                      onChange={(next) =>
                        setWorkDraft((draft) => ({
                          ...draft,
                          [day.key]: { ...draft[day.key], end: next },
                        }))
                      }
                      ariaLabel={`${day.label} — پایان`}
                    />
                    <span className="ms-auto text-[0.625rem] text-ink-500">
                      {value?.enabled
                        ? "روز فعال — ثبت عضو مجاز است"
                        : "روز غیرفعال — ثبت عضو بسته است"}
                    </span>
                  </div>
                );
              })}
            </div>
            {fieldErrors?.workHours ? (
              <p className="border-t border-danger-100 bg-danger-50 px-4 py-2 text-[0.6875rem] font-medium text-danger-700">
                {fieldErrors.workHours}
              </p>
            ) : null}
          </Card>

        <div className="flex justify-end lg:col-span-2">
          <Button type="submit" icon="check" size="lg">
            ذخیره تنظیمات
          </Button>
        </div>
      </Form>

      <Card className="mt-4 overflow-hidden">
        <CardHeader
          title="چاپ و خروجی"
          description="تهیه فایل PDF کارت عضویت و چینش صندلیها از طریق پنجره چاپ مرورگر"
          icon="printer"
        />
        <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5">
          <div className="rounded-xl border border-ink-200 p-3">
            <p className="text-xs font-bold text-ink-800">کارت عضویت اعضای فعال</p>
            <p className="mt-1 text-[0.625rem] leading-5 text-ink-500">
              کارت افقی با کیوآر کد، بارکد و شماره صندلی؛ ۸ کارت در هر صفحه A4.
            </p>
            <div className="mt-3">
              <LinkButton to="/admin/cards" icon="printer" variant="outline" size="sm">
                چاپ کارت عضویت
              </LinkButton>
            </div>
          </div>
          <div className="rounded-xl border border-ink-200 p-3">
            <p className="text-xs font-bold text-ink-800">چینش صندلیها</p>
            <p className="mt-1 text-[0.625rem] leading-5 text-ink-500">
              شماره و نام عضو روی هر صندلی؛ هر سالن در یک صفحه جداگانه A4 چاپ میشود.
            </p>
            <div className="mt-3">
              <LinkButton to="/admin/seats/print" icon="printer" variant="outline" size="sm">
                چاپ چینش صندلیها
              </LinkButton>
            </div>
          </div>
        </div>
      </Card>

      {isPrimary ? (
        <CleanupSection students={students} counts={counts} />
      ) : null}

      <p className="mt-4 flex items-center gap-1 text-[0.625rem] text-ink-500">
        <Icon name="warning" className="h-3.5 w-3.5" />
        تغییر منطقه زمانی روی رکوردهای قبلی اثر ندارد و فقط ثبت‌های جدید را تغییر می‌دهد.
      </p>
    </div>
  );
}

type CleanupResponse = ActionResult & { purged?: boolean; deleted?: number };

const CLEANUP_KINDS: Array<{
  key: PurgeKind;
  label: string;
  description: string;
  icon: "card" | "clock" | "users";
}> = [
  { key: "payments", label: "پرداخت‌ها", description: "همه رکوردهای پرداخت یک عضو یا همه اعضا", icon: "card" },
  { key: "attendance", label: "حضور و غیاب", description: "همه رکوردهای ورود و خروج یک عضو یا همه اعضا", icon: "clock" },
  { key: "students", label: "اعضا", description: "حذف عضو همراه با پرداخت‌ها و سوابق حضور او", icon: "users" },
];

function CleanupSection({
  students,
  counts,
}: {
  students: Array<{ id: string; firstName: string; lastName: string; seatNo: number; isActive: boolean }>;
  counts: Record<PurgeKind, number>;
}) {
  const fetcher = useFetcher<CleanupResponse>();
  const revalidator = useRevalidator();
  const [kind, setKind] = useState<PurgeKind>("payments");
  const [studentId, setStudentId] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const busy = fetcher.state !== "idle";

  useEffect(() => {
    if (fetcher.data?.ok) {
      setMessage({
        tone: "success",
        text: fetcher.data.message ?? "رکوردهای انتخاب‌شده حذف شدند.",
      });
      setConfirmOpen(false);
      revalidator.revalidate();
    }
  }, [fetcher.data]);

  const selected = CLEANUP_KINDS.find((item) => item.key === kind) ?? CLEANUP_KINDS[0];
  const targetName = studentId
    ? students.find((student) => student.id === studentId)
    : null;
  const targetLabel = targetName
    ? `${targetName.firstName} ${targetName.lastName}`
    : "همه اعضا";

  return (
    <Card className="mt-4 overflow-hidden border-danger-200" data-tour-id="settings-cleanup">
      <CardHeader
        title="حذف داده‌ها"
        description="حذف دسته‌ای رکوردها؛ این عملیات قابل بازگشت نیست."
        icon="trash"
      />
      <div className="space-y-3.5 p-4 sm:p-5">
        {message ? (
          <Toast
            key={message.text}
            tone={message.tone === "success" ? "success" : "error"}
            position="bottom-left"
            autoHideMs={message.tone === "success" ? 4500 : 7000}
          >
            {message.text}
          </Toast>
        ) : null}
        {fetcher.data && !fetcher.data.ok ? (
          <Toast key={fetcher.data.error} tone="error" position="bottom-left" autoHideMs={7000}>
            {fetcher.data.error}
          </Toast>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-3">
          {CLEANUP_KINDS.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setKind(item.key)}
              className={
                kind === item.key
                  ? "rounded-xl border-2 border-danger-400 bg-danger-50 p-3 text-right"
                  : "rounded-xl border border-ink-200 bg-card p-3 text-right transition hover:border-danger-300"
              }
            >
              <span className="flex items-center gap-1.5 text-xs font-bold text-ink-800">
                <Icon name={item.icon} className="h-4 w-4" />
                {item.label}
                <span className="ms-auto rounded-full bg-card px-2 py-0.5 text-[0.625rem] font-bold text-ink-500 ring-1 ring-ink-200">
                  {toPersianDigits(counts[item.key])}
                </span>
              </span>
              <span className="mt-1 block text-[0.625rem] leading-5 text-ink-500">
                {item.description}
              </span>
            </button>
          ))}
        </div>

        <Field label="محدوده حذف" htmlFor="cleanup-student">
          <Select
            id="cleanup-student"
            value={studentId}
            onChange={(event) => setStudentId(event.target.value)}
          >
            <option value="">همه اعضا</option>
            {students.map((student) => (
              <option key={student.id} value={student.id}>
                {student.firstName} {student.lastName} — صندلی {student.seatNo}
                {student.isActive ? "" : " (غیرفعال)"}
              </option>
            ))}
          </Select>
        </Field>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-danger-50/60 px-3 py-2.5">
          <p className="text-[0.6875rem] leading-6 text-danger-700">
            {selected.label} • {targetLabel} • {toPersianDigits(counts[kind])} رکورد
          </p>
          <Button
            type="button"
            variant="danger"
            size="sm"
            icon="trash"
            onClick={() => setConfirmOpen(true)}
            disabled={students.length === 0 && kind !== "payments" && kind !== "attendance"}
          >
            حذف
          </Button>
        </div>

        <p className="text-[0.625rem] leading-5 text-ink-500">
          برای حذف یک رکورد خاص از صفحه همان بخش (پرداخت‌ها یا حضور) استفاده کنید.
        </p>
      </div>

      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={`حذف ${selected.label}`}
        description={targetLabel}
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setConfirmOpen(false)} disabled={busy}>
              انصراف
            </Button>
            <Button
              type="button"
              variant="danger"
              loading={busy}
              icon="trash"
              onClick={() => {
                fetcher.submit(
                  { intent: "purge", kind, studentId },
                  { method: "post" },
                );
              }}
            >
              حذف قطعی
            </Button>
          </>
        }
      >
        <Alert tone="warning">
          {kind === "students"
            ? "تمام اطلاعات این عضو، پرداخت‌ها و سوابق حضورش برای همیشه حذف می‌شود."
            : "رکوردهای انتخاب‌شده برای همیشه حذف می‌شوند و قابل بازیابی نیستند."}
        </Alert>
        <p className="mt-3 text-xs leading-6 text-ink-600">
          {selected.label} • {targetLabel} • {toPersianDigits(counts[kind])} رکورد
        </p>
      </Modal>
    </Card>
  );
}
