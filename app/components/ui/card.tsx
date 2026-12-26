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
  className,
  descriptionClassName,
  actionClassName,
  inlineDescription = false,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: IconName;
  className?: string;
  descriptionClassName?: string;
  actionClassName?: string;
  /** On phones the description rides next to the title after a separator
      instead of taking its own line. */
  inlineDescription?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2.5 border-b border-ink-100 px-3.5 py-3 sm:gap-3 sm:px-5 sm:py-4",
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
        {icon ? (
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700 sm:h-9 sm:w-9">
            <Icon name={icon} className="h-4 w-4 sm:h-[1.125rem] sm:w-[1.125rem]" />
          </span>
        ) : null}
        <div className="min-w-0">
          <h2 className="text-sm font-bold leading-5 text-ink-900 sm:text-[0.9375rem] sm:leading-6">
            {title}
            {inlineDescription && description ? (
              <span className="ms-1.5 inline-flex items-baseline text-[0.6875rem] font-medium leading-5 text-ink-500 sm:hidden">
                <span aria-hidden="true" className="mx-1.5 text-ink-300">
                  |
                </span>
                {description}
              </span>
            ) : null}
          </h2>
          {description ? (
            <p
              className={cn(
                "mt-0.5 text-xs leading-5 text-ink-500",
                inlineDescription && "max-sm:hidden",
                descriptionClassName,
              )}
            >
              {description}
            </p>
          ) : null}
        </div>
      </div>
      {action ? (
        <div className={cn("shrink-0", actionClassName)}>{action}</div>
      ) : null}
    </div>
  );
}

/**
 * Compact stat table for phones. Pages pair it with their `hidden sm:grid`
 * KPI tiles so phones get a dense table and wider screens keep the icon
 * cards. `layout="rows"` stacks one label/value line per row; `layout="grid"`
 * lays four KPIs out as a 2x2 grid (and five as a 2 + 3 grid) with the value
 * under its label so long labels never squeeze into a narrow column.
 */
export function MobileStatTable({
  items,
  layout = "rows",
  className,
}: {
  items: Array<{ label: string; value: ReactNode }>;
  layout?: "rows" | "grid";
  className?: string;
}) {
  const shell = cn(
    "overflow-hidden rounded-2xl border border-ink-200 bg-card shadow-card sm:hidden",
    className,
  );

  if (layout === "grid") {
    // Four (or fewer) KPIs form a clean 2x2 grid; five fall back to the
    // 2 + 3 arrangement so no cell is left empty.
    const twoColumn = items.length <= 4;
    return (
      <div className={shell}>
        <dl
          className={cn(
            "grid gap-px bg-ink-100",
            twoColumn ? "grid-cols-2" : "grid-cols-6",
          )}
        >
          {items.map((item, index) => (
            <div
              key={item.label}
              className={cn(
                "flex min-w-0 flex-col justify-between gap-0.5 bg-card px-3 py-2",
                !twoColumn && (index < 2 ? "col-span-3" : "col-span-2"),
              )}
            >
              <dt className="text-[0.6875rem] leading-5 text-ink-500">
                {item.label}
              </dt>
              <dd className="whitespace-nowrap text-sm font-bold leading-5 text-ink-900 tabular">
                {item.value}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    );
  }

  return (
    <div className={shell}>
      <dl className="divide-y divide-ink-100">
        {items.map((item) => (
          <div
            key={item.label}
            className="flex items-center justify-between gap-3 px-3 py-1.5"
          >
            <dt className="shrink-0 whitespace-nowrap text-[0.6875rem] text-ink-500">
              {item.label}
            </dt>
            <dd className="min-w-0 flex-1 truncate text-end text-xs font-bold text-ink-900 tabular">
              {item.value}
            </dd>
          </div>
        ))}
      </dl>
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
  inline = false,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: Tone;
  icon?: IconName;
  valueTitle?: string;
  /** Place the value beside its label on the same row instead of below it. */
  inline?: boolean;
}) {
  const palette = STAT_TONES[tone];
  if (inline) {
    return (
      <div className="relative overflow-hidden rounded-2xl border border-ink-200 bg-card p-3.5 ps-4 shadow-card sm:p-3 sm:ps-4">
        <span
          aria-hidden="true"
          className={cn("absolute inset-y-4 start-0 w-1 rounded-e-full", palette.bar)}
        />
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <p className="min-w-0 text-xs font-medium leading-5 text-ink-500">
              {label}
            </p>
            <p
              title={valueTitle}
              className="min-w-0 text-lg font-bold leading-7 tracking-tight text-ink-900 tabular [overflow-wrap:anywhere] sm:text-xl sm:leading-7"
            >
              {value}
            </p>
          </div>
          {icon ? (
            <span
              className={cn(
                "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                palette.icon,
              )}
            >
              <Icon name={icon} className="h-[1.125rem] w-[1.125rem]" />
            </span>
          ) : null}
        </div>
        {hint ? (
          <p className="mt-1 text-[0.6875rem] leading-5 text-ink-500">{hint}</p>
        ) : null}
      </div>
    );
  }
  return (
    <div className="relative overflow-hidden rounded-2xl border border-ink-200 bg-card p-3.5 ps-4 shadow-card sm:p-3 sm:ps-4">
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
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
              palette.icon,
            )}
          >
            <Icon name={icon} className="h-[1.125rem] w-[1.125rem]" />
          </span>
        ) : null}
      </div>
      <p
        title={valueTitle}
        className="mt-0.5 text-lg font-bold leading-7 tracking-tight text-ink-900 tabular [overflow-wrap:anywhere] sm:text-xl sm:leading-7"
      >
        {value}
      </p>
      {hint ? (
        <p className="mt-1 text-[0.6875rem] leading-5 text-ink-500">{hint}</p>
      ) : null}
    </div>
  );
}
