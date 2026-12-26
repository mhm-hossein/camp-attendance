import type { Route } from "./+types/me.payments";
import { Link } from "react-router";
import { requireStudent } from "~/.server/guards";
import { getStudentPayments } from "~/.server/services/payments";
import { getSettings } from "~/.server/services/settings";
import { formatJalali, todayLocalDate } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import { formatToman } from "~/lib/format";
import { Badge, Card, CardHeader, EmptyState, LinkButton, MobileStatTable, PageHeader, Stat } from "~/components/ui";
import { FillButton } from "~/components/animations";
import { Icon } from "~/components/icons";

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireStudent(request);
  const [payments, settings] = await Promise.all([
    getStudentPayments(user.studentId),
    getSettings(),
  ]);
  const total = payments.reduce((sum, p) => sum + p.amount, 0);
  return { payments, total, today: todayLocalDate(settings.timezone) };
}

export function meta() {
  return [{ title: "پرداخت‌ها | سرو" }];
}

export default function StudentPayments({ loaderData }: Route.ComponentProps) {
  const { payments, total, today } = loaderData;
  const jalaliYear = (date: string) =>
    formatJalali(date, "numeric").split("/")[0];
  const currentJalaliYear = jalaliYear(today);
  const thisYear = payments
    .filter((p) => jalaliYear(p.paidOn) === currentJalaliYear)
    .reduce((sum, p) => sum + p.amount, 0);

  return (
    <div>
      <PageHeader
        title="پرداخت‌های من"
        actions={
          <LinkButton to="/me/membership?newPayment=1" icon="plus" size="md">
            ثبت پرداخت جدید
          </LinkButton>
        }
      />

      <div className="mb-4">
        <MobileStatTable
          layout="rows"
          items={[
            { label: "مجموع پرداخت‌ها", value: formatToman(total) },
            { label: "تعداد پرداخت", value: toPersianDigits(payments.length) },
            { label: "سال جاری", value: formatToman(thisYear) },
          ]}
        />
        <div className="hidden gap-3 sm:grid sm:grid-cols-3">
          <Stat
            label="مجموع پرداخت‌ها"
            value={formatToman(total)}
            icon="card"
            tone="green"
          />
          <Stat
            label="تعداد پرداخت"
            value={toPersianDigits(payments.length)}
            icon="list"
            tone="sky"
          />
          <Stat
            label="سال جاری"
            value={formatToman(thisYear)}
            icon="calendar"
            tone="brand"
          />
        </div>
      </div>

      <Card className="overflow-hidden" data-tour-id="payments-card">
        <CardHeader title="فهرست پرداخت‌ها" icon="card" />
        {payments.length === 0 ? (
          <EmptyState
            title="پرداختی ثبت نشده است"
            description="در صورت پرداخت، مدیر کمپ آن را در این بخش ثبت می‌کند."
            icon="card"
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <LinkButton to="/me/membership?newPayment=1" size="sm" icon="plus">
                  ثبت پرداخت جدید
                </LinkButton>
                <FillButton asChild variant="outline" size="sm">
                  <Link to="/me/membership">
                    <Icon name="ticket" className="h-4 w-4" />
                    وضعیت عضویت من
                  </Link>
                </FillButton>
              </div>
            }
          />
        ) : (
          <ul className="divide-y divide-ink-100">
            {payments.map((payment) => (
              <li key={payment.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 sm:px-5">
                <div>
                  <p className="text-sm font-extrabold text-ink-900">
                    {formatToman(payment.amount)}
                  </p>
                  <p className="mt-0.5 text-[0.6875rem] text-ink-500">{formatJalali(payment.paidOn, "weekday")}</p>
                  {payment.note ? (
                    <p className="mt-1 text-[0.6875rem] leading-5 text-ink-500">{payment.note}</p>
                  ) : null}
                </div>
                <Badge tone="green">ثبت شده</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
