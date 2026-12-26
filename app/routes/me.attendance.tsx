import type { Route } from "./+types/me.attendance";
import { useEffect, useRef, useState } from "react";
import { useFetcher, useSearchParams } from "react-router";
import {
  requireStudent,
  mutationGuard,
  fail,
  readJson,
} from "~/.server/guards";
import {
  getTodayForStudent,
  punchStudent,
} from "~/.server/services/attendance";
import { getSettings } from "~/.server/services/settings";
import { punchSchema } from "~/shared/schemas";
import type {
  AttendanceState,
  ActionResult,
  PunchAction,
} from "~/shared/types";
import { formatJalali, formatClockFa, localTimeString } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import {
  ACTION_LABELS,
  isWithinWorkHours,
  nextActionLabel,
} from "~/shared/attendance";
import { clockToMinutes } from "~/shared/time";
import { TodayTimeline } from "~/components/attendance";
import { TimeInput24 } from "~/components/time-input-24";
import {
  Alert,
  Badge,
  Card,
  CardHeader,
  MobileStatTable,
  Modal,
  PageHeader,
  Stat,
  Toast,
} from "~/components/ui";
import { Icon } from "~/components/icons";
import { DangerHoverButton, RippleButton } from "~/components/animations";

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireStudent(request);
  const today = await getTodayForStudent(user.studentId);
  return { user, today };
}

export async function action({ request }: Route.ActionArgs) {
  const user = await requireStudent(request);
  const guard = mutationGuard(request);
  if (guard) return guard;

  const body = await readJson(request);
  const parsed = punchSchema.safeParse(body);
  if (!parsed.success) return fail("درخواست نامعتبر است.");

  const result = await punchStudent(
    user.studentId,
    parsed.data.action,
    parsed.data.time || undefined,
  );
  if (!result.ok) {
    const settings = await getSettings();
    return {
      ok: false as const,
      error: result.error,
      state: result.state,
      date: result.date,
      timeZone: settings.timezone,
    };
  }

  return {
    ok: true as const,
    state: result.data.state,
    date: result.data.date,
    timeZone: result.data.timeZone,
    already: result.data.already,
    message: result.data.already
      ? "این عمل قبلاً ثبت شده است."
      : result.data.state.pendingAction
        ? `${ACTION_LABELS[parsed.data.action as PunchAction]} ثبت شد و در انتظار تایید مدیر است.`
        : `${ACTION_LABELS[parsed.data.action as PunchAction]} با موفقیت ثبت شد.`,
  };
}

export function meta() {
  return [{ title: "ثبت حضور | سرو" }];
}

type PunchResponse = ActionResult & {
  state?: AttendanceState;
  date?: string;
  timeZone?: string;
  already?: boolean;
};

function currentTimeInZone(timeZone: string): string {
  return localTimeString(new Date(), timeZone);
}

export default function StudentAttendance({
  loaderData,
}: Route.ComponentProps) {
  const { today } = loaderData;
  const fetcher = useFetcher<PunchResponse>();
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState(today.state);
  const [message, setMessage] = useState<{
    tone: "success" | "error" | "info";
    text: string;
    id: number;
  } | null>(null);
  const [modalAction, setModalAction] = useState<PunchAction | null>(null);
  const [manual, setManual] = useState(false);
  const [time, setTime] = useState("");
  // Occurrence ids make repeated identical validation errors remount their
  // toast instead of inheriting the hidden state of the previous one.
  const [error, setError] = useState<{ id: number; text: string } | null>(null);
  const errorSeq = useRef(0);
  const showError = (text: string) =>
    setError({ id: ++errorSeq.current, text });
  const sending = fetcher.state !== "idle";

  const { timeZone, workDay } = today;
  const nowTime = currentTimeInZone(timeZone);
  const currentTimeAllowed =
    workDay.enabled && isWithinWorkHours(workDay, nowTime);
  // A closed day accepts no member punch at all, not even a manual time.
  const dayClosed = !workDay.enabled;

  function showMessage(tone: "success" | "error" | "info", text: string) {
    setMessage({ tone, text, id: Date.now() });
  }

  useEffect(() => {
    const data = fetcher.data;
    if (!data) return;
    if (data.state) setState(data.state);
    if (data.ok) {
      showMessage("success", data.message ?? "ثبت شد.");
      setModalAction(null);
      setError(null);
    } else {
      showError(data.error);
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
    const now = currentTimeInZone(timeZone);
    setError(null);
    // On an active day every self-service punch must land inside the working
    // window, so outside it the manual picker is pre-selected and still
    // validated against the same window.
    const canUseCurrentTime =
      workDay.enabled && isWithinWorkHours(workDay, now);
    setManual(!canUseCurrentTime);
    setTime(now);
    setModalAction(action);
  }

  useEffect(() => {
    const focus = params.get("focus");
    if (focus !== "entry" && focus !== "exit") return;
    const action = focus === "entry" ? entryAction : exitAction;
    if (action) openPunch(action);
    const next = new URLSearchParams(params);
    next.delete("focus");
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  function validatePunch(action: PunchAction, chosen: string): string | null {
    const label = action.startsWith("entry") ? "ورود" : "خروج";
    if (!workDay.enabled) {
      return "کمپ مطالعاتی در این روز فعال نیست؛ ثبت ورود و خروج بسته است.";
    }
    if (action.startsWith("entry") && chosen === "24:00") {
      return "ساعت ورود نمی‌تواند ۲۴:۰۰ باشد.";
    }
    if (!isWithinWorkHours(workDay, chosen)) {
      return `زمان ${label} باید داخل بازه ساعت کاری (${toPersianDigits(workDay.start)} تا ${toPersianDigits(workDay.end)}) باشد.`;
    }
    if (
      manual &&
      clockToMinutes(chosen) > clockToMinutes(currentTimeInZone(timeZone))
    ) {
      return "زمان دستی نمی‌تواند بعد از زمان فعلی باشد.";
    }

    const chosenMinutes = clockToMinutes(chosen);
    const compareWith = (value: string | null, message: string) => {
      if (
        value &&
        chosenMinutes <= clockToMinutes(localTimeString(value, timeZone))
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

  function submitPunch() {
    if (!modalAction || sending) return;
    const chosen = manual ? time : currentTimeInZone(timeZone);
    const clientError = validatePunch(modalAction, chosen);
    if (clientError) {
      showError(clientError);
      return;
    }
    setError(null);
    fetcher.submit(
      {
        action: modalAction,
        time: manual ? chosen : "",
      },
      { method: "post", encType: "application/json" },
    );
  }

  const actionLabel = modalAction
    ? modalAction.startsWith("entry")
      ? "ورود"
      : "خروج"
    : "";

  return (
    <div>
      <PageHeader
        eyebrow={formatJalali(today.date, "weekday")}
        title="ثبت ورود و خروج"
        actions={
          <Badge
            tone={
              state.pendingAction
                ? "amber"
                : state.completed
                  ? "green"
                  : state.entry1
                    ? "amber"
                    : "slate"
            }
            dot
          >
            {state.pendingAction
              ? "در انتظار تایید مدیر"
              : state.completed
                ? "ثبت امروز تکمیل شده"
                : `مرحله بعد: ${nextActionLabel(state.nextAction)}`}
          </Badge>
        }
      />

      {workDay.enabled ? (
        <Alert tone="info" className="mb-4" dismissible>
          ساعت کاری امروز: {toPersianDigits(workDay.start)} تا{" "}
          {toPersianDigits(workDay.end)}
        </Alert>
      ) : (
        <Alert tone="warning" className="mb-4" title="امروز روز فعال کمپ نیست">
          در روزهای غیرفعال امکان ثبت ورود و خروج وجود ندارد. در روزهای فعال
          می‌توانید حضور خود را ثبت کنید.
        </Alert>
      )}

      {state.pendingAction ? (
        <Alert tone="warning" className="mb-4">
          ثبت {state.pendingAction.startsWith("entry") ? "ورود" : "خروج"} شما در
          انتظار تایید مدیر است و پس از تایید در فهرست حاضران نمایش داده می‌شود.
        </Alert>
      ) : null}

      {state.completed && !state.pendingAction ? (
        <Alert tone="info" className="mb-4">
          تعداد دفعات مجاز شما برای ثبت ورود یا خروج در این روز به پایان رسیده
          است.
        </Alert>
      ) : null}

      {message ? (
        <Toast
          key={message.id}
          tone={message.tone}
          position="bottom-left"
          autoHideMs={6000}
        >
          {message.text}
        </Toast>
      ) : null}

      <div className="flex flex-col gap-4">
      {/* Phones lead with the punch buttons so the primary action is above
          the fold; desktop keeps the timeline first. */}
      <Card className="order-2 md:order-1" data-tour-id="punch-timeline">
        <CardHeader title="وضعیت حضور امروز" icon="clock" />
        <div className="p-4 sm:p-5">
          <TodayTimeline state={state} timeZone={timeZone} />
        </div>
      </Card>

      <div
        className="order-1 grid gap-3 sm:grid-cols-2 md:order-2"
        data-tour-id="punch-actions"
      >
        <div className="rounded-2xl border border-ink-200 bg-card p-3.5 shadow-card sm:p-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-cypress-50 text-cypress-700 ring-1 ring-inset ring-cypress-100">
              <Icon name="check-circle" className="h-[1.125rem] w-[1.125rem]" />
            </span>
            <div>
              <p className="text-sm font-extrabold text-ink-900">ثبت ورود</p>
              <p className="text-[0.625rem] text-ink-500 tabular">
                {state.entry1
                  ? `آخرین ورود: ${formatClockFa(state.entry2 ?? state.entry1, timeZone)}`
                  : "بدون ورود"}
              </p>
            </div>
          </div>
          <RippleButton
            type="button"
            onClick={() => entryAction && openPunch(entryAction)}
            disabled={!entryAction || dayClosed}
            variant="success"
            className="mt-3 w-full"
            size="lg"
          >
            ثبت ورود
          </RippleButton>
        </div>

        <div className="rounded-2xl border border-ink-200 bg-card p-3.5 shadow-card sm:p-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-100">
              <Icon name="logout" className="h-[1.125rem] w-[1.125rem]" />
            </span>
            <div>
              <p className="text-sm font-extrabold text-ink-900">ثبت خروج</p>
              <p className="text-[0.625rem] text-ink-500 tabular">
                {state.exit1
                  ? `آخرین خروج: ${formatClockFa(state.exit2 ?? state.exit1, timeZone)}`
                  : "بدون خروج"}
              </p>
            </div>
          </div>
          <RippleButton
            type="button"
            onClick={() => exitAction && openPunch(exitAction)}
            disabled={!exitAction || dayClosed}
            variant="primary"
            className="mt-3 w-full"
            size="lg"
          >
            ثبت خروج
          </RippleButton>
        </div>
      </div>

      <MobileStatTable
        layout="grid"
        className="order-3"
        items={[
          {
            label: "ورود اول",
            value: state.entry1 ? formatClockFa(state.entry1, timeZone) : "—",
          },
          {
            label: "خروج اول",
            value: state.exit1 ? formatClockFa(state.exit1, timeZone) : "—",
          },
          {
            label: "ورود دوم",
            value: state.entry2 ? formatClockFa(state.entry2, timeZone) : "—",
          },
          {
            label: "خروج دوم",
            value: state.exit2 ? formatClockFa(state.exit2, timeZone) : "—",
          },
        ]}
      />
      <div className="order-3 hidden grid-cols-4 gap-3 md:grid">
        <Stat
          label="ورود"
          value={state.entry1 ? formatClockFa(state.entry1, timeZone) : "—"}
          icon="clock"
        />
        <Stat
          label="خروج"
          value={state.exit1 ? formatClockFa(state.exit1, timeZone) : "—"}
          icon="logout"
          tone="red"
        />
        <Stat
          label="ورود"
          value={state.entry2 ? formatClockFa(state.entry2, timeZone) : "—"}
          icon="clock"
          tone="green"
        />
        <Stat
          label="خروج"
          value={state.exit2 ? formatClockFa(state.exit2, timeZone) : "—"}
          icon="logout"
          tone="amber"
        />
      </div>
      </div>

      <Modal
        open={modalAction !== null}
        onClose={() => {
          if (sending) return;
          setModalAction(null);
          setError(null);
        }}
        title={`ثبت ${actionLabel}`}
        footer={
          <>
            <DangerHoverButton
              type="button"
              onClick={() => setModalAction(null)}
              disabled={sending}
            >
              انصراف
            </DangerHoverButton>
            <RippleButton
              type="button"
              variant={modalAction?.startsWith("entry") ? "success" : "danger"}
              loading={sending}
              disabled={dayClosed}
              onClick={submitPunch}
            >
              ثبت {actionLabel}
            </RippleButton>
          </>
        }
      >
        <div className="space-y-4">
          {error ? (
            <Toast
              key={`punch-error-${error.id}`}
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
                  ? "rounded-lg border-2 border-brand-500 bg-brand-50 px-3 py-3 text-center disabled:cursor-not-allowed disabled:opacity-50"
                  : "rounded-lg border border-ink-200 bg-card px-3 py-3 text-center hover:border-brand-300 disabled:cursor-not-allowed disabled:opacity-50"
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
                  زمان {actionLabel} را انتخاب کنید
                </span>
                <TimeInput24
                  value={time}
                  onChange={(value) => {
                    setTime(value);
                    setError(null);
                  }}
                  disabled={sending}
                  ariaLabel={`زمان ${actionLabel}`}
                />
              </div>
              <p className="mt-2 text-[0.625rem] text-ink-500">
                قالب ۲۴ ساعته است؛ مثال: {toPersianDigits("14:30")}
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-ink-200 bg-ink-50/50 p-3 text-center">
              <p className="text-xs text-ink-600">
                زمان {actionLabel} شما در لحظه ثبت:{" "}
                <span className="font-extrabold text-ink-900 tabular">
                  {toPersianDigits(nowTime)}
                </span>
              </p>
            </div>
          )}

          {workDay.enabled ? (
            <Alert tone="info">
              ثبت با «زمان فعلی» و «ورود دستی زمان» فقط داخل بازه ساعت کاری (
              {toPersianDigits(workDay.start)} تا {toPersianDigits(workDay.end)}
              ) ممکن است.
            </Alert>
          ) : (
            <Alert tone="warning">
              امروز روز فعال کمپ نیست و ثبت ورود و خروج بسته است.
            </Alert>
          )}
        </div>
      </Modal>
    </div>
  );
}
