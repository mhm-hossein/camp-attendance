import type { Route } from "./+types/admin.requests.$id";
import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { requireAdmin, mutationGuard, adminMutationLimit, readJson, zodFieldErrors } from "~/.server/guards";
import { getSettings } from "~/.server/services/settings";
import {
  approveRegistrationRequest,
  getRegistrationRequest,
  rejectRegistrationRequest,
} from "~/.server/services/registrations";
import { clientIp } from "~/.server/session";
import { approveRequestSchema, rejectRequestSchema } from "~/shared/schemas";
import { formatJalali, todayLocalDate } from "~/shared/date";
import {
  membershipEndDateText,
  renewalDefaultMembershipEnd,
} from "~/shared/membership";
import { getStudent } from "~/.server/services/students";
import { toPersianDigits } from "~/shared/persian";
import {
  REQUEST_KIND_LABEL,
  REQUEST_STATUS_META,
} from "~/shared/registration";
import type { ActionResult } from "~/shared/types";
import {
  BackButton,
  Badge,
  Button,
  Card,
  CardHeader,
  Field,
  Modal,
  PageHeader,
  Textarea,
  Toast,
  toastKey,
} from "~/components/ui";
import { Icon } from "~/components/icons";
import { DangerHoverButton } from "~/components/animations";
import { JalaliDatePicker } from "~/components/jalali-date-picker";
import { MoneyInput } from "~/components/money-input";
import { formatToman, parseMoney } from "~/lib/format";

export async function loader({ request, params }: Route.LoaderArgs) {
  await requireAdmin(request);
  const [requestRow, settings] = await Promise.all([
    getRegistrationRequest(params.id),
    getSettings(),
  ]);
  if (!requestRow) {
    throw new Response("درخواست پیدا نشد", { status: 404 });
  }
  const student = await getStudent(requestRow.studentId);
  return {
    requestRow,
    currentMembershipEnd: student?.membershipEnd ?? null,
    today: todayLocalDate(settings.timezone),
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const admin = await requireAdmin(request);
  const guard = mutationGuard(request);
  if (guard) return guard;
  const limited = await adminMutationLimit(admin);
  if (limited) return limited;

  const body = (await readJson(request)) as Record<string, unknown> | null;
  if (!body) return { ok: false, error: "درخواست نامعتبر است." } satisfies ActionResult;
  const intent = String(body.intent ?? "");

  if (intent === "approve") {
    const parsed = approveRequestSchema.safeParse({
      end: body.end,
      amount: body.amount,
      paidOn: body.paidOn,
      note: body.note ?? "",
    });
    if (!parsed.success) {
      return {
        ok: false,
        error: "تاریخ پایان عضویت و اطلاعات پرداخت را درست وارد کنید.",
        fieldErrors: zodFieldErrors(parsed.error),
      } satisfies ActionResult;
    }
    const { end, ...payment } = parsed.data;
    const result = await approveRegistrationRequest(
      params.id,
      { end },
      payment,
      admin,
      clientIp(request),
    );
    return result.ok
      ? ({
          ok: true,
          message:
            "درخواست تایید شد، پرداخت ثبت شد و کارت عضویت عضو صادر شد.",
        } satisfies ActionResult)
      : ({ ok: false, error: result.error } satisfies ActionResult);
  }

  if (intent === "reject") {
    const parsed = rejectRequestSchema.safeParse({
      adminNote: body.adminNote ?? "",
    });
    if (!parsed.success) {
      return {
        ok: false,
        error: "دلیل رد درخواست را بنویسید.",
        fieldErrors: zodFieldErrors(parsed.error),
      } satisfies ActionResult;
    }
    const result = await rejectRegistrationRequest(
      params.id,
      parsed.data.adminNote,
      admin,
      clientIp(request),
    );
    return result.ok
      ? ({ ok: true, message: "درخواست رد شد." } satisfies ActionResult)
      : ({ ok: false, error: result.error } satisfies ActionResult);
  }

  return { ok: false, error: "درخواست نامعتبر است." } satisfies ActionResult;
}

export function meta() {
  return [{ title: "بررسی درخواست ثبت نام | سرو" }];
}

export default function AdminRequestDetail({
  loaderData,
}: Route.ComponentProps) {
  const { requestRow, currentMembershipEnd, today } = loaderData;
  const fetcher = useFetcher<ActionResult>();
  const rejectFetcher = useFetcher<ActionResult>();
  const handled = useRef<ActionResult | null>(null);
  const rejectHandled = useRef<ActionResult | null>(null);

  const [approveOpen, setApproveOpen] = useState(false);
  const [endDate, setEndDate] = useState(() =>
    renewalDefaultMembershipEnd(today, currentMembershipEnd),
  );
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(today);
  const [paymentNote, setPaymentNote] = useState("");
  const [rejectNote, setRejectNote] = useState("");
  const [message, setMessage] = useState<{ id: number; text: string } | null>(null);
  const [error, setError] = useState<{ id: number; text: string } | null>(null);
  const toastSeq = useRef(0);
  const notice = (text: string) => ({ id: ++toastSeq.current, text });
  const [receiptOpen, setReceiptOpen] = useState(false);

  const meta = REQUEST_STATUS_META[requestRow.status];
  const pending = requestRow.status === "pending";
  const busy = fetcher.state !== "idle";
  const rejecting = rejectFetcher.state !== "idle";

  useEffect(() => {
    const data = fetcher.data;
    if (!data || data === handled.current) return;
    handled.current = data;
    if (data.ok) {
      setApproveOpen(false);
      setMessage(notice(data.message ?? "درخواست تایید شد."));
      setError(null);
    } else {
      setError(notice(data.error));
    }
  }, [fetcher.data]);

  useEffect(() => {
    const data = rejectFetcher.data;
    if (!data || data === rejectHandled.current) return;
    rejectHandled.current = data;
    if (data.ok) {
      setMessage(notice(data.message ?? "درخواست رد شد."));
      setError(null);
      setRejectNote("");
    } else {
      setError(notice(data.error));
    }
  }, [rejectFetcher.data]);

  function submitApprove() {
    setError(null);
    fetcher.submit(
      {
        intent: "approve",
        end: endDate,
        amount,
        paidOn,
        note: paymentNote,
      },
      { method: "post", encType: "application/json" },
    );
  }

  function submitReject() {
    setError(null);
    rejectFetcher.submit(
      { intent: "reject", adminNote: rejectNote },
      { method: "post", encType: "application/json" },
    );
  }

  return (
    <div>
      <div className="mb-3 flex justify-start">
        <BackButton fallback="/admin/requests" label="بازگشت به درخواست‌ها" />
      </div>

      <PageHeader
        eyebrow={REQUEST_KIND_LABEL[requestRow.kind]}
        title={`${requestRow.firstName} ${requestRow.lastName}`}
        description={`کد ملی ${toPersianDigits(requestRow.nationalId)} • صندلی درخواستی ${toPersianDigits(requestRow.seatNo)}`}
        actions={
          <Badge tone={meta.tone} dot>
            {meta.label}
          </Badge>
        }
      />

      {message ? (
        <Toast key={`message-${message.id}`} tone="success">{message.text}</Toast>
      ) : null}
      {error ? (
        <Toast key={`error-${error.id}`} tone="error" position="bottom-left" autoHideMs={7000}>
          {error.text}
        </Toast>
      ) : null}

      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <Card className="overflow-hidden lg:col-span-2">
          <CardHeader title="اطلاعات متقاضی" icon="user" />
          <dl className="grid grid-cols-1 gap-px bg-ink-100 sm:grid-cols-2">
            {[
              { label: "نام و نام خانوادگی", value: `${requestRow.firstName} ${requestRow.lastName}` },
              { label: "کد ملی", value: toPersianDigits(requestRow.nationalId) },
              { label: "شماره تماس", value: requestRow.phone ? toPersianDigits(requestRow.phone) : "—" },
              { label: "پایه تحصیلی", value: requestRow.grade ?? "—" },
              { label: "مدرسه", value: requestRow.school ?? "—" },
              { label: "صندلی فعلی", value: requestRow.currentSeatNo > 0 ? toPersianDigits(requestRow.currentSeatNo) : "بدون صندلی" },
              { label: "صندلی درخواستی", value: toPersianDigits(requestRow.seatNo) },
              { label: "تاریخ درخواست", value: formatJalali(requestRow.createdAt.slice(0, 10), "weekday") },
            ].map((row) => (
              <div key={row.label} className="bg-card px-4 py-2.5">
                <dt className="text-[0.625rem] text-ink-500">{row.label}</dt>
                <dd className="text-xs font-semibold text-ink-800 tabular">
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>
          {requestRow.note ? (
            <div className="border-t border-ink-100 bg-warning-50/50 px-4 py-3">
              <p className="text-[0.625rem] font-bold text-warning-700">توضیحات عضو</p>
              <p className="mt-1 text-[0.6875rem] leading-6 text-ink-700">
                {requestRow.note}
              </p>
            </div>
          ) : null}
        </Card>

        <Card className="overflow-hidden">
          <CardHeader title="رسید پرداخت" icon="card" />
          {requestRow.hasReceipt ? (
            <div className="p-3">
              <button
                type="button"
                onClick={() => setReceiptOpen(true)}
                className="block w-full overflow-hidden rounded-xl border border-ink-200 bg-ink-50"
                title="بزرگ‌نمایی تصویر رسید"
              >
                <img
                  src={`/admin/requests/${requestRow.id}/receipt`}
                  alt="تصویر رسید پرداخت"
                  loading="lazy"
                  className="max-h-80 w-full object-contain"
                />
              </button>
              <div className="mt-2 flex items-center justify-between gap-2 text-[0.625rem] text-ink-500">
                <span className="truncate">{requestRow.receiptName ?? "رسید پرداخت"}</span>
                <span className="tabular">
                  {requestRow.receiptSize
                    ? `${toPersianDigits(Math.ceil(requestRow.receiptSize / 1024))} KB`
                    : ""}
                </span>
              </div>
            </div>
          ) : (
            <div className="px-4 py-10 text-center text-[0.6875rem] text-ink-500">
              رسیدی ضمیمه نشده است.
            </div>
          )}
        </Card>
      </div>

      {pending ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="overflow-hidden">
            <CardHeader
              title="تایید و تعیین تاریخ پایان"
              description="تاریخ پایان عضویت را انتخاب کنید؛ پیش‌فرض ۳۰ روز از امروز است."
              icon="check-circle"
            />
            <div className="space-y-3 p-4 sm:p-5">
              <p className="rounded-xl bg-success-50 px-3 py-2 text-[0.6875rem] leading-5 text-success-800">
                با تایید، صندلی {toPersianDigits(requestRow.seatNo)} به این عضو
                اختصاص می‌یابد و کارت عضویت با بارکد دائمی صادر می‌شود.
              </p>
              <Button
                type="button"
                size="lg"
                icon="check"
                className="w-full"
                onClick={() => {
                  setEndDate(
                    renewalDefaultMembershipEnd(today, currentMembershipEnd),
                  );
                  setAmount("");
                  setPaidOn(today);
                  setPaymentNote("");
                  setApproveOpen(true);
                  setError(null);
                }}
              >
                تایید درخواست و تعیین تاریخ پایان
              </Button>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <CardHeader
              title="رد درخواست"
              description="دلیل رد برای عضو نمایش داده می‌شود."
              icon="x"
            />
            <div className="space-y-3 p-4 sm:p-5">
              <Field
                label="دلیل رد"
                htmlFor="adminNote"
                required
                error={
                  rejectFetcher.data && !rejectFetcher.data.ok
                    ? rejectFetcher.data.fieldErrors?.adminNote
                    : undefined
                }
              >
                <Textarea
                  id="adminNote"
                  value={rejectNote}
                  onChange={(event) => setRejectNote(event.target.value)}
                  placeholder="مثلاً تصویر رسید ناخوانا است؛ لطفاً دوباره ارسال کنید."
                  maxLength={300}
                />
              </Field>
              <Button
                type="button"
                variant="danger"
                icon="x"
                loading={rejecting}
                disabled={rejectNote.trim().length < 3}
                onClick={submitReject}
              >
                رد درخواست
              </Button>
            </div>
          </Card>
        </div>
      ) : (
        <Card className="overflow-hidden">
          <CardHeader title="نتیجه بررسی" icon="shield" />
          <div className="grid gap-3 p-4 sm:grid-cols-3 sm:p-5">
            <div className="rounded-xl border border-ink-200 bg-ink-50/60 px-3 py-2.5">
              <p className="text-[0.625rem] text-ink-500">وضعیت</p>
              <p className="mt-0.5 text-xs font-bold text-ink-800">{meta.label}</p>
            </div>
            <div className="rounded-xl border border-ink-200 bg-ink-50/60 px-3 py-2.5">
              <p className="text-[0.625rem] text-ink-500">تاریخ پایان عضویت</p>
              <p className="mt-0.5 text-[0.6875rem] font-bold text-ink-800">
                {membershipEndDateText(requestRow.membershipEnd)}
              </p>
            </div>
            <div className="rounded-xl border border-ink-200 bg-ink-50/60 px-3 py-2.5">
              <p className="text-[0.625rem] text-ink-500">بررسی‌کننده</p>
              <p className="mt-0.5 text-[0.6875rem] font-bold text-ink-800">
                {requestRow.reviewedBy ?? "—"}
                {requestRow.reviewedAt
                  ? ` • ${formatJalali(requestRow.reviewedAt.slice(0, 10))}`
                  : ""}
              </p>
            </div>
          </div>
          {requestRow.adminNote ? (
            <div className="border-t border-ink-100 px-4 py-3 sm:px-5">
              <p className="text-[0.625rem] font-bold text-ink-500">یادداشت مدیر</p>
              <p className="mt-1 text-[0.6875rem] leading-6 text-ink-700">
                {requestRow.adminNote}
              </p>
            </div>
          ) : null}
        </Card>
      )}

      <Modal
        open={approveOpen}
        onClose={() => {
          if (busy) return;
          setApproveOpen(false);
        }}
        title="تعیین تاریخ پایان و ثبت پرداخت"
        description={`${requestRow.firstName} ${requestRow.lastName} — صندلی ${toPersianDigits(requestRow.seatNo)}`}
        busy={busy}
        footer={
          <>
            <DangerHoverButton
              type="button"
              onClick={() => setApproveOpen(false)}
              disabled={busy}
            >
              انصراف
            </DangerHoverButton>
            <Button
              type="button"
              icon="check"
              loading={busy}
              onClick={submitApprove}
            >
              تایید و صدور کارت
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {fetcher.data && !fetcher.data.ok ? (
            <Toast key={toastKey(fetcher.data)} tone="error" position="bottom-left" autoHideMs={7000}>
              {fetcher.data.error}
            </Toast>
          ) : null}
          <div className="space-y-3">
            <Field
              label="تاریخ پایان عضویت"
              required
              error={
                fetcher.data && !fetcher.data.ok
                  ? fetcher.data.fieldErrors?.end
                  : undefined
              }
            >
              <JalaliDatePicker
                value={endDate}
                onChange={setEndDate}
                today={today}
              />
            </Field>
            <p className="text-[0.6875rem] leading-5 text-ink-500">
              عضویت عضو تا این تاریخ فعال است؛ پیش‌فرض ۳۰ روز از امروز است و
              می‌توانید آن را دلخواه تغییر دهید.
            </p>
          </div>

          <div className="space-y-3 border-t border-ink-100 pt-4">
            <p className="text-[0.6875rem] font-bold text-ink-600">
              اطلاعات پرداخت
            </p>
            <p className="text-[0.6875rem] leading-5 text-ink-500">
              با تایید درخواست، این پرداخت در بخش «پرداخت‌ها» ثبت می‌شود.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label="مبلغ پرداختی (تومان)"
                htmlFor="approve-amount"
                required
                error={
                  fetcher.data && !fetcher.data.ok
                    ? fetcher.data.fieldErrors?.amount
                    : undefined
                }
              >
                <MoneyInput
                  id="approve-amount"
                  placeholder="2,000,000"
                  value={amount}
                  onValueChange={setAmount}
                />
              </Field>
              <Field
                label="تاریخ پرداخت"
                required
                error={
                  fetcher.data && !fetcher.data.ok
                    ? fetcher.data.fieldErrors?.paidOn
                    : undefined
                }
              >
                <JalaliDatePicker
                  value={paidOn}
                  onChange={setPaidOn}
                  today={today}
                />
              </Field>
            </div>
            <Field
              label="توضیحات پرداخت"
              htmlFor="approve-payment-note"
              error={
                fetcher.data && !fetcher.data.ok
                  ? fetcher.data.fieldErrors?.note
                  : undefined
              }
            >
              <Textarea
                id="approve-payment-note"
                value={paymentNote}
                onChange={(event) => setPaymentNote(event.target.value)}
                placeholder="مثلاً پرداخت نقدی / شماره پیگیری"
                maxLength={300}
              />
            </Field>
            {amount && parseMoney(amount) > 0 ? (
              <p className="text-[0.6875rem] font-semibold text-success-700">
                مبلغ ثبت‌شده: {formatToman(parseMoney(amount))}
              </p>
            ) : null}
          </div>
        </div>
      </Modal>

      <Modal
        open={receiptOpen}
        onClose={() => setReceiptOpen(false)}
        title="رسید پرداخت"
        description={`${requestRow.firstName} ${requestRow.lastName} — صندلی ${toPersianDigits(requestRow.seatNo)}`}
        size="lg"
      >
        {requestRow.hasReceipt ? (
          <>
            <img
              src={`/admin/requests/${requestRow.id}/receipt`}
              alt="تصویر رسید پرداخت"
              className="max-h-[70vh] w-full rounded-xl bg-ink-50 object-contain"
            />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[0.6875rem] text-ink-500">
              <span className="truncate">{requestRow.receiptName ?? "رسید پرداخت"}</span>
              <a
                href={`/admin/requests/${requestRow.id}/receipt`}
                target="_blank"
                rel="noreferrer"
                className="font-bold text-brand-700 hover:underline"
              >
                باز کردن در تب جدید
              </a>
            </div>
          </>
        ) : (
          <p className="py-8 text-center text-xs text-ink-500">
            رسیدی ضمیمه نشده است.
          </p>
        )}
      </Modal>

      <p className="mt-4 flex items-center gap-1 text-[0.625rem] text-ink-500">
        <Icon name="ticket" className="h-3.5 w-3.5" />
        کارت عضویت پس از تایید، در پنل عضو و صفحه اختصاصی بارکد قابل مشاهده است.
      </p>
    </div>
  );
}
