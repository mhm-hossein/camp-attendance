import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, NavLink, useLocation, useNavigation } from "react-router";
import type { AppNotification, SessionUser } from "~/shared/types";
import { formatJalali } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import { cn, NotificationInbox } from "./ui";
import { Icon, type IconName } from "./icons";
import { UserMenu } from "./user-menu";
import { useOnboarding } from "./onboarding/provider";
import { Portal, useScrollLock } from "./ui/overlay";

/**
 * The SARV brand lockup: the official horizontal logo (`Logo-Type.svg`, which
 * carries its own navy plate) plus the short system descriptor. `light`
 * switches the descriptor colour for fixed navy surfaces. The descriptor is
 * intentionally free of any camp name — it only names the system itself.
 */
export function BrandLogo({
  compact = false,
  light = false,
  smallText = false,
  subtitle,
  imgClassName,
  className,
}: {
  compact?: boolean;
  light?: boolean;
  smallText?: boolean;
  /** Optional second line under the system name (e.g. the camp name on the home header). */
  subtitle?: string;
  /** Overrides the logo height (e.g. `h-12` for the sidebar header). */
  imgClassName?: string;
  className?: string;
}) {
  return (
    <span className={cn("flex min-w-0 items-center gap-2.5", className)}>
      <img
        src="/brand/sarv-logo-type.svg"
        alt="سرو | SARV"
        draggable={false}
        className={cn(
          "block w-auto shrink-0 select-none rounded-lg",
          imgClassName ?? (compact ? "h-10" : "h-12"),
        )}
      />
      {compact && !smallText ? null : (
        <span
          className={cn("min-w-0 leading-tight", compact && "hidden sm:block")}
        >
          <span
            className={cn(
              "block truncate font-bold",
              compact ? "text-[0.6875rem]" : "text-[0.8125rem]",
              light ? "text-white" : "text-ink-900",
            )}
          >
            سامانه هوشمند حضور و غیاب
          </span>
          {subtitle ? (
            <span
              className={cn(
                "mt-0.5 block truncate text-[0.625rem] font-medium",
                light ? "text-navy-200" : "text-ink-500",
              )}
            >
              {subtitle}
            </span>
          ) : null}
        </span>
      )}
    </span>
  );
}

export type NavItem = {
  to: string;
  label: string;
  icon: IconName;
  end?: boolean;
  badge?: number;
  badgeTone?: "amber";
};

function NavList({
  nav,
  onNavigate,
  compact = false,
}: {
  nav: NavItem[];
  onNavigate?: () => void;
  compact?: boolean;
}) {
  return (
    <ul className={compact ? "space-y-0.5" : "space-y-1"}>
      {nav.map((item) => (
        <li key={item.to}>
          <NavLink
            to={item.to}
            end={item.end}
            prefetch="intent"
            onClick={onNavigate}
            data-tour-id={`nav${item.to.replaceAll("/", "-")}`}
            className={({ isActive }) =>
              cn(
                "group flex items-center rounded-lg transition-colors lg:h-10",
                compact
                  ? "h-10 gap-2 px-2.5 text-xs"
                  : "h-11 gap-2.5 px-3 text-[0.8125rem]",
                isActive
                  ? "sarv-nav-active font-bold"
                  : "font-medium text-navy-100/80 hover:bg-white/10 hover:text-white",
              )
            }
          >
            {({ isActive }) => (
              <>
                <Icon
                  name={item.icon}
                  className={cn(
                    "shrink-0",
                    compact ? "h-4 w-4" : "h-[1.125rem] w-[1.125rem]",
                    isActive
                      ? "sarv-nav-icon"
                      : "text-navy-100/70 group-hover:text-white",
                  )}
                />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.badge && item.badge > 0 ? (
                  <span
                    className={cn(
                      "min-w-5 rounded-full px-1.5 py-0.5 text-center text-[0.625rem] font-bold leading-4",
                      item.badgeTone === "amber"
                        ? isActive
                          ? "bg-warning-400 text-warning-950"
                          : "bg-warning-400 text-warning-950 shadow-[0_0_0_1px_rgba(255,255,255,0.2)]"
                        : isActive
                          ? "sarv-nav-badge"
                          : "bg-white/15 text-white",
                    )}
                  >
                    {toPersianDigits(item.badge)}
                  </span>
                ) : null}
              </>
            )}
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

function DrawerNav({
  open,
  onClose,
  nav,
  onSearch,
}: {
  open: boolean;
  onClose: () => void;
  nav: NavItem[];
  onSearch?: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const { pathname } = useLocation();

  useScrollLock(open);

  // Navigating closes the drawer.
  useEffect(() => {
    onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus?.({ preventScroll: true });
    };
  }, [open, onClose]);

  function trapFocus(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab") return;
    const panel = panelRef.current;
    if (!panel) return;
    const items = Array.from(
      panel.querySelectorAll<HTMLElement>("a[href], button:not([disabled])"),
    ).filter((el) => el.getClientRects().length > 0);
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (event.shiftKey && (active === first || active === panel)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  if (!open) return null;

  return (
    <Portal>
      <div className="lg:hidden">
        <div
          aria-hidden="true"
          onClick={onClose}
          className="fade-in fixed inset-0 z-backdrop bg-scrim"
        />
        <div
          ref={panelRef}
          id="mobile-nav"
          role="dialog"
          aria-modal="true"
          aria-label="منوی اصلی"
          tabIndex={-1}
          onKeyDown={trapFocus}
          className="drawer-in fixed inset-y-0 start-0 z-modal flex w-[min(14rem,64vw)] flex-col overflow-hidden bg-navy pt-[env(safe-area-inset-top)] text-white shadow-modal outline-none"
        >
          {/* Faded star lattice along the bottom half of the menu. */}
          <div
            aria-hidden="true"
            className="sarv-stars-fade pointer-events-none absolute inset-x-0 bottom-0 h-1/2"
          />
          <div className="relative z-10 flex h-14 items-center justify-between gap-2 border-b border-white/10 px-3">
            <Link
              to="/"
              onClick={onClose}
              aria-label="صفحه اصلی"
              title="صفحه اصلی"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/15 text-white/80 transition-colors hover:bg-white/10 hover:text-white"
            >
              <Icon name="home" className="h-4 w-4" />
            </Link>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              aria-label="بستن منو"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/15 text-white/80 transition-colors hover:bg-white/10 hover:text-white"
            >
              <Icon name="x" className="h-3.5 w-3.5" />
            </button>
          </div>

          <nav
            aria-label="منوی اصلی"
            className={cn(
              "relative z-10 mt-2.5 flex-1 overflow-y-auto px-2",
              onSearch
                ? "pb-3"
                : "pb-[max(0.75rem,env(safe-area-inset-bottom))]",
            )}
          >
            <NavList nav={nav} onNavigate={onClose} compact />
          </nav>

          {onSearch ? (
            <div className="relative z-10 shrink-0 border-t border-white/10 px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onSearch();
                }}
                aria-label="جستجوی سریع"
                title="جستجوی سریع"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/15 text-white/80 transition-colors hover:bg-white/10 hover:text-white"
              >
                <Icon name="search" className="h-4 w-4" />
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </Portal>
  );
}

/**
 * Portal shell: a fixed navy sidebar on desktop, a compact top bar with a
 * slide-in drawer on smaller screens. The sidebar keeps the exact brand navy
 * in both themes, while the top bar and content follow the active theme.
 */
export function PortalShell({
  user,
  nav,
  campName,
  date,
  notifications = [],
  notificationKey,
  onQuickSearch,
  children,
}: {
  user: SessionUser;
  nav: NavItem[];
  campName: string;
  date?: string;
  notifications?: AppNotification[];
  notificationKey?: string;
  /** Opens the admin command palette from the mobile drawer. */
  onQuickSearch?: () => void;
  children: ReactNode;
}) {
  const isAdmin = user.role === "admin";
  const navigation = useNavigation();
  const onboarding = useOnboarding();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  return (
    <div className="app-shell min-h-screen bg-ink-100 lg:grid lg:grid-cols-[272px_minmax(0,1fr)]">
      {navigation.state !== "idle" ? (
        <div
          role="progressbar"
          aria-label="در حال بارگذاری صفحه"
          className="fixed inset-x-0 top-0 z-progress h-0.5 overflow-hidden bg-brand-100"
        >
          <div className="route-progress h-full w-1/2 bg-cypress-600" />
        </div>
      ) : null}

      {/* ── Desktop sidebar (right column in RTL) ───────────────────────── */}
      <aside className="no-print sticky top-0 hidden h-screen flex-col overflow-hidden bg-navy text-white lg:flex">
        {/* Faded star lattice along the bottom half of the menu. */}
        <div
          aria-hidden="true"
          className="sarv-stars-fade pointer-events-none absolute inset-x-0 bottom-0 h-1/2"
        />
        {/* Sidebar head shows only the official SARV lockup. */}
        <div className="relative z-10 flex h-16 shrink-0 items-center border-b border-white/10 px-4">
          <Link
            to="/"
            aria-label="صفحه اصلی"
            prefetch="intent"
            className="min-w-0 rounded-lg transition-opacity hover:opacity-90"
          >
            <BrandLogo compact light imgClassName="h-14" />
          </Link>
        </div>

        <nav
          aria-label="منوی اصلی"
          className="relative z-10 mt-4 flex-1 overflow-y-auto px-3 pb-4"
        >
          <NavList nav={nav} />
        </nav>
      </aside>

      {/* ── Main column ─────────────────────────────────────────────────── */}
      <div className="flex min-h-screen min-w-0 flex-col">
        <header
          className="no-print sticky top-0 z-sticky border-b border-ink-200 bg-card pt-[env(safe-area-inset-top)]"
          data-tour-id="header-bar"
        >
          <div className="flex h-16 items-center gap-2 px-3 sm:gap-3 sm:px-6">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="باز کردن منو"
              aria-expanded={drawerOpen}
              aria-controls="mobile-nav"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-ink-200 bg-card text-ink-700 transition-colors hover:bg-ink-50 lg:hidden"
            >
              <Icon name="menu" className="h-5 w-5" />
            </button>

            {/* The mobile header keeps the date and account controls; the
                sidebar/drawer carry the brand instead of crowding the bar. */}

            {/* Panel header: today's date on top, the active panel below. */}
            <div className="hidden min-w-0 flex-1 lg:block">
              <p className="truncate text-sm font-bold leading-5 text-ink-900">
                {date ? formatJalali(date, "weekday") : "امروز"}
              </p>
              <p className="mt-0.5 truncate text-xs text-ink-500">
                {isAdmin ? "پنل مدیریت" : "پنل اعضا"}
              </p>
            </div>

            <div className="min-w-0 flex-1 lg:hidden">
              <p className="truncate text-[0.8125rem] font-bold leading-5 text-ink-900">
                {date ? (
                  <>
                    <span className="min-[360px]:hidden">
                      {formatJalali(date, "monthDay")}
                    </span>
                    <span className="hidden min-[360px]:inline">
                      {formatJalali(date, "weekday")}
                    </span>
                  </>
                ) : (
                  "امروز"
                )}
              </p>
              <p className="mt-0.5 truncate text-[0.6875rem] text-ink-500">
                {isAdmin ? "پنل مدیریت" : "پنل اعضا"}
              </p>
            </div>

            {/* Theme and tour live in the account menu; the header keeps a
                single control so the bar stays quiet. */}
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <NotificationInbox
                items={notifications}
                storageKey={
                  notificationKey ??
                  `${user.role}:${user.role === "admin" ? user.adminId : user.studentId}`
                }
              />
              <UserMenu
                role={user.role}
                name={
                  user.role === "admin"
                    ? user.displayName
                    : `${user.firstName} ${user.lastName}`
                }
                meta={
                  user.role === "admin"
                    ? "پنل مدیریت"
                    : user.seatNo > 0
                      ? `صندلی ${toPersianDigits(user.seatNo)}`
                      : "در انتظار تایید"
                }
                onHelp={onboarding ? onboarding.start : undefined}
              />
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1720px] flex-1 px-4 pt-4 pb-8 sm:px-6 sm:py-6 lg:px-8">
          {children}
        </main>
      </div>

      <DrawerNav
        open={drawerOpen}
        onClose={closeDrawer}
        nav={nav}
        onSearch={onQuickSearch}
      />
    </div>
  );
}
