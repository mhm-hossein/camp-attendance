import type { Route } from "./+types/admin.payments";
import { useEffect, useRef, useState } from "react";
import { Link, useFetcher, useSearchParams } from "react-router";
import {
  requireAdmin,
  getParam,
  getIntParam,
  mutationGuard,
  adminMutationLimit,
  fail,
  zodFieldErrors,
} from "~/.server/guards";
import {
  createPayment,
  deletePayment,
  listPayments,
  updatePayment,
} from "~/.server/services/payments";
import { listStudentOptions } from "~/.server/services/students";
import { getSettings } from "~/.server/services/settings";
import { clientIp } from "~/.server/session";
import { paymentSchema, paymentUpdateSchema } from "~/shared/schemas";
import { formatJalali, todayLocalDate } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import type { ActionResult, PaymentListItem } from "~/shared/types";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  Combobox,
  MobileStatTable,
  Stat,
  Textarea,
  Toast,
  toastKey,
  buttonClass,
} from "~/components/ui";
import { Icon } from "~/components/icons";
import {
  DangerHoverButton,
  FillButton,
  RippleButton,
} from "~/components/animations";
import { MoneyInput } from "~/components/money-input";
import { JalaliDatePicker } from "~/components/jalali-date-picker";
import { formatToman } from "~/lib/format";

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request);
  const url = new URL(request.url);
  const q = getParam(url, "q");
  const from = getParam(url, "from");
  const to = getParam(url, "to");
  const studentId = getParam(url, "studentId");
  const page = getIntParam(url, "page", 1, 1, 100000);

  const [result, students, settings] = await Promise.all([
    listPayments({ q, from, to, studentId, page, pageSize: 25 }),
    listStudentOptions(),
    getSettings(),
  ]);

  return {
    ...result,
    students,
    today: todayLocalDate(settings.timezone),
    filters: { q, from, to, studentId },
  };
}

export async function action({ request }: Route.ActionArgs) {
  const admin = await requireAdmin(request);
  const guard = mutationGuard(request);
  if (guard) return guard;
  const limited = await adminMutationLimit(admin);
  if (limited) return limited;

  const form = await request.formData();
  const intent = String(form.get("intent") ?? "create");
  if (!["create", "update", "delete"].includes(intent)) {
    return fail("درخواست نامعتبر است.");
  }

  if (intent === "update") {
    const id = String(form.get("id") ?? "");
    if (!id) return fail("پرداخت مشخص نشده است.");
    const parsed = paymentUpdateSchema.safeParse({
      amount: form.get("amount"),
      paidOn: form.get("paidOn"),
      note: form.get("note") ?? "",
    });
    if (!parsed.success) {
      return fail("اطلاعات پرداخت معتبر نیست.", zodFieldErrors(parsed.error));
    }
    const result = await updatePayment(
      id,
      parsed.data,
      admin,
      clientIp(request),
    );
    return result.ok
      ? { ok: true as const, message: "پرداخت ویرایش شد." }
      : fail(result.error);
  }

  if (intent === "delete") {
    const id = String(form.get("id") ?? "");
    if (!id) return fail("پرداخت مشخص نشده است.");
    const result = await deletePayment(id, admin, clientIp(request));
    return result.ok
      ? { ok: true as const, message: "پرداخت حذف شد." }
      : fail(result.error);
  }

  const parsed = paymentSchema.safeParse({
    studentId: form.get("studentId"),
    amount: form.get("amount"),
    paidOn: form.get("paidOn"),
    note: form.get("note") ?? "",
  });
  if (!parsed.success) {
    return fail("اطلاعات پرداخت معتبر نیست.", zodFieldErrors(parsed.error));
  }
  const result = await createPayment(parsed.data, admin, clientIp(request));
  return result.ok
    ? { ok: true as const, message: "پرداخت ثبت شد." }
    : fail(result.error);
}

export function meta() {
  return [{ title: "پرداخت‌ها | سرو" }];
}

export default function AdminPayments({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const { rows, total, sum, page, pages, students, today, filters } =
    loaderData;
  const [params] = useSearchParams();
  const [open, setOpen] = useState(false);
  const dateFilterCount = [filters.from, filters.to].filter(Boolean).length;
  const [filtersOpen, setFiltersOpen] = useState(() => dateFilterCount > 0);
  const hasActiveFilters = Boolean(
    filters.q || filters.from || filters.to || filters.studentId,
  );

  const queryFor = (updates: Record<string, string | number | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(updates)) {
      if (value === undefined || value === "") next.delete(key);
      else next.set(key, String(value));
    }
    if (!("page" in updates)) next.delete("page");
    return `?${next.toString()}`;
  };

  return (
    <div>
      <PageHeader
        title="مدیریت پرداخت‌ها"
        actions={
          <>
            <FillButton asChild variant="outline" size="md">
              <Link to="/admin/reports?tab=payments">
                <Icon name="download" className="h-4 w-4" />
                <span className="sm:hidden">خروجی گزارش</span>
                <span className="max-sm:hidden">خروجی گزارش پرداخت</span>
              </Link>
            </FillButton>
            <RippleButton
              type="button"
              icon="plus"
              onClick={() => setOpen(true)}
            >
              ثبت پرداخت
            </RippleButton>
          </>
        }
      />

      {actionData?.ok ? (
        <Toast key={toastKey(actionData)} tone="success">
          {actionData.message}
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

      <div className="mb-4">
        <MobileStatTable
          layout="grid"
          items={[
            { label: "مجموع پرداخت‌ها", value: formatToman(sum) },
            { label: "تعداد رکورد", value: toPersianDigits(total) },
          ]}
        />
        <div className="hidden gap-3 sm:grid sm:grid-cols-2">
          <Stat
            inline
            label="مجموع پرداخت‌ها"
            value={formatToman(sum)}
            icon="card"
            tone="green"
          />
          <Stat
            inline
            label="تعداد رکورد"
            value={toPersianDigits(total)}
            icon="list"
            tone="sky"
          />
        </div>
      </div>

      <Card className="mb-4 overflow-hidden">
        <form
          method="get"
          key={`${filters.q}|${filters.from}|${filters.to}|${filters.studentId}`}
          className="grid grid-cols-2 items-end gap-2 p-3.5 sm:flex sm:flex-wrap sm:gap-2 sm:p-4"
        >
          <Field
            label="جستجو"
            htmlFor="payments-search"
            className="col-span-2 min-w-0 sm:min-w-44 sm:flex-1"
          >
            <div className="relative">
              <Input
                id="payments-search"
                name="q"
                defaultValue={filters.q}
                placeholder="نام، کد ملی یا صندلی"
                className="pl-10"
              />
              <Icon
                name="search"
                className="pointer-events-none absolute left-3 top-3 h-4.5 w-4.5 text-ink-500"
              />
            </div>
          </Field>
          <div
            id="payments-filter-dates"
            className={
              "col-span-2 grid grid-cols-2 items-end gap-2 sm:contents" +
              (filtersOpen ? "" : " max-sm:hidden")
            }
          >
            <Field label="از تاریخ" className="min-w-0 sm:w-44">
              <FilterDate
                name="from"
                initial={filters.from}
                today={today}
                placeholder="بدون محدودیت"
              />
            </Field>
            <Field label="تا تاریخ" className="min-w-0 sm:w-44">
              <FilterDate
                name="to"
                initial={filters.to}
                today={today}
                placeholder="بدون محدودیت"
              />
            </Field>
          </div>
          {filters.studentId ? (
            <input type="hidden" name="studentId" value={filters.studentId} />
          ) : null}
          <div className="col-span-2 flex items-center gap-2 sm:col-auto">
            <Button
              type="submit"
              icon="search"
              className="flex-1 whitespace-nowrap sm:flex-none"
            >
              <span className="sm:hidden">اعمال</span>
              <span className="max-sm:hidden">اعمال فیلتر</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              className="flex-1 sm:hidden"
              aria-expanded={filtersOpen}
              aria-controls="payments-filter-dates"
              onClick={() => setFiltersOpen((value) => !value)}
            >
              {filtersOpen ? "بستن" : "تاریخ"}
              {!filtersOpen && dateFilterCount > 0
                ? ` (${toPersianDigits(dateFilterCount)})`
                : ""}
            </Button>
            <Link
              to={
                filters.studentId
                  ? `/admin/payments?studentId=${filters.studentId}`
                  : "/admin/payments"
              }
              className={buttonClass({
                variant: "ghost",
                className: "flex-1 sm:flex-none max-sm:hidden",
              })}
            >
              پاک‌سازی
            </Link>
          </div>
          {hasActiveFilters ? (
            <div className="col-span-2 sm:hidden">
              <Link
                to={
                  filters.studentId
                    ? `/admin/payments?studentId=${filters.studentId}`
                    : "/admin/payments"
                }
                className="text-[0.6875rem] font-bold text-brand-700 hover:underline"
              >
                پاک‌سازی فیلترها و جستجو
              </Link>
            </div>
          ) : null}
        </form>
      </Card>

      <Card className="overflow-hidden" data-tour-id="payments-list">
        <CardHeader
          title="فهرست پرداخت‌ها"
          description={filters.studentId ? "فیلترشده برای یک عضو" : undefined}
          icon="card"
          action={
            filters.studentId ? (
              <Link
                to="/admin/payments"
                className="text-[0.6875rem] font-bold text-brand-700 hover:underline"
              >
                حذف فیلتر عضو
              </Link>
            ) : null
          }
        />
        {rows.length === 0 ? (
          <EmptyState
            title="پرداختی ثبت نشده است"
            description="با دکمه «ثبت پرداخت» اولین پرداخت را ثبت کنید."
            icon="card"
            action={
              <RippleButton size="sm" icon="plus" onClick={() => setOpen(true)}>
                ثبت پرداخت
              </RippleButton>
            }
          />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[40rem] border-separate border-spacing-0 text-sm">
                <thead>
                  <tr className="bg-ink-50/80 text-[0.6875rem] text-ink-500">
                    <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">
                      عضو
                    </th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                      صندلی
                    </th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                      مبلغ
                    </th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                      تاریخ
                    </th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">
                      توضیحات
                    </th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                      عملیات
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} className="odd:bg-card even:bg-ink-50/40">
                      <td className="border-b border-ink-100 px-3 py-2.5">
                        <Link
                          to={`/admin/students/${row.studentId}`}
                          className="text-sm font-bold text-ink-900 hover:text-brand-700"
                        >
                          {row.firstName} {row.lastName}
                        </Link>
                      </td>
                      <td className="border-b border-ink-100 px-3 py-2.5 text-center">
                        <Badge tone="brand" className="text-xs!">
                          {toPersianDigits(row.seatNo)}
                        </Badge>
                      </td>
                      <td className="border-b border-ink-100 px-3 py-2.5 text-center text-sm font-bold text-success-700">
                        {formatToman(row.amount)}
                      </td>
                      <td className="border-b border-ink-100 px-3 py-2.5 text-center text-xs text-ink-600">
                        {formatJalali(row.paidOn)}
                      </td>
                      <td className="max-w-56 truncate border-b border-ink-100 px-3 py-2.5 text-xs text-ink-500">
                        {row.note ?? "—"}
                      </td>
                      <td className="border-b border-ink-100 px-3 py-2.5">
                        <PaymentRowActions row={row} today={today} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-ink-300 md:hidden">
              {rows.map((row) => (
                <li key={row.id} className="px-3.5 py-3">
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <Link
                        to={`/admin/students/${row.studentId}`}
                        className="min-w-0 truncate text-sm font-bold text-ink-900 hover:text-brand-700"
                      >
                        {row.firstName} {row.lastName}
                      </Link>
                      <Badge
                        tone={row.seatNo > 0 ? "brand" : "slate"}
                        className="shrink-0"
                      >
                        {row.seatNo > 0
                          ? `صندلی ${toPersianDigits(row.seatNo)}`
                          : "بدون صندلی"}
                      </Badge>
                    </div>
                    <PaymentRowActions row={row} today={today} />
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-ink-50 px-3 py-2">
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <span className="shrink-0 whitespace-nowrap text-xs font-bold text-success-700">
                        {formatToman(row.amount)}
                      </span>
                      <span className="shrink-0 whitespace-nowrap text-[0.625rem] text-ink-500">
                        {formatJalali(row.paidOn)}
                      </span>
                    </div>
                    {row.note ? (
                      <span
                        title={row.note}
                        className="min-w-0 max-w-[42%] truncate text-end text-[0.6875rem] text-ink-500"
                      >
                        {row.note}
                      </span>
                    ) : null}
                  </div>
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
            <span className="inline-flex h-9 min-h-11 select-none items-center justify-center gap-1.5 rounded-[10px] border border-ink-200 bg-ink-100 px-3 text-xs font-semibold text-ink-600 sm:min-h-0">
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
            <span className="inline-flex h-9 min-h-11 select-none items-center justify-center gap-1.5 rounded-[10px] border border-ink-200 bg-ink-100 px-3 text-xs font-semibold text-ink-600 sm:min-h-0">
              بعدی
              <Icon name="chevron-left" className="h-3.5 w-3.5" />
            </span>
          )}
        </div>
      ) : null}

      <PaymentModal
        open={open}
        onClose={() => setOpen(false)}
        students={students}
        today={today}
      />
    </div>
  );
}

function FilterDate({
  name,
  initial,
  today,
  placeholder,
}: {
  name: string;
  initial: string;
  today: string;
  placeholder: string;
}) {
  const [value, setValue] = useState(initial);
  useEffect(() => {
    setValue(initial);
  }, [initial]);
  return (
    <JalaliDatePicker
      value={value}
      onChange={setValue}
      name={name}
      today={today}
      clearable
      placeholder={placeholder}
      triggerClassName="max-sm:gap-1 max-sm:px-2 max-sm:text-xs"
    />
  );
}

function PaymentModal({
  open,
  onClose,
  students,
  today,
}: {
  open: boolean;
  onClose: () => void;
  students: Array<{
    id: string;
    firstName: string;
    lastName: string;
    seatNo: number;
    isActive: boolean;
  }>;
  today: string;
}) {
  const fetcher = useFetcher<ActionResult>();
  const [paidOn, setPaidOn] = useState(today);
  const [studentId, setStudentId] = useState("");
  const busy = fetcher.state !== "idle";
  const data = fetcher.data;
  const handled = useRef<ActionResult | null>(null);

  // Each time the modal opens, start from today's date rather than whatever
  // date was picked during a previous, cancelled attempt.
  useEffect(() => {
    if (!open) return;
    setPaidOn(today);
    setStudentId("");
  }, [open, today]);

  useEffect(() => {
    if (!data || data === handled.current) return;
    handled.current = data;
    if (data.ok) onClose();
  }, [data, onClose]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="ثبت پرداخت جدید"
      description="مبلغ به تومان ثبت می‌شود."
      footer={
        <>
          <DangerHoverButton type="button" onClick={onClose}>
            انصراف
          </DangerHoverButton>
          <RippleButton
            type="submit"
            form="payment-form"
            loading={busy}
            icon="check"
          >
            ثبت پرداخت
          </RippleButton>
        </>
      }
    >
      <fetcher.Form id="payment-form" method="post" className="space-y-3.5">
        <Field label="عضو" htmlFor="studentId" required>
          <Combobox
            id="studentId"
            name="studentId"
            options={students.map((student) => ({
              value: student.id,
              label: `${student.firstName} ${student.lastName} — صندلی ${toPersianDigits(student.seatNo)}${
                student.isActive ? "" : " (غیرفعال)"
              }`,
            }))}
            value={studentId}
            onChange={setStudentId}
            placeholder="جست‌وجوی نام عضو…"
            emptyText="عضوی پیدا نشد"
            strict
            required
          />
        </Field>
        <Field label="مبلغ (تومان)" htmlFor="amount" required>
          <MoneyInput
            id="amount"
            name="amount"
            placeholder="2,000,000"
            required
          />
        </Field>
        <Field label="تاریخ پرداخت" required>
          <JalaliDatePicker
            value={paidOn}
            onChange={setPaidOn}
            name="paidOn"
            today={today}
          />
        </Field>
        <Field label="توضیحات" htmlFor="note">
          <Textarea id="note" name="note" placeholder="اختیاری" />
        </Field>
        {data && !data.ok ? (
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

/** Edit / delete controls for one payment row on the payments page. */
function PaymentRowActions({
  row,
  today,
}: {
  row: PaymentListItem;
  today: string;
}) {
  const fetcher = useFetcher<ActionResult>();
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const busy = fetcher.state !== "idle";
  const handled = useRef<ActionResult | null>(null);

  useEffect(() => {
    const data = fetcher.data;
    if (!data || data === handled.current) return;
    handled.current = data;
    if (data.ok) {
      setEditOpen(false);
      setDeleteOpen(false);
    }
  }, [fetcher.data]);

  return (
    <div className="flex items-center justify-center gap-1.5">
      <button
        type="button"
        onClick={() => setEditOpen(true)}
        className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-brand-50 hover:text-brand-700"
        aria-label="ویرایش پرداخت"
        title="ویرایش پرداخت"
      >
        <Icon name="edit" className="h-5 w-5" />
      </button>
      <button
        type="button"
        onClick={() => setDeleteOpen(true)}
        className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-danger-50 hover:text-danger-600"
        aria-label="حذف پرداخت"
        title="حذف پرداخت"
      >
        <Icon name="trash" className="h-5 w-5" />
      </button>

      <EditPaymentModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        row={row}
        today={today}
        fetcher={fetcher}
        busy={busy}
      />

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="حذف پرداخت"
        description={`${row.firstName} ${row.lastName} — ${formatToman(row.amount)}`}
        tone="danger"
        confirmLabel="حذف قطعی"
        loading={busy}
        onConfirm={() =>
          fetcher.submit({ intent: "delete", id: row.id }, { method: "post" })
        }
      >
        <Alert tone="warning">
          این پرداخت برای همیشه حذف می‌شود و از مجموع پرداخت‌های عضو کم می‌شود.
          این عملیات قابل بازگشت نیست.
        </Alert>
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
    </div>
  );
}

function EditPaymentModal({
  open,
  onClose,
  row,
  today,
  fetcher,
  busy,
}: {
  open: boolean;
  onClose: () => void;
  row: PaymentListItem;
  today: string;
  fetcher: ReturnType<typeof useFetcher<ActionResult>>;
  busy: boolean;
}) {
  const [amount, setAmount] = useState(String(row.amount));
  const [paidOn, setPaidOn] = useState(row.paidOn);
  const [note, setNote] = useState(row.note ?? "");

  useEffect(() => {
    if (!open) return;
    setAmount(String(row.amount));
    setPaidOn(row.paidOn);
    setNote(row.note ?? "");
  }, [open, row.id, row.amount, row.paidOn, row.note]);

  const formId = `edit-payment-${row.id}`;

  return (
    <Modal
      open={open}
      onClose={() => {
        if (busy) return;
        onClose();
      }}
      title="ویرایش پرداخت"
      description={`${row.firstName} ${row.lastName} — صندلی ${toPersianDigits(row.seatNo)}`}
      footer={
        <>
          <DangerHoverButton type="button" onClick={onClose} disabled={busy}>
            انصراف
          </DangerHoverButton>
          <RippleButton type="submit" form={formId} loading={busy} icon="check">
            ذخیره تغییرات
          </RippleButton>
        </>
      }
    >
      <fetcher.Form id={formId} method="post" className="space-y-3.5">
        <input type="hidden" name="intent" value="update" />
        <input type="hidden" name="id" value={row.id} />
        <Field label="مبلغ (تومان)" htmlFor={`edit-amount-${row.id}`} required>
          <MoneyInput
            id={`edit-amount-${row.id}`}
            name="amount"
            value={amount}
            onValueChange={setAmount}
            placeholder="2,000,000"
            required
          />
        </Field>
        <Field label="تاریخ پرداخت" required>
          <JalaliDatePicker
            value={paidOn}
            onChange={setPaidOn}
            name="paidOn"
            today={today}
          />
        </Field>
        <Field label="توضیحات" htmlFor={`edit-note-${row.id}`}>
          <Textarea
            id={`edit-note-${row.id}`}
            name="note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="اختیاری"
          />
        </Field>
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
      </fetcher.Form>
    </Modal>
  );
}
