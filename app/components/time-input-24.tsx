import { useEffect, useRef, useState } from "react";
import { toAsciiDigits, toPersianDigits } from "~/shared/persian";
import { cn } from "./ui/cn";

/** بزرگ‌ترین مقدار مجاز برای بخش ساعت (۲۴ یعنی پایان روز). */
export const MAX_CLOCK_HOUR = 24;
export const MAX_CLOCK_MINUTE = 59;

function split(value: string): [string, string] {
  const [hour = "", minute = ""] = toAsciiDigits(value || "").split(":");
  return [
    hour.replace(/\D/g, "").slice(0, 2),
    minute.replace(/\D/g, "").slice(0, 2),
  ];
}

function pad(value: string): string {
  return value.padStart(2, "0");
}

/** فقط رقم می‌پذیرد و مقدار را از سقف تعیین‌شده بیشتر نمی‌کند. */
function sanitize(raw: string, max: number): string {
  const digits = toAsciiDigits(raw).replace(/\D/g, "").slice(0, 2);
  if (!digits) return "";
  return Number(digits) > max ? String(max) : digits;
}

function normalize(value: string): string {
  const [hour, minute] = split(value);
  const nextHour = hour === "" ? "00" : pad(hour);
  const nextMinute =
    nextHour === "24" ? "00" : minute === "" ? "00" : pad(minute);
  return `${nextHour}:${nextMinute}`;
}

const inputClass =
  "h-11 w-14 rounded-xl border border-ink-300 bg-card text-center text-base font-extrabold tabular text-ink-900 outline-none transition-colors placeholder:text-sm placeholder:font-medium placeholder:text-ink-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15 disabled:cursor-not-allowed disabled:border-ink-200 disabled:bg-ink-50 disabled:text-ink-400 sm:w-16";
const compactInputClass =
  "h-10 w-9 rounded-xl border border-ink-300 bg-card text-center text-sm font-extrabold tabular text-ink-900 outline-none transition-colors placeholder:text-xs placeholder:font-medium placeholder:text-ink-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15 disabled:cursor-not-allowed disabled:border-ink-200 disabled:bg-ink-50 disabled:text-ink-400 sm:h-11 sm:w-16 sm:text-base";

/**
 * ورودی ساعت ۲۴ ساعته با دو کادر مستقل و بزرگ برای ساعت و دقیقه.
 * ساعت بین ۰ تا ۲۴ و دقیقه بین ۰ تا ۵۹؛ با پر شدن دو رقم ساعت، فوکوس خودکار
 * به کادر دقیقه می‌رود.
 */
export function TimeInput24({
  value,
  onChange,
  id,
  name,
  disabled,
  ariaLabel = "ساعت",
  compact = false,
}: {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  /** When set, a hidden input posts the current "HH:MM" value inside a form. */
  name?: string;
  disabled?: boolean;
  ariaLabel?: string;
  /** Tighter mobile fields with the hour/minute captions reserved for desktop. */
  compact?: boolean;
}) {
  const [hour, setHour] = useState(() => split(value)[0]);
  const [minute, setMinute] = useState(() => split(value)[1]);
  const lastEmitted = useRef(value);
  const hourValue = useRef(hour);
  const minuteValue = useRef(minute);
  const minuteRef = useRef<HTMLInputElement | null>(null);

  const setParts = (nextHour: string, nextMinute: string) => {
    hourValue.current = nextHour;
    minuteValue.current = nextHour === "24" ? "00" : nextMinute;
    setHour(nextHour);
    setMinute(nextHour === "24" ? "00" : nextMinute);
  };

  // همگام‌سازی با تغییر مقدار از بیرون (مثلاً «افزودن خروج» یا بازنشانی فرم).
  useEffect(() => {
    if (value === lastEmitted.current) return;
    const [nextHour, nextMinute] = split(value);
    setParts(nextHour, nextHour === "24" ? "00" : nextMinute);
    lastEmitted.current = value;
  }, [value]);

  const commit = (nextHour: string, nextMinute: string) => {
    const safeMinute = nextHour === "24" ? "00" : nextMinute;
    const next = normalize(`${nextHour}:${safeMinute}`);
    lastEmitted.current = next;
    onChange(next);
  };

  const changeHour = (raw: string) => {
    if (raw.includes(":")) {
      // چسباندن یک زمان کامل مثل «14:30»
      const [rawHour, rawMinute] = raw.split(":");
      const nextHour = sanitize(rawHour ?? "", MAX_CLOCK_HOUR);
      const nextMinute =
        nextHour === "24" ? "00" : sanitize(rawMinute ?? "", MAX_CLOCK_MINUTE);
      setParts(nextHour, nextMinute);
      commit(nextHour, nextMinute);
      return;
    }

    const nextHour = sanitize(raw, MAX_CLOCK_HOUR);
    const nextMinute = nextHour === "24" ? "00" : minuteValue.current;
    setParts(nextHour, nextMinute);
    commit(nextHour, nextMinute);

    if (nextHour.length === 2 && nextHour !== "24") {
      minuteRef.current?.focus();
      minuteRef.current?.select();
    }
  };

  const changeMinute = (raw: string) => {
    if (hourValue.current === "24") return;
    const nextMinute = sanitize(raw, MAX_CLOCK_MINUTE);
    setParts(hourValue.current, nextMinute);
    commit(hourValue.current, nextMinute);
  };

  const blurHour = (raw: string) => {
    const nextHour = pad(sanitize(raw, MAX_CLOCK_HOUR) || "00");
    const nextMinute =
      nextHour === "24"
        ? "00"
        : minuteValue.current === ""
          ? "00"
          : pad(minuteValue.current);
    setParts(nextHour, nextMinute);
    commit(nextHour, nextMinute);
  };

  const blurMinute = (raw: string) => {
    const currentHour =
      hourValue.current === "" ? "00" : pad(hourValue.current);
    if (currentHour === "24") {
      setParts("24", "00");
      commit("24", "00");
      return;
    }
    const nextMinute = pad(sanitize(raw, MAX_CLOCK_MINUTE) || "00");
    setParts(currentHour, nextMinute);
    commit(currentHour, nextMinute);
  };

  const fieldId = id ?? (name ? `${name}-hour` : undefined);

  return (
    <div
      dir="ltr"
      role="group"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex",
        compact ? "items-center gap-1 sm:items-end sm:gap-1.5" : "items-end gap-1.5",
      )}
    >
      {name ? (
        <input type="hidden" name={name} value={normalize(value)} />
      ) : null}
      <label className="flex flex-col items-center gap-1">
        <span
          className={cn(
            "text-[0.625rem] font-semibold text-ink-500",
            compact && "hidden sm:block",
          )}
        >
          ساعت
        </span>
        <input
          id={fieldId}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          pattern="[0-9۰-۹٠-٩]*"
          maxLength={2}
          value={toPersianDigits(hour)}
          placeholder="۰۰"
          disabled={disabled}
          aria-label={`${ariaLabel} — ساعت (۰ تا ۲۴)`}
          onChange={(event) => changeHour(event.target.value)}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={(event) => blurHour(event.target.value)}
          className={compact ? compactInputClass : inputClass}
        />
      </label>
      <span
        aria-hidden="true"
        className={cn(
          "flex items-center font-black text-ink-400",
          compact ? "h-10 text-base sm:h-11 sm:text-lg" : "h-11 text-lg",
        )}
      >
        :
      </span>
      <label className="flex flex-col items-center gap-1">
        <span
          className={cn(
            "text-[0.625rem] font-semibold text-ink-500",
            compact && "hidden sm:block",
          )}
        >
          دقیقه
        </span>
        <input
          ref={minuteRef}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          pattern="[0-9۰-۹٠-٩]*"
          maxLength={2}
          value={toPersianDigits(minute)}
          placeholder="۰۰"
          disabled={disabled || hour === "24"}
          aria-label={`${ariaLabel} — دقیقه (۰ تا ۵۹)`}
          onChange={(event) => changeMinute(event.target.value)}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={(event) => blurMinute(event.target.value)}
          className={compact ? compactInputClass : inputClass}
        />
      </label>
    </div>
  );
}
