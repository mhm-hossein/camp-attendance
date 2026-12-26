import type { Route } from "./+types/pass.$token";
import { useEffect, useRef, useState } from "react";
import { Link, useFetcher } from "react-router";
import { getStudentByCardToken } from "~/.server/services/registrations";
import { getSettings } from "~/.server/services/settings";
import {
  getTodayForStudent,
  punchStudent,
} from "~/.server/services/attendance";
import { clientIp, getSessionUser } from "~/.server/session";
import { consumeRateLimit } from "~/.server/realtime/rate-limit";
import { mutationGuard, readJson } from "~/.server/guards";
import { punchSchema } from "~/shared/schemas";
import { ACTION_LABELS, isWithinWorkHours } from "~/shared/attendance";
import { clockToMinutes } from "~/shared/time";
import { formatJalali, localTimeString } from "~/shared/date";
import { membershipState, membershipStatusText } from "~/shared/membership";
import { toPersianDigits } from "~/shared/persian";
import type { AttendanceState, PunchAction } from "~/shared/types";
import { canPunchPass, resolvePassAccess } from "~/shared/pass-access";
import { releaseExpiredSeats } from "~/.server/services/membership-seats";
import { TodayTimeline } from "~/components/attendance";
import {
  Alert,
  Button,
  Card,
  Modal,
  Toast,
  buttonClass,
} from "~/components/ui";
import { DangerHoverButton } from "~/components/animations";
import { Icon } from "~/components/icons";
import { BrandLogo } from "~/components/shell";
import { UserMenu } from "~/components/user-menu";
import { TimeInput24 } from "~/components/time-input-24";

/**
 * Who is allowed to punch from `/pass/:token`.
 *
 * The page used to be fully public: the token printed on the card was the only
 * credential. Now the browser session decides what the visitor may do, so a
 * leaked `pass` link is no longer enough to record attendance for someone else.
 * The rule itself lives in `~/shared/pass-access` so it is unit tested and is
 * applied identically by the loader and the action below.
 */
type PassDeniedInfo = {
  reason: "guest" | "other";
  viewerName: string | null;
  viewerPassToken: string | null;
};

type PassGranted = {
  access: "admin" | "self";
  adminName: string | null;
  /** Who is signed in and viewing the panel (drives the header dropdown). */
  viewer: { role: "admin" | "student"; name: string };
  student: {
    firstName: string;
    lastName: string;
    seatNo: number;
    membershipStart: string | null;
    membershipEnd: string | null;
  };
  today: Awaited<ReturnType<typeof getTodayForStudent>>;
  membership: ReturnType<typeof membershipState>;
};

type PassLoaderResult =
  | {
      campName: string;
      token: string;
      denied: PassDeniedInfo;
      granted: null;
    }
  | {
      campName: string;
      token: string;
      denied: null;
      granted: PassGranted;
    };

export async function loader({
  request,
  params,
}: Route.LoaderArgs): Promise<PassLoaderResult> {
  const limit = await consumeRateLimit(
    `pass:view:${clientIp(request)}`,
    90,
    60_000,
  );
  if (!limit.allowed) {
    throw new Response("تعداد درخواست‌ها زیاد است. کمی بعد دوباره تلاش کنید.", {
      status: 429,
    });
  }

  await releaseExpiredSeats();
  const student = await getStudentByCardToken(params.token);
  if (!student) {
    throw new Response("کارت عضویت پیدا نشد", { status: 404 });
  }

  const [settings, viewer] = await Promise.all([
    getSettings(),
    getSessionUser(request),
  ]);
  const access = resolvePassAccess(viewer, student.id);

  if (!canPunchPass(access)) {
    return {
      campName: settings.campName,
      token: student.cardToken,
      denied: {
        reason: access,
        // Used by the denied screen: a member signed in as someone else is
        // sent to their own pass page instead of being left with a dead end.
        viewerName:
          viewer?.role === "student"
            ? `${viewer.firstName} ${viewer.lastName}`
            : viewer?.role === "admin"
              ? viewer.displayName
              : null,
        viewerPassToken: viewer?.role === "student" ? viewer.cardToken : null,
      },
      granted: null,
    };
  }

  const today = await getTodayForStudent(student.id);
  const membership = membershipState(
    student.membershipStart,
    student.membershipEnd,
    today.date,
  );
  return {
    campName: settings.campName,
    token: student.cardToken,
    denied: null,
    granted: {
      access,
      adminName: viewer?.role === "admin" ? viewer.displayName : null,
      viewer: {
        role: viewer?.role === "admin" ? "admin" : "student",
        name:
          viewer?.role === "admin"
            ? viewer.displayName
            : viewer?.role === "student"
              ? `${viewer.firstName} ${viewer.lastName}`
              : `${student.firstName} ${student.lastName}`,
      },
      student: {
        firstName: student.firstName,
        lastName: student.lastName,
        seatNo: student.seatNo,
        membershipStart: student.membershipStart,
        membershipEnd: student.membershipEnd,
      },
      today,
      membership,
    },
  };
}

function currentTimeInZone(timeZone: string): string {
  return localTimeString(new Date(), timeZone);
}

type PunchResponse = {
  ok: boolean;
  error?: string;
  message?: string;
  state?: AttendanceState;
  date?: string;
  timeZone?: string;
  already?: boolean;
};

export async function action({ request, params }: Route.ActionArgs) {
  const ipLimit = await consumeRateLimit(
    `pass-action:${clientIp(request)}`,
    60,
    60_000,
  );
  if (!ipLimit.allowed) {
    return {
      ok: false,
      error: "تعداد درخواست‌ها زیاد است. کمی بعد دوباره تلاش کنید.",
    } satisfies PunchResponse;
  }
  await releaseExpiredSeats();
  const student = await getStudentByCardToken(params.token);
  if (!student) {
    return {
      ok: false,
      error: "کارت عضویت معتبر نیست.",
    } satisfies PunchResponse;
  }
  const guard = mutationGuard(request);
  if (guard) return guard;

  // The same audience check as the loader runs here as well; a hand-made POST
  // must not be able to punch on behalf of another member.
  const viewer = await getSessionUser(request);
  const access = resolvePassAccess(viewer, student.id);
  if (!canPunchPass(access)) {
    if (access === "guest") {
      return {
        ok: false,
        error: "برای ثبت ورود و خروج ابتدا وارد حساب کاربری خود شوید.",
      } satisfies PunchResponse;
    }
    return {
      ok: false,
      error: "شما به این صفحه دسترسی ندارید.",
    } satisfies PunchResponse;
  }

  const limit = await consumeRateLimit(
    `pass:${student.id}:${clientIp(request)}`,
    20,
    60_000,
  );
  if (!limit.allowed) {
    return {
      ok: false,
      error: "تعداد درخواست‌ها زیاد است. کمی بعد دوباره تلاش کنید.",
    } satisfies PunchResponse;
  }

  const body = await readJson(request);
  const parsed = punchSchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, error: "درخواست نامعتبر است." } satisfies PunchResponse;
  }

  const result = await punchStudent(
    student.id,
    parsed.data.action,
    parsed.data.time || undefined,
    { byAdmin: access === "admin" },
  );
  if (!result.ok) {
    return {
      ok: false,
      error: result.error,
      state: result.state,
      date: result.date,
    } satisfies PunchResponse;
  }

  const label = ACTION_LABELS[parsed.data.action as PunchAction];
  return {
    ok: true,
    state: result.data.state,
    date: result.data.date,
    timeZone: result.data.timeZone,
    already: result.data.already,
    message: result.data.already
      ? "این عمل قبلاً ثبت شده است."
      : result.data.state.pendingAction
        ? `${label} ثبت شد و در انتظار تایید مدیر است.`
        : access === "admin"
          ? `${label} برای ${student.firstName} ${student.lastName} ثبت و تایید شد.`
          : `${label} با موفقیت ثبت شد.`,
  } satisfies PunchResponse;
}

export function meta() {
  return [
    { title: "ثبت سریع حضور | سرو" },
    // The URL contains the member's permanent card token: keep it out of
    // search engines and link previews.
    { name: "robots", content: "noindex, nofollow" },
  ];
}

export default function PassPage({ loaderData }: Route.ComponentProps) {
  if (!loaderData.granted) {
    return (
      <PassDenied
        info={loaderData.denied}
        campName={loaderData.campName}
        token={loaderData.token}
      />
    );
  }
  return <PassPanel data={loaderData.granted} campName={loaderData.campName} />;
}

/**
 * Shown when the session does not match the card owner. Deliberately does not
 * reveal the owner's name, seat or attendance state.
 */
function PassDenied({
  info,
  campName,
  token,
}: {
  info: PassDeniedInfo;
  campName: string;
  token: string;
}) {
  const isGuest = info.reason === "guest";
  const title = "شما به این صفحه دسترسی ندارید";
  return (
    <div className="min-h-screen bg-ink-100">
      <header className="border-b border-ink-200 bg-card">
        <div className="mx-auto flex w-full max-w-2xl items-center gap-2 px-4 py-3 sm:max-w-3xl sm:px-6 lg:max-w-4xl">
          <Link
            to="/"
            aria-label="بازگشت به صفحه اصلی"
            className="shrink-0 rounded-lg transition hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
          >
            <BrandLogo compact />
          </Link>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="break-words text-[0.6875rem] font-extrabold leading-4 text-ink-800">
              {campName}
            </p>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-xl px-4 py-8 sm:px-6">
        <Card className="overflow-hidden">
          <div className="flex items-center gap-3 bg-danger-600 px-4 py-5 text-white">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25">
              <Icon name="lock" className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="text-base font-black leading-6">{title}</p>
              <p className="mt-0.5 text-[0.625rem] font-semibold text-danger-100">
                صفحه ثبت سریع هر عضو اختصاصی است
              </p>
            </div>
          </div>

          <div className="space-y-4 p-4 sm:p-6">
            <p className="text-xs leading-6 text-ink-600">
              {isGuest ? (
                <></>
              ) : (
                <>
                  شما با حساب
                  {info.viewerName ? (
                    <span className="font-extrabold text-ink-900">
                      {" «"}
                      {info.viewerName}
                      {"» "}
                    </span>
                  ) : (
                    " دیگری "
                  )}
                  وارد شده‌اید؛ این صفحه مخصوص عضو دیگری است و امکان ثبت ورود و
                  خروج برای او وجود ندارد.
                </>
              )}
            </p>

            <Alert tone="info">
              دسترسی به صفحه ثبت سریع هر کاربر فقط از طریق حساب خود کاربر و یا
              حساب ادمین امکان پذیر است.
            </Alert>

            <div className="flex flex-col gap-2 sm:flex-row">
              {isGuest ? (
                <Link
                  to={`/login?next=${encodeURIComponent(`/pass/${token}`)}`}
                  className={buttonClass({ variant: "primary", size: "lg" })}
                >
                  <Icon name="login" className="h-4 w-4" />
                  ورود به حساب کاربری
                </Link>
              ) : info.viewerPassToken ? (
                <Link
                  to={`/pass/${info.viewerPassToken}`}
                  className={buttonClass({ variant: "primary", size: "lg" })}
                >
                  <Icon name="ticket" className="h-4 w-4" />
                  صفحه ثبت سریع خودم
                </Link>
              ) : null}
              <Link
                to="/"
                aria-label="بازگشت به صفحه اصلی"
                title="بازگشت به صفحه اصلی"
                className={buttonClass({
                  variant: "outline",
                  size: "lg",
                  className: "aspect-square px-0",
                })}
              >
                <Icon name="arrow-left" className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </Card>
      </main>
    </div>
  );
}

function PassPanel({
  data,
  campName,
}: {
  data: PassGranted;
  campName: string;
}) {
  const { student, today, membership } = data;
  const byAdmin = data.access === "admin";
  const fetcher = useFetcher<PunchResponse>();
  const [state, setState] = useState(today.state);
  const [modalAction, setModalAction] = useState<PunchAction | null>(null);
  const [manual, setManual] = useState(false);
  const [manualTime, setManualTime] = useState(
    currentTimeInZone(today.timeZone),
  );
  const [error, setError] = useState<{ id: number; text: string } | null>(null);
  const errorSeq = useRef(0);
  const showError = (text: string) =>
    setError({ id: ++errorSeq.current, text });
  const [message, setMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const sending = fetcher.state !== "idle";
  const nowTime = currentTimeInZone(today.timeZone);
  // An admin standing at the desk decides when a punch is valid; the working
  // hours window only guards self-service punches.
  const currentTimeAllowed =
    byAdmin ||
    (today.workDay.enabled && isWithinWorkHours(today.workDay, nowTime));
  // Members cannot record anything on a day the camp is closed — manual times
  // included. Only the admin view keeps the buttons alive.
  const dayClosed = !byAdmin && !today.workDay.enabled;

  useEffect(() => {
    const payload = fetcher.data;
    if (!payload) return;
    if (payload.state) setState(payload.state);
    if (payload.ok) {
      setMessage({ tone: "success", text: payload.message ?? "ثبت شد." });
      setModalAction(null);
      setError(null);
      setManual(false);
    } else {
      // The punch dialog stays open with its own error toast; a second,
      // identical message toast in the card below would just duplicate it.
      showError(payload.error ?? "ثبت نشد.");
    }
  }, [fetcher.data]);

  useEffect(() => {
    setState(today.state);
  }, [today.state]);

  const entryAction: PunchAction | null =
    state.nextAction === "entry1" || state.nextAction === "entry2"
      ? state.nextAction
      : null;
  const exitAction: PunchAction | null =
    state.nextAction === "exit1" || state.nextAction === "exit2"
      ? state.nextAction
      : null;

  function openPunch(action: PunchAction) {
    if (dayClosed) return;
    setMessage(null);
    setError(null);
    setManual(!currentTimeAllowed);
    setManualTime(nowTime);
    setModalAction(action);
  }

  function closePunch() {
    if (sending) return;
    setModalAction(null);
    setError(null);
  }

  function validatePunch(action: PunchAction, chosen: string): string | null {
    const label = action.startsWith("entry") ? "ورود" : "خروج";
    if (!byAdmin && !today.workDay.enabled) {
      return "کمپ مطالعاتی در این روز فعال نیست؛ ثبت ورود و خروج بسته است.";
    }
    if (action.startsWith("entry") && chosen === "24:00") {
      return "ساعت ورود نمی‌تواند ۲۴:۰۰ باشد.";
    }
    if (!byAdmin && !isWithinWorkHours(today.workDay, chosen)) {
      return manual
        ? `زمان ${label} باید داخل بازه ساعت کاری (${toPersianDigits(today.workDay.start)} تا ${toPersianDigits(today.workDay.end)}) باشد.`
        : `زمان ${label} با زمان فعلی باید داخل بازه ساعت کاری (${toPersianDigits(today.workDay.start)} تا ${toPersianDigits(today.workDay.end)}) باشد.`;
    }
    if (
      clockToMinutes(chosen) > clockToMinutes(currentTimeInZone(today.timeZone))
    ) {
      return "زمان ثبت نمی‌تواند بعد از زمان فعلی باشد.";
    }

    const chosenMinutes = clockToMinutes(chosen);
    const compareWith = (value: string | null, message: string) => {
      if (
        value &&
        chosenMinutes <= clockToMinutes(localTimeString(value, today.timeZone))
      ) {
        return message;
      }
      return null;
    };
    if (action === "exit1" && state.entry1) {
      return compareWith(state.entry1, "ساعت خروج باید بعد از ساعت ورود باشد.");
    }
    if (action === "entry2" && state.exit1) {
      return compareWith(
        state.exit1,
        "ساعت ورود مجدد باید بعد از خروج قبلی باشد.",
      );
    }
    if (action === "exit2" && state.entry2) {
      return compareWith(state.entry2, "ساعت خروج باید بعد از ساعت ورود باشد.");
    }
    return null;
  }

  function punch() {
    if (!modalAction || sending) return;
    // "Now" is intentionally submitted empty so the server resolves it from
    // its own clock (an admin at the desk never depends on the browser clock).
    // Only a manual time is validated and sent explicitly here; the server
    // repeats all checks for every request.
    if (manual) {
      const problem = validatePunch(modalAction, manualTime);
      if (problem) {
        showError(problem);
        return;
      }
    }
    setError(null);
    setMessage(null);
    fetcher.submit(
      {
        action: modalAction,
        time: manual ? manualTime : "",
      },
      { method: "post", encType: "application/json" },
    );
  }

  const expired = membership.state === "expired";

  function punchModal(action: PunchAction) {
    const isEntry = action.startsWith("entry");
    const label = isEntry ? "ورود" : "خروج";
    return (
      <Modal
        open={modalAction === action}
        onClose={closePunch}
        title={"ثبت " + label}
        description={
          "مرحله بعد: " + label + " — " + formatJalali(today.date, "weekday")
        }
        footer={
          <>
            <DangerHoverButton
              type="button"
              onClick={closePunch}
              disabled={sending}
            >
              انصراف
            </DangerHoverButton>
            <Button
              type="button"
              variant={isEntry ? "success" : "danger"}
              loading={sending}
              disabled={dayClosed}
              onClick={punch}
            >
              ثبت {label}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {byAdmin ? (
            <Alert tone="info">
              شما با حساب مدیر وارد شده‌اید؛ ثبت شما برای این عضو بلافاصله تایید
              می‌شود و محدودیت ساعت کاری برای ثبت مدیر اعمال نمی‌شود.
            </Alert>
          ) : today.workDay.enabled ? (
            <Alert tone="info">
              ثبت با «زمان فعلی» و «ورود دستی زمان» فقط داخل بازه ساعت کاری (
              {toPersianDigits(today.workDay.start)} تا{" "}
              {toPersianDigits(today.workDay.end)}) ممکن است.
            </Alert>
          ) : (
            <Alert tone="warning">
              امروز روز فعال کمپ نیست و ثبت ورود و خروج بسته است.
            </Alert>
          )}

          {error ? (
            <Toast
              key={`pass-error-${error.id}`}
              tone="error"
              position="bottom-left"
              autoHideMs={7000}
            >
              {error.text}
            </Toast>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                if (!currentTimeAllowed) return;
                setManual(false);
                setError(null);
              }}
              disabled={!currentTimeAllowed}
              title={
                currentTimeAllowed
                  ? undefined
                  : "زمان فعلی خارج از بازه ساعت کاری است."
              }
              aria-pressed={!manual}
              className={
                !manual
                  ? "rounded-xl border-2 border-brand-500 bg-brand-50 px-3 py-3 text-center disabled:cursor-not-allowed disabled:opacity-50"
                  : "rounded-xl border border-ink-200 bg-card px-3 py-3 text-center hover:border-brand-300 disabled:cursor-not-allowed disabled:opacity-50"
              }
            >
              <span className="block text-xs font-bold text-ink-800">
                زمان فعلی
              </span>
              <span className="mt-1 block text-sm font-extrabold text-brand-700 tabular">
                {toPersianDigits(nowTime)}
              </span>
              {!currentTimeAllowed ? (
                <span className="mt-0.5 block text-[0.625rem] text-danger-500">
                  خارج از بازه مجاز
                </span>
              ) : null}
            </button>
            <button
              type="button"
              onClick={() => {
                if (dayClosed) return;
                setManual(true);
                setError(null);
              }}
              disabled={dayClosed}
              aria-pressed={manual}
              className={
                manual
                  ? "rounded-xl border-2 border-brand-500 bg-brand-50 px-3 py-3 text-center disabled:cursor-not-allowed disabled:opacity-50"
                  : "rounded-xl border border-ink-200 bg-card px-3 py-3 text-center hover:border-brand-300 disabled:cursor-not-allowed disabled:opacity-50"
              }
            >
              <span className="block text-xs font-bold text-ink-800">
                ورود دستی زمان
              </span>
              <span className="mt-1 block text-[0.6875rem] text-ink-500">
                انتخاب ساعت ۲۴ ساعته
              </span>
            </button>
          </div>
          {manual ? (
            <div className="rounded-xl border border-ink-200 bg-ink-50/50 p-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-ink-700">
                  زمان {label} را انتخاب کنید
                </span>
                <TimeInput24
                  value={manualTime}
                  onChange={(value) => {
                    setManualTime(value);
                    setError(null);
                  }}
                  ariaLabel={"زمان " + label}
                />
              </div>
              <p className="mt-2 text-[0.625rem] text-ink-500">
                قالب ۲۴ ساعته است؛ زمان باید داخل بازه ساعت کاری امروز باشد؛
                مثال: {toPersianDigits("14:30")}
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-ink-200 bg-ink-50/50 p-3 text-center text-xs text-ink-600">
              زمان {label} شما در لحظه ثبت:{" "}
              <span className="font-extrabold text-ink-900 tabular">
                {toPersianDigits(currentTimeInZone(today.timeZone))}
              </span>
            </div>
          )}
        </div>
      </Modal>
    );
  }

  return (
    <div className="min-h-screen bg-ink-100">
      <header className="border-b border-ink-200 bg-card">
        <div className="mx-auto flex w-full max-w-2xl items-center gap-2 px-4 py-3 sm:max-w-3xl sm:px-6 lg:max-w-4xl">
          <Link
            to="/"
            aria-label="بازگشت به صفحه اصلی"
            className="shrink-0 rounded-lg transition hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
          >
            <BrandLogo compact />
          </Link>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="break-words text-[0.6875rem] font-extrabold leading-4 text-ink-800">
              {campName}
            </p>
          </div>
          <UserMenu
            role={data.viewer.role}
            name={data.viewer.name}
            meta={
              byAdmin
                ? "پنل مدیریت"
                : student.seatNo > 0
                  ? `صندلی ${toPersianDigits(student.seatNo)}`
                  : "بدون صندلی"
            }
          />
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl px-4 py-5 sm:max-w-3xl sm:px-6 sm:py-8 lg:max-w-4xl">
        {byAdmin ? (
          <Alert tone="info" className="mb-3">
            <span className="flex flex-wrap items-center gap-1.5">
              <Icon name="shield" className="h-4 w-4" />
              این صفحه را به‌عنوان مدیر باز کرده‌اید
              {data.adminName ? (
                <span className="font-extrabold">({data.adminName})</span>
              ) : null}
              ؛ ورود و خروجی که ثبت کنید بدون نیاز به تایید نهایی می‌شود.
            </span>
          </Alert>
        ) : null}

        <Card className="overflow-hidden">
          <div className="relative bg-brand-700 px-4 py-4 text-white">
            <div className="relative flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="break-words text-base font-black leading-6">
                  {student.firstName} {student.lastName}
                </p>
                <p className="mt-0.5 text-[0.625rem] font-semibold text-brand-200">
                  {formatJalali(today.date, "weekday")}
                </p>
              </div>
              <div className="shrink-0 rounded-xl bg-white/15 px-3 py-1.5 text-center ring-1 ring-white/25">
                <p className="text-[0.5rem] text-brand-200">صندلی</p>
                <p className="text-lg font-black leading-6 tabular">
                  {student.seatNo > 0 ? toPersianDigits(student.seatNo) : "—"}
                </p>
              </div>
            </div>
            <p className="mt-3 inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[0.5625rem] font-semibold ring-1 ring-white/20">
              <Icon name="ticket" className="h-3 w-3" />
              {membershipStatusText(
                student.membershipStart,
                student.membershipEnd,
                today.date,
              )}
            </p>
          </div>

          <div className="space-y-3 p-4">
            {expired ? (
              <Alert tone="error">
                اعتبار عضویت شما به پایان رسیده است. برای تمدید به پنل خود
                مراجعه کنید.
              </Alert>
            ) : null}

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

            {state.pendingAction ? (
              <Alert tone="warning">
                ثبت {state.pendingAction.startsWith("entry") ? "ورود" : "خروج"}{" "}
                {byAdmin ? "این عضو" : "شما"} در انتظار تایید مدیر است و پس از
                تایید در فهرست حاضران نمایش داده می‌شود.
              </Alert>
            ) : null}

            <TodayTimeline state={state} timeZone={today.timeZone} />

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => entryAction && openPunch(entryAction)}
                disabled={!entryAction || sending || expired || dayClosed}
                className="flex h-16 flex-col items-center justify-center gap-1 rounded-lg bg-success-600 text-white transition hover:bg-success-700 disabled:cursor-not-allowed disabled:bg-ink-200 disabled:text-ink-500"
              >
                <Icon name="clock" className="h-5 w-5" />
                <span className="text-sm font-extrabold">ثبت ورود</span>
              </button>
              <button
                type="button"
                onClick={() => exitAction && openPunch(exitAction)}
                disabled={!exitAction || sending || expired || dayClosed}
                className="flex h-16 flex-col items-center justify-center gap-1 rounded-lg bg-danger-600 text-white transition hover:bg-danger-700 disabled:cursor-not-allowed disabled:bg-ink-200 disabled:text-ink-500"
              >
                <Icon name="logout" className="h-5 w-5" />
                <span className="text-sm font-extrabold">ثبت خروج</span>
              </button>
            </div>

            {dayClosed ? (
              <Alert tone="warning">
                امروز روز فعال کمپ نیست؛ ثبت ورود و خروج بسته است.
              </Alert>
            ) : null}

            {sending ? (
              <p className="text-center text-[0.6875rem] font-semibold text-brand-700">
                در حال ثبت…
              </p>
            ) : state.completed ? (
              <p className="text-center text-[0.6875rem] font-semibold text-success-700">
                تعداد دفعات مجاز {byAdmin ? "این عضو" : "شما"} برای ثبت ورود یا
                خروج در این روز به پایان رسیده است
              </p>
            ) : null}
          </div>
        </Card>

        {entryAction ? punchModal(entryAction) : null}
        {exitAction ? punchModal(exitAction) : null}
      </main>
    </div>
  );
}
