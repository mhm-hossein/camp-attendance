import type { Route } from "./+types/me.payments";
import { requireStudent } from "~/.server/guards";
import { getStudentPayments } from "~/.server/services/payments";
import { formatJalali } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import { Badge, Card, CardHeader, EmptyState, LinkButton, PageHeader, Stat } from "~/components/ui";
import { formatToman } from "~/lib/format";

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireStudent(request);
  const payments = await getStudentPayments(user.studentId);
  const total = payments.reduce((sum, p) => sum + p.amount, 0);
  return { payments, total };
}

export function meta() {
  return [{ title: "پرداخت‌ها | سامانه هوشمند حضور و غیاب" }];
}

export default function StudentPayments({ loaderData }: Route.ComponentProps) {
  const { payments, total } = loaderData;
  const jalaliYear = (date: string) =>
    formatJalali(date, "numeric").split("/")[0];
  const currentJalaliYear = jalaliYear(new Date().toISOString().slice(0, 10));
  const thisYear = payments
    .filter((p) => jalaliYear(p.paidOn) === currentJalaliYear)
    .reduce((sum, p) => sum + p.amount, 0);

  return (
    <div>
      <PageHeader
        title="پرداخت‌های من"
        description="سوابق پرداخت‌های ثبت‌شده توسط مدیریت کمپ"
        actions={
          <LinkButton to="/me/membership?newPayment=1" icon="plus" size="md">
            ثبت پرداخت جدید
          </LinkButton>
        }
      />

      <div className="mb-4 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 sm:grid-cols-3">
        <Stat label="مجموع پرداخت‌ها" value={formatToman(total)} icon="card" tone="green" />
        <Stat label="تعداد پرداخت" value={toPersianDigits(payments.length)} icon="list" tone="sky" />
        <div className="min-[360px]:col-span-2 sm:col-span-1">
          <Stat label="سال جاری" value={formatToman(thisYear)} icon="calendar" tone="brand" />
        </div>
      </div>

      <Card className="overflow-hidden" data-tour-id="payments-card">
        <CardHeader title="فهرست پرداخت‌ها" description="جدیدترین در ابتدا" icon="card" />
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
                <LinkButton to="/me/membership" size="sm" variant="outline" icon="ticket">
                  وضعیت عضویت من
                </LinkButton>
              </div>
            }
          />
        ) : (
          <ul className="divide-y divide-ink-100">
            {payments.map((payment) => (
              <li key={payment.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 sm:px-5">
                <div>
                  <p className="text-sm font-extrabold text-ink-900">{formatToman(payment.amount)}</p>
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

      <p className="mt-4 text-[0.625rem] leading-5 text-ink-500">
        در صورت مشاهده اختلاف در مبالغ، با مدیر کمپ تماس بگیرید.
      </p>
    </div>
  );
}
