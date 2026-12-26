import type { Route } from "./+types/admin.reports";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Form, Link, useNavigate, useSearchParams } from "react-router";
import { requireAdmin, getParam } from "~/.server/guards";
import {
  getAttendanceRange,
  getDailyReport,
  getPaymentsRange,
  getStudentSummaries,
} from "~/.server/services/reports";
import { getSettings } from "~/.server/services/settings";
import {
  formatJalali,
  isDateString,
  localTimeString,
  resolveReportRange,
  todayLocalDate,
} from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import { StatusBadge } from "~/components/attendance";
import {
  Badge,
  Button,
  Card,
  Field,
  CardHeader,
  EmptyState,
  MobileStatTable,
  PageHeader,
  Stat,
  Tabs,
  TabsList,
  TabsTrigger,
  cn,
} from "~/components/ui";
import { Icon } from "~/components/icons";
import {
  Portal,
  useDismissable,
  useFloatingPosition,
} from "~/components/ui/overlay";
import { JalaliDatePicker } from "~/components/jalali-date-picker";
import { ExportButton } from "~/components/export-button";
import { useMorphPanelIn } from "~/components/animations/morph";
import { formatMinutes, formatToman, formatHours } from "~/lib/format";

type Tab = "daily" | "summary" | "detail" | "payments";

const TAB_LABELS: Record<Tab, string> = {
  daily: "گزارش روزانه",
  summary: "خلاصه اعضا",
  detail: "ریز رکوردها",
  payments: "پرداخت‌ها",
};

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request);
  const url = new URL(request.url);
  const settings = await getSettings();
  const today = todayLocalDate(settings.timezone);

  const tabRaw = getParam(url, "tab", "daily");
  const tab: Tab = (
    ["daily", "summary", "detail", "payments"] as const
  ).includes(tabRaw as Tab)
    ? (tabRaw as Tab)
    : "daily";

  const dateRaw = getParam(url, "date", today);
  const date = isDateString(dateRaw) ? dateRaw : today;
  const range = getParam(url, "range", "week");
  const { from, to } = resolveReportRange(url.searchParams, today);

  const studentId = getParam(url, "studentId");

  const [daily, summaries, payments, detail] = await Promise.all([
    tab === "daily" ? getDailyReport(date) : Promise.resolve([]),
    tab === "summary" ? getStudentSummaries(from, to) : Promise.resolve([]),
    tab === "payments" ? getPaymentsRange(from, to) : Promise.resolve([]),
    tab === "detail"
      ? getAttendanceRange(from, to, studentId || undefined)
      : Promise.resolve([]),
  ]);

  const dailyTotals = {
    present: daily.filter((row) => row.state.entry1).length,
    complete: daily.filter((row) => row.state.completed).length,
    minutes: daily.reduce((sum, row) => sum + row.minutes, 0),
    open: daily.reduce((sum, row) => sum + row.openSessions, 0),
  };

  const summaryTotals = {
    minutes: summaries.reduce((sum, row) => sum + row.minutes, 0),
    sessions: summaries.reduce((sum, row) => sum + row.sessions, 0),
    days: summaries.reduce((sum, row) => sum + row.days, 0),
    activeMembers: summaries.filter((row) => row.sessions > 0).length,
  };

  const paymentTotals = {
    sum: payments.reduce((sum, row) => sum + row.amount, 0),
    count: payments.length,
    members: new Set(payments.map((row) => row.studentId)).size,
  };

  return {
    tab,
    date,
    today,
    from,
    to,
    range,
    timeZone: settings.timezone,
    daily,
    dailyTotals,
    summaries,
    summaryTotals,
    payments,
    paymentTotals,
    detail,
  };
}

export function meta() {
  return [{ title: "گزارش‌ها | سرو" }];
}

export default function AdminReports({ loaderData }: Route.ComponentProps) {
  const {
    tab,
    date,
    from,
    to,
    timeZone,
    daily,
    dailyTotals,
    summaries,
    summaryTotals,
    payments,
    paymentTotals,
    detail,
  } = loaderData;
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [fromValue, setFromValue] = useState(from);
  const [toValue, setToValue] = useState(to);
  // Phones render long report lists in pages instead of one huge DOM: the
  // desktop tables stay complete, mobile card lists grow on demand.
  const [mobileLimit, setMobileLimit] = useState(20);
  const showMoreMobile = () => setMobileLimit((value) => value + 40);
  useEffect(() => {
    setMobileLimit(20);
  }, [tab, from, to]);

  // Follow the loader when the URL changes through a link, back/forward or a
  // quick range. Otherwise the pickers and the export link keep the previous
  // values even though the tables below already show the new range.
  useEffect(() => {
    setFromValue(from);
    setToValue(to);
  }, [from, to]);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useDismissable({
    open: menuOpen,
    onClose: closeMenu,
    triggerRef: menuTriggerRef,
    floatingRef: menuRef,
  });
  const menuPosition = useFloatingPosition({
    open: menuOpen,
    triggerRef: menuTriggerRef,
    floatingRef: menuRef,
    offset: 6,
    align: "start",
    matchWidth: true,
    estimatedHeight: 196,
  });
  useMorphPanelIn({
    open: menuOpen,
    enabled: Boolean(menuPosition),
    panelRef: menuRef,
    triggerRef: menuTriggerRef,
    fromRadius: 12,
  });

  useEffect(() => {
    setMenuOpen(false);
  }, [tab]);

  useEffect(() => {
    if (!menuOpen) return;
    const raf = window.requestAnimationFrame(() => {
      menuRef.current
        ?.querySelector<HTMLElement>('[role="menuitem"]')
        ?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [menuOpen]);

  const tabLink = (nextTab: Tab) => {
    const next = new URLSearchParams(params);
    next.set("tab", nextTab);
    return `?${next.toString()}`;
  };

  const exportParams = new URLSearchParams(params);
  exportParams.set("tab", tab);
  exportParams.set("date", date);
  exportParams.set("from", from);
  exportParams.set("to", to);
  const exportHref = `/api/admin/export?${exportParams.toString()}`;

  return (
    <div>
      <PageHeader
        title="گزارش‌ها"
        inlineActions
        actions={<ExportButton href={exportHref} />}
      />

      <div className="mb-4" data-tour-id="reports-tabs">
        {/* Phones use the same compact toggle as the requests section; tablets
            and desktop keep the full tab strip. */}
        <div className="relative sm:hidden">
          <button
            ref={menuTriggerRef}
            type="button"
            onClick={() => setMenuOpen((value) => !value)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-controls={menuOpen ? menuId : undefined}
            className={cn(
              "flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border bg-card px-3.5 py-2 text-start text-[0.8125rem] font-bold text-ink-900 shadow-card transition-colors",
              menuOpen
                ? "border-brand-400 ring-2 ring-brand-500/15"
                : "border-ink-200 hover:border-ink-300",
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Icon name="list" className="h-4 w-4 shrink-0 text-ink-500" />
              <span className="truncate">{TAB_LABELS[tab]}</span>
            </span>
            <Icon
              name="chevron-down"
              className={cn(
                "h-4 w-4 shrink-0 text-ink-500 transition-transform",
                menuOpen && "rotate-180",
              )}
            />
          </button>

          {menuOpen ? (
            <Portal>
              <div
                ref={menuRef}
                id={menuId}
                role="menu"
                aria-label="بخش‌های گزارش"
                dir="rtl"
                style={
                  menuPosition ?? { position: "fixed", top: -9999, left: -9999 }
                }
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                    event.preventDefault();
                    const items = Array.from(
                      menuRef.current?.querySelectorAll<HTMLElement>(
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
                    setMenuOpen(false);
                  }
                }}
                className="z-dropdown max-h-[min(70dvh,20rem)] overflow-y-auto overscroll-contain rounded-xl border border-ink-200 bg-popover p-1.5 text-popover-foreground shadow-pop"
              >
                {(Object.keys(TAB_LABELS) as Tab[]).map((item) => {
                  const active = tab === item;
                  return (
                    <Link
                      key={item}
                      to={tabLink(item)}
                      role="menuitem"
                      aria-current={active ? "page" : undefined}
                      onClick={closeMenu}
                      className={cn(
                        "flex min-h-11 items-center justify-between gap-2 rounded-lg px-3 py-2 text-[0.8125rem] font-semibold outline-none transition-colors",
                        active
                          ? "bg-brand-700 text-white"
                          : "text-ink-600 hover:bg-ink-50 hover:text-ink-900 focus-visible:bg-ink-50",
                      )}
                    >
                      {TAB_LABELS[item]}
                      {active ? (
                        <Icon name="check" className="h-4 w-4" />
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            </Portal>
          ) : null}
        </div>

        <div className="hidden sm:block">
          <Tabs
            value={tab}
            onValueChange={(next) => navigate(tabLink(next as Tab))}
          >
            <TabsList aria-label="بخش‌های گزارش" fill>
              {(Object.keys(TAB_LABELS) as Tab[]).map((item) => (
                <TabsTrigger
                  key={item}
                  value={item}
                  className="flex flex-1 items-center justify-center text-center text-xs"
                >
                  {TAB_LABELS[item]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
      </div>

      {tab !== "daily" ? (
        <Card className="mb-4 p-3">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-ink-800">
                بازهٔ دلخواه گزارش
              </p>
              <p className="mt-0.5 text-[0.625rem] text-ink-500">
                تاریخ شروع و پایان را انتخاب کنید.
              </p>
            </div>
            <div className="flex items-center gap-2 text-[0.6875rem] font-semibold text-ink-600">
              <span>{formatJalali(from, "numeric")}</span>
              <span>تا</span>
              <span>{formatJalali(to, "numeric")}</span>
            </div>
          </div>
          <Form
            method="get"
            className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_1fr_auto] sm:gap-3"
          >
            <input type="hidden" name="tab" value={tab} />
            <Field
              label="از تاریخ"
              htmlFor="report-from"
              required
              className="min-w-0"
            >
              <JalaliDatePicker
                value={fromValue}
                today={loaderData.today}
                onChange={setFromValue}
                triggerClassName="max-sm:gap-1 max-sm:px-2 max-sm:text-[0.6875rem]"
              />
              <input type="hidden" name="from" value={fromValue} />
            </Field>
            <Field
              label="تا تاریخ"
              htmlFor="report-to"
              required
              className="min-w-0"
            >
              <JalaliDatePicker
                value={toValue}
                today={loaderData.today}
                onChange={setToValue}
                triggerClassName="max-sm:gap-1 max-sm:px-2 max-sm:text-[0.6875rem]"
              />
              <input type="hidden" name="to" value={toValue} />
            </Field>
            <Button
              type="submit"
              icon="check"
              className="col-span-2 sm:col-span-1"
            >
              اعمال بازه
            </Button>
          </Form>
        </Card>
      ) : null}

      {tab === "daily" ? (
        <>
          <MobileStatTable
            layout="grid"
            className="mb-4"
            items={[
              { label: "حاضر", value: toPersianDigits(dailyTotals.present) },
              {
                label: "تکمیل‌شده",
                value: toPersianDigits(dailyTotals.complete),
              },
              {
                label: "مجموع حضور",
                value: formatMinutes(dailyTotals.minutes),
              },
              { label: "بدون خروج", value: toPersianDigits(dailyTotals.open) },
            ]}
          />
          <div className="mb-4 hidden grid-cols-2 gap-3 sm:grid lg:grid-cols-4">
            <Stat
              label="حاضر"
              value={toPersianDigits(dailyTotals.present)}
              icon="users"
              tone="brand"
            />
            <Stat
              label="تکمیل‌شده"
              value={toPersianDigits(dailyTotals.complete)}
              icon="check-circle"
              tone="green"
            />
            <Stat
              label="مجموع حضور"
              value={formatMinutes(dailyTotals.minutes)}
              icon="clock"
              tone="sky"
            />
            <Stat
              label="بدون خروج"
              value={toPersianDigits(dailyTotals.open)}
              icon="warning"
              tone="amber"
            />
          </div>

          <Card className="overflow-hidden">
            <CardHeader
              title={`گزارش روز ${formatJalali(date, "weekday")}`}
              action={
                <Badge tone="slate">{toPersianDigits(daily.length)} عضو</Badge>
              }
              icon="clipboard"
            />
            {daily.length === 0 ? (
              <EmptyState title="داده‌ای برای این روز نیست" icon="calendar" />
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[52rem] border-separate border-spacing-0 text-sm">
                    <thead>
                      <tr className="bg-ink-50/80 text-[0.6875rem] text-ink-500">
                        <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">
                          عضو
                        </th>
                        <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                          صندلی
                        </th>
                        <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                          ورود
                        </th>
                        <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                          خروج
                        </th>
                        <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                          ورود
                        </th>
                        <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                          خروج
                        </th>
                        <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                          مدت
                        </th>
                        <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                          وضعیت
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {daily.map((row) => (
                        <tr
                          key={row.studentId}
                          className="odd:bg-card even:bg-ink-50/40"
                        >
                          <td className="border-b border-ink-100 px-3 py-2.5">
                            <Link
                              to={`/admin/students/${row.studentId}`}
                              className="text-xs font-bold text-ink-900 hover:text-brand-700"
                            >
                              {row.firstName} {row.lastName}
                            </Link>
                            <p className="text-[0.625rem] text-ink-500">
                              {row.grade ?? "—"}
                            </p>
                          </td>
                          <td className="border-b border-ink-100 px-3 py-2.5 text-center">
                            <Badge tone="brand">
                              {toPersianDigits(row.seatNo)}
                            </Badge>
                          </td>
                          <TimeCell
                            value={row.state.entry1}
                            timeZone={timeZone}
                          />
                          <TimeCell
                            value={row.state.exit1}
                            timeZone={timeZone}
                          />
                          <TimeCell
                            value={row.state.entry2}
                            timeZone={timeZone}
                          />
                          <TimeCell
                            value={row.state.exit2}
                            timeZone={timeZone}
                          />
                          <td className="border-b border-ink-100 px-3 py-2.5 text-center text-[0.6875rem] text-ink-600">
                            {formatMinutes(row.minutes)}
                          </td>
                          <td className="border-b border-ink-100 px-3 py-2.5 text-center">
                            <StatusBadge state={row.state} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div
                  role="list"
                  aria-label="گزارش روز"
                  className="space-y-2 p-3 md:hidden"
                >
                  {daily.slice(0, mobileLimit).map((row) => (
                    <div
                      key={row.studentId}
                      role="listitem"
                      className="rounded-xl border border-ink-200 bg-card p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link
                            to={`/admin/students/${row.studentId}`}
                            className="block truncate text-sm font-bold text-ink-900 hover:text-brand-700"
                          >
                            {row.firstName} {row.lastName}
                          </Link>
                          <p className="mt-0.5 text-[0.6875rem] text-ink-500">
                            {row.grade ?? "—"}
                          </p>
                        </div>
                        <Badge tone="brand" className="shrink-0">
                          صندلی {toPersianDigits(row.seatNo)}
                        </Badge>
                      </div>
                      <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                        {(
                          [
                            ["ورود اول", row.state.entry1],
                            ["خروج اول", row.state.exit1],
                            ["ورود دوم", row.state.entry2],
                            ["خروج دوم", row.state.exit2],
                          ] as const
                        ).map(([label, value]) => (
                          <div
                            key={label}
                            className="rounded-lg bg-ink-50 px-1.5 py-1.5 text-center"
                          >
                            <p className="text-[0.5625rem] font-medium text-ink-500">
                              {label}
                            </p>
                            <p className="text-[0.6875rem] font-bold text-ink-700 tabular">
                              {value
                                ? toPersianDigits(
                                    localTimeString(value, timeZone),
                                  )
                                : "—"}
                            </p>
                          </div>
                        ))}
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-[0.6875rem] text-ink-600">
                          <Icon
                            name="clock"
                            className="h-3.5 w-3.5 text-ink-400"
                          />
                          {formatMinutes(row.minutes)}
                        </span>
                        <StatusBadge state={row.state} />
                      </div>
                    </div>
                  ))}
                </div>
                <MobileShowMore
                  shown={daily.length}
                  limit={mobileLimit}
                  onMore={showMoreMobile}
                />
              </>
            )}
          </Card>
        </>
      ) : null}

      {tab === "summary" ? (
        <>
          <MobileStatTable
            layout="grid"
            className="mb-4"
            items={[
              {
                label: "اعضای دارای حضور",
                value: toPersianDigits(summaryTotals.activeMembers),
              },
              {
                label: "مجموع روزهای حضور",
                value: toPersianDigits(summaryTotals.days),
              },
              {
                label: "مجموع رکوردها",
                value: toPersianDigits(summaryTotals.sessions),
              },
              {
                label: "مجموع ساعات",
                value: formatHours(summaryTotals.minutes),
              },
            ]}
          />
          <div className="mb-4 hidden grid-cols-2 gap-3 sm:grid lg:grid-cols-4">
            <Stat
              label="اعضای دارای حضور"
              value={toPersianDigits(summaryTotals.activeMembers)}
              icon="users"
              tone="brand"
            />
            <Stat
              label="مجموع روزهای حضور"
              value={toPersianDigits(summaryTotals.days)}
              icon="calendar"
              tone="sky"
            />
            <Stat
              label="مجموع رکوردها"
              value={toPersianDigits(summaryTotals.sessions)}
              icon="list"
              tone="green"
            />
            <Stat
              label="مجموع ساعات"
              value={formatHours(summaryTotals.minutes)}
              icon="clock"
              tone="amber"
            />
          </div>

          <Card className="overflow-hidden">
            <CardHeader
              title="خلاصه حضور اعضا"
              description={`از ${formatJalali(from)} تا ${formatJalali(to)}`}
              icon="clipboard"
            />
            {summaries.length === 0 ? (
              <EmptyState title="داده‌ای در این بازه نیست" icon="calendar" />
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[36rem] border-separate border-spacing-0 text-sm">
                    <thead>
                      <tr className="bg-ink-50/80 text-[0.6875rem] text-ink-500">
                        <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">
                          عضو
                        </th>
                        <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                          صندلی
                        </th>
                        <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                          روزهای حضور
                        </th>
                        <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                          رکوردها
                        </th>
                        <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                          مجموع ساعت
                        </th>
                        <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                          بدون خروج
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {summaries.map((row) => (
                        <tr
                          key={row.studentId}
                          className="odd:bg-card even:bg-ink-50/40"
                        >
                          <td className="border-b border-ink-100 px-3 py-2.5">
                            <Link
                              to={`/admin/students/${row.studentId}`}
                              className="text-xs font-bold text-ink-900 hover:text-brand-700"
                            >
                              {row.firstName} {row.lastName}
                            </Link>
                          </td>
                          <td className="border-b border-ink-100 px-3 py-2.5 text-center">
                            <Badge tone="brand">
                              {toPersianDigits(row.seatNo)}
                            </Badge>
                          </td>
                          <td className="border-b border-ink-100 px-3 py-2.5 text-center text-xs">
                            {toPersianDigits(row.days)}
                          </td>
                          <td className="border-b border-ink-100 px-3 py-2.5 text-center text-xs">
                            {toPersianDigits(row.sessions)}
                          </td>
                          <td className="border-b border-ink-100 px-3 py-2.5 text-center text-xs font-semibold text-ink-800">
                            {formatMinutes(row.minutes)}
                          </td>
                          <td className="border-b border-ink-100 px-3 py-2.5 text-center">
                            {row.openSessions > 0 ? (
                              <Badge tone="amber">
                                {toPersianDigits(row.openSessions)}
                              </Badge>
                            ) : (
                              <span className="text-ink-500">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div
                  role="list"
                  aria-label="خلاصه حضور اعضا"
                  className="space-y-2 p-3 md:hidden"
                >
                  {summaries.slice(0, mobileLimit).map((row) => (
                    <div
                      key={row.studentId}
                      role="listitem"
                      className="rounded-xl border border-ink-200 bg-card p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          to={`/admin/students/${row.studentId}`}
                          className="min-w-0 truncate text-sm font-bold text-ink-900 hover:text-brand-700"
                        >
                          {row.firstName} {row.lastName}
                        </Link>
                        <Badge tone="brand" className="shrink-0">
                          صندلی {toPersianDigits(row.seatNo)}
                        </Badge>
                      </div>
                      <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-center">
                        <div className="rounded-lg bg-ink-50 px-1.5 py-1.5">
                          <p className="text-[0.5625rem] font-medium text-ink-500">
                            روزهای حضور
                          </p>
                          <p className="text-xs font-bold text-ink-800 tabular">
                            {toPersianDigits(row.days)}
                          </p>
                        </div>
                        <div className="rounded-lg bg-ink-50 px-1.5 py-1.5">
                          <p className="text-[0.5625rem] font-medium text-ink-500">
                            رکوردها
                          </p>
                          <p className="text-xs font-bold text-ink-800 tabular">
                            {toPersianDigits(row.sessions)}
                          </p>
                        </div>
                        <div className="rounded-lg bg-ink-50 px-1.5 py-1.5">
                          <p className="text-[0.5625rem] font-medium text-ink-500">
                            مجموع ساعت
                          </p>
                          <p className="text-xs font-bold text-ink-800 tabular">
                            {formatMinutes(row.minutes)}
                          </p>
                        </div>
                      </div>
                      {row.openSessions > 0 ? (
                        <div className="mt-2 flex justify-end">
                          <Badge tone="amber">
                            {toPersianDigits(row.openSessions)} بدون خروج
                          </Badge>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
                <MobileShowMore
                  shown={summaries.length}
                  limit={mobileLimit}
                  onMore={showMoreMobile}
                />
              </>
            )}
          </Card>
        </>
      ) : null}

      {tab === "detail" ? (
        <Card className="overflow-hidden">
          <CardHeader
            title="ریز رکوردهای حضور"
            description={`از ${formatJalali(from)} تا ${formatJalali(to)} — ${toPersianDigits(detail.length)} رکورد`}
            icon="list"
          />
          {detail.length === 0 ? (
            <EmptyState title="رکوردی در این بازه نیست" icon="calendar" />
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[40rem] border-separate border-spacing-0 text-sm">
                  <thead>
                    <tr className="bg-ink-50/80 text-[0.6875rem] text-ink-500">
                      <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">
                        تاریخ
                      </th>
                      <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">
                        عضو
                      </th>
                      <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                        ورود
                      </th>
                      <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                        خروج
                      </th>
                      <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                        مدت
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.map((row) => (
                      <tr key={row.id} className="odd:bg-card even:bg-ink-50/40">
                        <td className="border-b border-ink-100 px-3 py-2.5 text-[0.6875rem] font-semibold text-ink-700">
                          {formatJalali(row.localDate, "weekday")}
                        </td>
                        <td className="border-b border-ink-100 px-3 py-2.5 text-xs text-ink-800">
                          {row.firstName} {row.lastName}
                          <span className="ms-1 text-[0.625rem] text-ink-500">
                            صندلی {toPersianDigits(row.seatNo)}
                          </span>
                        </td>
                        <td className="border-b border-ink-100 px-3 py-2.5 text-center text-xs tabular">
                          {toPersianDigits(
                            localTimeString(row.entryAt, timeZone),
                          )}
                        </td>
                        <td className="border-b border-ink-100 px-3 py-2.5 text-center text-xs tabular">
                          {row.exitAt
                            ? toPersianDigits(
                                localTimeString(row.exitAt, timeZone),
                              )
                            : "—"}
                        </td>
                        <td className="border-b border-ink-100 px-3 py-2.5 text-center text-[0.6875rem] text-ink-600">
                          {formatMinutes(row.minutes)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div
                role="list"
                aria-label="ریز رکوردهای حضور"
                className="space-y-2 p-3 md:hidden"
              >
                {detail.slice(0, mobileLimit).map((row) => (
                  <div
                    key={row.id}
                    role="listitem"
                    className="rounded-xl border border-ink-200 bg-card p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-ink-900">
                          {row.firstName} {row.lastName}
                        </p>
                        <p className="mt-0.5 text-[0.625rem] text-ink-500">
                          صندلی {toPersianDigits(row.seatNo)}
                        </p>
                      </div>
                      <p className="shrink-0 text-[0.6875rem] font-semibold text-ink-600">
                        {formatJalali(row.localDate, "weekday")}
                      </p>
                    </div>
                    <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-center">
                      <div className="rounded-lg bg-ink-50 px-1.5 py-1.5">
                        <p className="text-[0.5625rem] font-medium text-ink-500">
                          ورود
                        </p>
                        <p className="text-[0.6875rem] font-bold text-ink-700 tabular">
                          {toPersianDigits(
                            localTimeString(row.entryAt, timeZone),
                          )}
                        </p>
                      </div>
                      <div className="rounded-lg bg-ink-50 px-1.5 py-1.5">
                        <p className="text-[0.5625rem] font-medium text-ink-500">
                          خروج
                        </p>
                        <p className="text-[0.6875rem] font-bold text-ink-700 tabular">
                          {row.exitAt
                            ? toPersianDigits(
                                localTimeString(row.exitAt, timeZone),
                              )
                            : "—"}
                        </p>
                      </div>
                      <div className="rounded-lg bg-ink-50 px-1.5 py-1.5">
                        <p className="text-[0.5625rem] font-medium text-ink-500">
                          مدت
                        </p>
                        <p className="text-[0.6875rem] font-bold text-ink-700 tabular">
                          {formatMinutes(row.minutes)}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <MobileShowMore
                shown={detail.length}
                limit={mobileLimit}
                onMore={showMoreMobile}
              />
            </>
          )}
        </Card>
      ) : null}

      {tab === "payments" ? (
        <>
          <MobileStatTable
            layout="rows"
            className="mb-4"
            items={[
              {
                label: "مجموع پرداخت‌ها",
                value: formatToman(paymentTotals.sum),
              },
              {
                label: "تعداد پرداخت",
                value: toPersianDigits(paymentTotals.count),
              },
              {
                label: "اعضای پرداخت‌کننده",
                value: toPersianDigits(paymentTotals.members),
              },
            ]}
          />
          <div className="mb-4 hidden gap-3 sm:grid sm:grid-cols-3">
            <Stat
              label="مجموع پرداخت‌ها"
              value={formatToman(paymentTotals.sum)}
              icon="card"
              tone="green"
            />
            <Stat
              label="تعداد پرداخت"
              value={toPersianDigits(paymentTotals.count)}
              icon="list"
              tone="sky"
            />
            <Stat
              label="اعضای پرداخت‌کننده"
              value={toPersianDigits(paymentTotals.members)}
              icon="users"
              tone="brand"
            />
          </div>
          <Card className="overflow-hidden">
            <CardHeader
              title="گزارش پرداخت‌ها"
              description={`از ${formatJalali(from)} تا ${formatJalali(to)}`}
              icon="card"
            />
            {payments.length === 0 ? (
              <EmptyState title="پرداختی در این بازه نیست" icon="card" />
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[36rem] border-separate border-spacing-0 text-sm">
                    <thead>
                      <tr className="bg-ink-50/80 text-[0.6875rem] text-ink-500">
                        <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">
                          تاریخ
                        </th>
                        <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">
                          عضو
                        </th>
                        <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                          صندلی
                        </th>
                        <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                          مبلغ
                        </th>
                        <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">
                          توضیحات
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {payments.map((row) => (
                        <tr
                          key={row.id}
                          className="odd:bg-card even:bg-ink-50/40"
                        >
                          <td className="border-b border-ink-100 px-3 py-2.5 text-[0.6875rem] text-ink-600">
                            {formatJalali(row.paidOn)}
                          </td>
                          <td className="border-b border-ink-100 px-3 py-2.5 text-xs font-semibold text-ink-800">
                            {row.firstName} {row.lastName}
                          </td>
                          <td className="border-b border-ink-100 px-3 py-2.5 text-center">
                            <Badge tone="brand">
                              {toPersianDigits(row.seatNo)}
                            </Badge>
                          </td>
                          <td className="border-b border-ink-100 px-3 py-2.5 text-center text-xs font-bold text-success-700">
                            {formatToman(row.amount)}
                          </td>
                          <td className="max-w-56 truncate border-b border-ink-100 px-3 py-2.5 text-[0.6875rem] text-ink-500">
                            {row.note ?? "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div
                  role="list"
                  aria-label="گزارش پرداخت‌ها"
                  className="space-y-2 p-3 md:hidden"
                >
                  {payments.slice(0, mobileLimit).map((row) => (
                    <div
                      key={row.id}
                      role="listitem"
                      className="rounded-xl border border-ink-200 bg-card p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-ink-900">
                            {row.firstName} {row.lastName}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[0.6875rem] text-ink-500">
                            <Badge tone="brand">
                              {toPersianDigits(row.seatNo)}
                            </Badge>
                            <span>{formatJalali(row.paidOn)}</span>
                          </div>
                        </div>
                        <p className="shrink-0 text-xs font-bold text-success-700">
                          {formatToman(row.amount)}
                        </p>
                      </div>
                      {row.note ? (
                        <p className="mt-2 rounded-lg bg-ink-50 px-3 py-2 text-[0.6875rem] leading-5 text-ink-600">
                          {row.note}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
                <MobileShowMore
                  shown={payments.length}
                  limit={mobileLimit}
                  onMore={showMoreMobile}
                />
              </>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}

function MobileShowMore({
  shown,
  limit,
  onMore,
}: {
  shown: number;
  limit: number;
  onMore: () => void;
}) {
  if (shown <= limit) return null;
  const remaining = shown - limit;
  const step = Math.min(40, remaining);
  return (
    <div className="px-3 pb-3 md:hidden">
      <button
        type="button"
        onClick={onMore}
        className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-ink-200 bg-ink-50 text-xs font-bold text-ink-700 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800"
      >
        نمایش {toPersianDigits(step)} مورد بعدی
        <span className="text-[0.625rem] font-medium text-ink-500">
          ({toPersianDigits(remaining)} باقی‌مانده)
        </span>
      </button>
    </div>
  );
}

function TimeCell({
  value,
  timeZone,
}: {
  value: string | null;
  timeZone: string;
}) {
  return (
    <td className="border-b border-ink-100 px-3 py-2.5 text-center text-xs tabular">
      {value ? (
        <span className="font-semibold text-ink-700">
          {toPersianDigits(localTimeString(value, timeZone))}
        </span>
      ) : (
        <span className="text-ink-500">—</span>
      )}
    </td>
  );
}
