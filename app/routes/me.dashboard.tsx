import type { Route } from "./+types/me.dashboard";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { requireStudent } from "~/.server/guards";
import { publicOrigin } from "~/.server/origin";
import { getTodayForStudent, getStudentHistory } from "~/.server/services/attendance";
import { getStudentPayments } from "~/.server/services/payments";
import { getStudent } from "~/.server/services/students";
import { ensureCardToken } from "~/.server/services/registrations";
import { getSettings } from "~/.server/services/settings";
import { formatJalali, formatDurationFa } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import {
  membershipEndText,
  membershipState,
  membershipStatusText,
} from "~/shared/membership";
import { TodayTimeline } from "~/components/attendance";
import { LinkButton, Card, CardHeader, MobileStatTable, PageHeader, Stat, Badge, EmptyState, Toast, cn } from "~/components/ui";
import { Icon } from "~/components/icons";
import { MembershipCard } from "~/components/membership-card";
import { formatToman } from "~/lib/format";
import { nextActionLabel } from "~/shared/attendance";

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireStudent(request);
  const [today, history, payments, student, cardToken, settings] =
    await Promise.all([
      getTodayForStudent(user.studentId),
      getStudentHistory(user.studentId, { pageSize: 5 }),
      getStudentPayments(user.studentId),
      getStudent(user.studentId),
      user.seatNo > 0 ? ensureCardToken(user.studentId) : Promise.resolve(null),
      getSettings(),
    ]);
  const totalPaid = payments.reduce((sum, p) => sum + p.amount, 0);
  const origin = publicOrigin(request);
  return {
    user,
    today,
    recent: history.rows,
    paymentCount: payments.length,
    totalPaid,
    lastPayment: payments[0] ?? null,
    student: student ? { ...student, passwordPlain: null } : student,
    cardToken,
    passUrl: cardToken ? `${origin}/pass/${cardToken}` : null,
    orgName: settings.orgName,
    orgLogo: settings.orgLogo,
  };
}

export function meta() {
  return [{ title: "داشبورد من | سرو" }];
}

export default function StudentDashboard({ loaderData }: Route.ComponentProps) {
  const {
    user,
    today,
    recent,
    paymentCount,
    totalPaid,
    lastPayment,
    student,
    cardToken,
    passUrl,
    orgName,
    orgLogo,
  } = loaderData;
  const { state, timeZone } = today;
  const [params, setParams] = useSearchParams();
  // Arriving from /apply right after approval: show the success message once,
  // then drop the query flag so a reload does not repeat it.
  const [approvedToast] = useState(
    () => params.get("approved") === "1",
  );
  useEffect(() => {
    if (params.get("approved") !== "1") return;
    const next = new URLSearchParams(params);
    next.delete("approved");
    setParams(next, { replace: true });
  }, [params, setParams]);
  const membershipInfo = membershipState(
    student?.membershipStart ?? user.membershipStart,
    student?.membershipEnd ?? user.membershipEnd,
    today.date,
  );

  return (
    <div>
      {approvedToast ? (
        <Toast tone="success">درخواست شما با موفقیت تایید شد</Toast>
      ) : null}
      {membershipInfo.state === "expired" || membershipInfo.state === "none" ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-warning-200 bg-warning-50 px-4 py-3">
          <p className="flex items-center gap-2 text-[0.6875rem] font-semibold text-warning-800">
            <Icon name="warning" className="h-4 w-4 shrink-0" />
            {membershipInfo.state === "expired"
              ? "اعتبار عضویت شما تمام شده است. برای ادامه استفاده، درخواست تمدید بفرستید."
              : "اعتبار عضویت شما هنوز تعیین نشده است."}
          </p>
          <LinkButton to="/me/membership" size="sm" variant="outline" icon="ticket">
            ثبت نام / تمدید عضویت
          </LinkButton>
        </div>
      ) : null}

      <PageHeader
        title={`سلام ${user.firstName} جان`}
        actions={
          <LinkButton to="/me/attendance" icon="clock">
            ثبت حضور امروز
          </LinkButton>
        }
      />

      <Card className="mb-4 overflow-hidden" data-tour-id="member-today">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-4 py-3.5 sm:px-5">
          <div>
            <h2 className="text-sm font-bold text-ink-900">وضعیت حضور امروز</h2>
          </div>
          <Badge
            tone={
              state.pendingAction
                ? "amber"
                : state.completed
                  ? "green"
                  : state.entry1
                    ? "amber"
                    : "slate"
            }
            dot
          >
            {state.pendingAction
              ? "در انتظار تایید مدیر"
              : state.completed
                ? "ثبت امروز کامل است"
                : state.entry1
                  ? `مرحله بعد: ${nextActionLabel(state.nextAction)}`
                  : "هنوز ورودی ثبت نشده"}
          </Badge>
        </div>
        <div className="p-4 sm:p-5">
          <TodayTimeline state={state} timeZone={timeZone} />
        </div>
      </Card>

      <div className="mb-4" data-tour-id="member-stats">
        <MobileStatTable
          layout="rows"
          items={[
            {
              label: "صندلی",
              value:
                user.seatNo > 0 ? toPersianDigits(user.seatNo) : "—",
            },
            {
              label: "تعداد پرداخت",
              value: toPersianDigits(paymentCount),
            },
            {
              label: "مجموع پرداخت‌ها",
              value: formatToman(totalPaid),
            },
            {
              label: "آخرین پرداخت",
              value: lastPayment
                ? formatToman(lastPayment.amount)
                : "بدون پرداخت",
            },
            {
              label: "اعتبار عضویت",
              value: student?.membershipEnd
                ? formatJalali(student.membershipEnd, "numeric")
                : "—",
            },
          ]}
        />
        <div className="hidden grid-cols-2 gap-3 sm:grid md:grid-cols-3 xl:grid-cols-5">
          <Stat label="صندلی" value={user.seatNo > 0 ? toPersianDigits(user.seatNo) : "—"} icon="seat" tone="brand" />
          <Stat
            label="تعداد پرداخت"
            value={toPersianDigits(paymentCount)}
            icon="card"
            tone="sky"
          />
          <Stat
            label="مجموع پرداخت‌ها"
            value={formatToman(totalPaid)}
            valueTitle={formatToman(totalPaid)}
            icon="check-circle"
            tone="green"
          />
          <Stat
            label="آخرین پرداخت"
            value={lastPayment ? formatToman(lastPayment.amount) : "-"}
            valueTitle={lastPayment ? formatToman(lastPayment.amount) : undefined}
            hint={lastPayment ? formatJalali(lastPayment.paidOn) : "بدون پرداخت"}
            icon="calendar"
            tone="amber"
          />
          <div>
            <Stat
              label="اعتبار عضویت"
              value={
                student?.membershipEnd
                  ? formatJalali(student.membershipEnd, "numeric")
                  : "—"
              }
              hint={membershipStatusText(
                student?.membershipStart ?? null,
                student?.membershipEnd ?? null,
                today.date,
              )}
              icon="ticket"
              tone={membershipInfo.state === "expired" ? "red" : "green"}
            />
          </div>
        </div>
      </div>

      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        {student && cardToken && passUrl ? (
          <Card className="overflow-hidden lg:order-2 lg:col-span-2">
            <CardHeader
              title="کارت عضویت"
              description={membershipEndText(student.membershipEnd)}
              icon="card"
            />
            <div className="p-4 sm:p-5">
              <div className="mx-auto max-w-md">
                <MembershipCard
                  student={{
                    firstName: student.firstName,
                    lastName: student.lastName,
                    nationalId: student.nationalId,
                    seatNo: student.seatNo,
                    grade: student.grade,
                    school: student.school,
                    membershipStart: student.membershipStart,
                    membershipEnd: student.membershipEnd,
                    token: cardToken,
                  }}
                  passUrl={passUrl}
                  orgName={orgName}
                  orgLogo={orgLogo}
                />
              </div>
              <div className="mt-4 flex justify-center">
                <LinkButton to="/me/card" variant="outline" size="sm" icon="printer">
                  چاپ کارت
                </LinkButton>
              </div>
            </div>
          </Card>
        ) : (
          <Card className="flex flex-wrap items-center justify-between gap-3 p-4 lg:order-2 lg:col-span-2">
            <div className="flex items-center gap-2">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                <Icon name="ticket" className="h-5 w-5" />
              </span>
              <div>
                <p className="text-xs font-bold text-ink-800">
                  هنوز عضو فعال کمپ نیستید
                </p>
                <p className="mt-0.5 text-[0.625rem] text-ink-500">
                  صندلی و رسید پرداخت را ارسال کنید تا کارت عضویت شما صادر شود.
                </p>
              </div>
            </div>
            <LinkButton to="/me/membership" size="sm" icon="ticket">
              ثبت نام / تمدید عضویت
            </LinkButton>
          </Card>
        )}

        <Card className="order-first lg:order-1" data-tour-id="member-quick">
          <CardHeader title="دسترسی سریع" icon="spark" />
          <div className="grid grid-cols-3 gap-2 p-3 sm:p-4">
            {[
              {
                to: "/me/attendance",
                label: "ثبت حضور",
                icon: "clock" as const,
                tone: "bg-cypress-50 text-cypress-700 ring-cypress-100",
              },
              {
                to: "/me/membership",
                label: "تمدید عضویت",
                icon: "ticket" as const,
                tone: "bg-warning-50 text-warning-700 ring-warning-100",
              },
              {
                to: "/me/card",
                label: "کارت عضویت",
                icon: "card" as const,
                tone: "bg-brand-50 text-brand-700 ring-brand-100",
              },
              {
                to: "/me/history",
                label: "سوابق",
                icon: "calendar" as const,
                tone: "bg-brand-50 text-brand-700 ring-brand-100",
              },
              {
                to: "/me/payments",
                label: "پرداخت‌ها",
                icon: "card" as const,
                tone: "bg-cypress-50 text-cypress-700 ring-cypress-100",
              },
              {
                to: "/me/profile",
                label: "پروفایل",
                icon: "user" as const,
                tone: "bg-ink-100 text-ink-600 ring-ink-200",
              },
            ].map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className="group flex flex-col items-center gap-1.5 rounded-xl border border-ink-200/80 bg-ink-50/50 px-1.5 py-3 text-center transition duration-200 hover:-translate-y-0.5 hover:border-brand-200 hover:bg-ink-50 hover:shadow-card sm:gap-2 sm:rounded-2xl sm:px-2 sm:py-4"
              >
                <span
                  className={cn(
                    "flex h-9 w-9 items-center justify-center rounded-xl ring-1 ring-inset transition group-hover:scale-105 sm:h-10 sm:w-10",
                    item.tone,
                  )}
                >
                  <Icon name={item.icon} className="h-[1.125rem] w-[1.125rem] sm:h-5 sm:w-5" />
                </span>
                <span className="text-[0.625rem] font-bold leading-4 text-ink-700 sm:text-[0.6875rem]">
                  {item.label}
                </span>
              </Link>
            ))}
          </div>
        </Card>
      </div>

      <Card data-tour-id="member-recent">
        <CardHeader
          title="آخرین سوابق حضور"
          icon="calendar"
          action={
            <Link
              to="/me/history"
              className="flex items-center gap-1 text-[0.6875rem] font-bold text-brand-700 hover:underline"
            >
              همه سوابق
              <Icon name="chevron-left" className="h-3.5 w-3.5" />
            </Link>
          }
        />
        {recent.length === 0 ? (
          <EmptyState
            title="سابقهای ثبت نشده است"
            description="با ثبت اولین ورود، سوابق شما اینجا نمایش داده میشود."
            icon="calendar"
            action={
              <LinkButton to="/me/attendance" size="sm" icon="clock">
                ثبت حضور امروز
              </LinkButton>
            }
          />
        ) : (
          <ul className="divide-y divide-ink-100">
            {recent.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 transition hover:bg-ink-50/60 sm:px-5"
              >
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-success-50 text-success-600 ring-1 ring-inset ring-success-100">
                    <Icon name="check" className="h-4 w-4" />
                  </span>
                  <p className="text-xs font-bold text-ink-800">
                    {formatJalali(row.localDate, "weekday")}
                  </p>
                </div>
                <span className="rounded-full bg-ink-100 px-2.5 py-0.5 text-[0.625rem] font-bold text-ink-600 tabular">
                  {formatDurationFa(row.minutes)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
