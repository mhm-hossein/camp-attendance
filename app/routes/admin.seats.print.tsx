import type { Route } from "./+types/admin.seats.print";
import { requireAdmin } from "~/.server/guards";
import { getSeatMapData } from "~/.server/services/seat-map";
import { getSettings } from "~/.server/services/settings";
import { formatJalali, todayLocalDate } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import { SEAT_HALLS, hallForSeat } from "~/shared/seat-layout";
import { BackButton, PageHeader } from "~/components/ui";
import { SeatMapGrid, type SeatCell } from "~/components/seat-map";
import { Icon } from "~/components/icons";
import { AutoPrint } from "~/components/auto-print";

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request);
  const settings = await getSettings();
  const date = todayLocalDate(settings.timezone);
  const data = await getSeatMapData(date);
  return { ...data, date, campName: settings.campName };
}

export function meta() {
  return [{ title: "چاپ چینش صندلیها | سرو" }];
}

export default function AdminSeatsPrint({ loaderData }: Route.ComponentProps) {
  const { students, date, campName } = loaderData;

  const seats = new Map<number, SeatCell>();
  for (const student of students) {
    if (!hallForSeat(student.seatNo)) continue;
    seats.set(student.seatNo, {
      tone: "reserved",
      title: `${student.firstName} ${student.lastName}`,
    });
  }


  return (
    <div>
      <AutoPrint />
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <BackButton fallback="/admin/seats" label="بازگشت به چیدمان صندلیها" />
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-700 px-4 text-xs font-bold text-white shadow-sm transition hover:bg-brand-800"
        >
          <Icon name="printer" className="h-4 w-4" />
          چاپ / ذخیره به عنوان PDF
        </button>
      </div>

      <div className="no-print">
        <PageHeader
          title="چاپ چینش صندلیها"
          description="هر سالن در یک صفحه A4 چاپ میشود. در پنجره چاپ مرورگر، گزینه «ذخیره به عنوان PDF» را انتخاب کنید."
        />
      </div>

      <div className="seat-print-root">
        <p className="seat-print-caption">
          {campName} — چیدمان صندلیها — تاریخ {formatJalali(date, "numeric")}
        </p>
        {SEAT_HALLS.map((hall) => {
          const count = hall.slots.filter((slot) => seats.has(slot.seatNo)).length;
          return (
            <section className="seat-print-sheet" key={hall.id}>
              <div className="seat-print-heading">
                <h2>{hall.name}</h2>
                <span>
                  {toPersianDigits(count)} صندلی رزرو شده از{" "}
                  {toPersianDigits(hall.slots.length)}
                </span>
              </div>
              <SeatMapGrid
                seats={seats}
                hall={hall.id}
                printMode
                wrapLabels
                ariaLabel={`چیدمان صندلیهای ${hall.name}`}
              />
            </section>
          );
        })}
      </div>
    </div>
  );
}
