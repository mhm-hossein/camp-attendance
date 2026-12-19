import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { formatJalali, localTimeString } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import type { ActionResult } from "~/shared/types";
import { Alert, Button, Field, Modal, Toast, cn } from "./ui";
import { Icon } from "./icons";
import { TimeInput24 } from "./time-input-24";

export type QuickAttendanceStudent = {
  id: string;
  firstName: string;
  lastName: string;
};

/**
 * Quick punch dialog used by the admin dashboard and the member detail page.
 *
 * Instead of silently stamping "now", it lets the admin pick between the
 * current moment and a manual time. When the member is already inside, the
 * recorded entry is shown and only the exit is edited.
 */
export function QuickAttendanceModal({
  open,
  onClose,
  student,
  date,
  timeZone,
  openSession,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  student: QuickAttendanceStudent | null;
  date: string;
  timeZone: string;
  openSession?: { id: string; entryTime: string } | null;
  onDone?: () => void;
}) {
  const fetcher = useFetcher<ActionResult>();
  const busy = fetcher.state !== "idle";
  // Snapshot the session when the dialog opens. After a successful submit the
  // route loaders revalidate while the dialog is still closing; without the
  // snapshot a freshly created entry would turn this same dialog into the exit
  // form before it disappears.
  const sessionRef = useRef<{ id: string; entryTime: string } | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current) {
    sessionRef.current = openSession ?? null;
  }
  wasOpen.current = open;
  const activeSession = open ? sessionRef.current : null;
  const isExit = Boolean(activeSession);
  const [result, setResult] = useState<ActionResult | null>(null);
  const awaiting = useRef(false);
  const baseline = useRef<ActionResult | undefined>(undefined);

  const [mode, setMode] = useState<"now" | "manual">("now");
  const [entryTime, setEntryTime] = useState("08:00");
  const [exitTime, setExitTime] = useState("");
  const [currentTime, setCurrentTime] = useState("");

  useEffect(() => {
    if (!open) return;
    const now = localTimeString(new Date(), timeZone);
    const session = sessionRef.current;
    setMode("now");
    setCurrentTime(now);
    setEntryTime(session ? session.entryTime : now);
    setExitTime(session ? now : "");
    setResult(null);
    awaiting.current = false;
  }, [open, student?.id, timeZone]);

  useEffect(() => {
    if (!awaiting.current) return;
    const data = fetcher.data;
    if (fetcher.state !== "idle" || !data || data === baseline.current) return;
    awaiting.current = false;
    setResult(data);
    if (data.ok) {
      onClose();
      onDone?.();
    }
  }, [fetcher.state, fetcher.data, onDone, onClose]);

  if (!student) return null;
  const studentId = student.id;

  function submit() {
    if (busy) return;
    if (activeSession && mode === "manual" && !exitTime.trim()) {
      setResult({ ok: false, error: "ساعت خروج را وارد کنید." });
      return;
    }
    awaiting.current = true;
    baseline.current = fetcher.data;
    setResult(null);
    if (activeSession) {
      if (mode === "now") {
        fetcher.submit(
          {
            intent: "update",
            id: activeSession.id,
            entryTime: activeSession.entryTime,
            // Empty exitTime plus exitNow lets the server stamp its own clock.
            exitTime: "",
            exitNow: "1",
          },
          { method: "post", action: "/admin/attendance" },
        );
      } else {
        fetcher.submit(
          {
            intent: "update",
            id: activeSession.id,
            entryTime: activeSession.entryTime,
            exitTime: exitTime.trim(),
          },
          { method: "post", action: "/admin/attendance" },
        );
      }
      return;
    }
    fetcher.submit(
      {
        intent: "create",
        studentId,
        date,
        entryTime: mode === "now" ? "" : entryTime,
        exitTime: mode === "manual" ? exitTime.trim() : "",
      },
      { method: "post", action: "/admin/attendance" },
    );
  }

  const error = result && !result.ok ? result.error : null;

  return (
    <Modal
      open={open}
      onClose={() => {
        if (busy) return;
        onClose();
      }}
      title={isExit ? "ثبت خروج" : "ثبت حضور"}
      description={`${student.firstName} ${student.lastName} — ${formatJalali(date, "weekday")}`}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            انصراف
          </Button>
          <Button
            type="button"
            icon="check"
            loading={busy}
            onClick={submit}
          >
            {isExit ? "ثبت خروج" : "ثبت حضور"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {isExit && activeSession ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-ink-200 bg-ink-50/60 px-3 py-2.5">
            <div>
              <p className="text-[0.625rem] text-ink-500">ساعت ورود ثبت‌شده</p>
              <p className="mt-0.5 text-sm font-extrabold text-ink-800 tabular">
                {toPersianDigits(activeSession.entryTime)}
              </p>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-card text-success-600 ring-1 ring-ink-200">
              <Icon name="login" className="h-4 w-4" />
            </span>
          </div>
        ) : null}

        <div>
          <p className="mb-1.5 text-[0.625rem] font-semibold text-ink-500">
            {isExit ? "زمان خروج" : "زمان ورود"}
          </p>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-ink-100 p-1 ring-1 ring-ink-200/70">
            <button
              type="button"
              aria-pressed={mode === "now"}
              onClick={() => setMode("now")}
              className={cn(
                "rounded-lg px-3 py-1.5 text-[0.6875rem] font-bold transition",
                mode === "now"
                  ? "bg-brand-700 text-white shadow-sm ring-1 ring-brand-700/30 dark:bg-brand-500 dark:text-brand-950 dark:ring-brand-300/40"
                  : "text-ink-500 hover:bg-ink-50 hover:text-ink-800",
              )}
            >
              زمان حال
            </button>
            <button
              type="button"
              aria-pressed={mode === "manual"}
              onClick={() => setMode("manual")}
              className={cn(
                "rounded-lg px-3 py-1.5 text-[0.6875rem] font-bold transition",
                mode === "manual"
                  ? "bg-brand-700 text-white shadow-sm ring-1 ring-brand-700/30 dark:bg-brand-500 dark:text-brand-950 dark:ring-brand-300/40"
                  : "text-ink-500 hover:bg-ink-50 hover:text-ink-800",
              )}
            >
              زمان دستی
            </button>
          </div>
        </div>

        {mode === "now" ? (
          <div className="flex items-center gap-3 rounded-xl border border-brand-200 bg-brand-50 px-3 py-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-card text-brand-700 ring-1 ring-brand-200">
              <Icon name="clock" className="h-4 w-4" />
            </span>
            <div>
              <p className="text-[0.625rem] text-brand-700">زمان لحظه ثبت</p>
              <p className="mt-0.5 text-sm font-extrabold text-brand-900 tabular">
                {toPersianDigits(currentTime)}
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {!isExit ? (
              <Field label="ساعت ورود" htmlFor="quick-entry" required>
                <TimeInput24
                  id="quick-entry"
                  value={entryTime}
                  onChange={setEntryTime}
                  ariaLabel="ساعت ورود"
                />
              </Field>
            ) : null}
            <Field
              label={isExit ? "ساعت خروج" : "ساعت خروج (اختیاری)"}
              htmlFor="quick-exit"
              hint={isExit ? undefined : "اگر خالی بماند، فقط ورود ثبت می‌شود."}
            >
              {isExit || exitTime ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <TimeInput24
                    id="quick-exit"
                    value={exitTime}
                    onChange={setExitTime}
                    ariaLabel="ساعت خروج"
                  />
                  {!isExit ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => setExitTime("")}
                    >
                      پاک کردن
                    </Button>
                  ) : null}
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  icon="plus"
                  onClick={() => setExitTime(currentTime)}
                >
                  افزودن خروج
                </Button>
              )}
            </Field>
          </div>
        )}

        <p className="text-[0.625rem] leading-5 text-ink-500">
          {isExit
            ? "ساعت خروج باید بعد از ساعت ورود باشد. پس از ثبت، عضو از فهرست حاضران خارج می‌شود."
            : "در حالت «زمان حال»، زمان لحظه ذخیره ثبت می‌شود. برای ثبت زمان دیگر، «زمان دستی» را انتخاب کن."}
        </p>

        {error ? (
          <Toast key={error} tone="error" position="bottom-left" autoHideMs={7000}>
            {error}
          </Toast>
        ) : null}
      </div>
    </Modal>
  );
}
