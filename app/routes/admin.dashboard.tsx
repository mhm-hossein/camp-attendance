import type { Route } from "./+types/admin.dashboard";
import { lazy, Suspense, useState } from "react";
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
  listRegistrationRequestsPage,
} from "~/.server/services/registrations";
import { PUNCH_STEP_LABELS } from "~/shared/attendance";
import { formatJalali, localTimeString, todayLocalDate } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import { Badge, Button, Card, CardHeader, EmptyState, LinkButton, ListSkeleton, MobileStatTable, PageHeader, Skeleton, Stat, StatSkeleton, cn } from "~/components/ui";
import { Icon } from "~/components/icons";
import { PublicAttendanceTable } from "~/components/attendance";
import { QuickAttendanceModal } from "~/components/quick-attendance";
// Charts pull in the motion runtime; keep them out of the first dashboard
// payload and load them only when the grid below is rendered on the client.
const KpiChart = lazy(() =>
  import("~/components/dui/kpi-chart").then((m) => ({ default: m.KpiChart })),
);
const ChartCard = lazy(() =>
  import("~/components/dui/chart-card").then((m) => ({ default: m.ChartCard })),
);

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request);
  const settings = await getSettings();
  const date = todayLocalDate(settings.timezone);
  const [
    stats,
    attendanceRows,
    recent,
    adminRows,
    pendingRequestsPage,
    pendingPunches,
    trend,
  ] = await Promise.all([
    getDashboardStats(date),
    loadPublicRows(date),
    listStudents({ page: 1, pageSize: 5, active: "active" }),
    getAdminAttendance(date),
    // Only the three rows the card can show; the page query also returns the
    // total, so the layout's separate COUNT is no longer needed here.
    listRegistrationRequestsPage({ status: "pending", page: 1, pageSize: 3 }),
    listPendingPunches(date),
    getDailyEntrantTrend(settings.timezone, 7),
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
    pendingRequests: pendingRequestsPage.requests,
    pendingCount: pendingRequestsPage.total,
    pendingPunches: pendingPunches.slice(0, 3),
    pendingPunchCount: pendingPunches.length,
    requireAttendanceApproval: settings.requireAttendanceApproval,
    trend,
  };
}

export function meta() {
  return [{ title: "داشبورد مدیریت | سرو" }];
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
        actionsGrid
        actions={
          <>
            <LinkButton
              to="/admin/attendance"
              variant="outline"
              size="sm"
              icon="clock"
            >
              <span className="sm:hidden">ثبت حضور</span>
              <span className="max-sm:hidden">ثبت دستی حضور</span>
            </LinkButton>
            <LinkButton
              to="/admin/reports"
              variant="secondary"
              size="sm"
              icon="download"
            >
              <span className="sm:hidden">گزارش‌ها</span>
              <span className="max-sm:hidden">گزارش‌ها و خروجی اکسل</span>
            </LinkButton>
            <LinkButton
              to="/admin/students/new"
              size="sm"
              icon="plus"
              className="max-sm:col-span-2"
            >
              عضو جدید
            </LinkButton>
          </>
        }
      />

      <div className="mb-4" data-tour-id="admin-stats">
        {reloading ? (
          <>
            {/* Mobile skeleton mirrors the 2x2 KPI grid below. */}
            <div className="overflow-hidden rounded-2xl border border-ink-200 bg-card shadow-card sm:hidden">
              <dl className="grid grid-cols-2 gap-px bg-ink-100">
                {Array.from({ length: 4 }).map((_, index) => (
                  <div key={index} className="bg-card px-3 py-2">
                    <Skeleton className="h-3 w-2/3" />
                    <Skeleton className="mt-1.5 h-3.5 w-1/3" />
                  </div>
                ))}
              </dl>
            </div>
            <div className="hidden grid-cols-2 gap-3 sm:grid lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, index) => (
                <StatSkeleton key={index} />
              ))}
            </div>
          </>
        ) : (
          <>
            <MobileStatTable
              layout="grid"
              items={[
                { label: "اعضای فعال", value: `${toPersianDigits(stats.activeStudents)} نفر` },
                { label: "حاضر (الان)", value: `${toPersianDigits(stats.present)} نفر` },
                { label: "کل حاضرین امروز", value: `${toPersianDigits(attendanceRows.length)} نفر` },
                { label: "غایب", value: `${toPersianDigits(stats.absent)} نفر` },
              ]}
            />
            <div className="hidden grid-cols-2 gap-3 sm:grid lg:grid-cols-4">
              <Stat label="اعضای فعال" value={`${toPersianDigits(stats.activeStudents)} نفر`} hint={`از ${toPersianDigits(stats.totalStudents)} نفر`} icon="users" tone="brand" />
              <Stat label="حاضر (الان)" value={`${toPersianDigits(stats.present)} نفر`} icon="check-circle" tone="green" />
              <Stat label="کل حاضرین امروز" value={`${toPersianDigits(attendanceRows.length)} نفر`} icon="users" tone="sky" />
              <Stat label="غایب" value={`${toPersianDigits(stats.absent)} نفر`} icon="warning" tone="red" />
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
              icon="ticket"
              className="max-sm:flex-nowrap max-sm:gap-2 max-sm:px-3 max-sm:py-2.5 max-sm:[&_h2+p]:hidden max-sm:[&>div:first-child>span]:hidden max-sm:[&_h2]:text-xs max-sm:[&_h2]:truncate"
              action={
                <div className="flex items-center gap-2 max-sm:gap-1.5">
                  <Badge
                    tone={pendingCount > 0 ? "amber" : "green"}
                    className={cn(
                      "max-sm:px-1.5 max-sm:text-[0.625rem]",
                      pendingCount > 0
                        ? "!bg-warning-400 !text-warning-950 !ring-warning-500/40"
                        : undefined,
                    )}
                  >
                    {toPersianDigits(pendingCount)} در انتظار
                  </Badge>
                  <Link
                    to="/admin/requests"
                    className="flex items-center gap-1 text-[0.6875rem] font-bold text-brand-700 hover:underline max-sm:text-[0.625rem]"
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
                dense
                title="درخواستی در انتظار نیست"
                icon="check-circle"
              />
            ) : (
              <>
                <ul className="divide-y divide-ink-100">
                  {pendingRequests.map((row) => (
                    <li
                      key={row.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 max-sm:px-3 max-sm:py-2.5"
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
                    className="flex items-center justify-center gap-1 border-t border-ink-100 px-4 py-3 text-[0.6875rem] font-bold text-brand-700 transition-colors hover:bg-brand-50/40 hover:underline max-sm:px-3 max-sm:py-2.5"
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
                icon="clock"
                className="max-sm:flex-nowrap max-sm:gap-2 max-sm:px-3 max-sm:py-2.5 max-sm:[&_h2+p]:hidden max-sm:[&>div:first-child>span]:hidden max-sm:[&_h2]:text-xs max-sm:[&_h2]:truncate"
                action={
                  <div className="flex items-center gap-2 max-sm:gap-1.5">
                    <Badge
                      tone="amber"
                      className={cn(
                        "max-sm:px-1.5 max-sm:text-[0.625rem]",
                        pendingPunchCount > 0
                          ? "!bg-warning-400 !text-warning-950 !ring-warning-500/40"
                          : undefined,
                      )}
                    >
                      {toPersianDigits(pendingPunchCount)} در انتظار
                    </Badge>
                    <Link
                      to="/admin/attendance"
                      className="flex items-center gap-1 text-[0.6875rem] font-bold text-brand-700 hover:underline max-sm:text-[0.625rem]"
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
                  dense
                  title="درخواستی در انتظار نیست"
                  icon="check-circle"
                />
              ) : (
                <>
                  <ul className="divide-y divide-ink-100">
                    {pendingPunches.map((item) => (
                      <li
                        key={`${item.id}:${item.action}`}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 max-sm:px-3 max-sm:py-2.5"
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
                      className="flex items-center justify-center gap-1 border-t border-ink-100 px-4 py-3 text-[0.6875rem] font-bold text-brand-700 transition-colors hover:bg-brand-50/40 hover:underline max-sm:px-3 max-sm:py-2.5"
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

