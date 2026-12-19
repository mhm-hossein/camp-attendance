import {
  isValidElement,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "../icons";
import { cn } from "./cn";
import { getOverlayRoot } from "./overlay";

type ToastPosition = "bottom-left" | "bottom-right";
type ToastTone = "success" | "error" | "info" | "warning";

const toastHosts = new Map<ToastPosition, HTMLElement>();
const activeToasts = new Map<string, number>();
const toastListeners = new Set<() => void>();
const MAX_VISIBLE_TOASTS = 3;
let toastSeq = 0;
let toastRevision = 0;

function subscribeToastStore(listener: () => void) {
  toastListeners.add(listener);
  return () => {
    toastListeners.delete(listener);
  };
}

function getToastRevision() {
  return toastRevision;
}

/** Wake suppressed toasts so a freed slot or dedupe key can be claimed. */
function notifyToastChange() {
  toastRevision += 1;
  for (const listener of toastListeners) listener();
}

function releaseToast(key: string, instance: number) {
  if (activeToasts.get(key) !== instance) return;
  activeToasts.delete(key);
  notifyToastChange();
}

function flattenText(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(flattenText).join(" ");
  if (isValidElement(node)) {
    return flattenText((node.props as { children?: ReactNode }).children);
  }
  return "";
}

/**
 * One fixed host per corner so simultaneous toasts stack in a single column
 * instead of overlapping. The host is anchored to the bottom and grows upward;
 * each toast keeps a monotonic `order` so the newest one sits at the bottom.
 */
function getToastHost(position: ToastPosition): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const existing = toastHosts.get(position);
  if (existing?.isConnected) return existing;
  const host = document.createElement("div");
  host.className = cn(
    "no-print pointer-events-none fixed bottom-[max(1rem,env(safe-area-inset-bottom))] z-toast flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2",
    position === "bottom-left"
      ? "left-[max(1rem,env(safe-area-inset-left))]"
      : "right-[max(1rem,env(safe-area-inset-right))]",
  );
  // The toast column lives inside the overlay root, above modals and menus.
  (getOverlayRoot() ?? document.body).appendChild(host);
  toastHosts.set(position, host);
  return host;
}

export function Toast({
  tone = "success",
  title,
  children,
  className,
  autoHideMs = 4500,
  position = "bottom-left",
}: {
  tone?: ToastTone;
  title?: string;
  children?: ReactNode;
  className?: string;
  autoHideMs?: number;
  position?: ToastPosition;
}) {
  const map: Record<ToastTone, string> = {
    success: "border-success-200 bg-success-50 text-success-800",
    info: "border-info-200 bg-info-50 text-info-800",
    warning: "border-warning-200 bg-warning-50 text-warning-800",
    error: "border-danger-200 bg-danger-50 text-danger-800",
  };
  const icons: Record<ToastTone, IconName> = {
    info: "info",
    success: "check-circle",
    warning: "warning",
    error: "warning",
  };

  const [hidden, setHidden] = useState(false);
  const [suppressed, setSuppressed] = useState(false);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [paused, setPaused] = useState(false);
  const orderRef = useRef(0);
  const instanceRef = useRef(0);
  if (orderRef.current === 0) orderRef.current = ++toastSeq;
  if (instanceRef.current === 0) instanceRef.current = orderRef.current;
  const revision = useSyncExternalStore(
    subscribeToastStore,
    getToastRevision,
    getToastRevision,
  );

  const dedupeKey = useMemo(
    () =>
      `${position}|${tone}|${title ?? ""}|${flattenText(children)}`.trim(),
    [position, tone, title, children],
  );

  useEffect(() => {
    setHost(getToastHost(position));
  }, [position]);

  // New content in a reused Toast starts visible again instead of inheriting
  // the previous message's hidden/dismissed state.
  useEffect(() => {
    setHidden(false);
    setSuppressed(false);
  }, [dedupeKey]);

  // A hidden toast is no longer occupying a dedupe key or a visible slot.
  useEffect(() => {
    if (hidden) releaseToast(dedupeKey, instanceRef.current);
  }, [hidden, dedupeKey]);

  // Release on dedupeKey change and unmount so suppressed toasts can retry.
  useEffect(() => {
    return () => releaseToast(dedupeKey, instanceRef.current);
  }, [dedupeKey]);

  // Repeated messages and excess toasts are suppressed instead of stacking,
  // but they stay mounted and retry whenever the registry changes.
  useEffect(() => {
    if (hidden) return;
    const owner = activeToasts.get(dedupeKey);
    if (owner && owner !== instanceRef.current) {
      setSuppressed(true);
      return;
    }
    if (!owner && activeToasts.size >= MAX_VISIBLE_TOASTS) {
      setSuppressed(true);
      return;
    }
    if (!owner) activeToasts.set(dedupeKey, instanceRef.current);
    setSuppressed(false);
  }, [dedupeKey, hidden, revision]);

  useEffect(() => {
    if (!autoHideMs || paused || suppressed || hidden) return;
    const timer = window.setTimeout(() => setHidden(true), autoHideMs);
    return () => window.clearTimeout(timer);
  }, [autoHideMs, paused, suppressed, hidden, dedupeKey]);

  if (hidden || suppressed) return null;

  const node = (
    <div
      className={cn(
        "toast-in pointer-events-auto flex w-full items-start gap-2.5 rounded-xl border px-4 py-3 text-xs leading-6 shadow-pop",
        map[tone],
        className,
      )}
      style={{ order: orderRef.current }}
      role={tone === "error" ? "alert" : "status"}
      aria-live={tone === "error" ? "assertive" : "polite"}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      <Icon name={icons[tone]} className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        {title ? <p className="font-bold">{title}</p> : null}
        {children}
      </div>
      <button
        type="button"
        onClick={() => setHidden(true)}
        className="shrink-0 rounded-md p-1 text-current/70 transition-colors hover:bg-ink-950/5 hover:text-current"
        aria-label="بستن پیام"
      >
        <Icon name="x" className="h-3.5 w-3.5" />
      </button>
    </div>
  );

  // Render in a portal so toasts sit in the viewport corner regardless of any
  // transformed/overflow-hidden ancestor (modals, cards, scroll areas). The
  // shared host stacks them when several are visible at once.
  return host ? createPortal(node, host) : null;
}
