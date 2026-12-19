import type { Route } from "./+types/home";
import { Link } from "react-router";
import { formatJalali } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import { isPresentNow } from "~/shared/attendance";
import { SEAT_HALLS, hallForSeat, type HallId } from "~/shared/seat-layout";
import { getPublicPayload } from "~/.server/services/attendance";
import { getSettings } from "~/.server/services/settings";
import { getPublicSeatMap } from "~/.server/services/seat-map";
import { getSessionUser } from "~/.server/session";
import { SITE_NAME } from "~/shared/constants";
import { useLiveAttendance } from "~/hooks/use-live-attendance";
import { PublicAttendanceTable } from "~/components/attendance";
import type { SeatCell } from "~/components/seat-map";
import { SeatBoard } from "~/components/seat-board";
import { BrandLogo } from "~/components/shell";
import { BrandMark } from "~/components/brand-mark";
import { UserMenu } from "~/components/user-menu";
import { Icon, type IconName } from "~/components/icons";
import { Badge, buttonClass, Card, cn } from "~/components/ui";
import { MessageBanners } from "~/components/message-banners";
import { AnimatedNumber } from "~/components/animated-number";
import { FlipButton } from "~/components/dui/flip-button";

export async function loader({ request }: Route.LoaderArgs) {
  const { listActiveMessages } = await import("~/.server/services/messages");
  const [payload, user, messages, settings] = await Promise.all([
    getPublicPayload(),
    getSessionUser(request),
    listActiveMessages({ surface: "home" }),
    getSettings(),
  ]);
  const seatMap = settings.showPublicSeats
    ? await getPublicSeatMap(payload.date)
    : { occupied: [], present: [], names: {} };
  return {
    ...payload,
    seatMap,
    showAttendance: settings.showPublicAttendance,
    showSeats: settings.showPublicSeats,
    messages,
    user: user
      ? {
          role: user.role,
          name:
            user.role === "admin"
              ? user.displayName
              : `${user.firstName} ${user.lastName}`,
          seatNo: user.role === "student" ? user.seatNo : null,
        }
      : null,
  };
}

export function headers() {
  return { "Cache-Control": "no-store" };
}

export function meta() {
  return [{ title: SITE_NAME }];
}

/** Second line under the system name in the home header. */
const HOME_CAMP_NAME =
  "کمپ مطالعاتی دبیرستان استعداد های درخشان شهید دستغیب 1";

function HomeSectionHeader({
  title,
  description,
  icon,
  action,
}: {
  title: string;
  description?: string;
  icon: IconName;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-100 px-4 py-4 sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
          <Icon name={icon} className="h-[1.125rem] w-[1.125rem]" />
        </span>
        <div className="min-w-0">
          <h2 className="text-[0.9375rem] font-bold leading-6 text-ink-900">
            {title}
          </h2>
          {description ? (
            <p className="text-xs leading-5 text-ink-500">{description}</p>
          ) : null}
        </div>
      </div>
      {action ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>
      ) : null}
    </div>
  );
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const { rows, date, timeZone, user, seatMap, messages, showAttendance, showSeats } = loaderData;
  const live = useLiveAttendance({ date, timeZone, rows });

  const seats = new Map<number, SeatCell>();
  const occupied = new Set(seatMap.occupied);
  const present = new Set(seatMap.present);
  const hallCounts: Partial<Record<HallId, number>> = {};
  for (const hall of SEAT_HALLS) hallCounts[hall.id] = 0;

  for (const seatNo of occupied) {
    const isPresent = present.has(seatNo);
    const name = seatMap.names[seatNo];
    const status = isPresent ? "حاضر" : "رزرو شده";
    seats.set(seatNo, {
      tone: isPresent ? "present" : "reserved",
      title: name ?? status,
    });
    const hall = hallForSeat(seatNo);
    if (hall) hallCounts[hall] = (hallCounts[hall] ?? 0) + 1;
  }

  // Everyone who recorded an approved entry today stays in the list even after
  // leaving; only the members still inside are counted as present.
  const presentNow = live.rows.filter(isPresentNow).length;

  const studentHref = (intent: "entry" | "exit") =>
    user?.role === "student"
      ? `/me/attendance?focus=${intent}`
      : user?.role === "admin"
        ? "/admin/attendance"
        : `/login?intent=${intent}`;

  const statusMeta =
    live.status === "live"
      ? { label: "به‌روزرسانی زنده", tone: "green" as const, dot: "bg-cypress-soft" }
      : live.status === "connecting"
        ? { label: "در حال اتصال", tone: "amber" as const, dot: "bg-warning-300" }
        : { label: "اتصال مجدد…", tone: "slate" as const, dot: "bg-navy-200" };

  const activeHalls = SEAT_HALLS.filter(
    (hall) => (hallCounts[hall.id] ?? 0) > 0,
  ).length;

  return (
    <div className="flex min-h-screen flex-col bg-ink-100">
      <header className="no-print relative isolate overflow-hidden bg-navy pt-[env(safe-area-inset-top)] text-white">
        {/* Shamseh lattice: the same quiet 8-point star tiling as the hero. */}
        <div
          aria-hidden="true"
          className="sarv-stars pointer-events-none absolute inset-0 opacity-[0.05]"
        />
        <div className="relative mx-auto flex min-w-0 flex-nowrap items-center gap-2 px-3 py-2.5 sm:max-w-[96rem] sm:gap-3 sm:px-5">
          <BrandLogo compact smallText light className="sm:hidden" imgClassName="h-11" />
          <BrandLogo light subtitle={HOME_CAMP_NAME} className="hidden sm:flex" imgClassName="h-14" />
          <div className="ms-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
            {user ? (
              <UserMenu
                role={user.role}
                name={user.name}
                meta={
                  user.role === "admin"
                    ? "پنل مدیریت"
                    : user.seatNo && user.seatNo > 0
                      ? `صندلی ${toPersianDigits(user.seatNo)}`
                      : "در انتظار تایید"
                }
              />
            ) : (
              <>
                <Link
                  to="/login"
                  aria-label="ورود به حساب"
                  className={buttonClass({
                    size: "sm",
                    className:
                      "h-11 w-11 justify-center gap-1.5 bg-white! px-0 text-[#0b2d5b]! hover:bg-navy-50! active:bg-navy-100! sm:h-9 sm:w-auto sm:px-3.5",
                  })}
                >
                  <Icon name="login" className="h-4 w-4" />
                  <span className="hidden sm:inline">ورود به حساب</span>
                </Link>
                <Link
                  to="/register"
                  aria-label="ثبت نام عضو جدید"
                  className={buttonClass({
                    size: "sm",
                    className:
                      "h-11 w-11 justify-center gap-1.5 border border-white/25 bg-transparent! px-0 text-white! hover:bg-white/10! sm:h-9 sm:w-auto sm:px-3.5",
                  })}
                >
                  <Icon name="user-plus" className="h-4 w-4" />
                  <span className="hidden sm:inline">ثبت نام عضو جدید</span>
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[96rem] flex-1 px-3 pb-10 pt-5 sm:px-5 sm:pt-6">
        <MessageBanners messages={messages} />

        {/* ── Live hero: fixed brand navy with the shamseh lattice ──────── */}
        <section className="relative isolate overflow-hidden rounded-2xl bg-navy text-white">
          <div
            aria-hidden="true"
            className="sarv-stars pointer-events-none absolute inset-0 opacity-[0.05]"
          />

          <div className="stagger-in relative px-5 py-8 sm:px-10 sm:py-10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-navy-800 px-3 py-1.5 text-[0.6875rem] font-semibold text-navy-100">
                <span
                  className={cn("live-dot h-1.5 w-1.5 rounded-full", statusMeta.dot)}
                />
                {statusMeta.label}
              </span>
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-navy-100">
                <Icon name="calendar" className="h-4 w-4 text-cypress-soft" />
                {formatJalali(live.date, "weekday")}
              </span>
            </div>

            <div className="relative mt-8 text-center">
              <p className="text-[4rem] font-black leading-none tracking-tight text-white tabular sm:text-[5.5rem]">
                <AnimatedNumber value={live.rows.length} />
              </p>
              <p className="mt-4 text-sm font-medium text-navy-100">
                نفر امروز در کمپ حاضر بودند
              </p>
            </div>

            <div className="relative mt-8 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-center sm:gap-3">
              <FlipButton
                asChild
                variant="ghost"
                size="md"
                iconLeft={<Icon name="clock" />}
                className="h-11! w-full! gap-2! rounded-[10px]! bg-white! px-3! text-sm! font-bold! text-[#0b2d5b]! hover:bg-navy-50! sm:w-44! sm:px-5!"
              >
                <Link to={studentHref("entry")}>ثبت ورود</Link>
              </FlipButton>

              <FlipButton
                asChild
                variant="ghost"
                size="md"
                iconLeft={<Icon name="logout" />}
                className="h-11! w-full! gap-2! rounded-[10px]! border! border-white/25! bg-transparent! px-3! text-sm! font-semibold! text-white! hover:bg-white/10! sm:w-44! sm:px-5!"
              >
                <Link to={studentHref("exit")}>ثبت خروج</Link>
              </FlipButton>
            </div>

            <div className="relative mx-auto mt-8 grid max-w-xl grid-cols-3 gap-2 sm:gap-3">
              {[
                { label: "نفر حاضر در سالن‌ها", value: presentNow },
                { label: "صندلی فعال", value: seatMap.occupied.length },
                { label: "سالن فعال", value: activeHalls },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-xl border border-white/10 bg-navy-800 px-2 py-3 text-center"
                >
                  <p className="text-lg font-bold tabular text-white sm:text-2xl">
                    {toPersianDigits(item.value)}
                  </p>
                  <p className="mt-1 text-[0.6875rem] leading-4 text-navy-200">
                    {item.label}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── Today's attendance list (toggled from admin settings) ────── */}
        {showAttendance ? (
          <Card className="mt-5 overflow-hidden">
            <HomeSectionHeader
              title="فهرست حضور امروز"
              icon="users"
              action={
                <>
                  <Badge tone="slate">{toPersianDigits(live.rows.length)} نفر</Badge>
                  <Badge tone={statusMeta.tone} dot>
                    {statusMeta.label}
                  </Badge>
                </>
              }
            />
            <PublicAttendanceTable
              rows={live.rows}
              timeZone={live.timeZone}
              seatHref={(seatNo) => `#seat-${seatNo}`}
            />
          </Card>
        ) : null}

        {/* ── Seat layout (toggled from admin settings) ─────────────────── */}
        {showSeats ? (
          <Card className="mt-5 overflow-hidden">
            <HomeSectionHeader
              title="چیدمان صندلی‌های سالن"
              icon="seat"
              action={
                <Badge tone="slate">
                  {toPersianDigits(seatMap.occupied.length)} صندلی فعال
                </Badge>
              }
            />
            <div className="bg-ink-50 p-3 sm:p-6">
              <SeatBoard
                seats={seats}
                counts={hallCounts}
                wrapLabels
                legend={[
                  { tone: "present", label: "حاضر امروز" },
                  { tone: "reserved", label: "رزرو شده" },
                  { tone: "empty", label: "صندلی خالی" },
                ]}
              />
            </div>
          </Card>
        ) : null}

        {/* ── Camp introduction ─────────────────────────────────────────── */}
        <Card className="mt-5 overflow-hidden">
          <HomeSectionHeader
            title="معرفی کمپ مطالعاتی"
            description="آشنایی با امکانات و فضای کمپ"
            icon="spark"
          />
          <div className="grid gap-3 p-4 sm:p-6 lg:grid-cols-3">
            {[
              {
                icon: "clock" as const,
                title: "حضور هوشمند",
                text: "ثبت سریع ورود و خروج با کارت و پیگیری زنده وضعیت.",
              },
              {
                icon: "seat" as const,
                title: "چهار سالن مطالعه",
                text: "نقشهٔ دقیق صندلی‌ها و انتخاب صندلی دلخواه.",
              },
              {
                icon: "card" as const,
                title: "کارت عضویت",
                text: "کارت چاپی با بارکد دائمی برای کنترل اعتبار.",
              },
            ].map((item) => (
              <div
                key={item.title}
                className="rounded-xl border border-ink-200 bg-card p-4 transition-colors hover:border-brand-200 hover:bg-brand-50/40"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-cypress-50 text-cypress-700">
                  <Icon name={item.icon} className="h-[1.125rem] w-[1.125rem]" />
                </span>
                <p className="mt-3 text-[0.8125rem] font-bold text-ink-900">
                  {item.title}
                </p>
                <p className="mt-1 text-xs leading-6 text-ink-500">{item.text}</p>
              </div>
            ))}
          </div>
          <div className="border-t border-ink-100 p-4 sm:p-6">
            <div className="flex min-h-32 items-center justify-center rounded-xl border border-dashed border-ink-300 bg-ink-50 px-4 text-center">
              <div className="flex flex-col items-center gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-card text-cypress-600 ring-1 ring-ink-200">
                  <Icon name="spark" className="h-4 w-4" />
                </span>
                <p className="text-xs leading-6 text-ink-500">
                  تصاویر کمپ و توضیحات کامل‌تر به‌زودی در این بخش اضافه می‌شود.
                </p>
              </div>
            </div>
          </div>
        </Card>

        <footer className="mt-8 flex flex-col items-center gap-2 border-t border-ink-200 pt-5 text-center">
          <div className="flex items-center gap-1.5 text-[0.6875rem] font-medium text-ink-500">
            <BrandMark className="h-3.5 w-3.5 text-cypress-600" />
            <span>{SITE_NAME}</span>
          </div>
        </footer>
      </main>
    </div>
  );
}
