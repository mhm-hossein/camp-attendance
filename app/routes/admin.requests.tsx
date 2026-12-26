import type { Route } from "./+types/admin.requests";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { requireAdmin } from "~/.server/guards";
import {
  getPendingRequestCount,
  listRegistrationRequestsPage,
} from "~/.server/services/registrations";
import { formatJalali } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import { REQUEST_KIND_LABEL, REQUEST_STATUS_META } from "~/shared/registration";
import type { RegistrationRequestStatus } from "~/shared/types";
import {
  Badge,
  buttonClass,
  Card,
  cn,
  EmptyState,
  PageHeader,
  Tabs,
  TabsList,
  TabsTrigger,
} from "~/components/ui";
import {
  Portal,
  useDismissable,
  useFloatingPosition,
} from "~/components/ui/overlay";
import { Icon } from "~/components/icons";
import { useMorphPanelIn } from "~/components/animations/morph";

const FILTERS: Array<{
  value: RegistrationRequestStatus | "all";
  label: string;
}> = [
  { value: "pending", label: "در انتظار" },
  { value: "approved", label: "تایید شده" },
  { value: "rejected", label: "رد شده" },
  { value: "cancelled", label: "لغو شده" },
  { value: "all", label: "همه درخواست‌ها" },
];

function parseStatus(value: string | null): RegistrationRequestStatus | "all" {
  if (
    value === "pending" ||
    value === "approved" ||
    value === "rejected" ||
    value === "cancelled" ||
    value === "all"
  ) {
    return value;
  }
  return "pending";
}

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request);
  const url = new URL(request.url);
  const status = parseStatus(url.searchParams.get("status"));
  const requestedPage = Math.floor(Number(url.searchParams.get("page") ?? 1));
  const page =
    Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const [result, pendingCount] = await Promise.all([
    listRegistrationRequestsPage({ status, page, pageSize: 20 }),
    getPendingRequestCount(),
  ]);
  return {
    requests: result.requests,
    pendingCount,
    status,
    page: result.page,
    pages: result.pages,
    total: result.total,
  };
}

export function meta() {
  return [{ title: "درخواست‌های ثبت نام | سرو" }];
}

export default function AdminRequests({ loaderData }: Route.ComponentProps) {
  const { requests, pendingCount, status, page, pages, total } = loaderData;
  const navigate = useNavigate();
  const activeFilter =
    FILTERS.find((filter) => filter.value === status) ?? FILTERS[0];
  const [menuOpen, setMenuOpen] = useState(false);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useDismissable({
    open: menuOpen,
    onClose: closeMenu,
    triggerRef: menuTriggerRef,
    floatingRef: menuRef,
  });
  const menuPosition = useFloatingPosition({
    open: menuOpen,
    triggerRef: menuTriggerRef,
    floatingRef: menuRef,
    offset: 6,
    align: "start",
    matchWidth: true,
    estimatedHeight: 248,
  });
  useMorphPanelIn({
    open: menuOpen,
    enabled: Boolean(menuPosition),
    panelRef: menuRef,
    triggerRef: menuTriggerRef,
    fromRadius: 12,
  });

  useEffect(() => {
    setMenuOpen(false);
  }, [status]);

  useEffect(() => {
    if (!menuOpen) return;
    const raf = window.requestAnimationFrame(() => {
      menuRef.current
        ?.querySelector<HTMLElement>('[role="menuitem"]')
        ?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [menuOpen]);

  return (
    <div>
      <PageHeader title="درخواست‌های ثبت نام" />

      <div className="mb-4" data-tour-id="requests-tabs">
        {/* Phones use a compact toggle; tablets and desktop keep the full tabs. */}
        <div className="relative sm:hidden">
          <button
            ref={menuTriggerRef}
            type="button"
            onClick={() => setMenuOpen((value) => !value)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-controls={menuOpen ? menuId : undefined}
            className={cn(
              "flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border bg-card px-3.5 py-2 text-start text-[0.8125rem] font-bold text-ink-900 shadow-card transition-colors",
              menuOpen
                ? "border-brand-400 ring-2 ring-brand-500/15"
                : "border-ink-200 hover:border-ink-300",
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Icon name="list" className="h-4 w-4 shrink-0 text-ink-500" />
              <span className="truncate">{activeFilter.label}</span>
              {status === "pending" ? (
                <span className="rounded-full bg-warning-400 px-1.5 text-[0.625rem] font-bold leading-4 text-warning-950 tabular">
                  {toPersianDigits(pendingCount)}
                </span>
              ) : null}
            </span>
            <Icon
              name="chevron-down"
              className={cn(
                "h-4 w-4 shrink-0 text-ink-500 transition-transform",
                menuOpen && "rotate-180",
              )}
            />
          </button>

          {menuOpen ? (
            <Portal>
              <div
                ref={menuRef}
                id={menuId}
                role="menu"
                aria-label="وضعیت درخواست‌ها"
                dir="rtl"
                style={
                  menuPosition ?? { position: "fixed", top: -9999, left: -9999 }
                }
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                    event.preventDefault();
                    const items = Array.from(
                      menuRef.current?.querySelectorAll<HTMLElement>(
                        '[role="menuitem"]',
                      ) ?? [],
                    );
                    if (items.length === 0) return;
                    const index = items.indexOf(
                      document.activeElement as HTMLElement,
                    );
                    const next =
                      event.key === "ArrowDown"
                        ? (index + 1 + items.length) % items.length
                        : (index - 1 + items.length) % items.length;
                    items[next]?.focus({ preventScroll: true });
                  } else if (event.key === "Tab") {
                    setMenuOpen(false);
                  }
                }}
                className="z-dropdown max-h-[min(70dvh,20rem)] overflow-y-auto overscroll-contain rounded-xl border border-ink-200 bg-popover p-1.5 text-popover-foreground shadow-pop"
              >
                {FILTERS.map((filter) => {
                  const active = status === filter.value;
                  return (
                    <Link
                      key={filter.value}
                      to={`/admin/requests?status=${filter.value}`}
                      role="menuitem"
                      aria-current={active ? "page" : undefined}
                      onClick={closeMenu}
                      className={cn(
                        "flex min-h-11 items-center justify-between gap-2 rounded-lg px-3 py-2 text-[0.8125rem] font-semibold outline-none transition-colors",
                        active
                          ? "bg-brand-700 text-white"
                          : "text-ink-600 hover:bg-ink-50 hover:text-ink-900 focus-visible:bg-ink-50",
                      )}
                    >
                      <span className="flex items-center gap-2">
                        {filter.label}
                        {filter.value === "pending" ? (
                          <span className="rounded-full bg-warning-400 px-1.5 text-[0.625rem] font-bold leading-4 text-warning-950 tabular">
                            {toPersianDigits(pendingCount)}
                          </span>
                        ) : null}
                      </span>
                      {active ? (
                        <Icon name="check" className="h-4 w-4" />
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            </Portal>
          ) : null}
        </div>

        <div className="hidden sm:block">
          <Tabs
            value={status}
            onValueChange={(next) => navigate(`/admin/requests?status=${next}`)}
          >
            <TabsList aria-label="وضعیت درخواست‌ها" fill>
              {FILTERS.map((filter) => (
                <TabsTrigger
                  key={filter.value}
                  value={filter.value}
                  className="flex flex-1 items-center justify-center gap-1.5 text-center text-xs"
                >
                  {filter.label}
                  {filter.value === "pending" ? (
                    <span className="rounded-full bg-warning-400 px-1.5 text-[0.625rem] font-bold leading-4 text-warning-950 tabular">
                      {toPersianDigits(pendingCount)}
                    </span>
                  ) : null}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
      </div>

      <Card className="overflow-hidden" data-tour-id="requests-card">
        {requests.length === 0 ? (
          <EmptyState
            title="درخواستی وجود ندارد"
            icon="ticket"
            action={
              <Link
                to="/admin/requests?status=all"
                className="text-xs font-bold text-brand-700 hover:underline"
              >
                نمایش همه درخواستها
              </Link>
            }
          />
        ) : (
          <ul className="divide-y divide-ink-100">
            {requests.map((request) => {
              const meta = REQUEST_STATUS_META[request.status];
              return (
                <li key={request.id}>
                  <Link
                    to={`/admin/requests/${request.id}`}
                    prefetch="intent"
                    className="flex flex-wrap items-center gap-3 px-4 py-3.5 transition hover:bg-brand-50/40 sm:px-5"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                      <Icon name="ticket" className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-extrabold text-ink-900">
                        {request.firstName} {request.lastName}
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.625rem] text-ink-500">
                        <span className="tabular">
                          کد ملی {toPersianDigits(request.nationalId)}
                        </span>
                        <span className="text-ink-500">|</span>
                        <span>{REQUEST_KIND_LABEL[request.kind]}</span>
                        <span className="text-ink-500">|</span>
                        <span className="tabular">
                          صندلی درخواستی {toPersianDigits(request.seatNo)}
                        </span>
                        <span className="text-ink-500">|</span>
                        <span>
                          {formatJalali(request.createdAt.slice(0, 10))}
                        </span>
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 max-sm:basis-full max-sm:justify-end">
                      {request.hasReceipt ? (
                        <Badge tone="sky">رسید ضمیمه</Badge>
                      ) : null}
                      <Badge tone={meta.tone} dot>
                        {meta.label}
                      </Badge>
                      <Icon
                        name="chevron-left"
                        className="h-4 w-4 text-ink-500"
                      />
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {pages > 1 ? (
        <nav
          aria-label="صفحه‌بندی درخواست‌ها"
          className="mt-4 flex flex-col items-center gap-2 text-xs"
        >
          <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
            {page > 1 ? (
              <Link
                to={`/admin/requests?status=${status}&page=${page - 1}`}
                className={buttonClass({ variant: "outline", size: "sm" })}
              >
                <Icon name="chevron-right" className="h-3.5 w-3.5" />
                قبلی
              </Link>
            ) : (
              <span className="inline-flex h-9 min-h-11 select-none items-center justify-center gap-1.5 rounded-[10px] border border-ink-200 bg-ink-100 px-3 text-xs font-semibold text-ink-600 sm:min-h-0">
                <Icon name="chevron-right" className="h-3.5 w-3.5" />
                قبلی
              </span>
            )}
            <span className="min-w-[6.5rem] text-center text-ink-500">
              صفحه {toPersianDigits(page)} از {toPersianDigits(pages)}
            </span>
            {page < pages ? (
              <Link
                to={`/admin/requests?status=${status}&page=${page + 1}`}
                className={buttonClass({ variant: "outline", size: "sm" })}
              >
                بعدی
                <Icon name="chevron-left" className="h-3.5 w-3.5" />
              </Link>
            ) : (
              <span className="inline-flex h-9 min-h-11 select-none items-center justify-center gap-1.5 rounded-[10px] border border-ink-200 bg-ink-100 px-3 text-xs font-semibold text-ink-600 sm:min-h-0">
                بعدی
                <Icon name="chevron-left" className="h-3.5 w-3.5" />
              </span>
            )}
          </div>
          <p className="text-[0.6875rem] text-ink-500">
            {toPersianDigits(total)} درخواست
          </p>
        </nav>
      ) : null}
    </div>
  );
}
