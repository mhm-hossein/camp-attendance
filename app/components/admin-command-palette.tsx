import * as React from "react";
import { useNavigate } from "react-router";
import type { CommandPaletteItem } from "~/components/dui/command-palette";
import { Icon, type IconName } from "~/components/icons";
import { Portal, useScrollLock } from "~/components/ui/overlay";

// The palette brings in the motion runtime. The trigger button stays in the
// layout's initial bundle; the dialog itself is fetched on first open.
const CommandPalette = React.lazy(() =>
  import("~/components/dui/command-palette").then((m) => ({
    default: m.CommandPalette,
  })),
);

type Entry = {
  to: string;
  label: string;
  icon: IconName;
  description?: string;
};

/**
 * Global Ctrl/Cmd+K palette for the admin portal. Rendered once by the admin
 * layout, so it is available on every admin page: the shortcut toggles it, a
 * click on the backdrop or Esc closes it, and each row navigates with the
 * router so the app never reloads.
 */
export function AdminCommandPalette({
  pages,
  actions = [],
}: {
  pages: Entry[];
  actions?: Entry[];
}) {
  const [open, setOpen] = React.useState(false);
  const dialogRef = React.useRef<HTMLDivElement>(null);
  const restoreFocusRef = React.useRef<HTMLElement | null>(null);
  const navigate = useNavigate();
  useScrollLock(open);

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The mobile drawer has no room for the fixed shortcut bubble, so it opens
  // the palette through a window event instead.
  React.useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener("sarv:open-command-palette", onOpen);
    return () =>
      window.removeEventListener("sarv:open-command-palette", onOpen);
  }, []);

  // Close on every selection; rows carry their own navigation.
  const close = React.useCallback(() => setOpen(false), []);

  // Return focus to whatever opened the palette (the floating button or the
  // page control that was focused when Ctrl+K was pressed).
  React.useEffect(() => {
    if (!open) return;
    restoreFocusRef.current = document.activeElement as HTMLElement | null;
    return () => {
      const target = restoreFocusRef.current;
      restoreFocusRef.current = null;
      if (target?.isConnected) target.focus({ preventScroll: true });
    };
  }, [open]);

  const items = React.useMemo<CommandPaletteItem[]>(() => {
    const toItems = (entries: Entry[], group: string): CommandPaletteItem[] =>
      entries.map((entry) => ({
        label: entry.label,
        description: entry.description,
        group,
        icon: <Icon name={entry.icon} className="h-4 w-4" />,
        onSelect: () => {
          setOpen(false);
          navigate(entry.to);
        },
      }));
    return [
      ...toItems(pages, "صفحات"),
      ...(actions.length ? toItems(actions, "عملیات") : []),
    ];
  }, [pages, actions, navigate]);

  // Keep keyboard focus inside the dialog while it is open. The palette's
  // input handles Escape when there is a query/page to clear; anything else
  // closes the dialog here instead of bubbling to the page behind it.
  const onDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      if (event.defaultPrevented) return;
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== "Tab") return;
    const root = dialogRef.current;
    if (!root) return;
    const focusables = Array.from(
      root.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]):not([tabindex="-1"]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => element.getClientRects().length > 0);
    if (focusables.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;
    const inside = Boolean(active && root.contains(active));
    if (event.shiftKey) {
      if (!inside || active === first) {
        event.preventDefault();
        last.focus();
      }
    } else if (!inside || active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="جستجوی سریع"
        className="no-print fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] start-4 z-sticky hidden h-11 w-11 items-center justify-center gap-2 rounded-lg border border-ink-200 bg-card px-0 text-xs font-semibold text-ink-700 shadow-pop transition-colors hover:border-brand-300 hover:text-brand-800 sm:start-5 sm:inline-flex sm:h-10 sm:w-auto sm:px-3.5"
      >
        <Icon name="search" className="h-4 w-4" />
        <span className="hidden sm:inline">جستجوی سریع</span>
        <kbd className="hidden rounded-md border border-ink-200 bg-ink-50 px-1.5 py-0.5 text-[0.625rem] font-bold text-ink-500 sm:inline">
          Ctrl K
        </kbd>
      </button>

      {open ? (
        <Portal>
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label="جستجوی سریع"
            onKeyDown={onDialogKeyDown}
            className="fixed inset-0 z-modal flex items-end justify-center px-0 pt-0 sm:items-start sm:px-4 sm:pt-[14vh]"
          >
            <div
              aria-hidden="true"
              onClick={close}
              className="fade-in absolute inset-0 bg-scrim"
            />
            <div className="relative max-h-[90dvh] w-full max-w-lg overflow-hidden rounded-t-2xl border border-ink-200 bg-popover pb-[env(safe-area-inset-bottom)] text-popover-foreground shadow-modal sm:rounded-2xl sm:pb-0">
              <button
                type="button"
                onClick={close}
                aria-label="بستن جستجو"
                className="absolute end-2.5 top-2 z-10 inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-800 sm:hidden"
              >
                <Icon name="x" className="h-4 w-4" />
              </button>
              <React.Suspense
                fallback={
                  <div className="p-4 text-xs text-ink-500">
                    در حال بارگذاری جستجو…
                  </div>
                }
              >
                <CommandPalette
                autoFocus
                hints
                label="جستجوی صفحه"
                items={items}
                onEscape={close}
                onSelect={close}
                // The wrapper owns the panel surface (one width, one radius,
                // one background), so the inner palette fills it edge to edge
                // instead of leaving a blank strip next to its own rounded box.
                className="max-w-none rounded-none border-0 bg-transparent shadow-none dark:shadow-none"
                classNames={{
                  // Keep the list inside the viewport on short screens; the
                  // panel's top offset is 14vh.
                  list: "max-h-[min(24rem,calc(80dvh-140px))] sm:max-h-[min(24rem,calc(86dvh-140px))]",
                  // Keyboard hints do not apply to touch devices.
                  field: "max-sm:pe-14",
                  footer: "max-sm:hidden",
                }}
                messages={{
                  placeholder: "جستجو کنید…",
                  empty: (query) => `چیزی با «${query}» پیدا نشد`,
                  emptyPage: "اینجا چیزی نیست",
                  back: (title) => `بازگشت از ${title}`,
                  move: "جابه‌جایی",
                  open: "باز کردن",
                  goBack: "بازگشت",
                  run: "باز کردن",
                }}
              />
              </React.Suspense>
            </div>
          </div>
        </Portal>
      ) : null}
    </>
  );
}
