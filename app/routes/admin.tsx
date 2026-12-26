import type { Route } from "./+types/admin";
import { Outlet } from "react-router";
import { requireAdmin } from "~/.server/guards";
import { publicOrigin } from "~/.server/origin";
import { getSettings } from "~/.server/services/settings";
import { getPendingRequestCount } from "~/.server/services/registrations";
import { getPendingPunchCount } from "~/.server/services/attendance";
import { countOpenTickets } from "~/.server/services/support-tickets";
import { getAdminNotifications } from "~/.server/services/notifications";
import { todayLocalDate } from "~/shared/date";
import { defaultMembershipEnd } from "~/shared/membership";
import { PortalShell, type NavItem } from "~/components/shell";
import { AdminCommandPalette } from "~/components/admin-command-palette";
import { OnboardingProvider } from "~/components/onboarding";
import type { OnboardingCard } from "~/components/onboarding/types";
import { ADMIN_SLIDES, ADMIN_STEPS } from "~/components/onboarding/admin-steps";

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireAdmin(request);
  const settings = await getSettings();
  const date = todayLocalDate(settings.timezone);
  const [pendingRequests, pendingPunches, openTickets, notifications] =
    await Promise.all([
      getPendingRequestCount(),
      getPendingPunchCount(date),
      countOpenTickets(),
      getAdminNotifications(),
    ]);
  // Sample membership card shown on the admin guide's card slide: the real
  // redesigned card, filled with demo holder data.
  const origin = publicOrigin(request);
  const sampleToken = "000123456789000123456789";
  const sampleCard: OnboardingCard = {
    firstName: "عضو",
    lastName: "نمونه",
    nationalId: "0012345678",
    seatNo: 11,
    grade: "دهم",
    school: "دبیرستان استعداد های درخشان شهید دستغیب 1",
    membershipStart: date,
    membershipEnd: defaultMembershipEnd(date),
    token: sampleToken,
    passUrl: `${origin}/pass/${sampleToken}`,
    blurName: true,
  };
  return {
    user,
    campName: settings.campName,
    date,
    pendingRequests,
    pendingPunches,
    openTickets,
    notifications,
    sampleCard,
  };
}

const NAV: NavItem[] = [
  { to: "/admin", label: "داشبورد", icon: "home", end: true },
  { to: "/admin/students", label: "اعضا", icon: "users" },
  {
    to: "/admin/requests",
    label: "درخواست‌ها",
    icon: "ticket",
    badgeTone: "amber",
  },
  {
    to: "/admin/attendance",
    label: "حضور",
    icon: "clock",
    badgeTone: "amber" as const,
  },
  { to: "/admin/seats", label: "صندلی‌ها", icon: "seat" },
  { to: "/admin/payments", label: "پرداخت‌ها", icon: "card" },
  { to: "/admin/reports", label: "گزارش‌ها", icon: "clipboard" },
  { to: "/admin/messages", label: "پیام ها", icon: "message" },
  {
    to: "/admin/support",
    label: "تیکت پشتیبانی",
    icon: "inbox",
    badgeTone: "amber",
  },
  { to: "/admin/settings", label: "تنظیمات", icon: "settings" },
  { to: "/admin/admins", label: "مدیران", icon: "shield" },
];

export default function AdminLayout({ loaderData }: Route.ComponentProps) {
  const {
    user,
    campName,
    date,
    pendingRequests,
    pendingPunches,
    openTickets,
    notifications,
    sampleCard,
  } = loaderData;
  // The audit trail (`/log`) is intentionally not listed in any navigation:
  // only the primary admin can open it by entering the URL directly.
  const nav = NAV.map((item) => {
    if (item.to === "/admin/requests")
      return { ...item, badge: pendingRequests };
    if (item.to === "/admin/attendance")
      return { ...item, badge: pendingPunches };
    if (item.to === "/admin/support") return { ...item, badge: openTickets };
    return item;
  });
  return (
    <OnboardingProvider
      role="admin"
      userId={user.adminId}
      isOwner={user.isPrimary}
      steps={ADMIN_STEPS}
      slides={ADMIN_SLIDES}
      card={sampleCard}
      homePath="/admin"
    >
      <PortalShell
        user={user}
        nav={nav}
        campName={campName}
        date={date}
        notifications={notifications}
        onQuickSearch={() =>
          window.dispatchEvent(new Event("sarv:open-command-palette"))
        }
      >
        <Outlet />
        <AdminCommandPalette
          pages={NAV.map(({ to, label, icon }) => ({ to, label, icon }))}
          actions={[
            { to: "/admin/attendance", label: "ثبت دستی حضور", icon: "clock" },
            { to: "/admin/students/new", label: "عضو جدید", icon: "plus" },
            { to: "/logout", label: "خروج از حساب", icon: "logout" },
          ]}
        />
      </PortalShell>
    </OnboardingProvider>
  );
}
