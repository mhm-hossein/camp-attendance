import type { Route } from "./+types/me.membership";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Link,
  useFetcher,
  useRevalidator,
  useSearchParams,
} from "react-router";
import {
  requireStudent,
  mutationGuard,
  zodFieldErrors,
} from "~/.server/guards";
import { getSettings } from "~/.server/services/settings";
import {
  cancelRegistrationRequest,
  createRegistrationRequest,
  getMembership,
  getTakenSeats,
  listRegistrationRequests,
} from "~/.server/services/registrations";
import { parseReceiptFile } from "~/.server/services/receipts";
import { listTicketsForStudent } from "~/.server/services/support-tickets";
import { getStudentNotifications } from "~/.server/services/notifications";
import { clientIp } from "~/.server/session";
import { consumeRateLimit } from "~/.server/realtime/rate-limit";
import { registrationRequestSchema } from "~/shared/schemas";
import { toAsciiDigits, toPersianDigits } from "~/shared/persian";
import { todayLocalDate, formatJalali } from "~/shared/date";
import {
  membershipEndDateText,
  membershipEndText,
  membershipState,
} from "~/shared/membership";
import { REQUEST_KIND_LABEL, REQUEST_STATUS_META } from "~/shared/registration";
import { SEAT_HALLS, SEAT_SLOTS, hallForSeat } from "~/shared/seat-layout";
import { MAX_RECEIPT_BYTES, MAX_SEAT_NUMBER } from "~/shared/constants";
import type {
  ActionResult,
  AppNotification,
  RegistrationRequestListItem,
  RegistrationRequestStatus,
} from "~/shared/types";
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
  NumericInput,
  PageHeader,
  Progress,
  Steps,
  Toast,
  toastKey,
  cn,
} from "~/components/ui";
import { DangerHoverButton } from "~/components/animations";
import { AuthLayout } from "~/components/auth-layout";
import { Icon } from "~/components/icons";
import { LogoutButton } from "~/components/logout-button";
import { type SeatCell } from "~/components/seat-map";
import { SeatBoard } from "~/components/seat-board";
import { SupportWidget } from "~/components/support-widget";

/**
 * Members may only request real seats in the three study halls. Olympiad seats
 * and numbers outside the workbook can only be assigned by an administrator.
 */
const MEMBER_SEAT_NUMBERS = SEAT_SLOTS.filter(
  (slot) => hallForSeat(slot.seatNo) !== "olympiad",
).map((slot) => slot.seatNo);

/** Shared copy for a hall whose reservation the admin has paused. */
const DISABLED_HALL_MESSAGE =
  "انتخاب صندلی در این سالن موقتاً توسط مدیر محدود شده است.";

/** Shown inline when the typed seat is not part of the halls' seat map. */
const SEAT_NOT_ALLOWED_MESSAGE = "شما مجاز به انتخاب این صندلی نیستید.";

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireStudent(request);
  const settings = await getSettings();
  const [membership, takenSeats, requests, supportTickets, notifications] =
    await Promise.all([
      getMembership(user.studentId),
      getTakenSeats(user.studentId),
      listRegistrationRequests({ studentId: user.studentId }),
      listTicketsForStudent(user.studentId),
      getStudentNotifications(user.studentId),
    ]);
  const today = todayLocalDate(settings.timezone);
  return {
    user,
    membership,
    takenSeats,
    requests,
    supportTickets,
    notifications,
    pending: requests.find((row) => row.status === "pending") ?? null,
    today,
    timezone: settings.timezone,
    disabledHalls: settings.disabledSeatHalls,
    welcome: new URL(request.url).searchParams.get("welcome") === "1",
    newPayment: new URL(request.url).searchParams.get("newPayment") === "1",
    reapply: new URL(request.url).searchParams.get("reapply") === "1",
  };
}

export async function action({ request }: Route.ActionArgs) {
  const user = await requireStudent(request);
  const guard = mutationGuard(request);
  if (guard) return guard;

  const limit = await consumeRateLimit(
    `registration:${user.studentId}:${clientIp(request)}`,
    6,
    10 * 60 * 1000,
  );
  if (!limit.allowed) {
    return {
      ok: false,
      error: "تعداد درخواست‌ها زیاد است. چند دقیقه بعد دوباره تلاش کنید.",
    } satisfies ActionResult;
  }

  const form = await request.formData();
  const intent = String(form.get("intent") ?? "submit");
  if (intent !== "submit" && intent !== "cancel") {
    return { ok: false, error: "درخواست نامعتبر است." } satisfies ActionResult;
  }

  if (intent === "cancel") {
    const id = String(form.get("id") ?? "");
    const result = await cancelRegistrationRequest(
      id,
      user.studentId,
      clientIp(request),
    );
    return result.ok
      ? ({ ok: true, message: "درخواست شما لغو شد." } satisfies ActionResult)
      : ({ ok: false, error: result.error } satisfies ActionResult);
  }

  const parsed = registrationRequestSchema.safeParse({
    seatNo: form.get("seatNo"),
    note: form.get("note") ?? "",
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: "شماره صندلی را درست وارد کنید.",
      fieldErrors: zodFieldErrors(parsed.error),
    } satisfies ActionResult;
  }

  const receipt = await parseReceiptFile(form.get("receipt"));
  if (!receipt.ok) {
    return {
      ok: false,
      error: receipt.error,
      fieldErrors: { receipt: receipt.error },
    } satisfies ActionResult;
  }

  const result = await createRegistrationRequest(
    {
      studentId: user.studentId,
      seatNo: parsed.data.seatNo,
      note: parsed.data.note,
      receipt: receipt.data,
    },
    clientIp(request),
  );

  return result.ok
    ? {
        ok: true,
        message:
          "درخواست شما ثبت شد. پس از بررسی و تایید مدیر، صندلی و اعتبار عضویت شما فعال می‌شود.",
      }
    : {
        ok: false,
        error: result.error,
        fieldErrors: result.field
          ? { [result.field]: result.error }
          : undefined,
      };
}

export function meta() {
  return [{ title: "تمدید عضویت | سرو" }];
}

async function compressImage(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<File> {
  if (file.size <= 700_000) {
    onProgress?.(100);
    return file;
  }
  try {
    const bitmap = await createImageBitmap(file);
    onProgress?.(30);
    const maxSide = 1600;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    onProgress?.(65);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.82),
    );
    onProgress?.(95);
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", {
      type: "image/jpeg",
    });
  } catch {
    return file;
  }
}

export function MembershipPage({
  loaderData,
  standalone = false,
}: {
  loaderData: Route.ComponentProps["loaderData"];
  standalone?: boolean;
}) {
  const {
    membership,
    takenSeats,
    requests,
    supportTickets,
    notifications,
    pending,
    today,
    disabledHalls,
    welcome,
    newPayment,
    reapply,
    user,
  } = loaderData;
  const fetcher = useFetcher<ActionResult>();
  const cancelFetcher = useFetcher<ActionResult>();
  const revalidator = useRevalidator();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const handled = useRef<ActionResult | null>(null);
  const handledCancel = useRef<ActionResult | null>(null);
  const fileJob = useRef(0);
  const previousPendingId = useRef<string | null>(pending?.id ?? null);

  const taken = useMemo(() => new Set(takenSeats), [takenSeats]);
  const [seatNo, setSeatNo] = useState<number | null>(
    membership && membership.seatNo > 0 ? membership.seatNo : null,
  );
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [compressionProgress, setCompressionProgress] = useState(0);
  const [clientError, setClientError] = useState<string | null>(null);
  // Occurrence ids so a repeated identical success message remounts its toast.
  const [success, setSuccess] = useState<{ id: number; text: string } | null>(
    null,
  );
  const toastSeq = useRef(0);
  const [searchParams, setSearchParams] = useSearchParams();
  const [paymentNotice] = useState<string | null>(
    newPayment
      ? "برای ثبت پرداخت جدید، ابتدا صندلی خود را انتخاب کنید و سپس رسید پرداخت را بارگذاری کنید."
      : null,
  );
  // One-shot banners: remember the flag locally, then drop it from the URL so
  // a refresh or a later visit does not replay the notice.
  const [showWelcome, setShowWelcome] = useState(welcome);
  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    let changed = false;
    if (newPayment) {
      next.delete("newPayment");
      changed = true;
    }
    if (welcome) {
      next.delete("welcome");
      changed = true;
    }
    if (changed) setSearchParams(next, { replace: true });
  }, [newPayment, welcome, searchParams, setSearchParams]);
  const [requestedSupportTicketId, setRequestedSupportTicketId] = useState<
    string | null
  >(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [submitted, setSubmitted] = useState<{
    seatNo: number;
    hall: string | null;
  } | null>(null);
  // Status refresh: after an admin approves, the member sees a success toast.
  const [checking, setChecking] = useState(false);
  const [cancelError, setCancelError] = useState<{
    id: number;
    text: string;
  } | null>(null);
  const cancelToastSeq = useRef(0);
  const pendingBeforeRefresh = useRef<string | null>(null);
  const sawLoading = useRef(false);

  const busy = fetcher.state !== "idle";
  const data = fetcher.data;
  const hallName = seatNo
    ? (SEAT_HALLS.find((hall) => hall.id === hallForSeat(seatNo))?.name ?? null)
    : null;

  // The standalone /apply page keeps the member on the renewal screen, so a
  // ticket notification opens the floating support widget instead of
  // navigating to /me/support (which would redirect back to /apply).
  function handleNotificationSelect(item: AppNotification): boolean {
    if (!item.href.startsWith("/me/support?ticket=")) return false;
    const query = item.href.split("?")[1] ?? "";
    const ticketId = new URLSearchParams(query).get("ticket");
    if (!ticketId) return false;
    setRequestedSupportTicketId(ticketId);
    return true;
  }

  function refreshStatus() {
    pendingBeforeRefresh.current = pending?.id ?? null;
    sawLoading.current = false;
    setChecking(true);
    revalidator.revalidate();
  }

  // Wait for the revalidation to actually run (loading → idle) before reading
  // the refreshed request list, so the click's own render does not end it early.
  useEffect(() => {
    if (!checking) return;
    if (revalidator.state === "loading") {
      sawLoading.current = true;
      return;
    }
    if (revalidator.state !== "idle" || !sawLoading.current) return;
    sawLoading.current = false;
    setChecking(false);
    const requestId = pendingBeforeRefresh.current;
    pendingBeforeRefresh.current = null;
    if (!requestId) return;
    const latest = requests.find((row) => row.id === requestId);
    if (!latest || latest.status !== "pending") {
      setSubmitted(null);
    }
    if (latest?.status === "approved") {
      setSuccess({
        id: ++toastSeq.current,
        text: "درخواست شما با موفقیت تایید شد",
      });
    } else if (latest?.status !== "pending") {
      setSuccess(null);
    }
  }, [revalidator.state, checking, requests]);

  // When a pending request disappears from the loader (approved, rejected,
  // cancelled, or removed), the local "submitted" card must not survive as a
  // stale success state. An approval keeps the success toast set above.
  useEffect(() => {
    const previous = previousPendingId.current;
    const current = pending?.id ?? null;
    previousPendingId.current = current;
    if (!previous || previous === current) return;
    setSubmitted(null);
    const resolved = requests.find((row) => row.id === previous);
    if (resolved?.status !== "approved") {
      setSuccess(null);
    }
  }, [pending?.id, requests]);

  useEffect(() => {
    const result = cancelFetcher.data;
    if (!result || result === handledCancel.current) return;
    handledCancel.current = result;
    if (result.ok) {
      setCancelError(null);
      setSubmitted(null);
      setSuccess({
        id: ++toastSeq.current,
        text: result.message ?? "درخواست شما لغو شد.",
      });
      void revalidator.revalidate();
    } else {
      setSuccess(null);
      setCancelError({
        id: ++cancelToastSeq.current,
        text: result.error,
      });
    }
  }, [cancelFetcher.data, revalidator]);

  useEffect(() => {
    if (!data || data === handled.current) return;
    handled.current = data;
    if (data.ok) {
      fileJob.current += 1;
      setCompressing(false);
      setSuccess({
        id: ++toastSeq.current,
        text: data.message ?? "درخواست ثبت شد.",
      });
      if (seatNo) setSubmitted({ seatNo, hall: hallName });
      setNote("");
      setFile(null);
      setPreview(null);
      setClientError(null);
      setCancelError(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      void revalidator.revalidate();
    }
  }, [data, seatNo, hallName, revalidator]);

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  const membershipInfo = membership
    ? membershipState(membership.start, membership.end, today)
    : null;
  // An expired member's seat is released (seatNo becomes 0), but the
  // membership history still exists, so they are renewing rather than new.
  const hasMembershipRecord = Boolean(
    membership && (membership.seatNo > 0 || membership.start || membership.end),
  );
  const hasRejected = requests.some((row) => row.status === "rejected");
  // A rejected member sees the history first. The form shows only after they
  // explicitly ask for a new request, or when no request exists at all.
  const formVisible = !pending && (!standalone || reapply || !hasRejected);
  const showingForm = formVisible && !pending && !submitted;

  const seats = useMemo(() => {
    const map = new Map<number, SeatCell>();
    for (const slot of SEAT_SLOTS) {
      if (
        hallForSeat(slot.seatNo) === "olympiad" &&
        slot.seatNo !== membership?.seatNo
      ) {
        continue;
      }
      if (taken.has(slot.seatNo)) {
        map.set(slot.seatNo, {
          tone: "reserved",
          title: "رزرو شده",
          disabled: true,
        });
      } else {
        map.set(slot.seatNo, {
          tone: "empty",
          title: "آماده انتخاب",
          subtitle:
            membership?.seatNo === slot.seatNo ? "صندلی فعلی شما" : undefined,
        });
      }
    }
    return map;
  }, [taken, membership?.seatNo]);

  async function processFile(selected: File | null) {
    const job = ++fileJob.current;
    setClientError(null);
    if (!selected) {
      setCompressing(false);
      setFile(null);
      setPreview(null);
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(selected.type)) {
      setClientError("فقط تصویر JPG، PNG یا WebP قابل قبول است.");
      setCompressing(false);
      setFile(null);
      setPreview(null);
      return;
    }
    setCompressing(true);
    setCompressionProgress(0);
    const compressed = await compressImage(selected, setCompressionProgress);
    // A newer selection, clearFile, or successful submit invalidated this job.
    if (job !== fileJob.current) return;
    setCompressionProgress(100);
    setCompressing(false);
    if (compressed.size > MAX_RECEIPT_BYTES) {
      setClientError(
        "حجم تصویر بیش از حد مجاز است. تصویر کوچک‌تری انتخاب کنید.",
      );
      setFile(null);
      setPreview(null);
      return;
    }
    setFile(compressed);
    if (preview) URL.revokeObjectURL(preview);
    setPreview(URL.createObjectURL(compressed));
  }

  function onFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    void processFile(event.target.files?.[0] ?? null);
  }

  function onDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (compressing || busy) return;
    void processFile(event.dataTransfer.files?.[0] ?? null);
  }

  function clearFile() {
    fileJob.current += 1;
    setCompressing(false);
    setFile(null);
    setPreview(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function isAllowedSeat(value: number) {
    // Members may pick a real seat from the halls map. Their already assigned
    // seat stays valid so renewals never fail because of an admin-only seat.
    return MEMBER_SEAT_NUMBERS.includes(value) || value === membership?.seatNo;
  }

  function isDisabledHallSeat(value: number) {
    const hall = hallForSeat(value);
    return Boolean(
      hall && disabledHalls.includes(hall) && value !== membership?.seatNo,
    );
  }

  function seatSelectionError(): string | null {
    if (!seatNo || seatNo < 1) {
      return "شماره صندلی را انتخاب یا وارد کنید.";
    }
    if (!isAllowedSeat(seatNo)) return SEAT_NOT_ALLOWED_MESSAGE;
    const seatHall = hallForSeat(seatNo);
    if (
      seatHall &&
      disabledHalls.includes(seatHall) &&
      seatNo !== membership?.seatNo
    ) {
      return DISABLED_HALL_MESSAGE;
    }
    if (taken.has(seatNo)) {
      return "این صندلی رزرو شده است. صندلی دیگری انتخاب کنید.";
    }
    return null;
  }

  function submitRequest(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || compressing) return;
    setClientError(null);
    const issue = seatSelectionError();
    if (issue) {
      setClientError(issue);
      return;
    }
    if (!file || !seatNo) {
      setClientError("تصویر رسید پرداخت را انتخاب کنید.");
      return;
    }
    const form = new FormData();
    form.set("intent", "submit");
    form.set("seatNo", String(seatNo));
    form.set("note", note);
    form.set("receipt", file);
    fetcher.submit(form, { method: "post", encType: "multipart/form-data" });
  }

  const error =
    clientError ??
    (data && !data.ok ? data.error : null) ??
    cancelError?.text ??
    null;
  // Key the toast by the source object: repeating the exact same server error
  // (new fetcher result, same text) must remount the toast. Client errors are
  // cleared at the start of every attempt, so their toast unmounts in between
  // and the plain string is a stable key.
  const errorToastKey = clientError
    ? clientError
    : data && !data.ok
      ? toastKey(data)
      : cancelError
        ? `cancel-${cancelError.id}`
        : null;

  const selectedSeatDisabled = seatNo ? isDisabledHallSeat(seatNo) : false;
  const selectedSeatInvalid = seatNo != null && !isAllowedSeat(seatNo);

  const historyCard = (
    <Card className="overflow-hidden">
      <CardHeader title="سوابق درخواست‌ها" icon="list" />
      {requests.length === 0 ? (
        <EmptyState
          title="درخواستی ثبت نشده است"
          description="با ارسال اولین درخواست، وضعیت آن در این بخش نمایش داده می‌شود."
          icon="ticket"
        />
      ) : (
        <ul className="divide-y divide-ink-100">
          {requests.map((row) => (
            <RequestRow
              key={row.id}
              request={row}
              reapplyHref={
                standalone
                  ? "/apply?reapply=1#membership-form-card"
                  : "#membership-form-card"
              }
            />
          ))}
        </ul>
      )}
    </Card>
  );

  const content = (
    <div>
      {standalone ? (
        pending ? (
          <Alert
            tone="warning"
            title="عضویت شما هنوز تایید نشده است."
            className="mb-4"
          >
            درخواست شما در صف بررسی مدیر است. پس از تایید، عضویت شما فعال
            می‌شود.
          </Alert>
        ) : hasRejected ? (
          <Alert tone="error" title="درخواست شما رد شده است." className="mb-4">
            <p>
              برای ثبت درخواست جدید، روی «ثبت درخواست مجدد» بزنید. سابقه درخواست
              قبلی در بخش «سوابق درخواست‌ها» باقی می‌ماند.
            </p>
            <Link
              to="/apply?reapply=1#membership-form-card"
              className="mt-2 inline-flex items-center gap-1 rounded-lg bg-danger-700 px-3 py-1.5 text-[0.6875rem] font-bold text-white transition hover:bg-danger-800"
            >
              <Icon name="plus" className="h-3.5 w-3.5" />
              ثبت درخواست مجدد
            </Link>
          </Alert>
        ) : membershipInfo?.state === "expired" ? (
          <Alert
            tone="warning"
            title="اعتبار عضویت شما به پایان رسیده است."
            className="mb-4"
          >
            برای تمدید عضویت خود، صندلی مورد نظر را انتخاب کرده و سپس رسید
            پرداخت را بارگذاری نمایید.
          </Alert>
        ) : (
          <Alert tone="info" title="یک قدم تا فعال‌شدن عضویت" className="mb-4">
            صندلی خود را انتخاب کنید و تصویر رسید پرداخت را بارگذاری کنید. پس از
            تایید مدیر وارد پنل عضو می‌شوید.
          </Alert>
        )
      ) : null}
      <PageHeader
        title={hasMembershipRecord ? "تمدید عضویت" : "ثبت نام در کمپ"}
        titleClassName="max-sm:text-[1.25rem] max-sm:leading-7"
        inlineActions
        actions={
          membershipInfo ? (
            <Badge
              tone={
                membershipInfo.state === "active"
                  ? "green"
                  : membershipInfo.state === "expired"
                    ? "red"
                    : "slate"
              }
              dot
              className="max-sm:gap-1 max-sm:px-1.5"
            >
              {membershipInfo.state === "active"
                ? "عضویت فعال"
                : membershipInfo.state === "expired"
                  ? "اعتبار تمام شده"
                  : "در انتظار تعیین اعتبار"}
            </Badge>
          ) : null
        }
      />

      {standalone && (pending || submitted || formVisible) ? (
        <Steps
          steps={["انتخاب صندلی و بارگذاری رسید پرداخت", "تایید مدیر"]}
          current={pending || submitted ? 1 : 0}
          className="mb-4 rounded-xl border border-ink-200 bg-card px-3 py-2.5"
        />
      ) : null}

      {showWelcome ? (
        <Alert
          tone="success"
          className="mb-4"
          dismissible
          onDismiss={() => setShowWelcome(false)}
        >
          حساب شما ساخته شد. نام کاربری و رمز عبور پیش‌فرض شما کد ملی‌تان است؛
          برای امنیت بیشتر از بخش «پروفایل» رمز را عوض کنید. حالا صندلی و رسید
          پرداخت را ثبت کنید.
        </Alert>
      ) : null}

      {paymentNotice ? (
        <Toast
          key="new-payment-notice"
          tone="info"
          position="bottom-left"
          autoHideMs={8000}
        >
          {paymentNotice}
        </Toast>
      ) : null}

      {success ? (
        <Toast
          key={`membership-success-${success.id}`}
          tone="success"
          position="bottom-left"
        >
          {success.text}
        </Toast>
      ) : null}

      {error &&
      error !== DISABLED_HALL_MESSAGE &&
      error !== SEAT_NOT_ALLOWED_MESSAGE ? (
        <Toast
          key={errorToastKey ?? error}
          tone="error"
          position="bottom-left"
          autoHideMs={7000}
        >
          {error}
        </Toast>
      ) : null}

      {!standalone && membership && hasMembershipRecord ? (
        <Card className="mb-4 overflow-hidden">
          <CardHeader title="وضعیت عضویت فعلی" icon="ticket" />
          <div className="grid gap-3 p-4 sm:grid-cols-3 sm:p-5">
            <div className="rounded-xl border border-ink-200 bg-ink-50/60 px-3 py-2.5">
              <p className="text-[0.625rem] text-ink-500">صندلی فعلی</p>
              <p className="text-lg font-extrabold text-ink-900 tabular">
                {membership.seatNo > 0
                  ? toPersianDigits(membership.seatNo)
                  : "—"}
              </p>
            </div>
            <div className="rounded-xl border border-ink-200 bg-ink-50/60 px-3 py-2.5">
              <p className="text-[0.625rem] text-ink-500">تاریخ پایان عضویت</p>
              <p className="mt-0.5 text-[0.6875rem] font-bold text-ink-800">
                {membershipEndDateText(membership.end)}
              </p>
            </div>
            <div className="rounded-xl border border-ink-200 bg-ink-50/60 px-3 py-2.5">
              <p className="text-[0.625rem] text-ink-500">وضعیت</p>
              <p className="mt-0.5 text-[0.6875rem] font-bold text-ink-800">
                {membershipInfo?.state === "active"
                  ? `${toPersianDigits(membershipInfo.daysLeft ?? 0)} روز باقی مانده`
                  : membershipInfo?.state === "expired"
                    ? "اعتبار تمام شده؛ برای تمدید درخواست دهید"
                    : "اعتبار تعیین نشده است"}
              </p>
            </div>
          </div>
        </Card>
      ) : null}

      {submitted ? (
        <Card className="mb-4 overflow-hidden" data-tour-id="membership-main">
          <CardHeader
            title="درخواست ثبت شد"
            description="درخواست شما در صف بررسی مدیر قرار گرفت."
            icon="check-circle"
            action={
              <Badge tone="green" dot>
                ثبت شده
              </Badge>
            }
          />
          <div className="space-y-4 p-4 sm:p-5">
            <div className="flex items-start gap-2.5 rounded-xl border border-success-200 bg-success-50 px-3.5 py-3 text-xs leading-6 text-success-800">
              <Icon name="check-circle" className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                صندلی {toPersianDigits(submitted.seatNo)} —{" "}
                {submitted.hall ?? "سالن نامشخص"} برای بررسی به مدیر ارسال شد.
              </p>
            </div>
            <MembershipTimeline />
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                icon="list"
                loading={checking}
                onClick={refreshStatus}
              >
                به روزرسانی وضعیت
              </Button>
            </div>
          </div>
        </Card>
      ) : pending ? (
        <Card className="mb-4 overflow-hidden" data-tour-id="membership-main">
          <CardHeader
            title="درخواست در انتظار بررسی"
            description="پس از بررسی مدیر، نتیجه در همین صفحه نمایش داده می‌شود."
            icon="clock"
            action={
              <Badge tone="amber" dot>
                در انتظار
              </Badge>
            }
          />
          <div className="space-y-4 p-4 sm:p-5">
            <MembershipTimeline />
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                icon="list"
                loading={checking}
                onClick={refreshStatus}
              >
                به روزرسانی وضعیت
              </Button>
              <DangerHoverButton
                type="button"
                variant="outline"
                size="sm"
                disabled={cancelFetcher.state !== "idle"}
                onClick={() => setCancelOpen(true)}
              >
                <Icon name="x" className="h-4 w-4" />
                لغو درخواست
              </DangerHoverButton>
            </div>
          </div>{" "}
        </Card>
      ) : formVisible ? (
        <div className="mb-4 space-y-4">
          <Card
            id="membership-form-card"
            className="overflow-hidden"
            data-tour-id="membership-main"
          >
            <CardHeader
              title="انتخاب صندلی و بارگذاری رسید پرداخت"
              description="صندلی مورد نظر را انتخاب کنید، شماره صندلی و توضیحات را وارد کرده و تصویر رسید پرداخت را بارگذاری نمایید."
              descriptionClassName="max-sm:hidden"
              icon="seat"
              action={<Badge tone="brand">مرحله ۱ از ۲</Badge>}
              actionClassName="max-sm:hidden"
            />
            <form
              id="membership-form"
              onSubmit={submitRequest}
              className="p-4 sm:p-5"
            >
              <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
                <div
                  className="rounded-xl border border-ink-200 bg-card p-3 sm:p-4"
                  data-tour-id="membership-seats"
                >
                  <SeatBoard
                    seats={seats}
                    selected={seatNo}
                    hiddenHalls={["olympiad"]}
                    disabledHalls={disabledHalls}
                    fluid
                    onSelect={(value) => {
                      setSeatNo((current) =>
                        current === value ? null : value,
                      );
                      setClientError(null);
                    }}
                    legend={[
                      { tone: "empty", label: "آماده انتخاب" },
                      { tone: "reserved", label: "رزرو شده" },
                      { tone: "selected", label: "انتخاب شما" },
                    ]}
                  />
                </div>

                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
                    <Field
                      label="شماره صندلی"
                      htmlFor="seatNo"
                      required
                      error={
                        (data && !data.ok
                          ? data.fieldErrors?.seatNo
                          : undefined) ??
                        (selectedSeatInvalid ||
                        clientError === SEAT_NOT_ALLOWED_MESSAGE
                          ? SEAT_NOT_ALLOWED_MESSAGE
                          : selectedSeatDisabled ||
                              clientError === DISABLED_HALL_MESSAGE
                            ? DISABLED_HALL_MESSAGE
                            : undefined)
                      }
                    >
                      <NumericInput
                        id="seatNo"
                        name="seatNo"
                        maxLength={4}
                        value={seatNo ?? ""}
                        onChange={(event) => {
                          const raw = toAsciiDigits(event.target.value).replace(
                            /\D/g,
                            "",
                          );
                          const value = Number(raw);
                          setSeatNo(
                            raw !== "" && Number.isFinite(value) && value > 0
                              ? value
                              : null,
                          );
                          setClientError(null);
                        }}
                        required
                      />
                    </Field>

                    <Field label="توضیحات (اختیاری)" htmlFor="note">
                      <Input
                        id="note"
                        name="note"
                        value={note}
                        onChange={(event) => setNote(event.target.value)}
                        placeholder="مثلا : پرداخت شهریه دی ماه"
                        maxLength={300}
                      />
                    </Field>
                  </div>

                  <div data-tour-id="membership-receipt">
                    <Field
                      label="تصویر رسید پرداخت"
                      htmlFor="receipt"
                      required
                      error={
                        clientError?.includes("تصویر") ||
                        clientError?.includes("حجم")
                          ? clientError
                          : data && !data.ok
                            ? data.fieldErrors?.receipt
                            : undefined
                      }
                      hint="JPG، PNG یا WebP — حداکثر ۱ مگابایت (تصویرهای بزرگ در مرورگر فشرده می‌شوند)"
                    >
                      <div
                        onDragOver={(event) => {
                          event.preventDefault();
                          if (!compressing && !busy) setDragging(true);
                        }}
                        onDragLeave={() => setDragging(false)}
                        onDrop={onDrop}
                        className={`rounded-xl border border-dashed p-2 transition ${
                          dragging
                            ? "border-brand-500 bg-brand-50"
                            : "border-ink-300 bg-ink-50/60"
                        }`}
                      >
                        <input
                          ref={fileInputRef}
                          id="receipt"
                          name="receipt"
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={onFileChange}
                          className="sr-only"
                        />
                        {!preview ? (
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={compressing || busy}
                            className="flex w-full flex-col items-center gap-1.5 rounded-lg px-3 py-4 text-center transition-colors hover:bg-ink-50 disabled:opacity-60"
                          >
                            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-100 text-brand-700">
                              <Icon name="clipboard" className="h-4.5 w-4.5" />
                            </span>
                            <span className="text-xs font-bold text-ink-700">
                              انتخاب تصویر رسید
                            </span>
                            <span className="text-[0.625rem] text-ink-500">
                              برای انتخاب کلیک کنید یا فایل را اینجا رها کنید.
                            </span>
                          </button>
                        ) : null}
                      </div>
                    </Field>
                  </div>

                  {compressing ? (
                    <Progress
                      value={compressionProgress}
                      label="در حال فشرده‌سازی تصویر…"
                      showValue
                      size="sm"
                      className="mt-2"
                    />
                  ) : null}

                  {preview ? (
                    <div className="flex items-start gap-3 rounded-xl border border-ink-200 bg-card p-2.5">
                      <img
                        src={preview}
                        alt="پیش‌نمایش رسید پرداخت"
                        className="h-20 w-20 rounded-lg object-cover ring-1 ring-ink-200"
                      />
                      <div className="min-w-0 text-[0.6875rem] text-ink-600">
                        <p className="truncate font-bold text-ink-800">
                          {file?.name}
                        </p>
                        <p className="mt-1 tabular">
                          {toPersianDigits(Math.ceil((file?.size ?? 0) / 1024))}{" "}
                          کیلوبایت
                        </p>
                        <div className="mt-2 flex flex-wrap gap-3">
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={compressing || busy}
                            className="text-[0.625rem] font-bold text-brand-700 hover:underline disabled:opacity-50"
                          >
                            جایگزینی رسید
                          </button>
                          <button
                            type="button"
                            onClick={clearFile}
                            disabled={compressing || busy}
                            className="text-[0.625rem] font-bold text-danger-600 hover:underline disabled:opacity-50"
                          >
                            حذف رسید
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  <p className="rounded-xl border border-warning-200 bg-warning-50 px-3 py-2.5 text-[0.6875rem] leading-6 text-warning-800">
                    پس از ارسال، درخواست در وضعیت «در انتظار بررسی» قرار می‌گیرد
                    و تا تایید مدیر، عضویت فعال و صندلی قابل استفاده نمی‌شود.
                  </p>

                  <Button
                    type="submit"
                    size="lg"
                    className="w-full"
                    loading={busy || compressing}
                    disabled={
                      compressing ||
                      !file ||
                      !seatNo ||
                      selectedSeatDisabled ||
                      selectedSeatInvalid
                    }
                    icon="check"
                  >
                    ارسال درخواست برای بررسی
                  </Button>
                  {requests.length > 0 ? historyCard : null}
                </div>
              </div>
            </form>
          </Card>
        </div>
      ) : null}

      {!showingForm && standalone && requests.length > 0 ? (
        <div className="mb-4">{historyCard}</div>
      ) : null}

      {!showingForm && !standalone ? historyCard : null}

      <ConfirmDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="لغو درخواست عضویت"
        description="درخواست در انتظار بررسی حذف می‌شود و می‌توانید بعداً درخواست تازه‌ای ثبت کنید."
        confirmLabel="لغو درخواست"
        tone="danger"
        loading={cancelFetcher.state !== "idle"}
        onConfirm={() => {
          if (!pending) return;
          setCancelError(null);
          cancelFetcher.submit(
            { intent: "cancel", id: pending.id },
            { method: "post" },
          );
          setCancelOpen(false);
        }}
      >
        <p className="rounded-xl border border-danger-200 bg-danger-50 px-3 py-2.5 text-[0.6875rem] leading-6 text-danger-800">
          پس از لغو، این درخواست در سوابق با وضعیت «لغوشده» می‌ماند و صندلی
          درخواستی آزاد می‌شود.
        </p>
      </ConfirmDialog>
    </div>
  );

  // The pending step is a full page outside the portal, so on phones the way
  // out of the session also sits at the bottom of the request list.
  const mobileLogout = (
    <div className="mt-4 rounded-2xl border border-ink-200 bg-card p-4 sm:hidden">
      <p className="text-[0.6875rem] font-bold text-ink-800">
        خارج شدن از حساب کاربری
      </p>
      <p className="mt-1 text-[0.625rem] leading-5 text-ink-500">
        برای ورود با حساب دیگر یا تحویل دستگاه، از حساب خود خارج شوید.
      </p>
      <LogoutButton
        className="mt-3"
        buttonClassName="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-ink-300 bg-card px-3 text-xs font-bold text-ink-700 transition-colors hover:border-danger-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cypress-600"
        label="خروج از حساب کاربری"
      />
    </div>
  );

  return standalone ? (
    <AuthLayout
      aside={false}
      notifications={notifications}
      notificationKey={`student:${user.studentId}`}
      onNotificationSelect={handleNotificationSelect}
      account={{
        name: `${user.firstName} ${user.lastName}`,
        role: "student",
        meta:
          user.seatNo > 0
            ? `صندلی ${toPersianDigits(user.seatNo)}`
            : membershipInfo?.state === "expired"
              ? "اعتبار تمام شده"
              : "در انتظار تایید",
      }}
    >
      {content}
      {mobileLogout}
      <SupportWidget
        tickets={supportTickets}
        action="/apply"
        requestedTicketId={requestedSupportTicketId}
        onRequestedTicketHandled={() => setRequestedSupportTicketId(null)}
      />
    </AuthLayout>
  ) : (
    content
  );
}

export default MembershipPage;

function InfoItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-ink-200 bg-ink-50/60 px-3 py-2.5">
      <p className="text-[0.625rem] text-ink-500">{label}</p>
      <p className="mt-0.5 text-xs font-bold text-ink-800 tabular">{value}</p>
    </div>
  );
}

function RequestRow({
  request,
  reapplyHref,
}: {
  request: RegistrationRequestListItem;
  reapplyHref: string;
}) {
  const meta = REQUEST_STATUS_META[request.status];
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
      <div>
        <p className="text-xs font-bold text-ink-800">
          {REQUEST_KIND_LABEL[request.kind]} — صندلی{" "}
          {toPersianDigits(request.seatNo)}
        </p>
        <p className="mt-0.5 text-[0.625rem] text-ink-500">
          {formatJalali(request.createdAt.slice(0, 10), "weekday")}
          {request.membershipEnd
            ? ` • ${membershipEndText(request.membershipEnd)}`
            : ""}
        </p>
        {request.adminNote ? (
          <p className="mt-1 text-[0.625rem] leading-5 text-ink-500">
            یادداشت مدیر: {request.adminNote}
          </p>
        ) : null}
        {request.status === "rejected" ? (
          <Link
            to={reapplyHref}
            className="mt-2 inline-flex text-[0.625rem] font-bold text-brand-700 hover:underline"
          >
            ثبت درخواست مجدد
          </Link>
        ) : null}
      </div>
      <Badge tone={meta.tone} dot>
        {meta.label}
      </Badge>
    </li>
  );
}

function MembershipTimeline() {
  const steps = [
    { label: "ثبت درخواست", state: "done" },
    { label: "بررسی توسط مدیر", state: "current" },
    { label: "فعالسازی صندلی و صدور کارت", state: "upcoming" },
  ] as const;
  return (
    <ol className="space-y-3">
      {steps.map((step, index) => (
        <li key={step.label} className="flex items-start gap-3">
          <span
            className={cn(
              "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[0.625rem] font-bold ring-1 ring-inset",
              step.state === "done"
                ? "bg-success-700 text-white ring-success-700"
                : step.state === "current"
                  ? "bg-warning-100 text-warning-800 ring-warning-300"
                  : "bg-ink-50 text-ink-500 ring-ink-200",
            )}
          >
            <span aria-hidden="true">{index + 1}</span>
          </span>
          <div className="min-w-0">
            <p
              className={cn(
                "text-xs font-bold",
                step.state === "upcoming" ? "text-ink-500" : "text-ink-800",
              )}
            >
              {step.label}
            </p>
            <p className="mt-0.5 text-[0.6875rem] leading-5 text-ink-500">
              {step.state === "done"
                ? "درخواست شما با موفقیت ثبت شد."
                : step.state === "current"
                  ? "قدم بعدی: منتظر بمانید تا مدیر درخواست شما را بررسی کند."
                  : "پس از تایید، صندلی و کارت عضویت شما فعال میشود."}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
