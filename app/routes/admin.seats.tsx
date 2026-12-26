import type { Route } from "./+types/admin.seats";
import { Link } from "react-router";
import { requireAdmin } from "~/.server/guards";
import { getSeatMapData } from "~/.server/services/seat-map";
import { getSettings } from "~/.server/services/settings";
import { todayLocalDate } from "~/shared/date";
import { SEAT_HALLS, hallForSeat, type HallId } from "~/shared/seat-layout";
import { toPersianDigits } from "~/shared/persian";
import { Badge, Card, CardHeader, LinkButton, PageHeader } from "~/components/ui";
import { type SeatCell } from "~/components/seat-map";
import { SeatBoard } from "~/components/seat-board";
import { Icon } from "~/components/icons";

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request);
  const settings = await getSettings();
  const date = todayLocalDate(settings.timezone);
  const data = await getSeatMapData(date);
  return { ...data, date };
}

export function meta() {
  return [{ title: "چیدمان صندلی‌ها | سرو" }];
}

export default function AdminSeats({ loaderData }: Route.ComponentProps) {
  const { students, presentIds } = loaderData;
  const present = new Set(presentIds);
  const outside = students.filter((student) => !hallForSeat(student.seatNo));
  const studentIdBySeat = new Map(students.map((student) => [student.seatNo, student.id]));

  const hallCounts: Partial<Record<HallId, number>> = {};
  for (const hall of SEAT_HALLS) hallCounts[hall.id] = 0;

  const seats = new Map<number, SeatCell>();
  for (const student of students) {
    const isPresent = present.has(student.id);
    seats.set(student.seatNo, {
      tone: isPresent ? "present" : "reserved",
      title: student.firstName + " " + student.lastName,
      subtitle: isPresent ? "حاضر" : "رزرو شده",
    });
    const hall = hallForSeat(student.seatNo);
    if (hall) hallCounts[hall] = (hallCounts[hall] ?? 0) + 1;
  }

  return (
    <div>
      <PageHeader
        title="چیدمان صندلی‌ها"
        actions={
          <>
            <Badge tone="green" dot className="no-print">
              {toPersianDigits(presentIds.length)} نفر حاضر امروز
            </Badge>
            <LinkButton to="/admin/seats/print" icon="printer" variant="outline" size="sm">
              <span className="sm:hidden">چاپ چینش</span>
              <span className="max-sm:hidden">چاپ چینش صندلیها</span>
            </LinkButton>
          </>
        }
      />

      <Card className="overflow-hidden" data-tour-id="seats-board">
        <CardHeader
          title="سالن‌های مطالعه"
          icon="seat"
        />
        <div className="p-3 sm:p-5">
          <SeatBoard
            seats={seats}
            counts={hallCounts}
            wrapLabels
            seatHref={(seatNo) => {
              const id = studentIdBySeat.get(seatNo);
              return id ? `/admin/students/${id}` : null;
            }}
            legend={[
              { tone: "present", label: "حاضر امروز" },
              { tone: "reserved", label: "رزرو شده" },
              { tone: "empty", label: "صندلی خالی" },
            ]}
          />
        </div>
      </Card>

      {outside.length > 0 ? (
        <Card className="mt-4 overflow-hidden">
          <CardHeader
            title="صندلی‌های خارج از چینش"
            description="این اعضا شماره صندلی‌ای دارند که در نقشه سالن تعریف نشده است."
            icon="warning"
          />
          <ul className="grid gap-2 p-4 sm:grid-cols-2">
            {outside.map((student) => (
              <li
                key={student.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-ink-200 bg-card px-3 py-2"
              >
                <Link
                  to={`/admin/students/${student.id}`}
                  className="text-xs font-bold text-ink-800 hover:text-brand-700 hover:underline"
                >
                  {student.firstName} {student.lastName}
                </Link>
                <Badge tone={present.has(student.id) ? "green" : "amber"}>
                  صندلی {toPersianDigits(student.seatNo)}
                </Badge>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

    </div>
  );
}
