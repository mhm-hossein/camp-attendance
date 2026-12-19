import type { HTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "../icons";
import type { Tone } from "./badge";
import { cn } from "./cn";

export function Card({
  className,
  children,
  ...rest
}: {
  className?: string;
  children: ReactNode;
} & HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-ink-200 bg-card text-card-foreground shadow-card",
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: IconName;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-100 px-4 py-4 sm:px-5">
      <div className="flex min-w-0 items-center gap-3">
        {icon ? (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
            <Icon name={icon} className="h-[1.125rem] w-[1.125rem]" />
          </span>
        ) : null}
        <div className="min-w-0">
          <h2 className="text-[0.9375rem] font-bold leading-6 text-ink-900">
            {title}
          </h2>
          {description ? (
            <p className="mt-0.5 text-xs leading-5 text-ink-500">{description}</p>
          ) : null}
        </div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

const STAT_TONES: Record<Tone, { icon: string; bar: string }> = {
  brand: { icon: "bg-brand-50 text-brand-700", bar: "bg-brand-600" },
  green: { icon: "bg-cypress-50 text-cypress-700", bar: "bg-cypress-600" },
  amber: { icon: "bg-warning-50 text-warning-700", bar: "bg-warning-500" },
  red: { icon: "bg-danger-50 text-danger-700", bar: "bg-danger-500" },
  slate: { icon: "bg-ink-100 text-ink-600", bar: "bg-ink-400" },
  sky: { icon: "bg-info-50 text-info-700", bar: "bg-info-500" },
};

/**
 * KPI tile. A slim tone rail on the start edge, an icon plate on the end edge
 * and the value set large in ink — the same anatomy on every dashboard.
 */
export function Stat({
  label,
  value,
  hint,
  tone = "brand",
  icon,
  valueTitle,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: Tone;
  icon?: IconName;
  valueTitle?: string;
}) {
  const palette = STAT_TONES[tone];
  return (
    <div className="relative overflow-hidden rounded-2xl border border-ink-200 bg-card p-3.5 ps-4 shadow-card sm:p-4 sm:ps-5">
      <span
        aria-hidden="true"
        className={cn("absolute inset-y-4 start-0 w-1 rounded-e-full", palette.bar)}
      />
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-xs font-medium leading-5 text-ink-500">
          {label}
        </p>
        {icon ? (
          <span
            className={cn(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg sm:h-9 sm:w-9",
              palette.icon,
            )}
          >
            <Icon name={icon} className="h-[1.125rem] w-[1.125rem]" />
          </span>
        ) : null}
      </div>
      <p
        title={valueTitle}
        className="mt-1 text-lg font-bold leading-7 tracking-tight text-ink-900 tabular [overflow-wrap:anywhere] sm:text-xl sm:leading-8"
      >
        {value}
      </p>
      {hint ? (
        <p className="mt-1 text-[0.6875rem] leading-5 text-ink-500">{hint}</p>
      ) : null}
    </div>
  );
}
