import * as React from "react";
import { requireAdmin } from "~/.server/guards";

// A component gallery has no business on a production deployment.
export async function loader({ request }: { request: Request }) {
  await requireAdmin(request);
  return null;
}
import { Link } from "react-router";
import {
  IconArrowLeft,
  IconCalendar,
  IconCheck,
  IconClock,
  IconCloseCircle,
  IconDocumentText,
  IconHome,
  IconInfoCircle,
  IconRefresh,
  IconSettingGear,
  IconTickCircle,
} from "@devigner-ui/icons";

import { Badge } from "~/components/dui/badge";
import { CopyButton } from "~/components/dui/copy-button";
import { DateRangePicker } from "~/components/dui/date-range-picker";
import { DeleteButton } from "~/components/dui/delete-button";
import { ExpandTabs } from "~/components/dui/expand-tabs";
import { FlipButton } from "~/components/dui/flip-button";
import { GooSwitch } from "~/components/dui/goo-switch";
import { InlineTimeEdit } from "~/components/dui/inline-time-edit";
import { Tabs } from "~/components/dui/tabs";
import { Timeline } from "~/components/dui/timeline";
import { BrandLockup, BrandMark, BrandTile } from "~/components/brand-mark";

// Heavy showcase widgets are loaded on demand so the production dashboard and
// palette chunks are not forced into this gallery's initial module graph.
const ChartCard = React.lazy(() =>
  import("~/components/dui/chart-card").then((m) => ({ default: m.ChartCard })),
);
const CommandPalette = React.lazy(() =>
  import("~/components/dui/command-palette").then((m) => ({
    default: m.CommandPalette,
  })),
);
const FileDropzone = React.lazy(() =>
  import("~/components/dui/file-upload").then((m) => ({
    default: m.FileDropzone,
  })),
);
const KpiChart = React.lazy(() =>
  import("~/components/dui/kpi-chart").then((m) => ({ default: m.KpiChart })),
);

export function meta() {
  return [{ title: "گالری کامپوننت‌ها | سرو" }];
}

function Section({
  title,
  note,
  children,
}: {
  title: string;
  note: string;
  children: React.ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-2xl border border-ink-200 bg-card p-4 text-card-foreground shadow-card sm:p-5">
      <div className="mb-4">
        <h2 className="text-sm font-extrabold text-ink-900 sm:text-base">
          {title}
        </h2>
        <p className="mt-1 text-xs font-medium leading-5 text-ink-500">
          {note}
        </p>
      </div>
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-3">{children}</div>
    </section>
  );
}

const WEEK_SERIES = [
  { id: "sat", label: "شنبه", value: 41 },
  { id: "sun", label: "یکشنبه", value: 47 },
  { id: "mon", label: "دوشنبه", value: 38 },
  { id: "tue", label: "سه‌شنبه", value: 52 },
  { id: "wed", label: "چهارشنبه", value: 49 },
  { id: "thu", label: "پنجشنبه", value: 33 },
  { id: "fri", label: "جمعه", value: 12 },
];

const ANCHORS = [
  {
    name: "Deep Navy",
    fa: "سرمه‌ای",
    hex: "#0B2D5B",
    swatch: "bg-[#0B2D5B]",
    text: "text-white",
    use: "ساختار، ناوبری، دکمه اصلی",
  },
  {
    name: "Cypress Green",
    fa: "سبز سرو",
    hex: "#0F5D46",
    swatch: "bg-[#0F5D46]",
    text: "text-white",
    use: "تاکید، اقدام مثبت، حالت انتخاب",
  },
  {
    name: "Ivory",
    fa: "استخوانی",
    hex: "#F8FAF7",
    swatch: "bg-[#F8FAF7]",
    text: "text-[#101c2e]",
    use: "پس‌زمینه اصلی حالت روشن",
  },
  {
    name: "Slate Gray",
    fa: "خاکستری آبی",
    hex: "#64748B",
    swatch: "bg-[#64748B]",
    text: "text-white",
    use: "متن ثانویه، حاشیه، عناصر خنثی",
  },
];

export default function DesignGallery() {
  const [approved, setApproved] = React.useState(true);
  const [minutes, setMinutes] = React.useState(150);
  const [dropped, setDropped] = React.useState<string[]>([]);
  const [range, setRange] = React.useState<string>("—");

  return (
    <div className="min-h-screen bg-ink-100">
      <header className="bg-navy text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3">
          <BrandLockup className="h-10" />
          <div className="min-w-0 border-s border-white/15 ps-3">
            <p className="text-[0.6875rem] font-semibold text-cypress-soft">
              سیستم طراحی سرو · SARV Design System
            </p>
            <h1 className="truncate text-base font-extrabold tracking-tight">
              گالری کامپوننت‌ها
            </h1>
          </div>
          <Link
            to="/"
            aria-label="بازگشت به صفحه اصلی"
            title="بازگشت به صفحه اصلی"
            className="ms-auto inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/20 bg-white/10 text-white transition-colors hover:bg-white/15"
          >
            <IconArrowLeft className="size-4" />
          </Link>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-4 px-4 py-6 sm:grid-cols-2">
        <Section
          title="هویت برند و پالت رنگ"
          note="چهار لنگر رنگی رسمی سرو: سرمه‌ای ساختار، سبز سرو برای عناصر فعال، استخوانی برای پس‌زمینه و خاکستری آبی برای متن ثانویه."
        >
          <div className="grid w-full gap-3 sm:grid-cols-2">
            <div className="sarv-stars flex items-center justify-center rounded-xl bg-navy p-4">
              <BrandLockup className="h-14" />
            </div>
            <div className="flex items-center justify-center gap-3 rounded-xl border border-ink-200 bg-ink-50 p-4">
              <BrandTile className="h-16" alt="نشان سرو" />
              <BrandMark className="h-12 w-12 text-brand-700" />
            </div>
          </div>
          <div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-4">
            {ANCHORS.map((c) => (
              <div
                key={c.name}
                className="overflow-hidden rounded-xl border border-ink-200 bg-card"
              >
                <div
                  className={`flex h-20 items-end p-2.5 text-[0.6875rem] font-extrabold ${c.swatch} ${c.text}`}
                >
                  {c.fa}
                </div>
                <div className="px-2.5 py-2">
                  <p className="text-[0.6875rem] font-bold text-ink-900">{c.name}</p>
                  <p
                    dir="ltr"
                    className="text-left text-[0.625rem] font-semibold text-ink-500 tabular"
                  >
                    {c.hex}
                  </p>
                  <p className="mt-1 text-[0.625rem] leading-4 text-ink-500">
                    {c.use}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </Section>

        <Section
          title="برچسب‌ها (Badge)"
          note="رنگ از یک `tone` می‌آید؛ اندازه، آیکون، شمارنده، حالت نقطه‌چین و مدیا."
        >
          <Badge tone="neutral">خنثی</Badge>
          <Badge tone="success" icon={<IconCheck />}>
            حاضر
          </Badge>
          <Badge tone="warning" icon={<IconClock />}>
            در انتظار تایید
          </Badge>
          <Badge tone="danger" icon={<IconCloseCircle />}>
            رد شده
          </Badge>
          <Badge tone="info" icon={<IconInfoCircle />}>
            اطلاع‌رسانی
          </Badge>
          <Badge tone="success" size="sm" count={12}>
            تایید شده
          </Badge>
          <Badge tone="neutral" size="lg" dashed>
            بدون صندلی
          </Badge>
          <Badge tone="info" media={<IconTickCircle className="size-4" />}>
            مدیر اصلی
          </Badge>
        </Section>

        <Section
          title="دکمه‌ها"
          note="فلیپ (برچسب می‌چرخد)، کپی و حذف تاییدشونده — همه روی توکن‌های سرو."
        >
          <FlipButton
            variant="primary"
            iconRight={<IconArrowLeft />}
            iconMotion="slide"
            onClick={() => undefined}
          >
            ادامه
          </FlipButton>
          <CopyButton
            value="https://camp.example/pass/123456789012345678901234"
            label="کپی لینک کارت"
            copiedLabel="کپی شد"
            size="md"
          />
          <DeleteButton
            label="حذف رکورد"
            confirmLabel="مطمئنی؟"
            cancelLabel="انصراف"
            pendingLabel="در حال حذف…"
            doneLabel="حذف شد"
            onConfirm={() => new Promise((resolve) => setTimeout(resolve, 900))}
          />
        </Section>

        <Section
          title="ناوبری (Tabs / ExpandTabs)"
          note="تب‌های کپسولی با قرص لغزنده، و کاشی‌های آیکونی که باز می‌شوند."
        >
          <Tabs
            label="بازه"
            defaultValue="امروز"
            options={["امروز", "هفته", "ماه", "سال"]}
          />
          <div className="max-w-full overflow-x-auto px-1 pb-1">
            <ExpandTabs
              label="بخش‌ها"
              color="#0f5d46"
              items={[
                { label: "خانه", icon: <IconHome /> },
                { label: "تقویم", icon: <IconCalendar />, badge: "۳" },
                { label: "اسناد", icon: <IconDocumentText /> },
                { label: "تنظیمات", icon: <IconSettingGear /> },
              ]}
            />
          </div>
        </Section>

        <Section
          title="سوییچ و زمان (GooSwitch / InlineTimeEdit)"
          note="سوییچ با قطره‌ی مایع، و ویرایشگر زمان که به ساعت و دقیقه باز می‌شود."
        >
          <label className="flex items-center gap-3 text-sm font-bold text-ink-800">
            <GooSwitch checked={approved} onCheckedChange={setApproved} size="md" />
            الزام تایید ورود و خروج
          </label>
          <div className="rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm font-bold text-ink-800">
            مدت جلسه:
            <InlineTimeEdit
              value={minutes}
              onValueChange={setMinutes}
              hourUnit="ساعت"
              minuteUnit="دقیقه"
              hoursLabel="ساعت"
              minutesLabel="دقیقه"
              editLabel="ویرایش"
              saveLabel="ذخیره"
              className="ms-2"
            />
          </div>
        </Section>

        <Section
          title="آمار (KpiChart / ChartCard)"
          note="منحنی رشد خودش را می‌کشد و نوارها هنگام حرکت موس مقدارشان را نشان می‌دهند."
        >
          <div className="w-full">
            <React.Suspense fallback={null}>
              <KpiChart
                label="حضور ۷ روز اخیر"
                locale="fa-IR"
                data={WEEK_SERIES}
                formatPoint={(p, v) => `${v} نفر در ${p.label}`}
                className="w-full"
              />
            </React.Suspense>
          </div>
          <div className="w-full">
            <React.Suspense fallback={null}>
              <ChartCard
                title="پراکندگی حضور هفته"
                caption="نفر / روز"
                locale="fa-IR"
                data={WEEK_SERIES}
                className="w-full"
              />
            </React.Suspense>
          </div>
        </Section>

        <Section
          title="مسیر درخواست (Timeline)"
          note="مرحله‌ی فعال از ریل جدا می‌شود و خط پشت سرش خم می‌شود."
        >
          <div className="w-full">
            <Timeline
              className="w-full"
              defaultActiveId={1}
              steps={[
                {
                  id: 0,
                  label: "۱",
                  title: "ثبت درخواست",
                  description: "عضو فرم و رسید پرداخت را می‌فرستد",
                },
                {
                  id: 1,
                  label: "۲",
                  title: "بررسی مدیر",
                  description: "مبلغ، تاریخ و صندلی درخواستی تایید می‌شود",
                },
                {
                  id: 2,
                  label: "۳",
                  title: "بازه اعتبار",
                  description: "تاریخ شروع و پایان عضویت تعیین می‌شود",
                },
                {
                  id: 3,
                  label: "۴",
                  title: "فعال‌سازی",
                  description: "صندلی فعال و کارت بارکد صادر می‌شود",
                },
              ]}
            />
          </div>
        </Section>

        <Section
          title="بارگذاری فایل (FileDropzone)"
          note="برای رسید پرداخت و ورود اکسل اعضا؛ فایل فقط در حافظه مرورگر می‌ماند."
        >
          <div className="w-full">
            <React.Suspense fallback={null}>
              <FileDropzone
                accept="image/*,.xlsx"
                maxSize={5 * 1024 * 1024}
                label="رسید یا فایل اکسل را اینجا رها کنید"
                chooseLabel="انتخاب فایل"
                hint="JPG / PNG / WebP تا ۱ مگابایت، یا XLSX تا ۵ مگابایت"
                onFiles={(accepted) =>
                  setDropped(
                    accepted.map(
                      (f) => `${f.name} (${Math.round(f.size / 1024)} KB)`,
                    ),
                  )
                }
              />
            </React.Suspense>
            {dropped.length > 0 && (
              <ul className="mt-3 space-y-1 text-[0.6875rem] font-bold text-ink-500">
                {dropped.map((name) => (
                  <li key={name} className="flex items-center gap-1.5">
                    <IconCheck className="size-3.5 text-success-600" />
                    {name}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Section>

        <Section
          title="پالت فرمان (CommandPalette)"
          note="جستجوی سریع بین صفحات؛ با صفحه‌های تو در تو و هایلایت لغزنده."
        >
          <div className="w-full">
            <React.Suspense fallback={null}>
              <CommandPalette
                label="جستجوی فرمان"
              className="w-full rounded-xl border border-ink-200 bg-background p-2"
              messages={{
                placeholder: "جستجو کنید…",
                empty: (q) => `چیزی با «${q}» پیدا نشد`,
                emptyPage: "اینجا چیزی نیست",
                back: (t) => `بازگشت از ${t}`,
                move: "جابه‌جایی",
                open: "باز کردن",
                goBack: "بازگشت",
                run: "اجرا",
              }}
              items={[
                {
                  label: "داشبورد",
                  group: "پنل مدیریت",
                  icon: <IconHome />,
                  description: "آمار امروز و حاضران",
                  onSelect: () => undefined,
                },
                {
                  label: "حضور و غیاب",
                  group: "پنل مدیریت",
                  icon: <IconClock />,
                  description: "ثبت دستی و تایید درخواست‌ها",
                  onSelect: () => undefined,
                },
                {
                  label: "تایید درخواست‌ها",
                  group: "پنل مدیریت",
                  icon: <IconTickCircle />,
                  shortcut: ["⌘", "R"],
                  onSelect: () => undefined,
                },
                {
                  label: "تنظیمات",
                  group: "پنل مدیریت",
                  icon: <IconSettingGear />,
                  description: "ساعت کاری، تاییدها و پاک‌سازی داده",
                  onSelect: () => undefined,
                },
                {
                  label: "تازه‌سازی داده‌ها",
                  group: "عملیات",
                  icon: <IconRefresh />,
                  onSelect: () => undefined,
                },
              ]}
              />
            </React.Suspense>
          </div>
        </Section>

        <Section
          title="بازه تاریخ (DateRangePicker)"
          note="تقویم میلادی با پیش‌فرض‌های آماده؛ برای گزارش‌های شمسی از تقویم خود پروژه استفاده می‌شود."
        >
          <div className="w-full">
            <DateRangePicker
              locale="fa-IR"
              title="بازه گزارش"
              startLabel="از تاریخ"
              endLabel="تا تاریخ"
              onValueChange={(r) =>
                setRange(
                  r
                    ? `${r.start.toLocaleDateString("fa-IR")} — ${r.end.toLocaleDateString("fa-IR")}`
                    : "—",
                )
              }
            />
            <p className="mt-3 text-[0.6875rem] font-bold text-ink-500">
              بازه انتخاب‌شده: {range}
            </p>
          </div>
        </Section>
      </main>

      <footer className="mx-auto max-w-6xl px-4 pb-8 text-center text-[0.6875rem] font-medium text-ink-500">
        این صفحه فقط برای پیش‌نمایش کامپوننت‌هاست.
      </footer>
    </div>
  );
}
