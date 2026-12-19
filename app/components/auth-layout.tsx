import type { ReactNode } from "react";
import { useLocation } from "react-router";
import { BrandLogo } from "./shell";
import { BrandMark } from "./brand-mark";
import { Icon, type IconName } from "./icons";
import { UserMenu } from "./user-menu";
import { GuestAuthButtons } from "./guest-auth-buttons";

const FEATURES: Array<{ icon: IconName; title: string; text: string }> = [
  {
    icon: "clock",
    title: "ثبت سریع حضور",
    text: "ورود و خروج اعضا در چند ثانیه، با محاسبه خودکار مدت حضور.",
  },
  {
    icon: "seat",
    title: "مدیریت صندلی‌ها",
    text: "چهار سالن مطالعه، انتخاب صندلی و جلوگیری از رزرو تکراری.",
  },
  {
    icon: "card",
    title: "کارت عضویت هوشمند",
    text: "کارت چاپی با بارکد دائمی برای ثبت حضور و کنترل اعتبار.",
  },
];

/**
 * Shared two-column layout for the login and registration pages so both screens
 * look and feel the same on every screen size. The brand panel is a fixed navy
 * surface in both themes, paired with the ivory page canvas.
 */
export function AuthLayout({
  children,
  wide = false,
  aside = true,
  account = null,
}: {
  children: ReactNode;
  wide?: boolean;
  aside?: boolean;
  /**
   * Set on screens a signed-in member can still reach (e.g. the pending
   * registration step). The header then shows the account dropdown with the
   * panel link, theme switch and sign-out instead of loose buttons.
   */
  account?: {
    name: string;
    role?: "admin" | "student";
    meta?: string | null;
  } | null;
}) {
  const { pathname } = useLocation();

  // Focused flow (seat + receipt): no marketing panel, the form uses the full
  // available width.
  if (!aside) {
    return (
      <main className="min-h-screen bg-ink-100 px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-8">
        <div className="mx-auto w-full max-w-[96rem]">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
            <BrandLogo compact imgClassName="h-11 sm:h-12" />
            {account ? (
              <UserMenu
                role={account.role ?? "student"}
                name={account.name}
                meta={account.meta}
              />
            ) : (
              <GuestAuthButtons />
            )}
          </div>

          <div className="rounded-2xl border border-ink-200 bg-card p-5 shadow-card sm:p-6">
            {children}
          </div>
        </div>
      </main>
    );
  }

  return (
    <div
      className={`min-h-screen bg-ink-100 lg:grid ${
        wide ? "lg:grid-cols-[0.85fr_1.15fr]" : "lg:grid-cols-[1fr_1.05fr]"
      }`}
    >
      <aside className="relative hidden overflow-hidden bg-navy px-10 py-10 text-white lg:flex lg:flex-col lg:justify-between xl:px-14">
        <div
          aria-hidden="true"
          className="sarv-stars pointer-events-none absolute inset-0 opacity-[0.05]"
        />
        <div className="relative">
          <BrandLogo light />
        </div>

        <div className="relative max-w-lg py-8">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-navy-800 px-3 py-1.5 text-[0.6875rem] font-semibold text-navy-100">
            <BrandMark className="h-3.5 w-3.5 text-cypress-soft" />
            سامانه یکپارچه مدیریت کمپ مطالعاتی
          </span>
          <h1 className="mt-5 text-3xl font-extrabold leading-[1.5] xl:text-[2.375rem] xl:leading-[1.45]">
            حضور، عضویت و پرداخت؛
            <br />
            همه در یک سامانه
          </h1>
          <p className="mt-4 max-w-md text-sm leading-7 text-navy-100/85">
            ثبت ورود و خروج، مدیریت صندلی‌ها، صدور کارت عضویت با بارکد و
            گزارش‌های دقیق — با به‌روزرسانی زنده.
          </p>

          <ul className="mt-8 space-y-2.5">
            {FEATURES.map((item) => (
              <li
                key={item.title}
                className="flex items-start gap-3 rounded-xl border border-white/10 bg-navy-800 px-4 py-3"
              >
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-cypress-soft">
                  <Icon name={item.icon} className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-[0.8125rem] font-bold">{item.title}</p>
                  <p className="mt-1 text-xs leading-5 text-navy-200/85">
                    {item.text}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative flex items-center gap-2 text-[0.6875rem] font-medium text-navy-200/80">
          <BrandMark className="h-3.5 w-3.5 text-cypress-soft" />
          کمپ مطالعاتی دبیرستان شهید دستغیب ۱ — نسخه تحت وب
        </p>
      </aside>

      <main className="flex min-h-screen flex-col items-center justify-center px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-8">
        <div className={`w-full ${wide ? "max-w-[36rem]" : "max-w-[27rem]"}`}>
          <div className="mb-5 flex items-center justify-between gap-2 lg:hidden">
            <BrandLogo compact imgClassName="h-11 sm:h-12" />
            <GuestAuthButtons
              hideLogin={pathname === "/login"}
              hideRegister={pathname === "/register"}
            />
          </div>

          <div className="rounded-2xl border border-ink-200 bg-card p-5 shadow-card sm:p-7">
            {children}
          </div>

          <p className="mt-4 flex items-center justify-center gap-1.5 text-center text-[0.6875rem] leading-5 text-ink-500">
            <BrandMark className="h-3 w-3 text-cypress-600" />
            ورود مدیران نیز از همین صفحه و با نام کاربری مدیریتی انجام می‌شود.
          </p>
        </div>
      </main>
    </div>
  );
}
