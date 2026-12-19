import type { Route } from "./+types/admin.dashboard";
import { useState } from "react";
import { Link, useRevalidator } from "react-router";
import { requireAdmin } from "~/.server/guards";
import {
  getAdminAttendance,
  getDashboardStats,
  getDailyEntrantTrend,
  listPendingPunches,
  loadPublicRows,
} from "~/.server/services/attendance";
import { getSettings } from "~/.server/services/settings";
import { listStudents } from "~/.server/services/students";
import {
  getPendingRequestCount,
  listRegistrationRequests,
} from "~/.server/services/registrations";
import { PUNCH_STEP_LABELS } from "~/shared/attendance";
import { formatJalali, localTimeString, todayLocalDate } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import { Badge, Button, Card, CardHeader, EmptyState, LinkButton, ListSkeleton, PageHeader, Stat, StatSkeleton } from "~/components/ui";
import { Icon } from "~/components/icons";
import { PublicAttendanceTable } from "~/components/attendance";
import { QuickAttendanceModal } from "~/components/quick-attendance";
import { ChartCard } from "~/components/dui/chart-card";
import { KpiChart } from "~/components/dui/kpi-chart";

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request);
  const settings = await getSettings();
  const date = todayLocalDate(settings.timezone);
  const [
    stats,
    attendanceRows,
    recent,
    adminRows,
    pendingRequests,
    pendingPunches,
    trend,
    pendingCount,
  ] = await Promise.all([
    getDashboardStats(date),
    loadPublicRows(date),
    listStudents({ page: 1, pageSize: 5, active: "active" }),
    getAdminAttendance(date),
    listRegistrationRequests({ status: "pending" }),
    listPendingPunches(date),
    getDailyEntrantTrend(settings.timezone, 7),
    getPendingRequestCount(),
  ]);
  // Open sessions are needed to record an exit without leaving the dashboard.
  const openByStudent: Record<string, { id: string; entryTime: string }> = {};
  for (const row of adminRows) {
    if (!row.exitAt && row.entryStatus !== "pending") {
      openByStudent[row.studentId] = {
        id: row.id,
        entryTime: localTimeString(row.entryAt, settings.timezone),
      };
    }
  }
  return {
    date,
    timeZone: settings.timezone,
    stats,
    // Everyone with an approved entry today, including members who have
    // already exited — with their entry/exit times, like the public board.
    attendanceRows,
    openByStudent,
    pendingStudents: [
      ...new Set(
        adminRows
          .filter(
            (row) =>
              row.entryStatus === "pending" || row.exitStatus === "pending",
          )
          .map((row) => row.studentId),
      ),
    ],
    totalStudents: recent.total,
    pendingRequests: pendingRequests.slice(0, 3),
    pendingCount,
    pendingPunches: pendingPunches.slice(0, 3),
    pendingPunchCount: pendingPunches.length,
    requireAttendanceApproval: settings.requireAttendanceApproval,
    trend,
  };
}

export function meta() {
  return [{ title: "داشبورد مدیریت | سامانه هوشمند حضور و غیاب" }];
}

export default function AdminDashboard({ loaderData }: Route.ComponentProps) {
  const { date, stats, attendanceRows, openByStudent, pendingStudents, timeZone, pendingRequests, pendingCount, pendingPunches, pendingPunchCount, requireAttendanceApproval, trend } =
    loaderData;
  const revalidator = useRevalidator();
  const reloading = revalidator.state === "loading";
  const [punchTarget, setPunchTarget] = useState<{
    student: { id: string; firstName: string; lastName: string };
    openSession: { id: string; entryTime: string } | null;
  } | null>(null);

  function openPunch(row: { ref: string; firstName: string; lastName: string }) {
    setPunchTarget({
      student: { id: row.ref, firstName: row.firstName, lastName: row.lastName },
      openSession: openByStudent[row.ref] ?? null,
    });
  }

  return (
    <div>
      <PageHeader
        title="داشبورد مدیریت"
        description="نمای کلی حضور امروز و وضعیت اعضای کمپ"
        actions={
          <>
            <LinkButton to="/admin/attendance" variant="outline" size="sm" icon="clock">
              ثبت دستی حضور
            </LinkButton>
            <LinkButton to="/admin/reports" variant="secondary" size="sm" icon="download">
              گزارش‌ها و خروجی اکسل
            </LinkButton>
            <LinkButton to="/admin/students/new" size="sm" icon="plus">
              عضو جدید
            </LinkButton>
          </>
        }
      />

      <div className="mb-4 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 lg:grid-cols-5" data-tour-id="admin-stats">
        {reloading ? (
          Array.from({ length: 5 }).map((_, index) => <StatSkeleton key={index} />)
        ) : (
          <>
            <Stat label="اعضای فعال" value={toPersianDigits(stats.activeStudents)} hint={`از ${toPersianDigits(stats.totalStudents)} نفر`} icon="users" tone="brand" />
            <Stat label="حاضر در کمپ (الان)" value={toPersianDigits(stats.present)} hint="ورود تاییدشده بدون خروج" icon="check-circle" tone="green" />
            <Stat label="اعضای دارای ورود امروز" value={toPersianDigits(attendanceRows.length)} hint={`${toPersianDigits(stats.todayEntries)} رکورد ورود`} icon="users" tone="sky" />
            <Stat label="حضور ناقص" value={toPersianDigits(stats.incomplete)} hint="بدون تکمیل نوبت دوم" icon="clock" tone="amber" />
            <div className="min-[360px]:col-span-2 lg:col-span-1">
              <Stat label="غایب" value={toPersianDigits(stats.absent)} hint="بدون ورود تاییدشده" icon="warning" tone="red" />
            </div>
          </>
        )}
      </div>

      <Card className="mb-4 overflow-hidden" data-tour-id="admin-requests">
        <div
          className={
            requireAttendanceApproval ? "grid lg:grid-cols-2" : undefined
          }
        >
          <section
            className={
              requireAttendanceApproval
                ? "border-b border-ink-100 lg:border-b-0 lg:border-e"
                : undefined
            }
          >
            <CardHeader
              title="درخواست‌های ثبت نام"
              description="آخرین درخواست‌های ثبت‌نام و تمدید عضویت"
              icon="ticket"
              action={
                <div className="flex items-center gap-2">
                  <Badge
                    tone={pendingCount > 0 ? "amber" : "green"}
                    className={
                      pendingCount > 0
                        ? "!bg-warning-400 !text-warning-950 !ring-warning-500/40"
                        : undefined
                    }
                  >
                    {toPersianDigits(pendingCount)} در انتظار
                  </Badge>
                  <Link
                    to="/admin/requests"
                    className="flex items-center gap-1 text-[0.6875rem] font-bold text-brand-700 hover:underline"
                  >
                    همه درخواست‌ها
                    <Icon name="chevron-left" className="h-3.5 w-3.5" />
                  </Link>
                </div>
              }
            />
            {reloading ? (
              <ListSkeleton rows={3} />
            ) : pendingRequests.length === 0 ? (
              <EmptyState
                title="درخواستی در انتظار نیست"
                description="تمام درخواست‌های ثبت‌نام بررسی شده‌اند."
                icon="check-circle"
              />
            ) : (
              <>
                <ul className="divide-y divide-ink-100">
                  {pendingRequests.map((row) => (
                    <li
                      key={row.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-ink-800">
                          {row.firstName} {row.lastName}
                        </p>
                        <p className="mt-0.5 text-[0.625rem] text-ink-500">
                          صندلی {toPersianDigits(row.seatNo)} •{" "}
                          {formatJalali(row.createdAt.slice(0, 10))}
                        </p>
                      </div>
                      <Link
                        to={`/admin/requests/${row.id}`}
                        className="text-[0.6875rem] font-bold text-brand-700 hover:underline"
                      >
                        بررسی درخواست
                      </Link>
                    </li>
                  ))}
                </ul>
                {pendingCount > pendingRequests.length ? (
                  <Link
                    to="/admin/requests"
                    className="flex items-center justify-center gap-1 border-t border-ink-100 px-4 py-3 text-[0.6875rem] font-bold text-brand-700 transition-colors hover:bg-brand-50/40 hover:underline"
                  >
                    و {toPersianDigits(pendingCount - pendingRequests.length)} درخواست دیگر
                    <Icon name="chevron-left" className="h-3.5 w-3.5" />
                  </Link>
                ) : null}
              </>
            )}
          </section>

          {requireAttendanceApproval ? (
            <section>
              <CardHeader
                title="درخواست‌های ثبت حضور"
                description="ثبت‌های خودکار امروز در انتظار تایید"
                icon="clock"
                action={
                  <div className="flex items-center gap-2">
                    <Badge tone="amber">
                      {toPersianDigits(pendingPunchCount)} در انتظار
                    </Badge>
                    <Link
                      to="/admin/attendance"
                      className="flex items-center gap-1 text-[0.6875rem] font-bold text-brand-700 hover:underline"
                    >
                      مدیریت حضور
                      <Icon name="chevron-left" className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                }
              />
              {reloading ? (
                <ListSkeleton rows={3} />
              ) : pendingPunches.length === 0 ? (
                <EmptyState
                  title="درخواستی در انتظار نیست"
                  description="همه ثبت‌های حضور امروز بررسی شده‌اند."
                  icon="check-circle"
                />
              ) : (
                <>
                  <ul className="divide-y divide-ink-100">
                    {pendingPunches.map((item) => (
                      <li
                        key={`${item.id}:${item.action}`}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-ink-800">
                            {item.firstName} {item.lastName}
                          </p>
                          <p className="mt-0.5 text-[0.625rem] text-ink-500">
                            {PUNCH_STEP_LABELS[item.action]} • صندلی{" "}
                            {toPersianDigits(item.seatNo)} • ساعت{" "}
                            {toPersianDigits(localTimeString(item.at, timeZone))}
                          </p>
                        </div>
                        <Link
                          to="/admin/attendance"
                          className="text-[0.6875rem] font-bold text-brand-700 hover:underline"
                        >
                          بررسی حضور
                        </Link>
                      </li>
                    ))}
                  </ul>
                  {pendingPunchCount > pendingPunches.length ? (
                    <Link
                      to="/admin/attendance"
                      className="flex items-center justify-center gap-1 border-t border-ink-100 px-4 py-3 text-[0.6875rem] font-bold text-brand-700 transition-colors hover:bg-brand-50/40 hover:underline"
                    >
                      و {toPersianDigits(pendingPunchCount - pendingPunches.length)} درخواست دیگر
                      <Icon name="chevron-left" className="h-3.5 w-3.5" />
                    </Link>
                  ) : null}
                </>
              )}
            </section>
          ) : null}
        </div>
      </Card>

      <div className="mb-4">
        <Card className="overflow-hidden" data-tour-id="admin-present-table">
          <CardHeader
            title="حاضرین امروز"
            icon="users"
            action={
              <div className="flex items-center gap-2">
                <Badge tone="slate">
                  {toPersianDigits(attendanceRows.length)} عضو
                </Badge>
                <Badge tone="green">
                  {toPersianDigits(stats.present)} حاضر الان
                </Badge>
                <Link to="/admin/attendance" className="flex items-center gap-1 text-[0.6875rem] font-bold text-brand-700 hover:underline">
                  مدیریت حضور
                  <Icon name="chevron-left" className="h-3.5 w-3.5" />
                </Link>
              </div>
            }
          />
          {attendanceRows.length === 0 ? (
            <EmptyState
              title="امروز ورودی ثبت نشده است"
              description="با ثبت ورود، نام اعضا و ساعت ورود و خروج آن‌ها در این بخش نمایش داده می‌شود."
              icon="clock"
              action={
                <LinkButton to="/admin/attendance" size="sm" icon="clock">
                  ثبت دستی حضور
                </LinkButton>
              }
            />
          ) : (
            <PublicAttendanceTable
              rows={attendanceRows}
              timeZone={timeZone}
              nameHref={(row) => `/admin/students/${row.ref}`}
              actions={(row) => {
                const completed = Boolean(row.exit1 && row.exit2);
                const pending = pendingStudents.includes(row.ref);
                const inside = Boolean(openByStudent[row.ref]);
                if (completed || pending) {
                  return (
                    <span
                      data-row-ignore
                      title={
                        pending
                          ? "ثبت ورود یا خروج این عضو در انتظار تایید است."
                          : "تعداد دفعات ورود و خروج کاربر در این روز به اتمام رسیده است"
                      }
                      className="inline-flex cursor-not-allowed"
                    >
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        icon={pending ? "clock" : "check"}
                        disabled
                      >
                        ثبت حضور
                      </Button>
                    </span>
                  );
                }
                return (
                  <Button
                    type="button"
                    onClick={() => openPunch(row)}
                    variant={inside ? "outline" : "success"}
                    size="xs"
                    icon={inside ? "logout" : "plus"}
                  >
                    {inside ? "ثبت خروج" : "ثبت حضور"}
                  </Button>
                );
              }}
            />
          )}
        </Card>
      </div>

      <div className="mb-4 grid items-start gap-3 lg:grid-cols-2">
        <KpiChart
          label="اعضای دارای ورود در ۷ روز اخیر"
          locale="fa-IR"
          data={trend.map((t) => ({
            id: t.date,
            label: formatJalali(t.date, "monthDay"),
            value: t.count,
          }))}
          formatPoint={(point, value) => `${value} نفر در ${point.label}`}
          className="w-full"
        />
        <ChartCard
          title="پراکندگی حضور هفته"
          caption="نفر / روز"
          locale="fa-IR"
          data={trend.map((t) => ({
            id: t.date,
            label: formatJalali(t.date, "monthDay"),
            value: t.count,
          }))}
          className="w-full"
        />
      </div>

      <p className="mt-4 text-[0.625rem] text-ink-500">
        منطقه زمانی کمپ: {timeZone} • تاریخ امروز: {formatJalali(date)}
      </p>

      <QuickAttendanceModal
        open={Boolean(punchTarget)}
        onClose={() => setPunchTarget(null)}
        student={punchTarget?.student ?? null}
        date={date}
        timeZone={timeZone}
        openSession={punchTarget?.openSession ?? null}
        onDone={() => revalidator.revalidate()}
      />
    </div>
  );
}

