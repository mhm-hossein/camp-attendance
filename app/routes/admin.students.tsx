import type { Route } from "./+types/admin.students";
import { useState, useEffect, useRef } from "react";
import { Form, Link, useFetcher, useNavigate, useNavigation, useRevalidator, useSearchParams } from "react-router";
import { requireAdmin, getParam, getIntParam, mutationGuard, fail, zodFieldErrors } from "~/.server/guards";
import { getSettings } from "~/.server/services/settings";
import {
  createStudent,
  deleteStudent,
  listStudents,
  listSchools,
  setStudentActive,
  resetStudentPassword,
} from "~/.server/services/students";
import { logAudit } from "~/.server/services/audit";
import { clientIp } from "~/.server/session";
import { parseStudentsXlsx } from "~/.server/import/students-xlsx";
import { studentCreateSchema } from "~/shared/schemas";
import { SUGGESTED_SCHOOL } from "~/shared/constants";
import type { ActionResult } from "~/shared/types";
import { toPersianDigits } from "~/shared/persian";
import { formatJalali } from "~/shared/date";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  LinkButton,
  Modal,
  ConfirmDialog,
  TableSkeleton,
  PageHeader,
  Select,
  buttonClass,
  Alert,
  Toast,
} from "~/components/ui";
import { Icon } from "~/components/icons";
import { formatToman } from "~/lib/format";
import { PhoneNumber } from "~/components/phone-number";
import { FileDropzone } from "~/components/dui/file-upload";
import { isRowNavigationClick } from "~/lib/row-click";

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request);
  const url = new URL(request.url);
  const q = getParam(url, "q");
  const grade = getParam(url, "grade");
  const school = getParam(url, "school");
  const activeRaw = getParam(url, "active", "all");
  const active =
    activeRaw === "active" || activeRaw === "inactive" ? activeRaw : "all";
  const page = getIntParam(url, "page", 1, 1, 100000);

  const [result, settings, schools] = await Promise.all([
    listStudents({ q, grade, school, active, page, pageSize: 20 }),
    getSettings(),
    listSchools(),
  ]);

  return { ...result, settings, schools, filters: { q, grade, school, active } };
}

export async function action({ request }: Route.ActionArgs) {
  const admin = await requireAdmin(request);
  const guard = mutationGuard(request);
  if (guard) return guard;

  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const ip = clientIp(request);

  if (intent === "import") {
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return fail("لطفاً یک فایل اکسل انتخاب کنید.");
    }
    if (file.size > 5 * 1024 * 1024) {
      return fail("حجم فایل نباید بیشتر از ۵ مگابایت باشد.");
    }
    let parsedFile;
    try {
      parsedFile = parseStudentsXlsx(await file.arrayBuffer());
    } catch (error) {
      return fail(error instanceof Error ? error.message : "خواندن فایل اکسل ناموفق بود.");
    }
    if (parsedFile.rows.length === 0) {
      return fail("هیچ ردیف داده‌ای در فایل پیدا نشد. ستون‌های فایل نمونه را کامل کنید.");
    }
    if (parsedFile.rows.length > 2000) {
      return fail("حداکثر ۲۰۰۰ عضو در هر فایل قابل ورود است.");
    }

    let imported = 0;
    const errors: string[] = [];
    for (const row of parsedFile.rows) {
      const parsed = studentCreateSchema.safeParse({
        nationalId: row.nationalId,
        firstName: row.firstName,
        lastName: row.lastName,
        phone: row.phone,
        grade: row.grade,
        school: row.school,
        seatNo: row.seatNo,
      });
      if (!parsed.success) {
        const fieldErrors = zodFieldErrors(parsed.error);
        const first = Object.values(fieldErrors)[0] ?? "اطلاعات نامعتبر است.";
        errors.push(`سطر ${toPersianDigits(row.rowNumber)}: ${first}`);
        continue;
      }
      const result = await createStudent(
        {
          ...parsed.data,
          phone: parsed.data.phone ?? null,
          grade: parsed.data.grade ?? null,
          school: parsed.data.school ?? null,
        },
        admin,
        ip,
      );
      if (result.ok) imported += 1;
      else errors.push(`سطر ${toPersianDigits(row.rowNumber)}: ${result.error}`);
    }

    await logAudit({
      actor: admin,
      action: "students.import",
      targetType: "student",
      after: { imported, failed: errors.length, total: parsedFile.rows.length },
      ip,
    });

    return {
      ok: true as const,
      message:
        errors.length === 0
          ? `${toPersianDigits(imported)} عضو با موفقیت وارد شد.`
          : `${toPersianDigits(imported)} عضو وارد شد و ${toPersianDigits(errors.length)} ردیف خطا داشت.`,
      imported,
      fileName: file.name,
      errors: errors.slice(0, 30),
      totalErrors: errors.length,
    };
  }

  const studentId = String(form.get("studentId") ?? "");
  if (!studentId) return fail("عضو مشخص نشده است.");

  if (intent === "toggle") {
    const active = String(form.get("active") ?? "") === "true";
    const result = await setStudentActive(studentId, active, admin, ip);
    return result.ok
      ? { ok: true as const, message: active ? "عضو فعال شد." : "عضو غیرفعال شد." }
      : fail(result.error);
  }

  if (intent === "reset-password") {
    const result = await resetStudentPassword(studentId, admin, ip);
    return result.ok
      ? { ok: true as const, message: "رمز عبور به کد ملی بازنشانی شد." }
      : fail(result.error);
  }

  if (intent === "delete") {
    const result = await deleteStudent(studentId, admin, ip);
    return result.ok
      ? { ok: true as const, message: "عضو و همه سوابق مرتبط با او حذف شد." }
      : fail(result.error);
  }

  return fail("درخواست نامعتبر است.");
}

export function meta() {
  return [{ title: "مدیریت اعضا | سامانه هوشمند حضور و غیاب" }];
}

export default function AdminStudents({ loaderData }: Route.ComponentProps) {
  const { rows, total, page, pages, settings, schools, filters } = loaderData;
  const navigating = useNavigation().state !== "idle";
  const schoolOptions = schools.includes(SUGGESTED_SCHOOL)
    ? schools
    : [SUGGESTED_SCHOOL, ...schools];
  const [params] = useSearchParams();
  const [importOpen, setImportOpen] = useState(false);
  const navigate = useNavigate();

  // Clicking anywhere on a row that is not a control opens the member page.
  const openRow = (id: string) => (event: React.MouseEvent) => {
    if (!isRowNavigationClick(event)) return;
    navigate(`/admin/students/${id}`);
  };

  const queryFor = (updates: Record<string, string | number | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(updates)) {
      if (value === undefined || value === "" || value === "all") next.delete(key);
      else next.set(key, String(value));
    }
    if (!("page" in updates)) next.delete("page");
    return `?${next.toString()}`;
  };

  return (
    <div>
      <PageHeader
        title="مدیریت اعضا"
        description={`${toPersianDigits(total)} عضو ثبت‌شده`}
        actions={
          <>
            <a
              href="/admin/students/template"
              download
              className={buttonClass({ variant: "outline", size: "md" })}
            >
              <Icon name="download" className="h-4 w-4" />
              دانلود فایل نمونه
            </a>
            <Button
              type="button"
              variant="outline"
              size="md"
              icon="clipboard"
              onClick={() => setImportOpen(true)}
            >
              ورود از اکسل
            </Button>
            <LinkButton to="/admin/cards" icon="printer" variant="outline" size="md">
              چاپ کارتها
            </LinkButton>
            <LinkButton to="/admin/students/new" icon="plus" size="md">
              افزودن عضو
            </LinkButton>
          </>
        }
      />

      <Card className="mb-4 overflow-hidden" data-tour-id="students-search">
        {/* Keyed by the active filters so clearing them remounts the form and
            resets every uncontrolled input and dropdown to its empty state. */}
        <Form
          method="get"
          key={`${filters.q}|${filters.grade}|${filters.school}|${filters.active}`}
          className="flex flex-wrap items-end gap-2 p-3.5 sm:p-4"
        >
          <Field label="جستجو" htmlFor="student-search" className="min-w-48 flex-1">
            <div className="relative">
              <Input
                id="student-search"
                name="q"
                defaultValue={filters.q}
                placeholder="نام، کد ملی، صندلی یا تلفن"
                className="pl-10"
              />
              <Icon name="search" className="pointer-events-none absolute left-3 top-3 h-4.5 w-4.5 text-ink-500" />
            </div>
          </Field>
          <Field label="پایه" className="w-36">
            <Select name="grade" defaultValue={filters.grade}>
              <option value="">همه</option>
              {settings.grades.map((grade) => (
                <option key={grade} value={grade}>
                  {grade}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="مدرسه" className="w-44">
            <Select name="school" defaultValue={filters.school}>
              <option value="">همه</option>
              {schoolOptions.map((school) => (
                <option key={school} value={school}>
                  {school}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="وضعیت" className="w-32">
            <Select name="active" defaultValue={filters.active}>
              <option value="all">همه</option>
              <option value="active">فعال</option>
              <option value="inactive">غیرفعال</option>
            </Select>
          </Field>
          <div className="flex items-center gap-2">
            <Button type="submit" size="md" icon="search">
              جستجو
            </Button>
            <Link to="/admin/students" className={buttonClass({ variant: "ghost", size: "md" })}>
              پاک‌سازی
            </Link>
          </div>
        </Form>
      </Card>

      <Card className="overflow-hidden" data-tour-id="students-list">
        {rows.length === 0 ? (
          <EmptyState
            title="عضوی پیدا نشد"
            description="فیلترها را تغییر دهید یا عضو جدیدی اضافه کنید."
            icon="users"
            action={<LinkButton to="/admin/students/new" size="sm" icon="plus">افزودن عضو</LinkButton>}
          />
        ) : navigating ? (
          <div className="p-4">
            <TableSkeleton rows={5} columns={7} />
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[52rem] border-separate border-spacing-0 text-sm">
                <thead>
                  <tr className="bg-ink-50/80 text-xs text-ink-500">
                    <th className="border-b border-ink-200 px-4 py-3 text-right font-semibold">نام</th>
                    <th className="border-b border-ink-200 px-4 py-3 text-center font-semibold">کد ملی</th>
                    <th className="border-b border-ink-200 px-4 py-3 text-center font-semibold">صندلی</th>
                    <th className="border-b border-ink-200 px-4 py-3 text-right font-semibold">پایه / مدرسه</th>
                    <th className="border-b border-ink-200 px-4 py-3 text-center font-semibold">آخرین پرداخت</th>
                    <th className="border-b border-ink-200 px-4 py-3 text-center font-semibold">وضعیت</th>
                    <th className="border-b border-ink-200 px-4 py-3 text-center font-semibold">عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr
                      key={row.id}
                      onClick={openRow(row.id)}
                      className="cursor-pointer odd:bg-card even:bg-ink-50/40 hover:bg-brand-50/40"
                    >
                      <td className="border-b border-ink-100 px-4 py-3">
                        <Link to={`/admin/students/${row.id}`} className="text-sm font-bold text-ink-900 hover:text-brand-700">
                          {row.firstName} {row.lastName}
                        </Link>
                        <p className="text-[0.6875rem] text-ink-500">
                          <PhoneNumber value={row.phone} />
                        </p>
                      </td>
                      <td className="border-b border-ink-100 px-4 py-3 text-center text-sm tabular text-ink-600">
                        {toPersianDigits(row.nationalId)}
                      </td>
                      <td className="border-b border-ink-100 px-4 py-3 text-center">
                        <span className="inline-flex min-w-9 justify-center rounded-lg bg-brand-50 px-2.5 py-1 text-sm font-bold text-brand-700">
                          {toPersianDigits(row.seatNo)}
                        </span>
                      </td>
                      <td className="border-b border-ink-100 px-4 py-3 text-xs text-ink-600">
                        {row.grade ?? "—"}
                        <p className="text-[0.6875rem] text-ink-500">{row.school ?? "—"}</p>
                      </td>
                      <td className="border-b border-ink-100 px-4 py-3 text-center text-xs">
                        {row.lastPayment ? (
                          <>
                            <span className="font-semibold text-ink-700">{formatToman(row.lastPayment.amount)}</span>
                            <p className="text-xs font-semibold text-ink-600">{formatJalali(row.lastPayment.paidOn)}</p>
                          </>
                        ) : (
                          <span className="text-ink-500">—</span>
                        )}
                      </td>
                      <td className="border-b border-ink-100 px-4 py-3 text-center">
                        <Badge tone={row.isActive ? "green" : "red"}>
                          {row.isActive ? "فعال" : "غیرفعال"}
                        </Badge>
                      </td>
                      <td className="border-b border-ink-100 px-4 py-3">
                        <RowActions id={row.id} active={row.isActive} name={`${row.firstName} ${row.lastName}`} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-ink-100 md:hidden">
              {rows.map((row) => (
                <li
                  key={row.id}
                  onClick={openRow(row.id)}
                  className="cursor-pointer px-4 py-3.5 transition-colors hover:bg-brand-50/40"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <Link to={`/admin/students/${row.id}`} className="text-[0.9375rem] font-bold text-ink-900">
                        {row.firstName} {row.lastName}
                      </Link>
                      <p className="mt-0.5 text-[0.6875rem] text-ink-500 tabular">
                        کد ملی {toPersianDigits(row.nationalId)} • صندلی {toPersianDigits(row.seatNo)}
                      </p>
                      <p className="text-[0.6875rem] text-ink-500">
                        {row.grade ?? "—"} • {row.school ?? "—"}
                      </p>
                    </div>
                    <Badge tone={row.isActive ? "green" : "red"}>
                      {row.isActive ? "فعال" : "غیرفعال"}
                    </Badge>
                  </div>
                  <div className="mt-2">
                    <RowActions id={row.id} active={row.isActive} name={`${row.firstName} ${row.lastName}`} />
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      {pages > 1 ? (
        <div className="mt-4 flex items-center justify-between gap-2">
          {page > 1 ? (
            <Link to={queryFor({ page: page - 1 })} className={buttonClass({ variant: "outline", size: "sm" })}>
              <Icon name="chevron-right" className="h-3.5 w-3.5" />
              قبلی
            </Link>
          ) : (
            <span className="inline-flex h-9 select-none items-center justify-center gap-1.5 rounded-[10px] border border-ink-200 bg-ink-100 px-3 text-xs font-semibold text-ink-600">
              <Icon name="chevron-right" className="h-3.5 w-3.5" />
              قبلی
            </span>
          )}
          <span className="text-xs text-ink-500">
            صفحه {toPersianDigits(page)} از {toPersianDigits(pages)}
          </span>
          {page < pages ? (
            <Link to={queryFor({ page: page + 1 })} className={buttonClass({ variant: "outline", size: "sm" })}>
              بعدی
              <Icon name="chevron-left" className="h-3.5 w-3.5" />
            </Link>
          ) : (
            <span className="inline-flex h-9 select-none items-center justify-center gap-1.5 rounded-[10px] border border-ink-200 bg-ink-100 px-3 text-xs font-semibold text-ink-600">
              بعدی
              <Icon name="chevron-left" className="h-3.5 w-3.5" />
            </span>
          )}
        </div>
      ) : null}

      <ImportStudentsModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}

type ImportResponse = ActionResult & {
  imported?: number;
  fileName?: string;
  errors?: string[];
  totalErrors?: number;
};

function ImportStudentsModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const fetcher = useFetcher<ImportResponse>();
  const revalidator = useRevalidator();
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const busy = fetcher.state !== "idle";
  const data = fetcher.data;

  useEffect(() => {
    if (!open) setSelectedName(null);
  }, [open]);

  useEffect(() => {
    if (data?.ok) {
      revalidator.revalidate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="ورود اعضا از فایل اکسل"
      description="ابتدا فایل نمونه را دانلود کنید، اطلاعات را وارد کنید و سپس همان فایل را اینجا بارگذاری کنید."
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            بستن
          </Button>
          <Button
            type="submit"
            form="import-students-form"
            icon="check"
            loading={busy}
          >
            شروع ورود اطلاعات
          </Button>
        </>
      }
    >
      <fetcher.Form
        id="import-students-form"
        method="post"
        encType="multipart/form-data"
        className="space-y-3.5"
      >
        <input type="hidden" name="intent" value="import" />
        <Field
          label="فایل اکسل"
          htmlFor="students-file"
          required
          hint="فقط فایل xlsx؛ حداکثر ۵ مگابایت و ۲۰۰۰ ردیف. فایل روی سرور ذخیره نمی‌شود."
        >
          <FileDropzone
            id="students-file"
            name="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            maxSize={5 * 1024 * 1024}
            label="فایل اکسل را اینجا رها کنید"
            chooseLabel="انتخاب فایل"
            hint="فقط xlsx؛ حداکثر ۵ مگابایت و ۲۰۰۰ ردیف. فایل روی سرور ذخیره نمی‌شود."
            onFiles={(accepted) => {
              if (accepted[0]) setSelectedName(accepted[0].name);
            }}
          />
        </Field>

        {selectedName ? (
          <p className="truncate rounded-lg bg-ink-50 px-3 py-2 text-[0.6875rem] text-ink-600">
            فایل انتخاب‌شده:{" "}
            <span className="font-bold text-ink-800">{selectedName}</span>
          </p>
        ) : null}

        <a
          href="/admin/students/template"
          download
          className="inline-flex items-center gap-1 text-[0.6875rem] font-bold text-brand-700 hover:underline"
        >
          <Icon name="download" className="h-3.5 w-3.5" />
          دانلود فایل نمونه خالی
        </a>

        {data?.ok ? (
          <Alert tone={data.totalErrors ? "warning" : "success"}>
            <p className="font-bold">{data.message}</p>
            {data.fileName ? (
              <p className="mt-1 truncate text-[0.6875rem]">
                فایل بارگذاری‌شده:{" "}
                <span className="font-bold">{data.fileName}</span>
              </p>
            ) : null}
            {data.errors?.length ? (
              <ul className="mt-2 list-inside list-disc space-y-1 text-[0.6875rem]">
                {data.errors.map((item) => (
                  <li key={item}>{item}</li>
                ))}
                {data.totalErrors && data.totalErrors > data.errors.length ? (
                  <li>
                    و {toPersianDigits(data.totalErrors - data.errors.length)} خطای دیگر…
                  </li>
                ) : null}
              </ul>
            ) : null}
          </Alert>
        ) : data && !data.ok ? (
          <Toast key={data.error} tone="error" position="bottom-left" autoHideMs={7000}>
            {data.error}
          </Toast>
        ) : null}
      </fetcher.Form>
    </Modal>
  );
}

function RowActions({ id, active, name }: { id: string; active: boolean; name: string }) {
  const fetcher = useFetcher<ActionResult>();
  const [confirm, setConfirm] = useState<null | "toggle" | "reset" | "delete">(null);
  const busy = fetcher.state !== "idle";
  const handled = useRef<ActionResult | null>(null);

  // پس از پاسخ موفق بسته می‌شود تا در صورت خطا، پیام داخل همان پاپ‌آپ دیده شود.
  useEffect(() => {
    const data = fetcher.data;
    if (!data || data === handled.current) return;
    handled.current = data;
    if (data.ok) setConfirm(null);
  }, [fetcher.data]);

  const title =
    confirm === "reset"
      ? "بازنشانی رمز عبور"
      : confirm === "delete"
        ? "حذف عضو"
        : active
          ? "غیرفعال‌سازی عضو"
          : "فعال‌سازی عضو";

  return (
    <div className="flex items-center justify-center gap-1.5">
      <Link
        to={`/admin/students/${id}#student-edit`}
        className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-ink-100 hover:text-brand-700"
        aria-label="ویرایش"
        title="ویرایش"
      >
        <Icon name="edit" className="h-5 w-5" />
      </Link>
      <button
        type="button"
        onClick={() => setConfirm("reset")}
        className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-warning-50 hover:text-warning-700"
        aria-label="بازنشانی رمز"
        title="بازنشانی رمز"
      >
        <Icon name="eraser" className="h-5 w-5" />
      </button>
      <button
        type="button"
        onClick={() => setConfirm("toggle")}
        className={
          active
            ? "inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-danger-50 hover:text-danger-600"
            : "inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-success-50 hover:text-success-700"
        }
        aria-label={active ? "غیرفعال‌سازی" : "فعال‌سازی"}
        title={active ? "غیرفعال‌سازی" : "فعال‌سازی"}
      >
        <Icon name={active ? "lock" : "lock-open"} className="h-5 w-5" />
      </button>
      <button
        type="button"
        onClick={() => setConfirm("delete")}
        className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-danger-50 hover:text-danger-600"
        aria-label="حذف کاربر"
        title="حذف کاربر"
      >
        <Icon name="trash" className="h-5 w-5" />
      </button>

      <ConfirmDialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={title}
        description={name}
        tone={
          confirm === "delete" || (confirm === "toggle" && active)
            ? "danger"
            : "brand"
        }
        confirmLabel={
          confirm === "reset"
            ? "بازنشانی"
            : confirm === "delete"
              ? "حذف قطعی"
              : active
                ? "غیرفعال کن"
                : "فعال کن"
        }
        loading={busy}
        onConfirm={() => {
          if (!confirm) return;
          fetcher.submit(
            {
              intent:
                confirm === "reset"
                  ? "reset-password"
                  : confirm === "delete"
                    ? "delete"
                    : "toggle",
              studentId: id,
              active: String(!active),
            },
            { method: "post" },
          );
        }}
      >
        {confirm === "reset" ? (
          <Alert tone="warning">
            رمز عبور این عضو به کد ملی بازنشانی می‌شود و نشست‌های فعال او بسته می‌شود. عضو می‌تواند با همان رمز پیش‌فرض وارد شود؛ تغییر رمز اختیاری است.
          </Alert>
        ) : confirm === "delete" ? (
          <Alert tone="warning">
            این عضو همراه با تمام سوابق حضور، پرداخت‌ها، درخواست‌ها و رسیدهایش برای
            همیشه حذف می‌شود. این عملیات قابل بازگشت نیست.
          </Alert>
        ) : (
          <Alert tone={active ? "warning" : "info"}>
            {active
              ? "با غیرفعال‌سازی، این عضو نمی‌تواند وارد شود و از فهرست حضور حذف می‌شود."
              : "با فعال‌سازی، عضو می‌تواند دوباره وارد شود. شماره صندلی نباید توسط عضو فعال دیگری استفاده شود."}
          </Alert>
        )}
        {fetcher.data && !fetcher.data.ok ? (
          <Toast key={fetcher.data.error} tone="error" position="bottom-left" autoHideMs={7000}>
            {fetcher.data.error}
          </Toast>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
