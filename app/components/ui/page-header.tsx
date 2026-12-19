import type { ReactNode } from "react";
import { cn } from "./cn";

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  eyebrow?: string;
}) {
  return (
    <div
      className="mb-6 flex flex-wrap items-end justify-between gap-3"
      data-tour-id="page-header"
    >
      <div className="relative min-w-0 ps-4">
        {/* One solid cypress rail marks every page title in the product. */}
        <span
          aria-hidden="true"
          className="absolute inset-y-1 start-0 w-1 rounded-full bg-cypress-600"
        />
        {eyebrow ? (
          <p className="mb-1 text-xs font-semibold text-cypress-700">{eyebrow}</p>
        ) : null}
        <h1 className="text-[1.375rem] font-extrabold leading-8 tracking-tight text-ink-900 sm:text-[1.625rem] sm:leading-9">
          {title}
        </h1>
        {description ? (
          <p
            className={cn(
              "mt-1 max-w-2xl text-[0.8125rem] leading-6 text-ink-500",
            )}
          >
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex w-full flex-wrap items-center gap-2 max-sm:[&>a]:flex-1 max-sm:[&>button]:flex-1 sm:w-auto">
          {actions}
        </div>
      ) : null}
    </div>
  );
}
