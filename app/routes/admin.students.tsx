import type { Route } from "./+types/admin.students";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  Form,
  Link,
  useFetcher,
  useNavigate,
  useNavigation,
  useRevalidator,
  useSearchParams,
} from "react-router";
import {
  requireAdmin,
  getParam,
  getIntParam,
  mutationGuard,
  adminMutationLimit,
  fail,
  zodFieldErrors,
} from "~/.server/guards";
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
  toastKey,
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
import { formatToman } from "~/lib/format";
import { PhoneNumber } from "~/components/phone-number";
const FileDropzone = lazy(() =>
  import("~/components/dui/file-upload").then((m) => ({
    default: m.FileDropzone,
  })),
);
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

  return {
    ...result,
    settings,
    schools,
    filters: { q, grade, school, active },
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
      return fail(
        error instanceof Error ? error.message : "خواندن فایل اکسل ناموفق بود.",
      );
    }
    if (parsedFile.rows.length === 0) {
      return fail(
        "هیچ ردیف داده‌ای در فایل پیدا نشد. ستون‌های فایل نمونه را کامل کنید.",
      );
    }
    if (parsedFile.rows.length > 2000) {
      return fail("حداکثر ۲۰۰۰ عضو در هر فایل قابل ورود است.");
    }

    let imported = 0;
    const errors: string[] = [];
    const validRows: Array<{
      rowNumber: number;
      data: Parameters<typeof createStudent>[0];
    }> = [];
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
      validRows.push({
        rowNumber: row.rowNumber,
        data: {
          ...parsed.data,
          phone: parsed.data.phone ?? null,
          grade: parsed.data.grade ?? null,
          school: parsed.data.school ?? null,
        },
      });
    }

    // Creating a member hashes the default password with PBKDF2 (600k
    // iterations). Running the whole file one row at a time made a 500-row
    // import take minutes; a small bounded group lets WebCrypto use its
    // worker pool while keeping the audit/error order predictable.
    const IMPORT_CONCURRENCY = 4;
    for (let start = 0; start < validRows.length; start += IMPORT_CONCURRENCY) {
      const chunk = validRows.slice(start, start + IMPORT_CONCURRENCY);
      const results = await Promise.all(
        chunk.map(async (entry) => ({
          rowNumber: entry.rowNumber,
          result: await createStudent(entry.data, admin, ip),
        })),
      );
      for (const { rowNumber, result } of results) {
        if (result.ok) imported += 1;
        else errors.push(`سطر ${toPersianDigits(rowNumber)}: ${result.error}`);
      }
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
      ? {
          ok: true as const,
          message: active ? "عضو فعال شد." : "عضو غیرفعال شد.",
        }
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
  return [{ title: "مدیریت اعضا | سرو" }];
}

export default function AdminStudents({ loaderData }: Route.ComponentProps) {
  const { rows, total, page, pages, settings, schools, filters } = loaderData;
  const navigating = useNavigation().state !== "idle";
  const schoolOptions = schools.includes(SUGGESTED_SCHOOL)
    ? schools
    : [SUGGESTED_SCHOOL, ...schools];
  const [params] = useSearchParams();
  const [importOpen, setImportOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const hasPanelFilters = Boolean(
    filters.grade ||
      filters.school ||
      (filters.active && filters.active !== "all"),
  );
  const [filtersOpen, setFiltersOpen] = useState(() => hasPanelFilters);
  const activeFilterCount = [
    filters.grade,
    filters.school,
    filters.active !== "all" ? filters.active : "",
  ].filter(Boolean).length;
  const hasActiveFilters = Boolean(filters.q) || hasPanelFilters;
  const navigate = useNavigate();

  // Clicking anywhere on a row that is not a control opens the member page.
  const openRow = (id: string) => (event: React.MouseEvent) => {
    if (!isRowNavigationClick(event)) return;
    navigate(`/admin/students/${id}`);
  };

  const queryFor = (updates: Record<string, string | number | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(updates)) {
      if (value === undefined || value === "" || value === "all")
        next.delete(key);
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
        actionsGrid
        actions={
          <>
            <div className="hidden sm:contents">
              <a
                href="/admin/students/template"
                download
                className={buttonClass({
                  variant: "outline",
                  size: "md",
                  className: "whitespace-nowrap",
                })}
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
              <LinkButton
                to="/admin/cards"
                icon="printer"
                variant="outline"
                size="md"
              >
                چاپ کارتها
              </LinkButton>
            </div>
            <LinkButton
              to="/admin/students/new"
              icon="plus"
              size="md"
              className="max-sm:order-first"
            >
              افزودن عضو
            </LinkButton>
            <Button
              type="button"
              variant="outline"
              size="md"
              icon={toolsOpen ? "x" : "list"}
              className="sm:hidden"
              aria-expanded={toolsOpen}
              aria-controls="students-mobile-tools"
              onClick={() => setToolsOpen((value) => !value)}
            >
              {toolsOpen ? "بستن ابزارها" : "ابزارها"}
            </Button>
          </>
        }
      />

      {toolsOpen ? (
        <div
          id="students-mobile-tools"
          className="mb-4 grid grid-cols-2 gap-2 rounded-2xl border border-ink-200 bg-card p-3 shadow-card sm:hidden"
        >
          <Button
            type="button"
            variant="outline"
            size="md"
            icon="clipboard"
            className="col-span-2 justify-start"
            onClick={() => setImportOpen(true)}
          >
            ورود از اکسل
          </Button>
          <a
            href="/admin/students/template"
            download
            className={buttonClass({
              variant: "outline",
              size: "md",
              className: "whitespace-nowrap",
            })}
          >
            <Icon name="download" className="h-4 w-4" />
            دانلود نمونه
          </a>
          <LinkButton
            to="/admin/cards"
            icon="printer"
            variant="outline"
            size="md"
            className="whitespace-nowrap"
          >
            چاپ کارتها
          </LinkButton>
        </div>
      ) : null}

      <Card className="mb-4 overflow-hidden" data-tour-id="students-search">
        {/* Keyed by the active filters so clearing them remounts the form and
            resets every uncontrolled input and dropdown to its empty state. */}
        <Form
          method="get"
          key={`${filters.q}|${filters.grade}|${filters.school}|${filters.active}`}
          className="grid grid-cols-2 items-end gap-2 p-3.5 sm:flex sm:flex-wrap sm:gap-2 sm:p-4"
        >
          <Field
            label="جستجو"
            htmlFor="student-search"
            className="col-span-2 min-w-0 sm:min-w-48 sm:flex-1"
          >
            <div className="relative">
              <Input
                id="student-search"
                name="q"
                defaultValue={filters.q}
                placeholder="نام، کد ملی، صندلی یا تلفن"
                className="pl-10"
              />
              <Icon
                name="search"
                className="pointer-events-none absolute left-3 top-3 h-4.5 w-4.5 text-ink-500"
              />
            </div>
          </Field>
          <div
            id="students-filter-fields"
            className={cn(
              "col-span-2 grid grid-cols-2 items-end gap-2 sm:contents",
              !filtersOpen && "max-sm:hidden",
            )}
          >
            <Field label="پایه" className="min-w-0 sm:w-36">
              <Select name="grade" defaultValue={filters.grade}>
                <option value="">همه</option>
                {settings.grades.map((grade) => (
                  <option key={grade} value={grade}>
                    {grade}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="وضعیت" className="min-w-0 sm:w-32">
              <Select name="active" defaultValue={filters.active}>
                <option value="all">همه</option>
                <option value="active">فعال</option>
                <option value="inactive">غیرفعال</option>
              </Select>
            </Field>
            <Field label="مدرسه" className="col-span-2 min-w-0 sm:w-44">
              <Select name="school" defaultValue={filters.school}>
                <option value="">همه</option>
                {schoolOptions.map((school) => (
                  <option key={school} value={school}>
                    {school}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="col-span-2 flex items-center gap-2 sm:col-auto">
            <Button
              type="submit"
              size="md"
              icon="search"
              className="flex-1 sm:flex-none"
            >
              جستجو
            </Button>
            <Button
              type="button"
              variant="outline"
              size="md"
              className="flex-1 sm:hidden"
              aria-expanded={filtersOpen}
              aria-controls="students-filter-fields"
              onClick={() => setFiltersOpen((value) => !value)}
            >
              {filtersOpen ? "بستن" : "فیلترها"}
              {!filtersOpen && activeFilterCount > 0
                ? ` (${toPersianDigits(activeFilterCount)})`
                : ""}
            </Button>
            <Link
              to="/admin/students"
              className={buttonClass({
                variant: "ghost",
                size: "md",
                className: "flex-1 sm:flex-none max-sm:hidden",
              })}
            >
              پاک‌سازی
            </Link>
          </div>
          {hasActiveFilters ? (
            <div className="col-span-2 sm:hidden">
              <Link
                to="/admin/students"
                className="text-[0.6875rem] font-bold text-brand-700 hover:underline"
              >
                پاک‌سازی فیلترها و جستجو
              </Link>
            </div>
          ) : null}
        </Form>
      </Card>

      <Card className="overflow-hidden" data-tour-id="students-list">
        {rows.length === 0 ? (
          <EmptyState
            title="عضوی پیدا نشد"
            description="فیلترها را تغییر دهید یا عضو جدیدی اضافه کنید."
            icon="users"
            action={
              <LinkButton to="/admin/students/new" size="sm" icon="plus">
                افزودن عضو
              </LinkButton>
            }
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
                    <th className="border-b border-ink-200 px-4 py-3 text-right font-semibold">
                      نام
                    </th>
                    <th className="border-b border-ink-200 px-4 py-3 text-center font-semibold">
                      کد ملی
                    </th>
                    <th className="border-b border-ink-200 px-4 py-3 text-center font-semibold">
                      صندلی
                    </th>
                    <th className="border-b border-ink-200 px-4 py-3 text-right font-semibold">
                      پایه / مدرسه
                    </th>
                    <th className="border-b border-ink-200 px-4 py-3 text-center font-semibold">
                      آخرین پرداخت
                    </th>
                    <th className="border-b border-ink-200 px-4 py-3 text-center font-semibold">
                      وضعیت
                    </th>
                    <th className="border-b border-ink-200 px-4 py-3 text-center font-semibold">
                      عملیات
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr
                      key={row.id}
                      onClick={openRow(row.id)}
                      className="cursor-pointer odd:bg-card even:bg-ink-50/40 hover:bg-brand-50/40"
                    >
                      <td className="border-b border-ink-200 px-4 py-3">
                        <Link
                          to={`/admin/students/${row.id}`}
                          className="text-sm font-bold text-ink-900 hover:text-brand-700"
                        >
                          {row.firstName} {row.lastName}
                        </Link>
                        <p className="text-[0.6875rem] text-ink-500">
                          <PhoneNumber value={row.phone} />
                        </p>
                      </td>
                      <td className="border-b border-ink-200 px-4 py-3 text-center text-sm tabular text-ink-600">
                        {toPersianDigits(row.nationalId)}
                      </td>
                      <td className="border-b border-ink-200 px-4 py-3 text-center">
                        <span className="inline-flex min-w-9 justify-center rounded-lg bg-brand-50 px-2.5 py-1 text-sm font-bold text-brand-700">
                          {toPersianDigits(row.seatNo)}
                        </span>
                      </td>
                      <td className="border-b border-ink-200 px-4 py-3 text-xs text-ink-600">
                        {row.grade ?? "—"}
                        <p className="text-[0.6875rem] text-ink-500">
                          {row.school ?? "—"}
                        </p>
                      </td>
                      <td className="border-b border-ink-200 px-4 py-3 text-center text-xs">
                        {row.lastPayment ? (
                          <>
                            <span className="font-semibold text-ink-700">
                              {formatToman(row.lastPayment.amount)}
                            </span>
                            <p className="text-xs font-semibold text-ink-600">
                              {formatJalali(row.lastPayment.paidOn)}
                            </p>
                          </>
                        ) : (
                          <span className="text-ink-500">—</span>
                        )}
                      </td>
                      <td className="border-b border-ink-200 px-4 py-3 text-center">
                        <Badge tone={row.isActive ? "green" : "red"}>
                          {row.isActive ? "فعال" : "غیرفعال"}
                        </Badge>
                      </td>
                      <td className="border-b border-ink-200 px-4 py-3">
                        <RowActions
                          id={row.id}
                          active={row.isActive}
                          name={`${row.firstName} ${row.lastName}`}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-ink-300 md:hidden">
              {rows.map((row) => (
                <li
                  key={row.id}
                  onClick={openRow(row.id)}
                  className="cursor-pointer px-3.5 py-2.5 transition-colors hover:bg-brand-50/40"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <Link
                        to={`/admin/students/${row.id}`}
                        className="min-w-0 truncate text-sm font-bold text-ink-900"
                      >
                        {row.firstName} {row.lastName}
                      </Link>
                      <span className="flex shrink-0 items-center gap-1">
                        <Badge tone={row.seatNo > 0 ? "brand" : "slate"}>
                          {row.seatNo > 0
                            ? `صندلی ${toPersianDigits(row.seatNo)}`
                            : "بدون صندلی"}
                        </Badge>
                        <Badge tone={row.isActive ? "green" : "red"}>
                          {row.isActive ? "فعال" : "غیرفعال"}
                        </Badge>
                      </span>
                    </div>
                    <RowActions
                      id={row.id}
                      active={row.isActive}
                      name={`${row.firstName} ${row.lastName}`}
                    />
                  </div>
                  {row.grade ? (
                    <p className="mt-0.5 text-[0.625rem] text-ink-500">
                      پایه {row.grade}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      {pages > 1 ? (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2 sm:gap-3">
          {page > 1 ? (
            <Link
              to={queryFor({ page: page - 1 })}
              className={buttonClass({ variant: "outline", size: "sm" })}
            >
              <Icon name="chevron-right" className="h-3.5 w-3.5" />
              قبلی
            </Link>
          ) : (
            <span className="inline-flex h-9 select-none items-center justify-center gap-1.5 rounded-[10px] border border-ink-200 bg-ink-100 px-3 text-xs font-semibold text-ink-600">
              <Icon name="chevron-right" className="h-3.5 w-3.5" />
              قبلی
            </span>
          )}
          <span className="min-w-[6.5rem] text-center text-xs text-ink-500">
            صفحه {toPersianDigits(page)} از {toPersianDigits(pages)}
          </span>
          {page < pages ? (
            <Link
              to={queryFor({ page: page + 1 })}
              className={buttonClass({ variant: "outline", size: "sm" })}
            >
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

      <ImportStudentsModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
      />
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
      description="ابتدا فایل نمونه را دانلود کنید و پس از وارد کردن اطلاعات، فایل را در همین قسمت بارگذاری کنید."
      footer={
        <>
          <DangerHoverButton type="button" onClick={onClose} disabled={busy}>
            بستن
          </DangerHoverButton>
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
          <Suspense
            fallback={
              <div className="h-32 rounded-xl border border-dashed border-ink-300 bg-ink-50" />
            }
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
          </Suspense>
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
          دانلود فایل نمونه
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
                    و {toPersianDigits(data.totalErrors - data.errors.length)}{" "}
                    خطای دیگر…
                  </li>
                ) : null}
              </ul>
            ) : null}
          </Alert>
        ) : data && !data.ok ? (
          <Toast
            key={toastKey(data)}
            tone="error"
            position="bottom-left"
            autoHideMs={7000}
          >
            {data.error}
          </Toast>
        ) : null}
      </fetcher.Form>
    </Modal>
  );
}

const ACTION_MENU_ITEM =
  "flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-xs font-semibold outline-none transition-colors";

function RowActions({
  id,
  active,
  name,
}: {
  id: string;
  active: boolean;
  name: string;
}) {
  const fetcher = useFetcher<ActionResult>();
  const [confirm, setConfirm] = useState<null | "toggle" | "reset" | "delete">(
    null,
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const busy = fetcher.state !== "idle";
  const handled = useRef<ActionResult | null>(null);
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
    estimatedHeight: 210,
  });
  useMorphPanelIn({
    open: menuOpen,
    enabled: Boolean(menuPosition),
    panelRef: menuRef,
    triggerRef: menuTriggerRef,
  });

  // Opening moves focus into the menu (WAI-ARIA menu button pattern).
  useEffect(() => {
    if (!menuOpen) return;
    const raf = window.requestAnimationFrame(() => {
      menuRef.current
        ?.querySelector<HTMLElement>('[role="menuitem"]')
        ?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [menuOpen]);

  // پس از پاسخ موفق بسته می‌شود تا در صورت خطا، پیام داخل همان پاپ‌آپ دیده شود.
  useEffect(() => {
    const data = fetcher.data;
    if (!data || data === handled.current) return;
    handled.current = data;
    if (data.ok) {
      setConfirm(null);
      setMenuOpen(false);
    }
  }, [fetcher.data]);

  const pick = (kind: "toggle" | "reset" | "delete") => {
    setMenuOpen(false);
    setConfirm(kind);
  };

  const title =
    confirm === "reset"
      ? "بازنشانی رمز عبور"
      : confirm === "delete"
        ? "حذف عضو"
        : active
          ? "غیرفعال‌سازی عضو"
          : "فعال‌سازی عضو";

  return (
    <>
      {/* Pointer-friendly inline icons on desktop. */}
      <div className="hidden items-center justify-center gap-1.5 md:flex">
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
          <Icon name="key" className="h-5 w-5" />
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
      </div>

      {/* Phones fold the same actions into a compact three-dot menu. The
          oversized hit area and row-ignore marker keep taps near the icon from
          opening the member page by accident. */}
      <div className="-my-1.5 md:hidden" data-row-ignore>
        <button
          ref={menuTriggerRef}
          type="button"
          onClick={() => setMenuOpen((value) => !value)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? menuId : undefined}
          aria-label={`عملیات ${name}`}
          className={cn(
            "inline-flex h-12 w-12 items-center justify-center rounded-xl text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-900",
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
            aria-label={`عملیات ${name}`}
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
            <Link
              role="menuitem"
              to={`/admin/students/${id}#student-edit`}
              onClick={closeMenu}
              className={cn(
                ACTION_MENU_ITEM,
                "text-ink-700 hover:bg-brand-50 hover:text-brand-800 focus-visible:bg-brand-50 focus-visible:text-brand-800",
              )}
            >
              <Icon name="edit" className="h-4 w-4 text-ink-500" />
              ویرایش
            </Link>
            <button
              type="button"
              role="menuitem"
              onClick={() => pick("reset")}
              className={cn(
                ACTION_MENU_ITEM,
                "text-ink-700 hover:bg-warning-50 hover:text-warning-800 focus-visible:bg-warning-50",
              )}
            >
              <Icon name="key" className="h-4 w-4 text-ink-500" />
              بازنشانی رمز
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => pick("toggle")}
              className={cn(
                ACTION_MENU_ITEM,
                active
                  ? "text-ink-700 hover:bg-danger-50 hover:text-danger-700 focus-visible:bg-danger-50"
                  : "text-ink-700 hover:bg-success-50 hover:text-success-800 focus-visible:bg-success-50",
              )}
            >
              <Icon
                name={active ? "lock" : "lock-open"}
                className="h-4 w-4 text-ink-500"
              />
              {active ? "غیرفعال‌سازی" : "فعال‌سازی"}
            </button>
            <div aria-hidden="true" className="my-1 h-px bg-ink-100" />
            <button
              type="button"
              role="menuitem"
              onClick={() => pick("delete")}
              className={cn(
                ACTION_MENU_ITEM,
                "text-danger-600 hover:bg-danger-50 focus-visible:bg-danger-50",
              )}
            >
              <Icon name="trash" className="h-4 w-4" />
              حذف عضو
            </button>
          </div>
        </Portal>
      ) : null}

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
            رمز عبور این عضو به کد ملی بازنشانی می‌شود و نشست‌های فعال او بسته
            می‌شود. عضو می‌تواند با همان رمز پیش‌فرض وارد شود؛ تغییر رمز اختیاری
            است.
          </Alert>
        ) : confirm === "delete" ? (
          <Alert tone="warning">
            این عضو همراه با تمام سوابق حضور، پرداخت‌ها، درخواست‌ها و رسیدهایش
            برای همیشه حذف می‌شود. این عملیات قابل بازگشت نیست.
          </Alert>
        ) : (
          <Alert tone={active ? "warning" : "info"}>
            {active
              ? "با غیرفعال‌سازی، این عضو نمی‌تواند وارد شود و از فهرست حضور حذف می‌شود."
              : "با فعال‌سازی، عضو می‌تواند دوباره وارد شود. شماره صندلی نباید توسط عضو فعال دیگری استفاده شود."}
          </Alert>
        )}
        {fetcher.data && !fetcher.data.ok ? (
          <Toast
            key={toastKey(fetcher.data)}
            tone="error"
            position="bottom-left"
            autoHideMs={7000}
          >
            {fetcher.data.error}
          </Toast>
        ) : null}
      </ConfirmDialog>
    </>
  );
}
