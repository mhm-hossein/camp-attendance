import type { Route } from "./+types/admin.payments";
import { useEffect, useRef, useState } from "react";
import { Link, useFetcher, useSearchParams } from "react-router";
import { requireAdmin, getParam, getIntParam, mutationGuard, fail, zodFieldErrors } from "~/.server/guards";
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
  LinkButton,
  Modal,
  PageHeader,
  Select,
  Stat,
  Textarea,
  Toast,
  buttonClass,
} from "~/components/ui";
import { Icon } from "~/components/icons";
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
    const result = await updatePayment(id, parsed.data, admin, clientIp(request));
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
  return [{ title: "پرداخت‌ها | سامانه هوشمند حضور و غیاب" }];
}

export default function AdminPayments({ loaderData, actionData }: Route.ComponentProps) {
  const { rows, total, sum, page, pages, students, today, filters } = loaderData;
  const [params] = useSearchParams();
  const [open, setOpen] = useState(false);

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
        description="ثبت و پیگیری پرداخت‌های اعضا به تومان"
        actions={
          <>
            <LinkButton
              to="/admin/reports?tab=payments"
              variant="outline"
              icon="download"
            >
              خروجی گزارش پرداخت
            </LinkButton>
            <Button type="button" icon="plus" onClick={() => setOpen(true)}>
              ثبت پرداخت
            </Button>
          </>
        }
      />

      {actionData?.ok ? (
        <Toast tone="success">{actionData.message}</Toast>
      ) : actionData && !actionData.ok ? (
        <Toast key={actionData.error} tone="error" position="bottom-left" autoHideMs={7000}>
          {actionData.error}
        </Toast>
      ) : null}

      <div className="mb-4 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
        <Stat label="مجموع پرداخت‌ها" value={formatToman(sum)} icon="card" tone="green" />
        <Stat label="تعداد رکورد" value={toPersianDigits(total)} icon="list" tone="sky" />
      </div>

      <Card className="mb-4 overflow-hidden">
        <form method="get" key={`${filters.q}|${filters.from}|${filters.to}|${filters.studentId}`} className="flex flex-wrap items-end gap-2 p-3.5 sm:p-4">
          <Field label="جستجو" htmlFor="payments-search" className="min-w-44 flex-1">
            <div className="relative">
              <Input id="payments-search" name="q" defaultValue={filters.q} placeholder="نام، کد ملی یا صندلی" className="pl-10" />
              <Icon name="search" className="pointer-events-none absolute left-3 top-3 h-4.5 w-4.5 text-ink-500" />
            </div>
          </Field>
          <Field label="از تاریخ" className="w-44">
            <FilterDate name="from" initial={filters.from} today={today} placeholder="بدون محدودیت" />
          </Field>
          <Field label="تا تاریخ" className="w-44">
            <FilterDate name="to" initial={filters.to} today={today} placeholder="بدون محدودیت" />
          </Field>
          {filters.studentId ? (
            <input type="hidden" name="studentId" value={filters.studentId} />
          ) : null}
          <div className="flex items-center gap-2">
            <Button type="submit" icon="search">
              اعمال فیلتر
            </Button>
            <Link
              to={filters.studentId ? `/admin/payments?studentId=${filters.studentId}` : "/admin/payments"}
              className={buttonClass({ variant: "ghost" })}
            >
              پاک‌سازی
            </Link>
          </div>
        </form>
      </Card>

      <Card className="overflow-hidden" data-tour-id="payments-list">
        <CardHeader
          title="فهرست پرداخت‌ها"
          description={filters.studentId ? "فیلترشده برای یک عضو" : "همه اعضا"}
          icon="card"
          action={
            filters.studentId ? (
              <Link to="/admin/payments" className="text-[0.6875rem] font-bold text-brand-700 hover:underline">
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
            action={<Button size="sm" icon="plus" onClick={() => setOpen(true)}>ثبت پرداخت</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] border-separate border-spacing-0 text-sm">
              <thead>
                <tr className="bg-ink-50/80 text-[0.6875rem] text-ink-500">
                  <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">عضو</th>
                  <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">صندلی</th>
                  <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">مبلغ</th>
                  <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">تاریخ</th>
                  <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">توضیحات</th>
                  <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">عملیات</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="odd:bg-card even:bg-ink-50/40">
                    <td className="border-b border-ink-100 px-3 py-2.5">
                      <Link to={`/admin/students/${row.studentId}`} className="text-xs font-bold text-ink-900 hover:text-brand-700">
                        {row.firstName} {row.lastName}
                      </Link>
                    </td>
                    <td className="border-b border-ink-100 px-3 py-2.5 text-center">
                      <Badge tone="brand">{toPersianDigits(row.seatNo)}</Badge>
                    </td>
                    <td className="border-b border-ink-100 px-3 py-2.5 text-center text-xs font-bold text-success-700">
                      {formatToman(row.amount)}
                    </td>
                    <td className="border-b border-ink-100 px-3 py-2.5 text-center text-[0.6875rem] text-ink-600">
                      {formatJalali(row.paidOn)}
                    </td>
                    <td className="max-w-56 truncate border-b border-ink-100 px-3 py-2.5 text-[0.6875rem] text-ink-500">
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
            <span />
          )}
          <span className="text-[0.6875rem] text-ink-500">
            صفحه {toPersianDigits(page)} از {toPersianDigits(pages)}
          </span>
          {page < pages ? (
            <Link to={queryFor({ page: page + 1 })} className={buttonClass({ variant: "outline", size: "sm" })}>
              بعدی
              <Icon name="chevron-left" className="h-3.5 w-3.5" />
            </Link>
          ) : (
            <span />
          )}
        </div>
      ) : null}

      <PaymentModal open={open} onClose={() => setOpen(false)} students={students} today={today} />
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
  return (
    <JalaliDatePicker
      value={value}
      onChange={setValue}
      name={name}
      today={today}
      clearable
      placeholder={placeholder}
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
  students: Array<{ id: string; firstName: string; lastName: string; seatNo: number; isActive: boolean }>;
  today: string;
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
      title="ثبت پرداخت جدید"
      description="مبلغ به تومان ثبت می‌شود."
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose}>
            انصراف
          </Button>
          <Button type="submit" form="payment-form" loading={busy} icon="check">
            ثبت پرداخت
          </Button>
        </>
      }
    >
      <fetcher.Form
        id="payment-form"
        method="post"
        className="space-y-3.5"
      >
        <Field label="عضو" htmlFor="studentId" required>
          <Select id="studentId" name="studentId" required defaultValue="">
            <option value="" disabled>
              انتخاب عضو
            </option>
            {students.map((student) => (
              <option key={student.id} value={student.id}>
                {student.firstName} {student.lastName} — صندلی {student.seatNo}
                {student.isActive ? "" : " (غیرفعال)"}
              </option>
            ))}
          </Select>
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
          <JalaliDatePicker value={paidOn} onChange={setPaidOn} name="paidOn" today={today} />
        </Field>
        <Field label="توضیحات" htmlFor="note">
          <Textarea id="note" name="note" placeholder="اختیاری" />
        </Field>
        {data && !data.ok ? (
          <Toast key={data.error} tone="error" position="bottom-left" autoHideMs={7000}>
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
            key={fetcher.data.error}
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
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            انصراف
          </Button>
          <Button type="submit" form={formId} loading={busy} icon="check">
            ذخیره تغییرات
          </Button>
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
            key={fetcher.data.error}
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
