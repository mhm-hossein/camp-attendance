"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useFetcher, useRevalidator } from "react-router";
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
import { toPersianDigits } from "~/shared/persian";
import {
  Badge,
  Button,
  ChatAttachmentLinks,
  ChatComposer,
  ChatEventDivider,
  ChatMessage,
  ChatThread,
  Field,
  Input,
  Select,
  Textarea,
  Toast,
  Tooltip,
  toastKey,
  cn,
} from "~/components/ui";
import type { Tone } from "~/components/ui";
import { Icon } from "~/components/icons";
import { useDismissable } from "~/components/ui/overlay";
import { useSupportAttachments } from "~/hooks/use-support-attachments";
import { buildSupportTimeline } from "~/lib/support-timeline";

const STATUS_META: Record<SupportTicketStatus, { label: string; tone: Tone }> =
  {
    open: { label: "در انتظار پاسخ ادمین", tone: "brand" },
    // Once support replies, the ticket waits for the member's answer; reading
    // it only clears the unread badge, so keep the label focused on that.
    waiting: { label: "در انتظار پاسخ شما", tone: "amber" },
    done: { label: "بسته‌شده", tone: "slate" },
  };

const isUnreadForStudent = (ticket: SupportTicket) =>
  ticket.status === "waiting" &&
  (!ticket.studentReadAt || ticket.studentReadAt < ticket.updatedAt);

const dayPart = (iso: string) => iso.slice(0, 10);

type View = "list" | "new" | "chat";

/**
 * Floating support entry point for the /apply page. Hovering or focusing the
 * button shows the help tooltip; clicking opens a small panel. When the member
 * already has tickets the panel opens on the ticket list (never on a blank new
 * ticket form), and picking a ticket opens its conversation inside the same
 * panel. Tickets are stored against the member account, so they stay available
 * after reactivation and appear in the support history and audit trail.
 */
export function SupportWidget({
  tickets,
  action,
  requestedTicketId,
  onRequestedTicketHandled,
}: {
  tickets: SupportTicket[];
  /** Defaults to the current route (the apply action accepts JSON). */
  action?: string;
  /**
   * When set, the widget opens straight to this ticket's conversation. Used
   * by the /apply notification inbox so a ticket notification does not leave
   * the renewal page.
   */
  requestedTicketId?: string | null;
  onRequestedTicketHandled?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("list");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState<SupportTicketCategory>(
    DEFAULT_SUPPORT_TICKET_CATEGORY,
  );
  const [body, setBody] = useState("");
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [serverFieldErrors, setServerFieldErrors] = useState<
    Record<string, string> | undefined
  >(undefined);
  const {
    files: pendingAttachments,
    busy: attachmentBusy,
    error: attachmentError,
    addFile: addAttachment,
    removeFile: removeAttachment,
    clear: clearAttachments,
    buildPayloads,
  } = useSupportAttachments();
  const fetcher = useFetcher<ActionResult<{ ticketId: string }>>();
  const readFetcher = useFetcher<ActionResult>();
  const revalidator = useRevalidator();
  const handled = useRef<ActionResult | null>(null);
  const handledRead = useRef<ActionResult | null>(null);
  const intentRef = useRef<"create" | "reply" | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const panelId = useId();
  const subjectId = useId();
  const categoryId = useId();
  const messageId = useId();
  const busy = fetcher.state !== "idle";

  const close = useCallback(() => setOpen(false), []);
  useDismissable({
    open,
    onClose: close,
    triggerRef,
    floatingRef: panelRef,
  });

  useEffect(() => {
    const data = fetcher.data;
    if (!data || data === handled.current) return;
    handled.current = data;
    const intent = intentRef.current;
    if (data.ok) {
      clearAttachments();
      if (intent === "create") {
        // Keep the newly created ticket open in the conversation instead of
        // dropping the member back to the ticket list.
        setSubject("");
        setCategory(DEFAULT_SUPPORT_TICKET_CATEGORY);
        setBody("");
        setReply("");
        setServerFieldErrors(undefined);
        const createdId = data.data?.ticketId;
        if (createdId) {
          setActiveId(createdId);
          setView("chat");
        } else {
          setActiveId(null);
          setView("list");
        }
      } else if (intent === "reply") {
        setReply("");
      }
      void revalidator.revalidate();
    } else if (intent === "create") {
      setServerFieldErrors(data.fieldErrors);
    }
  }, [fetcher.data, revalidator, clearAttachments]);

  // Opening a ticket marks it read so the member's waiting badge clears once
  // they are back in the panel.
  useEffect(() => {
    const data = readFetcher.data;
    if (!data || data === handledRead.current) return;
    handledRead.current = data;
    if (data.ok) void revalidator.revalidate();
  }, [readFetcher.data, revalidator]);

  useEffect(() => {
    if (!open || view !== "new") return;
    const raf = window.requestAnimationFrame(() => {
      subjectRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, view]);

  const active = tickets.find((ticket) => ticket.id === activeId) ?? null;
  // While a newly created ticket is waiting for the revalidated list, stay on
  // the chat view (with activeId set) instead of flashing the list menu.
  const effectiveView: View =
    view === "chat" && !active && !activeId ? "list" : view;
  const canSubmit =
    subject.trim().length >= 3 && body.trim().length >= 5 && !busy;
  const canReply =
    (reply.trim().length > 0 || pendingAttachments.length > 0) &&
    !busy &&
    !sending &&
    !attachmentBusy;

  function openPanel() {
    setServerFieldErrors(undefined);
    setActiveId(null);
    setReply("");
    clearAttachments();
    // Members with existing tickets land on their history; first-time members
    // go straight to the new-ticket form.
    setView(tickets.length > 0 ? "list" : "new");
    setOpen(true);
  }

  function togglePanel() {
    if (open) {
      setOpen(false);
      return;
    }
    openPanel();
  }

  function openTicket(ticketId: string) {
    // In the /apply widget opening a conversation marks it read right away,
    // so there is no separate «خوانده شد» action.
    clearAttachments();
    setActiveId(ticketId);
    setView("chat");
    setReply("");
    const ticket = tickets.find((item) => item.id === ticketId);
    if (ticket && isUnreadForStudent(ticket)) markRead(ticketId);
  }

  function markRead(ticketId: string) {
    readFetcher.submit(
      { intent: "read", ticketId },
      {
        method: "post",
        encType: "application/json",
        ...(action ? { action } : null),
      },
    );
  }

  // A ticket notification on /apply opens the conversation in this widget
  // instead of navigating away from the renewal page.
  useEffect(() => {
    if (!requestedTicketId) return;
    const ticket = tickets.find((item) => item.id === requestedTicketId);
    if (ticket) {
      setServerFieldErrors(undefined);
      setOpen(true);
      openTicket(ticket.id);
    }
    onRequestedTicketHandled?.();
    // Only a new request should reopen the panel; tickets and the callback
    // change during revalidation and must not reopen a panel the user closed.
  }, [requestedTicketId]);

  function submit() {
    if (!canSubmit) return;
    intentRef.current = "create";
    setServerFieldErrors(undefined);
    fetcher.submit(
      {
        intent: "create",
        category,
        subject: subject.trim(),
        body: body.trim(),
      },
      {
        method: "post",
        encType: "application/json",
        ...(action ? { action } : null),
      },
    );
  }

  async function sendReply(ticketId: string) {
    if (!canReply || !active || active.status === "done") return;
    setSending(true);
    try {
      const payloads = await buildPayloads();
      if (!payloads) return;
      intentRef.current = "reply";
      fetcher.submit(
        {
          intent: "reply",
          ticketId,
          body: reply.trim(),
          attachments: payloads,
        },
        {
          method: "post",
          encType: "application/json",
          ...(action ? { action } : null),
        },
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <>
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
      {fetcher.data?.ok ? (
        <Toast
          key={toastKey(fetcher.data)}
          tone="success"
          position="bottom-left"
        >
          {fetcher.data.message ?? "تیکت شما ارسال شد."}
        </Toast>
      ) : null}

      <div className="no-print fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[max(1rem,env(safe-area-inset-bottom))] z-dropdown flex flex-col items-start gap-3 sm:right-6 sm:bottom-6">
        {open ? (
          <div
            ref={panelRef}
            id={panelId}
            role="dialog"
            aria-label="پشتیبانی"
            className={cn(
              "fade-in flex w-[min(23rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-ink-200 bg-popover text-popover-foreground shadow-pop",
              // Ticket list and conversation keep one fixed height; only the
              // new-ticket form shrinks to fit its shorter content.
              effectiveView === "new"
                ? "max-h-[min(70dvh,30rem)]"
                : "h-[min(70dvh,30rem)]",
            )}
          >
            <div className="flex shrink-0 items-center gap-2 border-b border-ink-200 px-3 py-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="بستن پشتیبانی"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cypress-600"
              >
                <Icon name="x" className="h-3.5 w-3.5" />
              </button>
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                  <Icon name="message" className="h-4 w-4" />
                </span>
                <p className="truncate text-xs font-extrabold text-ink-900">
                  ارتباط با پشتیبانی
                </p>
              </div>
            </div>

            {effectiveView === "list" ? (
              <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[0.6875rem] font-bold text-ink-800">
                    تیکت‌های شما{" "}
                    <span className="font-medium text-ink-500">
                      ({toPersianDigits(tickets.length)})
                    </span>
                  </p>
                  <Button
                    type="button"
                    size="xs"
                    icon="plus"
                    onClick={() => {
                      setServerFieldErrors(undefined);
                      setView("new");
                    }}
                  >
                    تیکت جدید
                  </Button>
                </div>
                {tickets.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-ink-300 px-3 py-6 text-center text-[0.6875rem] text-ink-500">
                    هنوز تیکتی ثبت نشده است.
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {tickets.map((ticket) => {
                      const meta = STATUS_META[ticket.status];
                      const last = ticket.messages[ticket.messages.length - 1];
                      const lastMessage =
                        last?.body ||
                        (last && last.attachments.length > 0
                          ? "فایل پیوست"
                          : "");
                      return (
                        <li key={ticket.id}>
                          <button
                            type="button"
                            onClick={() => openTicket(ticket.id)}
                            className="flex w-full flex-col gap-1 rounded-xl border border-ink-200 bg-card px-3 py-2 text-start transition-colors hover:border-brand-200 hover:bg-brand-50/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cypress-600"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="line-clamp-1 min-w-0 text-xs font-bold text-ink-900">
                                {ticket.subject}
                              </p>
                              {isUnreadForStudent(ticket) ? (
                                <Badge tone="amber">خوانده نشده</Badge>
                              ) : (
                                <Badge tone={meta.tone}>{meta.label}</Badge>
                              )}
                            </div>
                            {lastMessage ? (
                              <p className="line-clamp-1 text-[0.625rem] leading-5 text-ink-500">
                                {lastMessage}
                              </p>
                            ) : null}
                            <div className="mt-0.5 flex items-center justify-between gap-2 text-[0.625rem] text-ink-500">
                              <span className="flex items-center gap-1.5">
                                <span className="font-semibold text-brand-700">
                                  {ticket.category}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span dir="ltr">
                                  TK-{toPersianDigits(ticket.code)}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {formatJalali(dayPart(ticket.updatedAt))}
                                </span>
                              </span>
                              <Icon
                                name="chevron-left"
                                className="h-3.5 w-3.5 shrink-0 text-ink-400"
                              />
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ) : effectiveView === "new" ? (
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3.5 py-2.5">
                {tickets.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setServerFieldErrors(undefined);
                      setView("list");
                    }}
                    aria-label="بازگشت به تیکت‌ها"
                    title="بازگشت به تیکت‌ها"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-ink-200 bg-card text-brand-700 transition-colors hover:border-brand-300 hover:bg-brand-50"
                  >
                    <Icon name="arrow-right" className="h-3.5 w-3.5" />
                  </button>
                ) : null}
                <div className="space-y-3">
                  <Field label="دسته‌بندی" htmlFor={categoryId} required>
                    <Select
                      id={categoryId}
                      value={category}
                      onChange={(event) =>
                        setCategory(event.target.value as SupportTicketCategory)
                      }
                      disabled={busy}
                    >
                      {SUPPORT_TICKET_CATEGORIES.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    label="موضوع"
                    htmlFor={subjectId}
                    required
                    error={serverFieldErrors?.subject}
                  >
                    <Input
                      ref={subjectRef}
                      id={subjectId}
                      value={subject}
                      onChange={(event) => {
                        setSubject(event.target.value);
                        setServerFieldErrors(undefined);
                      }}
                      placeholder="مثلا: مشکل در پرداخت"
                      maxLength={120}
                      disabled={busy}
                    />
                  </Field>
                  <Field
                    label="پیام"
                    htmlFor={messageId}
                    required
                    error={serverFieldErrors?.body}
                  >
                    <Textarea
                      id={messageId}
                      value={body}
                      onChange={(event) => {
                        setBody(event.target.value);
                        setServerFieldErrors(undefined);
                      }}
                      placeholder="مشکل یا سوال خود را بنویسید."
                      rows={3}
                      maxLength={2000}
                      disabled={busy}
                    />
                  </Field>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[0.625rem] text-ink-500 tabular">
                      {toPersianDigits(body.length)} / ۲۰۰۰
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      icon="message"
                      loading={busy}
                      disabled={!canSubmit}
                      onClick={submit}
                    >
                      ارسال تیکت
                    </Button>
                  </div>
                </div>
              </div>
            ) : active ? (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="shrink-0 border-b border-ink-200 px-3 py-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setView("list")}
                      aria-label="بازگشت به تیکت‌ها"
                      title="بازگشت به تیکت‌ها"
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-brand-700 transition-colors hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cypress-600"
                    >
                      <Icon name="arrow-right" className="h-3.5 w-3.5" />
                    </button>
                    <h3 className="min-w-0 flex-1 truncate text-xs font-extrabold text-ink-900">
                      {active.subject}
                    </h3>
                    {isUnreadForStudent(active) ? (
                      <Badge tone="amber">خوانده نشده</Badge>
                    ) : (
                      <Badge tone={STATUS_META[active.status].tone}>
                        {STATUS_META[active.status].label}
                      </Badge>
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[0.5625rem] leading-4 text-ink-500">
                    <span className="font-semibold text-brand-700">
                      {active.category}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span dir="ltr">TK-{toPersianDigits(active.code)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatJalali(dayPart(active.createdAt))}</span>
                  </div>
                </div>

                <ChatThread className="min-h-0 flex-1 gap-2.5 overflow-y-auto px-3.5 py-3">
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
                    const own = message.senderRole === "student";
                    return (
                      <ChatMessage
                        key={message.id}
                        role={own ? "user" : "assistant"}
                        name={own ? undefined : "پشتیبانی"}
                        time={new Date(message.createdAt)}
                        continuation={continuation}
                        hideAvatar
                      >
                        {message.body ? (
                          <span dir="auto" className="block">
                            {message.body}
                          </span>
                        ) : null}
                        <ChatAttachmentLinks
                          attachments={message.attachments}
                          tone={own ? "own" : "default"}
                          className={message.body ? "mt-2" : undefined}
                        />
                      </ChatMessage>
                    );
                  })}
                </ChatThread>

                {active.status === "done" ? (
                  <div className="shrink-0 border-t border-ink-200 bg-ink-50 px-4 py-2 text-center text-[0.625rem] font-semibold text-ink-500">
                    این تیکت بسته شده است.
                  </div>
                ) : (
                  <div className="shrink-0 border-t border-ink-200 p-3">
                    <ChatComposer
                      value={reply}
                      onChange={setReply}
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
              </div>
            ) : null}
          </div>
        ) : null}

        <Tooltip
          content="سوال یا مشکلی دارید؟ به پشتیبانی تیکت ارسال کنید."
          side="top"
          align="end"
          disabled={open}
        >
          <button
            ref={triggerRef}
            type="button"
            onClick={togglePanel}
            aria-expanded={open}
            aria-controls={open ? panelId : undefined}
            aria-label={open ? "بستن پشتیبانی" : "ارسال تیکت به پشتیبانی"}
            className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-700 text-white shadow-modal transition-colors hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cypress-600 sm:h-14 sm:w-14"
          >
            <Icon
              name={open ? "x" : "message"}
              className="h-5 w-5 sm:h-6 sm:w-6"
            />
          </button>
        </Tooltip>
      </div>
    </>
  );
}
