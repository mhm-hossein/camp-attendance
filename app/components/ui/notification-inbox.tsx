"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import type { AppNotification } from "~/shared/types";
import { formatJalali, localDateString } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import { Icon } from "~/components/icons";
import { cn } from "./cn";
import { Portal, useDismissable, useFloatingPosition } from "./overlay";
import { Tabs, TabsList, TabsTrigger } from "./tabs";

const BUCKETS = ["امروز", "دیروز", "قدیمی‌تر"] as const;
type Bucket = (typeof BUCKETS)[number];

function loadReadIds(key: string): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (Array.isArray(saved)) {
      return saved.filter((id): id is string => typeof id === "string");
    }
  } catch {
    // Ignore corrupt or unavailable local state.
  }
  return [];
}

function persistReadIds(key: string, ids: string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    // Storage may be unavailable; the in-memory state still works.
  }
}

const archiveKey = (key: string) => `${key}:archive`;

function loadArchive(key: string): AppNotification[] {
  try {
    const saved = JSON.parse(localStorage.getItem(archiveKey(key)) ?? "[]");
    if (!Array.isArray(saved)) return [];
    return saved.filter((item): item is AppNotification => {
      if (!item || typeof item !== "object") return false;
      const entry = item as Partial<AppNotification>;
      return (
        typeof entry.id === "string" &&
        typeof entry.title === "string" &&
        typeof entry.date === "string" &&
        typeof entry.href === "string" &&
        typeof entry.icon === "string"
      );
    });
  } catch {
    return [];
  }
}

function persistArchive(key: string, items: AppNotification[]) {
  try {
    localStorage.setItem(archiveKey(key), JSON.stringify(items));
  } catch {
    // Storage may be unavailable; the in-memory state still works.
  }
}

function mergeNotifications(
  existing: AppNotification[],
  incoming: AppNotification[],
): AppNotification[] {
  const byId = new Map<string, AppNotification>();
  for (const item of existing) byId.set(item.id, item);
  for (const item of incoming) byId.set(item.id, item);
  return [...byId.values()]
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    .slice(0, 100);
}

function bucketOf(date: Date): Bucket {
  const now = new Date();
  const a = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const b = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.max(0, Math.round((a - b) / 86_400_000));
  return days === 0 ? "امروز" : days === 1 ? "دیروز" : "قدیمی‌تر";
}

function relativeTime(date: Date): string {
  const minutes = Math.max(
    0,
    Math.floor((Date.now() - date.getTime()) / 60_000),
  );
  if (minutes < 1) return "همین حالا";
  if (minutes < 60) return `${toPersianDigits(minutes)} دقیقه پیش`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${toPersianDigits(hours)} ساعت پیش`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "دیروز";
  if (days < 7) return `${toPersianDigits(days)} روز پیش`;
  return formatJalali(localDateString(date, "Asia/Tehran"), "monthDay");
}

/**
 * صندوق اعلان (adapted from vibefarsi.ir/components/notification-inbox).
 * Bell with an unread counter; the panel groups events into امروز / دیروز /
 * قدیمی‌تر, offers «همه» and «خوانده نشده» tabs and a «خواندن همه» action.
 */
export function NotificationInbox({
  items,
  storageKey,
  className,
  onSelect,
}: {
  items: AppNotification[];
  /** Per-account key for persisting which notifications were read. */
  storageKey: string;
  className?: string;
  /**
   * Optional click interceptor for hosts (such as the standalone /apply page)
   * that handle a notification in place instead of navigating to its href.
   * Returning true suppresses the link navigation.
   */
  onSelect?: (item: AppNotification) => boolean;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"all" | "unread">("unread");
  // Read ids are scoped to their storage key and loaded after mount so SSR
  // markup never renders the total item count as a fake unread badge before
  // localStorage is available.
  const [stored, setStored] = useState<{
    key: string;
    ids: string[];
    archive: AppNotification[];
  } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const key = `sarv:notifications-read:${storageKey}`;
  const hydrated = stored?.key === key;
  const readIds = stored?.key === key ? stored.ids : [];
  const archiveItems = stored?.key === key ? stored.archive : [];
  const allItems = useMemo(
    () => mergeNotifications(archiveItems, items),
    [archiveItems, items],
  );
  // Notifications that were unread when the panel opened. They stay visible
  // under the default «خوانده نشده» tab for this viewing session even though
  // opening the inbox marks everything read (clearing the bell counter).
  const [openedUnreadIds, setOpenedUnreadIds] = useState<string[]>([]);

  useEffect(() => {
    setStored({
      key,
      ids: loadReadIds(key),
      archive: loadArchive(key),
    });
  }, [key]);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname, location.search]);

  const markRead = useCallback(
    (item: AppNotification) => {
      setStored((current) => {
        const ids = current?.key === key ? current.ids : loadReadIds(key);
        const archive =
          current?.key === key ? current.archive : loadArchive(key);
        const hasId = ids.includes(item.id);
        const archiveHas = archive.some((entry) => entry.id === item.id);
        if (hasId && archiveHas && current?.key === key) return current;
        const nextIds = hasId ? ids : [...ids, item.id];
        const nextArchive = archiveHas
          ? archive
          : mergeNotifications(archive, [item]);
        if (!hasId) persistReadIds(key, nextIds);
        if (!archiveHas) persistArchive(key, nextArchive);
        return { key, ids: nextIds, archive: nextArchive };
      });
    },
    [key],
  );

  const markAllRead = useCallback(() => {
    setStored((current) => {
      const ids = current?.key === key ? current.ids : loadReadIds(key);
      const archive = current?.key === key ? current.archive : loadArchive(key);
      const next = [...new Set([...ids, ...items.map((item) => item.id)])];
      if (next.length === ids.length && current?.key === key) return current;
      persistReadIds(key, next);
      return { key, ids: next, archive };
    });
  }, [items, key]);

  // Opening the inbox marks the currently listed notifications as read.
  useEffect(() => {
    if (open) markAllRead();
  }, [open, markAllRead]);

  useDismissable({
    open,
    onClose: () => setOpen(false),
    triggerRef,
    floatingRef: panelRef,
  });
  const position = useFloatingPosition({
    open,
    triggerRef,
    floatingRef: panelRef,
    align: "end",
    offset: 8,
    estimatedHeight: 320,
  });

  function openInbox() {
    setTab("unread");
    setOpenedUnreadIds(
      items.filter((item) => !readIds.includes(item.id)).map((item) => item.id),
    );
    setOpen(true);
  }

  function togglePanel() {
    if (open) {
      setOpen(false);
      return;
    }
    openInbox();
  }

  const unread = hydrated
    ? items.filter((item) => !readIds.includes(item.id)).length
    : 0;
  const displayedUnread = open ? openedUnreadIds.length : unread;
  const visible =
    tab === "all"
      ? allItems
      : items.filter((item) =>
          open ? openedUnreadIds.includes(item.id) : !readIds.includes(item.id),
        );
  const groups = useMemo(
    () =>
      BUCKETS.map(
        (label) =>
          [
            label,
            visible.filter((item) => bucketOf(new Date(item.date)) === label),
          ] as const,
      ).filter(([, list]) => list.length > 0),
    [visible],
  );

  return (
    <div className={cn("relative", className)}>
      <button
        ref={triggerRef}
        type="button"
        onClick={togglePanel}
        aria-label="اعلان‌ها"
        aria-expanded={open}
        aria-controls={open ? "notification-inbox" : undefined}
        className="relative inline-flex h-11 w-11 items-center justify-center rounded-lg border border-ink-200 bg-card text-ink-600 transition-colors hover:border-brand-300 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cypress-600 sm:h-9 sm:w-9"
      >
        <Icon name="bell" className="h-4 w-4" />
        {hydrated && unread > 0 ? (
          <span className="absolute -top-1.5 -end-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-700 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-card tabular">
            {toPersianDigits(unread > 99 ? 99 : unread)}
          </span>
        ) : null}
      </button>

      {open ? (
        <Portal>
          <div
            ref={panelRef}
            id="notification-inbox"
            role="dialog"
            aria-label="صندوق اعلان"
            dir="rtl"
            style={position ?? { position: "fixed", top: -9999, left: -9999 }}
            className="fade-in z-dropdown flex max-h-[min(72dvh,26rem)] w-[min(17rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl border border-ink-200 bg-popover text-popover-foreground shadow-pop sm:w-[min(21rem,calc(100vw-2rem))]"
          >
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-ink-200 px-3 py-2.5">
              <Tabs
                value={tab}
                onValueChange={(next) => setTab(next as "all" | "unread")}
              >
                <TabsList aria-label="فیلتر اعلان‌ها" className="p-0.5 text-xs">
                  <TabsTrigger value="unread" className="px-2.5 py-1 text-xs">
                    خوانده نشده ({toPersianDigits(displayedUnread)})
                  </TabsTrigger>
                  <TabsTrigger value="all" className="px-2.5 py-1 text-xs">
                    همه
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              <button
                type="button"
                onClick={() => {
                  markAllRead();
                  setOpenedUnreadIds([]);
                }}
                disabled={displayedUnread === 0}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-[11px] font-semibold text-brand-700 hover:underline disabled:pointer-events-none disabled:opacity-40"
              >
                <Icon name="check-check" className="h-3.5 w-3.5" />
                خواندن همه
              </button>
            </div>

            <div className="min-h-0 max-h-[min(60dvh,21rem)] flex-1 overflow-y-auto overscroll-contain">
              {groups.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-ink-500">
                  {tab === "all"
                    ? "اعلانی نیست."
                    : "اعلان خوانده نشده‌ای نیست."}
                </p>
              ) : (
                groups.map(([label, list]) => (
                  <div key={label} className="py-1">
                    {list.map((item) => {
                      const isUnread = openedUnreadIds.includes(item.id);
                      return (
                        <Link
                          key={item.id}
                          to={item.href}
                          onClick={(event) => {
                            markRead(item);
                            // A clicked unread item leaves the unread tab and
                            // stays available under «همه». Clicking an item
                            // that is already listed under «همه» must not
                            // remove or otherwise alter it.
                            if (tab === "unread") {
                              setOpenedUnreadIds((current) =>
                                current.filter((id) => id !== item.id),
                              );
                            }
                            if (onSelect?.(item)) {
                              event.preventDefault();
                              setOpen(false);
                            }
                          }}
                          className={cn(
                            "flex gap-3 px-3 py-2.5 transition-colors hover:bg-ink-50",
                            isUnread && "bg-brand-50/40",
                          )}
                        >
                          <span className="relative mt-0.5 shrink-0">
                            <span className="flex size-8 items-center justify-center rounded-full bg-ink-100 text-brand-700">
                              <Icon name={item.icon} className="h-4 w-4" />
                            </span>
                            {isUnread ? (
                              <span className="absolute -top-0.5 -end-0.5 size-2 rounded-full bg-brand-700 ring-2 ring-popover" />
                            ) : null}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span
                              className={cn(
                                "block text-xs leading-5 text-ink-900",
                                isUnread ? "font-bold" : "font-semibold",
                              )}
                            >
                              {item.title}
                            </span>
                            {item.description ? (
                              <span className="mt-0.5 block truncate text-[11px] leading-5 text-ink-500">
                                {item.description}
                              </span>
                            ) : null}
                            <span className="mt-0.5 block text-[11px] text-ink-500">
                              {relativeTime(new Date(item.date))}
                            </span>
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          </div>
        </Portal>
      ) : null}
    </div>
  );
}
