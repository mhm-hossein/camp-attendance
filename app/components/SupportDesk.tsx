"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useFetcher, useRevalidator, useSearchParams } from "react-router";
import type {
  ActionResult,
  SupportTicket,
  SupportTicketStatus,
} from "~/shared/types";
import {
  DEFAULT_SUPPORT_TICKET_CATEGORY,
  SUPPORT_TICKET_CATEGORIES,
  type SupportTicketCategory,
} from "~/shared/constants";
import { formatJalali } from "~/shared/date";
import { normalizeSearchText, toPersianDigits } from "~/shared/persian";
import {
  Badge,
  Button,
  Card,
  ChatAttachmentLinks,
  ChatComposer,
  ChatEventDivider,
  ChatMessage,
  ChatThread,
  Combobox,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  Modal,
  Select,
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea,
  Toast,
  toastKey,
  cn,
} from "~/components/ui";
import { Icon } from "~/components/icons";
import { DangerHoverButton } from "~/components/animations";
import { useMorphPanelIn } from "~/components/animations/morph";
import {
  Portal,
  useDismissable,
  useFloatingPosition,
} from "~/components/ui/overlay";
import { useSupportAttachments } from "~/hooks/use-support-attachments";
import { buildSupportTimeline } from "~/lib/support-timeline";

const STATUS_META: Record<
  "student" | "admin",
  Record<
    SupportTicketStatus,
    { label: string; tone: "brand" | "amber" | "green" | "slate" }
  >
> = {
  student: {
    open: { label: "در انتظار پاسخ ادمین", tone: "brand" },
    // `waiting` means support has replied and the ball is back in the member's
    // court; opening the ticket clears the unread badge but keeps that state.
    waiting: { label: "در انتظار پاسخ شما", tone: "amber" },
    done: { label: "بسته‌شده", tone: "slate" },
  },
  admin: {
    open: { label: "در انتظار پاسخ شما", tone: "brand" },
    waiting: { label: "در انتظار پاسخ کاربر", tone: "amber" },
    done: { label: "بسته‌شده", tone: "slate" },
  },
};

const dayPart = (iso: string) => iso.slice(0, 10);

const filterTabClass = "shrink-0 whitespace-nowrap max-sm:px-2 max-sm:py-1";

const FILTER_OPTIONS = [
  { value: "all", label: "همه تیکت‌ها" },
  { value: "unread", label: "خوانده نشده" },
  ...SUPPORT_TICKET_CATEGORIES.map((item) => ({ value: item, label: item })),
];

/** A ticket is unread for the side awaiting a reply until it opens the thread. */
function isUnread(ticket: SupportTicket, viewer: "student" | "admin"): boolean {
  if (viewer === "admin" && ticket.status !== "open") return false;
  if (viewer === "student" && ticket.status !== "waiting") return false;
  const readAt = viewer === "admin" ? ticket.adminReadAt : ticket.studentReadAt;
  return !readAt || readAt < ticket.updatedAt;
}

/**
 * صندوق تیکت پشتیبانی (adapted from vibefarsi.ir/templates/support).
 * Three columns on desktop: ticket list, conversation thread and (for admins)
 * the case-status panel. Members can open new tickets; admins reply and close.
 */
export type TicketStudentOption = {
  id: string;
  firstName: string;
  lastName: string;
  seatNo: number;
  isActive: boolean;
};

export function SupportDesk({
  tickets,
  role,
  studentOptions = [],
  category,
  onCategoryChange,
  openTotal,
  unreadTotal,
}: {
  tickets: SupportTicket[];
  role: "student" | "admin";
  /** Members selectable by an admin when opening a ticket on their behalf. */
  studentOptions?: TicketStudentOption[];
  /** Admin category/unread filter shown as a segmented slider in the header. */
  category?: string;
  onCategoryChange?: (next: string) => void;
  /** Global counters for the admin header (not affected by the active filter). */
  openTotal?: number;
  unreadTotal?: number;
}) {
  const fetcher = useFetcher<ActionResult>();
  const readFetcher = useFetcher<ActionResult>();
  const revalidator = useRevalidator();
  const busy = fetcher.state !== "idle";
  const {
    files: pendingAttachments,
    busy: attachmentBusy,
    error: attachmentError,
    addFile: addAttachment,
    removeFile: removeAttachment,
    clear: clearAttachments,
    buildPayloads,
  } = useSupportAttachments();
  const [query, setQuery] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [newStudentId, setNewStudentId] = useState("");
  const [newSubject, setNewSubject] = useState("");
  const [newCategory, setNewCategory] = useState<SupportTicketCategory>(
    DEFAULT_SUPPORT_TICKET_CATEGORY,
  );
  const [newBody, setNewBody] = useState("");
  const [newTicketNotice, setNewTicketNotice] = useState<{
    id: number;
    text: string;
  } | null>(null);
  const handled = useRef<ActionResult | null>(null);
  const handledRead = useRef<ActionResult | null>(null);
  const readAttemptRef = useRef<string | null>(null);
  const handledParam = useRef<string | null>(null);
  const [searchParams] = useSearchParams();
  const ticketParam = searchParams.get("ticket");
  const viewerRole = role === "admin" ? "admin" : "student";
  const cardRef = useRef<HTMLDivElement | null>(null);
  const threadRef = useRef<HTMLElement | null>(null);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const filterTriggerRef = useRef<HTMLButtonElement>(null);
  const filterMenuRef = useRef<HTMLDivElement>(null);
  const filterMenuId = useId();
  const closeFilterMenu = useCallback(() => setFilterMenuOpen(false), []);
  useDismissable({
    open: filterMenuOpen,
    onClose: closeFilterMenu,
    triggerRef: filterTriggerRef,
    floatingRef: filterMenuRef,
  });
  const filterMenuPosition = useFloatingPosition({
    open: filterMenuOpen,
    triggerRef: filterTriggerRef,
    floatingRef: filterMenuRef,
    offset: 6,
    align: "start",
    matchWidth: true,
    estimatedHeight: 300,
  });
  useMorphPanelIn({
    open: filterMenuOpen,
    enabled: Boolean(filterMenuPosition),
    panelRef: filterMenuRef,
    triggerRef: filterTriggerRef,
    fromRadius: 12,
  });
  const [statusOpen, setStatusOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const deleteIntentRef = useRef<string | null>(null);
  const statusTriggerRef = useRef<HTMLButtonElement>(null);
  const statusPanelRef = useRef<HTMLDivElement>(null);
  const statusPanelId = useId();
  const closeStatus = useCallback(() => setStatusOpen(false), []);
  useDismissable({
    open: statusOpen,
    onClose: closeStatus,
    triggerRef: statusTriggerRef,
    floatingRef: statusPanelRef,
  });
  const statusPosition = useFloatingPosition({
    open: statusOpen,
    triggerRef: statusTriggerRef,
    floatingRef: statusPanelRef,
    offset: 8,
    align: "end",
    estimatedHeight: 360,
  });
  useMorphPanelIn({
    open: statusOpen,
    enabled: Boolean(statusPosition),
    panelRef: statusPanelRef,
    triggerRef: statusTriggerRef,
    fromRadius: 16,
  });

  useEffect(() => {
    setFilterMenuOpen(false);
  }, [category]);

  useEffect(() => {
    setStatusOpen(false);
  }, [activeId]);

  useEffect(() => {
    if (!filterMenuOpen) return;
    const raf = window.requestAnimationFrame(() => {
      filterMenuRef.current
        ?.querySelector<HTMLElement>('[role="menuitem"]')
        ?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [filterMenuOpen]);

  useEffect(() => {
    const data = fetcher.data;
    if (!data || data === handled.current) return;
    handled.current = data;
    if (data.ok) {
      setDraft("");
      clearAttachments();
      if (deleteIntentRef.current) {
        deleteIntentRef.current = null;
        setDeleteOpen(false);
        setStatusOpen(false);
        setActiveId(null);
      }
      if (newOpen) {
        setNewOpen(false);
        setNewSubject("");
        setNewCategory(DEFAULT_SUPPORT_TICKET_CATEGORY);
        setNewBody("");
        setActiveId(null);
      }
    }
  }, [fetcher.data, newOpen, clearAttachments]);

  // Reading a ticket clears its unread badge in the nav; revalidate the
  // route tree so the shell receives the updated count.
  useEffect(() => {
    const data = readFetcher.data;
    if (!data || data === handledRead.current) return;
    handledRead.current = data;
    if (data.ok) void revalidator.revalidate();
  }, [readFetcher.data, revalidator]);

  function openTicket(ticketId: string) {
    if (activeId === ticketId) return;
    clearAttachments();
    setActiveId(ticketId);
  }

  function closeTicket() {
    clearAttachments();
    setActiveId(null);
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 1023px)").matches
    ) {
      window.requestAnimationFrame(() => {
        cardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }

  // On phones the list and conversation share one column. Selecting a ticket
  // swaps the list for the thread, so bring the thread (and its composer)
  // into view instead of leaving the reader at the top of the card.
  useEffect(() => {
    if (!activeId || typeof window === "undefined") return;
    if (!window.matchMedia("(max-width: 1023px)").matches) return;
    const frame = window.requestAnimationFrame(() => {
      threadRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeId]);

  // A notification link can point straight at a ticket (?ticket=<id>).
  useEffect(() => {
    if (!ticketParam || ticketParam === handledParam.current) return;
    handledParam.current = ticketParam;
    if (!tickets.some((ticket) => ticket.id === ticketParam)) return;
    clearAttachments();
    setActiveId(ticketParam);
  }, [ticketParam, tickets, clearAttachments]);

  const filtered = tickets.filter((ticket) => {
    const q = normalizeSearchText(query.trim());
    if (!q) return true;
    const haystack = normalizeSearchText(
      [
        ticket.subject,
        ticket.category,
        ticket.studentName,
        String(ticket.code),
        `TK-${ticket.code}`,
      ].join(" "),
    );
    return haystack.includes(q);
  });
  // No ticket is opened by default: the conversation pane stays empty until
  // the viewer picks a ticket from the list.
  const active = tickets.find((ticket) => ticket.id === activeId) ?? null;
  const activeUnread = active ? isUnread(active, viewerRole) : false;

  // Opening a ticket from the list or a notification link marks it read for
  // the viewer automatically; there is no separate «خوانده شد» action. This
  // also covers a reply arriving while the conversation is already open.
  useEffect(() => {
    if (!active || !activeUnread) {
      readAttemptRef.current = null;
      return;
    }
    if (readAttemptRef.current === active.id) return;
    readAttemptRef.current = active.id;
    readFetcher.submit(
      { intent: "read", ticketId: active.id },
      { method: "post", encType: "application/json" },
    );
  }, [active, activeUnread, readFetcher]);

  const openCount = tickets.filter((ticket) => ticket.status !== "done").length;
  const openDisplay = openTotal ?? openCount;
  const unreadDisplay =
    unreadTotal ??
    tickets.filter((ticket) => isUnread(ticket, viewerRole)).length;
  const meta = STATUS_META[viewerRole];
  const currentFilter = category ?? "all";
  const currentFilterLabel =
    currentFilter === "unread"
      ? `خوانده نشده (${toPersianDigits(unreadDisplay)})`
      : currentFilter === "all"
        ? "همه تیکت‌ها"
        : currentFilter;

  async function sendReply(ticketId: string) {
    if (
      (!draft.trim() && pendingAttachments.length === 0) ||
      busy ||
      sending ||
      attachmentBusy
    ) {
      return;
    }
    setSending(true);
    try {
      const payloads = await buildPayloads();
      if (!payloads) return;
      fetcher.submit(
        {
          intent: "reply",
          ticketId,
          body: draft.trim(),
          attachments: payloads,
        },
        { method: "post", encType: "application/json" },
      );
    } finally {
      setSending(false);
    }
  }

  function setStatus(ticketId: string, status: SupportTicketStatus) {
    if (busy) return;
    fetcher.submit(
      { intent: "status", ticketId, status },
      { method: "post", encType: "application/json" },
    );
  }

  const stageIndex =
    active?.status === "done" ? 2 : active?.status === "waiting" ? 1 : 0;

  const renderStatusBody = () => {
    if (!active) return null;
    return (
      <>
        <ol className="space-y-4" aria-label="مراحل تیکت">
          {[
            {
              title: "ثبت تیکت",
              description: `توسط ${active.studentName}`,
              reached: true,
            },
            {
              title: "پاسخ پشتیبان",
              description: active.messages.some(
                (m) => m.senderRole === "admin",
              )
                ? "ارسال شد"
                : "در انتظار بررسی",
              reached: stageIndex >= 1,
            },
            {
              title: "بستن تیکت",
              description: active.closedAt
                ? formatJalali(dayPart(active.closedAt))
                : "هنوز بسته نشده",
              reached: stageIndex >= 2,
            },
          ].map((step, index) => (
            <li key={step.title} className="flex items-start gap-2.5">
              <span
                className={cn(
                  "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[0.625rem] font-bold ring-1 ring-inset",
                  step.reached
                    ? "bg-cypress-600 text-white ring-cypress-600"
                    : "bg-ink-50 text-ink-500 ring-ink-200",
                )}
              >
                {step.reached ? (
                  <Icon name="check" className="h-3.5 w-3.5" />
                ) : (
                  toPersianDigits(index + 1)
                )}
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-ink-800">{step.title}</p>
                <p className="mt-0.5 text-[0.625rem] leading-4 text-ink-500">
                  {step.description}
                </p>
              </div>
            </li>
          ))}
        </ol>

        <dl className="mt-6 space-y-2.5 border-t border-ink-100 pt-4 text-xs">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-ink-500">وضعیت</dt>
            <dd>
              <Badge tone={meta[active.status].tone}>
                {meta[active.status].label}
              </Badge>
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-ink-500">دسته‌بندی</dt>
            <dd className="font-bold text-ink-800">{active.category}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-ink-500">عضو</dt>
            <dd className="truncate font-bold text-ink-800">
              {active.studentName}
            </dd>
          </div>
          {active.seatNo > 0 ? (
            <div className="flex justify-between gap-2">
              <dt className="text-ink-500">صندلی</dt>
              <dd className="font-bold text-ink-800">
                {toPersianDigits(active.seatNo)}
              </dd>
            </div>
          ) : null}
          <div className="flex justify-between gap-2">
            <dt className="text-ink-500">کد تیکت</dt>
            <dd className="font-bold text-ink-800" dir="ltr">
              TK-{toPersianDigits(active.code)}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-ink-500">تاریخ ثبت</dt>
            <dd className="font-bold text-ink-800">
              {formatJalali(dayPart(active.createdAt))}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-ink-500">آخرین به‌روزرسانی</dt>
            <dd className="font-bold text-ink-800">
              {formatJalali(dayPart(active.updatedAt), "weekday")}
            </dd>
          </div>
        </dl>

        {role === "admin" ? (
          active.status !== "done" ? (
            <DangerHoverButton
              type="button"
              size="sm"
              className="mt-5 w-full text-danger-600"
              disabled={busy}
              onClick={() => setStatus(active.id, "done")}
            >
              <Icon name="check-circle" className="h-4 w-4" />
              بستن تیکت
            </DangerHoverButton>
          ) : (
            <Button
              type="button"
              variant="danger"
              size="sm"
              icon="trash"
              className="mt-5 w-full"
              disabled={busy}
              onClick={() => setDeleteOpen(true)}
            >
              حذف تیکت
            </Button>
          )
        ) : null}
      </>
    );
  };

  return (
    <div>
      {fetcher.data && !fetcher.data.ok ? (
        <Toast
          key={toastKey(fetcher.data)}
          tone="error"
          position="bottom-left"
          autoHideMs={7000}
        >
          {fetcher.data.error}
        </Toast>
      ) : null}
      {newTicketNotice ? (
        <Toast
          key={toastKey(newTicketNotice)}
          tone="warning"
          position="bottom-left"
          autoHideMs={7000}
        >
          {newTicketNotice.text}
        </Toast>
      ) : null}

      <div ref={cardRef} className="scroll-mt-20">
      <Card className="overflow-hidden" data-tour-id="support-desk">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-300 px-3 py-2.5 sm:gap-3 sm:px-5 sm:py-3">
          {role === "admin" ? (
            <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none sm:gap-2.5">
              {onCategoryChange ? (
                <>
                  {/* Phones fold the category strip into a compact dropdown,
                      matching the requests and reports filters. */}
                  <div className="relative min-w-0 flex-1 sm:hidden">
                    <button
                      ref={filterTriggerRef}
                      type="button"
                      onClick={() => setFilterMenuOpen((value) => !value)}
                      aria-haspopup="menu"
                      aria-expanded={filterMenuOpen}
                      aria-controls={
                        filterMenuOpen ? filterMenuId : undefined
                      }
                      aria-label="دسته‌بندی تیکت‌ها"
                      className={cn(
                        "flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border bg-card px-3 py-2 text-start text-xs font-bold text-ink-900 shadow-card transition-colors",
                        filterMenuOpen
                          ? "border-brand-400 ring-2 ring-brand-500/15"
                          : "border-ink-200 hover:border-ink-300",
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <Icon
                          name="list"
                          className="h-4 w-4 shrink-0 text-ink-500"
                        />
                        <span className="truncate">{currentFilterLabel}</span>
                      </span>
                      <Icon
                        name="chevron-down"
                        className={cn(
                          "h-4 w-4 shrink-0 text-ink-500 transition-transform",
                          filterMenuOpen && "rotate-180",
                        )}
                      />
                    </button>

                    {filterMenuOpen ? (
                      <Portal>
                        <div
                          ref={filterMenuRef}
                          id={filterMenuId}
                          role="menu"
                          aria-label="دسته‌بندی تیکت‌ها"
                          dir="rtl"
                          style={
                            filterMenuPosition ?? {
                              position: "fixed",
                              top: -9999,
                              left: -9999,
                            }
                          }
                          onKeyDown={(event) => {
                            if (
                              event.key === "ArrowDown" ||
                              event.key === "ArrowUp"
                            ) {
                              event.preventDefault();
                              const items = Array.from(
                                filterMenuRef.current?.querySelectorAll<HTMLElement>(
                                  '[role="menuitem"]',
                                ) ?? [],
                              );
                              if (items.length === 0) return;
                              const index = items.indexOf(
                                document.activeElement as HTMLElement,
                              );
                              const next =
                                event.key === "ArrowDown"
                                  ? (index + 1 + items.length) % items.length
                                  : (index - 1 + items.length) % items.length;
                              items[next]?.focus({ preventScroll: true });
                            } else if (event.key === "Tab") {
                              closeFilterMenu();
                            }
                          }}
                          className="z-dropdown max-h-[min(70dvh,20rem)] overflow-y-auto overscroll-contain rounded-xl border border-ink-200 bg-popover p-1.5 text-popover-foreground shadow-pop"
                        >
                          {FILTER_OPTIONS.map((option) => {
                            const active = currentFilter === option.value;
                            return (
                              <button
                                key={option.value}
                                type="button"
                                role="menuitem"
                                aria-current={active ? "page" : undefined}
                                onClick={() => {
                                  closeFilterMenu();
                                  if (!active) onCategoryChange(option.value);
                                }}
                                className={cn(
                                  "flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-start text-[0.8125rem] font-semibold outline-none transition-colors",
                                  active
                                    ? "bg-brand-700 text-white"
                                    : "text-ink-600 hover:bg-ink-50 hover:text-ink-900 focus-visible:bg-ink-50",
                                )}
                              >
                                <span className="flex items-center gap-2">
                                  {option.label}
                                  {option.value === "unread" ? (
                                    <span
                                      className={cn(
                                        "rounded-full px-1.5 text-[0.625rem] font-bold leading-4 tabular",
                                        active
                                          ? "bg-white/20 text-white"
                                          : "bg-warning-400 text-warning-950",
                                      )}
                                    >
                                      {toPersianDigits(unreadDisplay)}
                                    </span>
                                  ) : null}
                                </span>
                                {active ? (
                                  <Icon name="check" className="h-4 w-4" />
                                ) : null}
                              </button>
                            );
                          })}
                        </div>
                      </Portal>
                    ) : null}
                  </div>
                  <div className="hidden min-w-0 sm:block">
                    <Tabs
                      value={currentFilter}
                      onValueChange={onCategoryChange}
                    >
                      <TabsList aria-label="دسته‌بندی تیکت‌ها">
                        <TabsTrigger value="all" className={filterTabClass}>
                          همه
                        </TabsTrigger>
                        <TabsTrigger value="unread" className={filterTabClass}>
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                            خوانده نشده
                            <Badge
                              tone="amber"
                              className="px-1.5 py-0 text-[0.625rem] leading-4 tabular"
                            >
                              {toPersianDigits(unreadDisplay)}
                            </Badge>
                          </span>
                        </TabsTrigger>
                        {SUPPORT_TICKET_CATEGORIES.map((item) => (
                          <TabsTrigger
                            key={item}
                            value={item}
                            className={filterTabClass}
                          >
                            {item}
                          </TabsTrigger>
                        ))}
                      </TabsList>
                    </Tabs>
                  </div>
                </>
              ) : null}
              <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
                <Badge tone="brand">
                  {toPersianDigits(openDisplay)} تیکت باز
                </Badge>
              </div>
            </div>
          ) : (
            <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none sm:gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                <Icon name="message" className="h-[1.125rem] w-[1.125rem]" />
              </span>
              <div className="min-w-0">
                <div className="flex min-w-0 items-center gap-2">
                  <h2 className="truncate text-sm font-extrabold text-ink-900">
                    تیکت پشتیبانی
                  </h2>
                  <Badge tone="brand" className="shrink-0">
                    {toPersianDigits(openDisplay)} تیکت باز
                  </Badge>
                </div>
              </div>
            </div>
          )}
          <Button
            type="button"
            icon="plus"
            size="sm"
            className="shrink-0"
            onClick={() => {
              if (role === "admin" && studentOptions.length === 0) {
                setNewTicketNotice({
                  id: Date.now(),
                  text: "هیچ عضو فعالی وجود ندارد؛ ابتدا یک عضو فعال اضافه کنید.",
                });
                return;
              }
              setNewTicketNotice(null);
              setNewOpen(true);
              setNewStudentId("");
              setNewSubject("");
              setNewCategory(DEFAULT_SUPPORT_TICKET_CATEGORY);
              setNewBody("");
            }}
          >
            تیکت جدید
          </Button>
        </div>

        <div
          className={cn(
            "grid lg:h-[34rem] lg:grid-cols-[19rem_1fr] lg:overflow-hidden",
            role === "admin" && active && "lg:grid-cols-[19rem_1fr_15rem]",
          )}
        >
          {/* Ticket list */}
          <aside
            className={cn(
              "min-h-0 min-w-0 flex-col border-b border-ink-300 lg:flex lg:overflow-hidden lg:border-b-0 lg:border-e",
              active ? "hidden lg:flex" : "flex",
            )}
          >
            <div className="p-3">
              <Input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="جست‌وجوی تیکت…"
                aria-label="جست‌وجوی تیکت"
                className="py-2 text-xs"
              />
            </div>
            {filtered.length === 0 ? (
              <div className="p-3">
                <EmptyState
                  icon="message"
                  title="تیکتی پیدا نشد"
                  description={
                    tickets.length === 0
                      ? "هنوز تیکتی ثبت نشده است."
                      : "عبارت دیگری امتحان کنید."
                  }
                />
              </div>
            ) : (
              <ul className="max-h-[min(28rem,65dvh)] min-h-0 divide-y divide-ink-100 overflow-y-auto lg:max-h-none lg:flex-1">
                {filtered.map((ticket) => {
                  const selected = active?.id === ticket.id;
                  return (
                    <li key={ticket.id}>
                      <button
                        type="button"
                        onClick={() => openTicket(ticket.id)}
                        aria-pressed={selected}
                        className={cn(
                          "flex w-full flex-col gap-1 px-4 py-3 text-start transition-colors hover:bg-ink-50",
                          selected && "bg-brand-50/70",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            dir="ltr"
                            className="font-mono text-[0.625rem] font-bold text-ink-500"
                          >
                            TK-{toPersianDigits(ticket.code)}
                          </span>
                          {isUnread(ticket, viewerRole) ? (
                            <Badge tone="amber">خوانده نشده</Badge>
                          ) : (
                            <Badge tone={meta[ticket.status].tone}>
                              {meta[ticket.status].label}
                            </Badge>
                          )}
                        </div>
                        <p className="line-clamp-1 text-xs font-bold text-ink-900">
                          {ticket.subject}
                        </p>
                        <p className="truncate text-[0.625rem] text-ink-500">
                          <span className="font-semibold text-brand-700">
                            {ticket.category}
                          </span>{" "}
                          · {role === "admin" ? ticket.studentName : "شما"} ·{" "}
                          {formatJalali(dayPart(ticket.updatedAt))}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>

          {/* Conversation */}
          {active ? (
            <section
              ref={threadRef}
              className="flex h-[min(32rem,70dvh)] min-h-0 min-w-0 scroll-mt-20 flex-col lg:h-auto"
            >
              <div className="shrink-0 border-b border-ink-100 px-4 py-3 sm:px-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex min-w-0 max-w-full items-center gap-1.5">
                        <button
                          type="button"
                          onClick={closeTicket}
                          aria-label="بازگشت به فهرست تیکت‌ها"
                          title="بازگشت به فهرست تیکت‌ها"
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-ink-200 bg-card text-ink-500 shadow-card transition-colors hover:bg-ink-50 hover:text-ink-900 lg:hidden"
                        >
                          <Icon name="chevron-right" className="h-3.5 w-3.5" />
                        </button>
                        <h3 className="min-w-0 truncate text-sm font-extrabold text-ink-900 lg:whitespace-normal">
                          {active.subject}
                        </h3>
                      </div>
                      <Badge
                        tone={meta[active.status].tone}
                        className="max-lg:hidden"
                      >
                        {meta[active.status].label}
                      </Badge>
                    </div>
                    {/* Phones keep only the ticket title and sender name; the
                        remaining metadata lives inside the info panel. */}
                    <p className="mt-0.5 truncate text-[0.6875rem] text-ink-500 lg:hidden">
                      {active.studentName}
                    </p>
                    <p className="mt-1 hidden text-[0.6875rem] text-ink-500 lg:block">
                      <span className="font-semibold text-brand-700">
                        {active.category}
                      </span>{" "}
                      · {active.studentName}
                      {active.seatNo > 0
                        ? ` — صندلی ${toPersianDigits(active.seatNo)}`
                        : ""}{" "}
                      · آخرین به‌روزرسانی{" "}
                      {formatJalali(dayPart(active.updatedAt), "weekday")}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 lg:hidden">
                    <button
                      ref={statusTriggerRef}
                      type="button"
                      onClick={() => setStatusOpen((value) => !value)}
                      aria-label="وضعیت و اطلاعات تیکت"
                      aria-haspopup="dialog"
                      aria-expanded={statusOpen}
                      aria-controls={statusOpen ? statusPanelId : undefined}
                      className={cn(
                        "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border bg-card shadow-card transition-colors",
                        statusOpen
                          ? "border-brand-400 text-brand-700 ring-2 ring-brand-500/15"
                          : "border-ink-200 text-ink-500 hover:bg-ink-50 hover:text-ink-900",
                      )}
                    >
                      <Icon name="info" className="h-4.5 w-4.5" />
                    </button>
                  </div>
                </div>
              </div>

              <ChatThread className="min-h-0 flex-1 p-4 sm:p-5">
                {buildSupportTimeline(active).map((entry) => {
                  if (entry.kind === "event") {
                    return (
                      <ChatEventDivider
                        key={entry.event.id}
                        label={
                          entry.event.type === "closed"
                            ? "تیکت بسته شد"
                            : "تیکت مجدداً باز شد"
                        }
                        time={new Date(entry.event.createdAt)}
                      />
                    );
                  }
                  const { message, continuation } = entry;
                  const isOwn =
                    (viewerRole === "admin" &&
                      message.senderRole === "admin") ||
                    (viewerRole === "student" &&
                      message.senderRole === "student");
                  return (
                    <ChatMessage
                      key={message.id}
                      role={isOwn ? "user" : "assistant"}
                      name={message.senderName}
                      time={new Date(message.createdAt)}
                      continuation={continuation}
                    >
                      {message.body ? (
                        <span dir="auto" className="block">
                          {message.body}
                        </span>
                      ) : null}
                      <ChatAttachmentLinks
                        attachments={message.attachments}
                        tone={isOwn ? "own" : "default"}
                        className={message.body ? "mt-2" : undefined}
                      />
                    </ChatMessage>
                  );
                })}
              </ChatThread>

              {active.status === "done" ? (
                <div className="shrink-0 border-t border-ink-100 bg-ink-50 px-4 py-3 text-center text-[0.6875rem] font-semibold text-ink-500">
                  این تیکت بسته شده است.
                  {role === "admin" ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setStatus(active.id, "open")}
                      className="ms-2 font-bold text-brand-700 hover:underline disabled:opacity-50"
                    >
                      بازگشایی
                    </button>
                  ) : null}
                </div>
              ) : (
                <div className="shrink-0 border-t border-ink-100 p-3 sm:px-4 sm:py-3.5">
                  <ChatComposer
                    value={draft}
                    onChange={setDraft}
                    onSend={() => {
                      void sendReply(active.id);
                    }}
                    disabled={busy || sending}
                    loading={busy || sending}
                    attachments={pendingAttachments}
                    onAddAttachment={addAttachment}
                    onRemoveAttachment={removeAttachment}
                    attachmentBusy={attachmentBusy}
                    attachmentError={attachmentError}
                  />
                </div>
              )}
            </section>
          ) : (
            <section className="hidden items-center justify-center p-6 lg:flex">
              <EmptyState
                icon="message"
                title="تیکتی انتخاب نشده است"
                description="از فهرست سمت راست یک تیکت را انتخاب کنید."
              />
            </section>
          )}

          {/* Status timeline (admin, desktop column only) */}
          {role === "admin" && active ? (
            <aside className="hidden min-h-0 overflow-y-auto p-4 lg:block lg:border-s lg:border-ink-100">
              <h3 className="mb-4 text-xs font-extrabold text-ink-800">
                وضعیت تیکت
              </h3>
              {renderStatusBody()}
            </aside>
          ) : null}
        </div>
      </Card>
      </div>

      {/* Phones show the ticket status/details as an on-demand panel. */}
      {active && statusOpen ? (
        <Portal>
          <div
            ref={statusPanelRef}
            id={statusPanelId}
            role="dialog"
            aria-label="وضعیت تیکت"
            dir="rtl"
            style={
              statusPosition ?? {
                position: "fixed",
                top: -9999,
                left: -9999,
              }
            }
            className="z-dropdown flex max-h-[min(70dvh,26rem)] w-[min(17rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border border-ink-200 bg-popover text-popover-foreground shadow-pop lg:hidden"
          >
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-ink-100 px-4 py-3">
              <h3 className="text-xs font-extrabold text-ink-800">
                وضعیت تیکت
              </h3>
              <button
                type="button"
                aria-label="بستن وضعیت تیکت"
                onClick={closeStatus}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-ink-50 hover:text-ink-900"
              >
                <Icon name="x" className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
              {renderStatusBody()}
            </div>
          </div>
        </Portal>
      ) : null}

      {role === "student" || studentOptions.length > 0 ? (
        <Modal
          open={newOpen}
          onClose={() => {
            if (busy) return;
            setNewOpen(false);
          }}
          busy={busy}
          title={
            role === "admin" ? "ایجاد تیکت برای عضو" : "تیکت پشتیبانی جدید"
          }
          footer={
            <>
              <DangerHoverButton
                type="button"
                variant="outline"
                size="sm"
                className="min-w-28"
                onClick={() => setNewOpen(false)}
                disabled={busy}
              >
                انصراف
              </DangerHoverButton>
              <Button
                type="button"
                icon="plus"
                size="sm"
                className="min-w-28"
                loading={busy}
                disabled={
                  !newSubject.trim() ||
                  !newBody.trim() ||
                  (role === "admin" && !newStudentId) ||
                  busy
                }
                onClick={() => {
                  if (
                    !newSubject.trim() ||
                    !newBody.trim() ||
                    (role === "admin" && !newStudentId) ||
                    busy
                  ) {
                    return;
                  }
                  fetcher.submit(
                    {
                      intent: "create",
                      ...(role === "admin"
                        ? { studentId: newStudentId }
                        : null),
                      category: newCategory,
                      subject: newSubject.trim(),
                      body: newBody.trim(),
                    },
                    { method: "post", encType: "application/json" },
                  );
                }}
              >
                {role === "admin" ? "ایجاد تیکت" : "ارسال تیکت"}
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            {role === "admin" ? (
              <Field label="عضو" htmlFor="ticket-student" required>
                <Combobox
                  id="ticket-student"
                  options={studentOptions.map((student) => ({
                    value: student.id,
                    label: `${student.firstName} ${student.lastName}${
                      student.seatNo > 0
                        ? ` — صندلی ${toPersianDigits(student.seatNo)}`
                        : " — بدون صندلی"
                    }`,
                  }))}
                  value={newStudentId}
                  onChange={setNewStudentId}
                  placeholder="جست‌وجوی نام عضو…"
                  emptyText="عضوی پیدا نشد"
                  strict
                  required
                />
              </Field>
            ) : null}
            <Field label="دسته‌بندی" htmlFor="ticket-category" required>
              <Select
                id="ticket-category"
                value={newCategory}
                onChange={(event) =>
                  setNewCategory(event.target.value as SupportTicketCategory)
                }
                required
              >
                {SUPPORT_TICKET_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="موضوع" htmlFor="ticket-subject" required>
              <Input
                id="ticket-subject"
                value={newSubject}
                onChange={(event) => setNewSubject(event.target.value)}
                placeholder="مثلاً مشکل در ثبت ورود"
                maxLength={120}
                required
              />
            </Field>
            <Field label="توضیحات" htmlFor="ticket-body" required>
              <Textarea
                id="ticket-body"
                value={newBody}
                onChange={(event) => setNewBody(event.target.value)}
                placeholder="مشکل خود را با جزئیات بنویسید…"
                rows={5}
                maxLength={2000}
                required
              />
            </Field>
          </div>
        </Modal>
      ) : null}

      <ConfirmDialog
        open={Boolean(active) && deleteOpen}
        onClose={() => {
          if (!busy) setDeleteOpen(false);
        }}
        title="حذف کامل تیکت"
        description={
          active
            ? `تیکت «${active.subject}» برای همیشه حذف می‌شود.`
            : undefined
        }
        tone="danger"
        confirmLabel="حذف تیکت"
        loading={busy}
        onConfirm={() => {
          if (!active || busy) return;
          deleteIntentRef.current = active.id;
          fetcher.submit(
            { intent: "delete", ticketId: active.id },
            { method: "post", encType: "application/json" },
          );
        }}
      >
        <div className="flex items-start gap-2.5 rounded-xl border border-danger-200 bg-danger-50 px-3.5 py-3 text-xs leading-6 text-danger-800">
          <Icon name="warning" className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            همهٔ پیام‌ها، رویدادها، پیوست‌ها و فایل‌های ذخیره‌شدهٔ این تیکت پاک
            می‌شوند و قابل بازیابی نیستند.
          </p>
        </div>
      </ConfirmDialog>
    </div>
  );
}
