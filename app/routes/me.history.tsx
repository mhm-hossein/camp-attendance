import type { Route } from "./+types/me.history";
import { Link, useNavigation, useSearchParams } from "react-router";
import { requireStudent, getIntParam } from "~/.server/guards";
import { getStudentHistory } from "~/.server/services/attendance";
import { getSettings } from "~/.server/services/settings";
import { formatClockFa, formatJalali } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import { Badge, Card, CardHeader, EmptyState, LinkButton, PageHeader, TableSkeleton, buttonClass } from "~/components/ui";
import { Icon } from "~/components/icons";
import { formatMinutes } from "~/lib/format";

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireStudent(request);
  const url = new URL(request.url);
  const page = getIntParam(url, "page", 1, 1, 100000);
  const [settings, history] = await Promise.all([
    getSettings(),
    getStudentHistory(user.studentId, { page, pageSize: 15 }),
  ]);
  return { history, timeZone: settings.timezone, page };
}

export function meta() {
  return [{ title: "سوابق حضور | سامانه هوشمند حضور و غیاب" }];
}

export default function StudentHistory({ loaderData }: Route.ComponentProps) {
  const { history, timeZone } = loaderData;
  const navigating = useNavigation().state !== "idle";
  const [params] = useSearchParams();
  const page = Number(params.get("page") ?? 1) || 1;

  return (
    <div>
      <PageHeader
        title="سوابق حضور"
        description={`مجموع ${toPersianDigits(history.total)} رکورد ثبت‌شده`}
      />

      <Card className="overflow-hidden" data-tour-id="history-card">
        <CardHeader
          title="فهرست سوابق"
          description="به ترتیب جدیدترین روز"
          icon="calendar"
        />
        {history.rows.length === 0 ? (
          <EmptyState
            title="سابقهای یافت نشد"
            description="هنوز رکورد حضوری برای شما ثبت نشده است."
            icon="calendar"
            action={
              <LinkButton to="/me/attendance" size="sm" icon="clock">
                ثبت حضور امروز
              </LinkButton>
            }
          />
        ) : navigating ? (
          <div className="p-4">
            <TableSkeleton rows={4} columns={5} />
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[36rem] border-separate border-spacing-0 text-sm">
                <thead>
                  <tr className="bg-ink-50/80 text-[0.6875rem] text-ink-500">
                    <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">تاریخ</th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">ورود</th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">خروج</th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">مدت</th>
                    <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">منبع</th>
                  </tr>
                </thead>
                <tbody>
                  {history.rows.map((row) => (
                    <tr key={row.id} className="odd:bg-card even:bg-ink-50/40">
                      <td className="border-b border-ink-100 px-3 py-2.5 text-xs font-semibold text-ink-800">
                        {formatJalali(row.localDate, "weekday")}
                      </td>
                      <td className="border-b border-ink-100 px-3 py-2.5 text-center text-xs tabular">
                        {formatClockFa(row.entryAt, timeZone)}
                      </td>
                      <td className="border-b border-ink-100 px-3 py-2.5 text-center text-xs tabular">
                        {formatClockFa(row.exitAt, timeZone)}
                      </td>
                      <td className="border-b border-ink-100 px-3 py-2.5 text-center text-[0.6875rem] text-ink-600">
                        {formatMinutes(row.minutes)}
                      </td>
                      <td className="border-b border-ink-100 px-3 py-2.5 text-center">
                        {row.entryStatus === "pending" || row.exitStatus === "pending" ? (
                          <Badge tone="amber">در انتظار تایید</Badge>
                        ) : (
                          <Badge tone={row.entrySource === "admin" ? "sky" : "slate"}>
                            {row.entrySource === "admin" ? "مدیر" : "خودکار"}
                          </Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-ink-100 sm:hidden">
              {history.rows.map((row) => {
                const pending =
                  row.entryStatus === "pending" || row.exitStatus === "pending";
                return (
                  <li key={row.id} className="px-4 py-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-ink-800">
                        {formatJalali(row.localDate, "weekday")}
                      </p>
                      {pending ? (
                        <Badge tone="amber">در انتظار تایید</Badge>
                      ) : (
                        <Badge tone={row.entrySource === "admin" ? "sky" : "slate"}>
                          {row.entrySource === "admin" ? "مدیر" : "خودکار"}
                        </Badge>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-xl bg-ink-50 px-3 py-2">
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="text-ink-500">ورود</span>
                        <span className="font-semibold text-ink-800 tabular">
                          {formatClockFa(row.entryAt, timeZone)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="text-ink-500">خروج</span>
                        <span className="font-semibold text-ink-800 tabular">
                          {formatClockFa(row.exitAt, timeZone)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[0.6875rem] text-ink-600">
                        <Icon name="clock" className="h-3.5 w-3.5 text-ink-400" />
                        <span>{formatMinutes(row.minutes)}</span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Card>

      {history.total > history.pageSize ? (
        <div className="mt-4 flex items-center justify-between gap-2">
          <PagerLink page={page - 1} disabled={page <= 1} label="قبلی" icon="chevron-right" />
          <span className="text-[0.6875rem] text-ink-500">
            صفحه {toPersianDigits(page)} از {toPersianDigits(Math.max(1, Math.ceil(history.total / history.pageSize)))}
          </span>
          <PagerLink
            page={page + 1}
            disabled={page >= Math.ceil(history.total / history.pageSize)}
            label="بعدی"
            icon="chevron-left"
          />
        </div>
      ) : null}
    </div>
  );
}

function PagerLink({
  page,
  disabled,
  label,
  icon,
}: {
  page: number;
  disabled: boolean;
  label: string;
  icon: "chevron-left" | "chevron-right";
}) {
  if (disabled) {
    return (
      <span className="inline-flex h-9 min-h-11 select-none items-center justify-center gap-1.5 rounded-[10px] border border-ink-200 bg-ink-100 px-3 text-xs font-semibold text-ink-600 sm:min-h-0">
        <Icon name={icon} className="h-3.5 w-3.5" />
        {label}
      </span>
    );
  }
  return (
    <Link
      to={`?page=${page}`}
      className={buttonClass({ variant: "outline", size: "sm", className: "h-11 sm:h-9" })}
    >
      <Icon name={icon} className="h-3.5 w-3.5" />
      {label}
    </Link>
  );
}
