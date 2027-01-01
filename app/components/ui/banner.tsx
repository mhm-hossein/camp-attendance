"use client";

import * as React from "react";
import { Icon } from "~/components/icons";
import { cn } from "./cn";

export type BannerTone = "success" | "warning" | "danger" | "brand" | "neutral";

export interface BannerProps {
  message: React.ReactNode;
  /** Priority colours: green (normal), yellow (important), red (urgent). */
  tone?: BannerTone;
  onDismiss?: () => void;
  className?: string;
}

const toneClasses: Record<BannerTone, string> = {
  success: "bg-success-600 text-white",
  warning: "bg-warning-400 text-warning-950",
  danger: "bg-danger-600 text-white",
  brand: "bg-brand-700 text-white",
  neutral: "bg-ink-100 text-ink-800",
};

/**
 * نوار اعلان (adapted from vibefarsi.ir/blocks/banner, without the link).
 * A compact one-line announcement with a dismiss button. Priority colours stay
 * driven by the message label: green = normal, yellow = important, red = urgent.
 * Dismissal is intentionally ephemeral: it only hides the banner for the
 * current mounted view, so reloading, signing out/in or another user session
 * shows the announcement again.
 */
export function Banner({
  message,
  tone = "brand",
  onDismiss,
  className,
}: BannerProps) {
  const [closed, setClosed] = React.useState(false);

  function dismiss() {
    setClosed(true);
    onDismiss?.();
  }

  if (closed) return null;

  return (
    <div
      role="region"
      aria-label="اعلان"
      className={cn(
        "flex items-center justify-center gap-3 rounded-xl px-3 py-2 text-xs font-semibold leading-6 sm:px-4 sm:text-sm",
        toneClasses[tone],
        className,
      )}
    >
      <p className="min-w-0 flex-1 whitespace-pre-wrap text-center">{message}</p>
      <button
        type="button"
        onClick={dismiss}
        aria-label="بستن اعلان"
        className="ms-auto -me-1 flex size-7 shrink-0 items-center justify-center rounded-md opacity-80 transition-opacity hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
      >
        <Icon name="x" className="size-4" />
      </button>
    </div>
  );
}
