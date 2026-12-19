import type { ReactNode } from "react";
import { Icon, type IconName } from "../icons";
import { cn } from "./cn";

export function Spinner({ className }: { className?: string }) {
  return (
    <svg
      className={cn("h-4 w-4 animate-spin", className)}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="currentColor"
        strokeWidth="3"
        opacity="0.25"
      />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("animate-pulse rounded-md bg-ink-200/70", className)}
    />
  );
}

export function SkeletonText({
  lines = 3,
  className,
}: {
  lines?: number;
  className?: string;
}) {
  return (
    <div className={cn("space-y-2", className)} aria-hidden="true">
      {Array.from({ length: lines }).map((_, index) => (
        <Skeleton
          key={index}
          className={cn("h-3", index === lines - 1 ? "w-2/3" : "w-full")}
        />
      ))}
    </div>
  );
}

/** Placeholder for a KPI tile that keeps the final card geometry. */
export function StatSkeleton() {
  return (
    <div className="relative rounded-2xl border border-ink-200 bg-card p-3.5 ps-4 shadow-card sm:p-4 sm:ps-5" aria-hidden="true">
      <div className="flex items-start justify-between gap-3">
        <Skeleton className="h-3 w-2/3" />
        <Skeleton className="h-8 w-8 shrink-0 rounded-lg sm:h-9 sm:w-9" />
      </div>
      <Skeleton className="mt-2 h-6 w-1/2" />
      <Skeleton className="mt-2 h-3 w-3/4" />
    </div>
  );
}

/** Placeholder rows for a data table while a route/fetcher reloads. */
export function TableSkeleton({
  rows = 4,
  columns = 5,
}: {
  rows?: number;
  columns?: number;
}) {
  return (
    <div className="divide-y divide-ink-100" aria-hidden="true">
      {Array.from({ length: rows }).map((_, row) => (
        <div key={row} className="flex items-center gap-4 px-3 py-3.5">
          {Array.from({ length: columns }).map((_, col) => (
            <Skeleton
              key={col}
              className={cn("h-3", col === 0 ? "w-1/4" : "flex-1")}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="divide-y divide-ink-100" aria-hidden="true">
      {Array.from({ length: rows }).map((_, row) => (
        <div key={row} className="flex items-center justify-between gap-3 px-4 py-3.5">
          <Skeleton className="h-3 w-1/3" />
          <Skeleton className="h-3 w-16" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  icon = "inbox",
  action,
}: {
  title: string;
  description?: string;
  icon?: IconName;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-100">
        <Icon name={icon} className="h-6 w-6" />
      </span>
      <p className="text-sm font-bold text-ink-700">{title}</p>
      {description ? (
        <p className="mt-1 max-w-sm text-xs leading-6 text-ink-500">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/**
 * Compact progress indicator used by the registration and membership flows.
 * `current` is zero-based; earlier steps are marked as completed.
 */
export function Steps({
  steps,
  current,
  className,
}: {
  steps: string[];
  current: number;
  className?: string;
}) {
  return (
    <ol
      className={cn(
        "grid auto-cols-fr grid-flow-col items-start gap-2 text-[0.6875rem] sm:flex sm:flex-wrap sm:items-center sm:gap-y-2",
        className,
      )}
      aria-label="مراحل"
    >
      {steps.map((step, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li
            key={step}
            className="flex min-w-0 flex-col items-center gap-1 text-center sm:flex-row sm:gap-2 sm:text-right"
          >
            <span
              aria-hidden="true"
              className={cn(
                "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[0.625rem] font-bold ring-1 ring-inset",
                done
                  ? "bg-cypress-600 text-white ring-cypress-600"
                  : active
                    ? "bg-brand-50 text-brand-700 ring-brand-300"
                    : "bg-ink-50 text-ink-500 ring-ink-200",
              )}
            >
              {done ? <Icon name="check" className="h-3.5 w-3.5" /> : index + 1}
            </span>
            <span
              className={cn(
                "min-w-0 text-[0.625rem] font-semibold leading-4 sm:text-[0.6875rem] sm:leading-5",
                active ? "text-ink-900" : done ? "text-cypress-700" : "text-ink-500",
              )}
            >
              {step}
            </span>
            {index < steps.length - 1 ? (
              <span
                aria-hidden="true"
                className={cn(
                  "mx-1 hidden h-px w-6 sm:block",
                  done ? "bg-cypress-400" : "bg-ink-200",
                )}
              />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
