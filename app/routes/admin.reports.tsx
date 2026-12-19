import type { Route } from "./+types/admin.reports";
import { useState } from "react";
import { Form, Link, useSearchParams } from "react-router";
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
  PageHeader,
  Stat,
  cn,
} from "~/components/ui";
import { Icon } from "~/components/icons";
import { JalaliDatePicker } from "~/components/jalali-date-picker";
import { ExportButton } from "~/components/export-button";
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
  const tab: Tab = (["daily", "summary", "detail", "payments"] as const).includes(
    tabRaw as Tab,
  )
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
    tab === "detail" ? getAttendanceRange(from, to, studentId || undefined) : Promise.resolve([]),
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
  return [{ title: "گزارش‌ها | سامانه هوشمند حضور و غیاب" }];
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
  const rangeStart = params.get("from") || from;
  const rangeEnd = params.get("to") || to;
  const [fromValue, setFromValue] = useState(rangeStart);
  const [toValue, setToValue] = useState(rangeEnd);

  const tabLink = (nextTab: Tab) => {
    const next = new URLSearchParams(params);
    next.set("tab", nextTab);
    return `?${next.toString()}`;
  };

  const exportParams = new URLSearchParams(params);
  exportParams.set("tab", tab);
  exportParams.set("date", date);
  exportParams.set("from", rangeStart);
  exportParams.set("to", rangeEnd);
  const exportHref = `/api/admin/export?${exportParams.toString()}`;

  return (
    <div>
      <PageHeader
        title="گزارش‌ها"
        description="گزارش روزانه، خلاصه اعضا، ریز رکوردها و پرداخت‌ها با خروجی اکسل"
        actions={<ExportButton href={exportHref} />}
      />

      <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl border border-ink-200 bg-card p-1 sm:flex sm:flex-wrap" data-tour-id="reports-tabs">
        {(Object.keys(TAB_LABELS) as Tab[]).map((item) => (
          <Link
            key={item}
            to={tabLink(item)}
            className={cn(
              "flex min-h-11 items-center justify-center rounded-lg px-3 py-2 text-center text-xs font-bold transition sm:min-h-0 sm:flex-1",
              tab === item
                ? "bg-brand-700 text-white shadow-sm"
                : "text-ink-500 hover:bg-ink-100 hover:text-ink-800",
            )}
          >
            {TAB_LABELS[item]}
          </Link>
        ))}
      </div>

      {tab !== "daily" ? (
        <Card className="mb-4 p-3">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-ink-800">بازهٔ دلخواه گزارش</p>
              <p className="mt-0.5 text-[0.625rem] text-ink-500">تاریخ شروع و پایان را انتخاب کنید.</p>
            </div>
            <div className="flex items-center gap-2 text-[0.6875rem] font-semibold text-ink-600">
              <span>{formatJalali(rangeStart, "numeric")}</span>
              <span>تا</span>
              <span>{formatJalali(rangeEnd, "numeric")}</span>
            </div>
          </div>
          <Form method="get" className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <input type="hidden" name="tab" value={tab} />
            <Field label="از تاریخ" htmlFor="report-from" required>
              <JalaliDatePicker
                value={fromValue}
                today={loaderData.today}
                onChange={setFromValue}
              />
              <input type="hidden" name="from" value={fromValue} />
            </Field>
            <Field label="تا تاریخ" htmlFor="report-to" required>
              <JalaliDatePicker
                value={toValue}
                today={loaderData.today}
                onChange={setToValue}
              />
              <input type="hidden" name="to" value={toValue} />
            </Field>
            <Button type="submit" icon="check">اعمال بازه</Button>
          </Form>
        </Card>
      ) : null}

      {tab === "daily" ? (
        <>
          <div className="mb-4 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 lg:grid-cols-4">
            <Stat label="حاضر" value={toPersianDigits(dailyTotals.present)} icon="users" tone="brand" />
            <Stat label="تکمیل‌شده" value={toPersianDigits(dailyTotals.complete)} icon="check-circle" tone="green" />
            <Stat label="مجموع حضور" value={formatMinutes(dailyTotals.minutes)} icon="clock" tone="sky" />
            <Stat label="بدون خروج" value={toPersianDigits(dailyTotals.open)} icon="warning" tone="amber" />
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
              <div className="overflow-x-auto">
                <table className="w-full min-w-[52rem] border-separate border-spacing-0 text-sm">
                  <thead>
                    <tr className="bg-ink-50/80 text-[0.6875rem] text-ink-500">
                      <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">عضو</th>
                      <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">صندلی</th>
                      <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">ورود</th>
                      <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">خروج</th>
                      <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">ورود</th>
                      <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">خروج</th>
                      <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">مدت</th>
                      <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">وضعیت</th>
                    </tr>
                  </thead>
                  <tbody>
                    {daily.map((row) => (
                      <tr key={row.studentId} className="odd:bg-card even:bg-ink-50/40">
                        <td className="border-b border-ink-100 px-3 py-2.5">
                          <Link to={`/admin/students/${row.studentId}`} className="text-xs font-bold text-ink-900 hover:text-brand-700">
                            {row.firstName} {row.lastName}
                          </Link>
                          <p className="text-[0.625rem] text-ink-500">{row.grade ?? "—"}</p>
                        </td>
                        <td className="border-b border-ink-100 px-3 py-2.5 text-center">
                          <Badge tone="brand">{toPersianDigits(row.seatNo)}</Badge>
                        </td>
                        <TimeCell value={row.state.entry1} timeZone={timeZone} />
                        <TimeCell value={row.state.exit1} timeZone={timeZone} />
                        <TimeCell value={row.state.entry2} timeZone={timeZone} />
                        <TimeCell value={row.state.exit2} timeZone={timeZone} />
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
            )}
          </Card>
        </>
      ) : null}

      {tab === "summary" ? (
        <>
          <div className="mb-4 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 lg:grid-cols-4">
            <Stat label="اعضای دارای حضور" value={toPersianDigits(summaryTotals.activeMembers)} icon="users" tone="brand" />
            <Stat label="مجموع روزهای حضور" value={toPersianDigits(summaryTotals.days)} icon="calendar" tone="sky" />
            <Stat label="مجموع رکوردها" value={toPersianDigits(summaryTotals.sessions)} icon="list" tone="green" />
            <Stat label="مجموع ساعات" value={formatHours(summaryTotals.minutes)} icon="clock" tone="amber" />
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
              <div className="overflow-x-auto">
                <table className="w-full min-w-[36rem] border-separate border-spacing-0 text-sm">
                  <thead>
                    <tr className="bg-ink-50/80 text-[0.6875rem] text-ink-500">
                      <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">عضو</th>
                      <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">صندلی</th>
                      <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">روزهای حضور</th>
                      <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">رکوردها</th>
                      <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">مجموع ساعت</th>
                      <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">بدون خروج</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summaries.map((row) => (
                      <tr key={row.studentId} className="odd:bg-card even:bg-ink-50/40">
                        <td className="border-b border-ink-100 px-3 py-2.5">
                          <Link to={`/admin/students/${row.studentId}`} className="text-xs font-bold text-ink-900 hover:text-brand-700">
                            {row.firstName} {row.lastName}
                          </Link>
                        </td>
                        <td className="border-b border-ink-100 px-3 py-2.5 text-center">
                          <Badge tone="brand">{toPersianDigits(row.seatNo)}</Badge>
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
                            <Badge tone="amber">{toPersianDigits(row.openSessions)}</Badge>
                          ) : (
                            <span className="text-ink-500">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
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
            <div className="overflow-x-auto">
              <table className="w-full min-w-[40rem] border-separate border-spacing-0 text-sm">
                <thead>
                  <tr className="bg-ink-50/80 text-[0.6875rem] text-ink-500">
                    <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">تاریخ</th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">عضو</th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">ورود</th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">خروج</th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">مدت</th>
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
                        <span className="ms-1 text-[0.625rem] text-ink-500">صندلی {toPersianDigits(row.seatNo)}</span>
                      </td>
                      <td className="border-b border-ink-100 px-3 py-2.5 text-center text-xs tabular">
                        {toPersianDigits(localTimeString(row.entryAt, timeZone))}
                      </td>
                      <td className="border-b border-ink-100 px-3 py-2.5 text-center text-xs tabular">
                        {row.exitAt ? toPersianDigits(localTimeString(row.exitAt, timeZone)) : "—"}
                      </td>
                      <td className="border-b border-ink-100 px-3 py-2.5 text-center text-[0.6875rem] text-ink-600">
                        {formatMinutes(row.minutes)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {tab === "payments" ? (
        <>
          <div className="mb-4 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 sm:grid-cols-3">
            <Stat label="مجموع پرداخت‌ها" value={formatToman(paymentTotals.sum)} icon="card" tone="green" />
            <Stat label="تعداد پرداخت" value={toPersianDigits(paymentTotals.count)} icon="list" tone="sky" />
            <div className="min-[360px]:col-span-2 sm:col-span-1">
              <Stat label="اعضای پرداخت‌کننده" value={toPersianDigits(paymentTotals.members)} icon="users" tone="brand" />
            </div>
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
              <div className="overflow-x-auto">
                <table className="w-full min-w-[36rem] border-separate border-spacing-0 text-sm">
                  <thead>
                    <tr className="bg-ink-50/80 text-[0.6875rem] text-ink-500">
                      <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">تاریخ</th>
                      <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">عضو</th>
                      <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">صندلی</th>
                      <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">مبلغ</th>
                      <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">توضیحات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payments.map((row) => (
                      <tr key={row.id} className="odd:bg-card even:bg-ink-50/40">
                        <td className="border-b border-ink-100 px-3 py-2.5 text-[0.6875rem] text-ink-600">
                          {formatJalali(row.paidOn)}
                        </td>
                        <td className="border-b border-ink-100 px-3 py-2.5 text-xs font-semibold text-ink-800">
                          {row.firstName} {row.lastName}
                        </td>
                        <td className="border-b border-ink-100 px-3 py-2.5 text-center">
                          <Badge tone="brand">{toPersianDigits(row.seatNo)}</Badge>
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
            )}
          </Card>
        </>
      ) : null}

      <p className="mt-4 flex items-center gap-1 text-[0.625rem] text-ink-500">
        <Icon name="download" className="h-3.5 w-3.5" />
        خروجی اکسل شامل داده‌های تب فعلی با همان بازه تاریخ است.
      </p>
    </div>
  );
}

function TimeCell({ value, timeZone }: { value: string | null; timeZone: string }) {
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
