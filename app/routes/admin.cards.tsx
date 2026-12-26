import { useState } from "react";
import type { Route } from "./+types/admin.cards";
import { requireAdmin } from "~/.server/guards";
import { publicOrigin } from "~/.server/origin";
import { listActiveCardStudents } from "~/.server/services/registrations";
import { getSettings } from "~/.server/services/settings";
import { toPersianDigits } from "~/shared/persian";
import { Badge, Card, PageHeader, cn } from "~/components/ui";
import { Icon } from "~/components/icons";
import { MembershipCard } from "~/components/membership-card";
import { AutoPrint } from "~/components/auto-print";

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request);
  const [students, settings] = await Promise.all([
    listActiveCardStudents(),
    getSettings(),
  ]);
  const origin = publicOrigin(request);
  return {
    students: students.map((student) => ({
      ...student,
      passUrl: `${origin}/pass/${student.token}`,
    })),
    orgName: settings.orgName,
    orgLogo: settings.orgLogo,
  };
}

export function meta() {
  return [{ title: "چاپ کارت عضویت اعضا | سرو" }];
}

type CardStudent = Awaited<ReturnType<typeof loader>>["students"][number];

function chunk<T>(items: T[], size: number): T[][] {
  const pages: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    pages.push(items.slice(index, index + size));
  }
  return pages;
}

export default function AdminBulkCards({ loaderData }: Route.ComponentProps) {
  const { students, orgName, orgLogo } = loaderData;
  // The landscape card (448 × 284) scales to 74% and sits two per row, so
  // eight cards fit on an A4 sheet.
  const perPage = 8;
  const pages = chunk(students, perPage);
  // Phones initially show only a couple of card previews; the rest are still
  // rendered (hidden with screen-only CSS) so printing/PDF includes everyone.
  const [mobileVisible, setMobileVisible] = useState(2);
  const mobileAll = mobileVisible >= students.length;

  return (
    <div>
      <AutoPrint />
      <div className="no-print">
        <PageHeader
          title="چاپ کارت عضویت اعضا"
          actions={
            <Badge tone="green" dot>
              {toPersianDigits(students.length)} عضو فعال
            </Badge>
          }
        />
      </div>

      <div className="no-print mb-4 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl border border-ink-200 bg-card px-3 py-2.5">
        <span className="text-[0.6875rem] font-semibold text-ink-600">
          {toPersianDigits(perPage)} کارت در هر صفحه قرار میگیرد
        </span>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-700 px-4 text-xs font-bold text-white shadow-sm transition hover:bg-brand-800"
        >
          <Icon name="printer" className="h-4 w-4" />
          چاپ / ذخیره به عنوان PDF
        </button>
        {students.length > 2 ? (
          <div className="flex w-full items-center justify-between gap-2 border-t border-ink-100 pt-2.5 md:hidden">
            <span className="text-[0.625rem] leading-4 text-ink-500">
              پیش‌نمایش {toPersianDigits(Math.min(mobileVisible, students.length))}{" "}
              از {toPersianDigits(students.length)} کارت — چاپ شامل همه کارت‌هاست
            </span>
            <button
              type="button"
              onClick={() =>
                setMobileVisible(mobileAll ? 2 : students.length)
              }
              className="inline-flex h-9 shrink-0 items-center rounded-lg border border-ink-200 bg-card px-3 text-[0.6875rem] font-bold text-ink-700 transition-colors hover:border-brand-300 hover:text-brand-800"
            >
              {mobileAll ? "نمایش کمتر" : "نمایش همه"}
            </button>
          </div>
        ) : null}
      </div>

      {students.length > 0 ? (
        <div className="bulk-cards">
          {pages.map((page, pageIndex) => (
            <section
              key={pageIndex}
              className={cn(
                "bulk-card-page",
                pageIndex * perPage >= mobileVisible &&
                  "bulk-mobile-extra-page",
              )}
              aria-label={`صفحه ${toPersianDigits(pageIndex + 1)}`}
            >
              {chunk(page, 2).map((row, rowIndex) => (
                <div className="bulk-card-row" key={rowIndex}>
                  {row.map((student: CardStudent, itemIndex) => (
                    <div
                      key={student.id}
                      className={cn(
                        "bulk-card-item",
                        ((pageIndex * perPage) +
                          (rowIndex * 2) +
                          itemIndex) >=
                          mobileVisible && "bulk-mobile-extra",
                      )}
                    >
                      <div className="bulk-card-scale">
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
                            token: student.token,
                          }}
                          passUrl={student.passUrl}
                          orgName={orgName}
                          orgLogo={orgLogo}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </section>
          ))}
        </div>
      ) : (
        <Card className="p-6 text-center text-sm text-ink-600">
          هنوز عضو فعالی با صندلی تعیینشده وجود ندارد.
        </Card>
      )}
    </div>
  );
}
