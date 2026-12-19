import {
  useEffect,
  useId,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { Icon, type IconName } from "../icons";
import { Button } from "./button";
import { cn } from "./cn";
import { Portal, useScrollLock } from "./overlay";

const MODAL_FOCUSABLE =
  'a[href], button:not([disabled]):not([data-modal-close]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function modalFocusables(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(MODAL_FOCUSABLE)).filter(
    (element) => element.getClientRects().length > 0,
  );
}

/**
 * Dialog primitive. Rendered through the overlay portal at the modal layer,
 * above sticky navigation and dropdowns, with a focus trap, Escape handling,
 * scroll lock and focus restoration.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  wide,
  size,
  busy = false,
  dismissible = true,
  closeOnBackdrop = true,
  initialFocus = "first",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  /** @deprecated use size="lg" */
  wide?: boolean;
  size?: "sm" | "md" | "lg" | "xl";
  /** While busy, Escape / backdrop / the close button cannot dismiss the dialog. */
  busy?: boolean;
  /** Destructive or blocking dialogs can opt out of the close affordances. */
  dismissible?: boolean;
  closeOnBackdrop?: boolean;
  /** Where focus lands when the dialog opens; useful for long forms. */
  initialFocus?: "first" | "last" | "none";
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const dismissibleRef = useRef(dismissible);
  dismissibleRef.current = dismissible;
  const descriptionId = useId();
  const titleId = useId();
  const resolvedSize = size ?? (wide ? "lg" : "md");

  useScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement as HTMLElement | null;

    const timer = window.setTimeout(() => {
      if (initialFocus === "none") return;
      const panel = panelRef.current;
      if (!panel) return;
      const items = modalFocusables(panel);
      const target =
        initialFocus === "last" ? items[items.length - 1] : items[0];
      (target ?? panel).focus({ preventScroll: true });
    }, 0);

    return () => {
      window.clearTimeout(timer);
      previousFocus?.focus?.({ preventScroll: true });
    };
  }, [open, initialFocus]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (busyRef.current || !dismissibleRef.current) return;
      onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;

  const trapFocus = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    const panel = panelRef.current;
    if (!panel) return;
    const items = modalFocusables(panel);
    if (items.length === 0) {
      event.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (event.shiftKey) {
      if (active === first || active === panel) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const canDismiss = dismissible && !busy;
  const sizeClass =
    resolvedSize === "xl"
      ? "sm:max-w-5xl"
      : resolvedSize === "lg"
        ? "sm:max-w-3xl"
        : resolvedSize === "sm"
          ? "sm:max-w-sm"
          : "sm:max-w-lg";

  return (
    <Portal>
      <div className="fixed inset-0 z-modal flex items-end justify-center sm:items-center sm:p-4">
        <div
          aria-hidden="true"
          className="fade-in absolute inset-0 bg-scrim"
          onMouseDown={(event) => {
            if (!closeOnBackdrop || !canDismiss) return;
            if (event.target !== event.currentTarget) return;
            onClose();
          }}
        />
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={description ? descriptionId : undefined}
          aria-busy={busy || undefined}
          tabIndex={-1}
          onKeyDown={trapFocus}
          className={cn(
            "fade-in relative max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl border border-ink-200 bg-card text-card-foreground shadow-modal outline-none sm:rounded-2xl",
            sizeClass,
          )}
        >
          <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-ink-100 bg-card px-4 py-4 sm:px-5">
            <div className="min-w-0">
              <h2 id={titleId} className="text-base font-bold text-ink-900">
                {title}
              </h2>
              {description ? (
                <p id={descriptionId} className="mt-1 text-xs leading-5 text-ink-500">
                  {description}
                </p>
              ) : null}
            </div>
            {dismissible ? (
              <button
                type="button"
                onClick={onClose}
                data-modal-close
                disabled={busy}
                className="shrink-0 rounded-lg p-1.5 text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-900 disabled:pointer-events-none disabled:opacity-40"
                aria-label="بستن"
              >
                <Icon name="x" className="h-5 w-5" />
              </button>
            ) : null}
          </div>
          <div
            className={cn(
              "px-4 py-4 sm:px-5",
              !footer && "pb-[max(1rem,env(safe-area-inset-bottom))]",
            )}
          >
            {children}
          </div>
          {footer ? (
            <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-ink-100 bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
              {footer}
            </div>
          ) : null}
        </div>
      </div>
    </Portal>
  );
}

/**
 * Standard confirmation dialog for routine, reversible actions. Callers keep
 * ownership of the async action and pass `loading` while it runs.
 */
export function ConfirmDialog({
  open,
  onClose,
  title,
  description,
  children,
  confirmLabel = "تایید",
  cancelLabel = "انصراف",
  onConfirm,
  tone = "brand",
  loading = false,
  icon,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  tone?: "brand" | "danger";
  loading?: boolean;
  icon?: IconName;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      busy={loading}
      dismissible={!loading}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={loading}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={tone === "danger" ? "danger" : "primary"}
            icon={icon ?? (tone === "danger" ? "warning" : "check")}
            loading={loading}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Modal>
  );
}

/**
 * Destructive confirmation. It always explains the consequence and never lets
 * the action run twice or be dismissed while the request is in flight.
 */
export function DestructiveDialog({
  open,
  onClose,
  title,
  description,
  consequence,
  confirmLabel = "حذف",
  onConfirm,
  loading = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  consequence: string;
  confirmLabel?: string;
  onConfirm: () => void;
  loading?: boolean;
}) {
  return (
    <ConfirmDialog
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      tone="danger"
      confirmLabel={confirmLabel}
      onConfirm={onConfirm}
      loading={loading}
    >
      <div className="flex items-start gap-2.5 rounded-xl border border-danger-200 bg-danger-50 px-3.5 py-3 text-xs leading-6 text-danger-800">
        <Icon name="warning" className="mt-0.5 h-4 w-4 shrink-0" />
        <p>{consequence}</p>
      </div>
    </ConfirmDialog>
  );
}
