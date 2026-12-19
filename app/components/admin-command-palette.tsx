import * as React from "react";
import { useNavigate } from "react-router";
import {
  CommandPalette,
  type CommandPaletteItem,
} from "~/components/dui/command-palette";
import { Icon, type IconName } from "~/components/icons";
import { Portal, useScrollLock } from "~/components/ui/overlay";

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

  // Close on every selection; rows carry their own navigation.
  const close = React.useCallback(() => setOpen(false), []);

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

  const items = [
    ...toItems(pages, "صفحات"),
    ...(actions.length ? toItems(actions, "عملیات") : []),
  ];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="جستجوی سریع"
        className="no-print fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] start-4 z-sticky inline-flex h-11 w-11 items-center justify-center gap-2 rounded-lg border border-ink-200 bg-card px-0 text-xs font-semibold text-ink-700 shadow-pop transition-colors hover:border-brand-300 hover:text-brand-800 sm:start-5 sm:h-10 sm:w-auto sm:px-3.5"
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
            role="dialog"
            aria-modal="true"
            aria-label="جستجوی سریع"
            className="fixed inset-0 z-modal flex items-end justify-center px-0 pt-0 sm:items-start sm:px-4 sm:pt-[14vh]"
          >
            <button
              type="button"
              aria-label="بستن"
              onClick={close}
              className="fade-in absolute inset-0 bg-scrim"
            />
            <div className="relative max-h-[90dvh] w-full max-w-lg overflow-hidden rounded-t-2xl border border-ink-200 bg-popover pb-[env(safe-area-inset-bottom)] text-popover-foreground shadow-modal sm:rounded-2xl sm:pb-0">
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
            </div>
          </div>
        </Portal>
      ) : null}
    </>
  );
}
