import type { ReactNode } from "react";
import { cn } from "./cn";

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
  actionsGrid = false,
  inlineActions = false,
  titleClassName,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  eyebrow?: string;
  actionsGrid?: boolean;
  /** Keep a compact action beside the title on phones instead of below it. */
  inlineActions?: boolean;
  titleClassName?: string;
}) {
  return (
    <div
      className={cn(
        "mb-4 flex flex-wrap items-end justify-between gap-3 sm:mb-6",
        inlineActions && "max-sm:items-center max-sm:gap-2",
      )}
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
        <h1
          className={cn(
            "text-[1.375rem] font-extrabold leading-8 tracking-tight text-ink-900 sm:text-[1.625rem] sm:leading-9",
            titleClassName,
          )}
        >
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
        <div
          data-page-actions=""
          className={cn(
            actionsGrid
              ? "grid w-full grid-cols-2 items-stretch gap-2 max-sm:[&>*]:min-w-0 max-sm:[&>*]:w-full sm:flex sm:w-auto sm:flex-wrap sm:items-center"
              : inlineActions
                ? "flex w-auto flex-wrap items-center gap-2 max-sm:[&>a]:flex-none max-sm:[&>button]:flex-none sm:w-auto"
                : "flex w-full flex-wrap items-center gap-2 max-sm:[&>a]:flex-[1_1_auto] max-sm:[&>button]:flex-[1_1_auto] sm:w-auto",
          )}
        >
          {actions}
        </div>
      ) : null}
    </div>
  );
}
