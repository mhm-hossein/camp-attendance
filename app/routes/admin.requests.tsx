import type { Route } from "./+types/admin.requests";
import { Link } from "react-router";
import { requireAdmin } from "~/.server/guards";
import {
  getPendingRequestCount,
  listRegistrationRequests,
} from "~/.server/services/registrations";
import { formatJalali } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import {
  REQUEST_KIND_LABEL,
  REQUEST_STATUS_META,
} from "~/shared/registration";
import type { RegistrationRequestStatus } from "~/shared/types";
import {
  Badge,
  Card,
  cn,
  EmptyState,
  PageHeader,
} from "~/components/ui";
import { Icon } from "~/components/icons";

const FILTERS: Array<{ value: RegistrationRequestStatus | "all"; label: string }> =
  [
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
  const status = parseStatus(new URL(request.url).searchParams.get("status"));
  const [requests, pendingCount] = await Promise.all([
    listRegistrationRequests({ status }),
    getPendingRequestCount(),
  ]);
  return { requests, pendingCount, status };
}

export function meta() {
  return [{ title: "درخواست‌های ثبت نام | سامانه هوشمند حضور و غیاب" }];
}

export default function AdminRequests({ loaderData }: Route.ComponentProps) {
  const { requests, pendingCount, status } = loaderData;

  return (
    <div>
      <PageHeader
        title="درخواست‌های ثبت نام"
        description="درخواست‌های ثبت نام و تمدید عضویت اعضا را بررسی، تایید یا رد کنید."
        actions={
          <Badge
            tone={pendingCount > 0 ? "amber" : "green"}
            dot
            className={
              pendingCount > 0
                ? "!bg-warning-400 !text-warning-950 !ring-warning-500/40"
                : undefined
            }
          >
            {toPersianDigits(pendingCount)} در انتظار بررسی
          </Badge>
        }
      />

      <div
        className="mb-4 grid grid-cols-2 gap-1 rounded-xl border border-ink-200 bg-card p-1 sm:flex sm:flex-wrap"
        data-tour-id="requests-tabs"
      >
        {FILTERS.map((filter) => {
          const active = status === filter.value;
          return (
            <Link
              key={filter.value}
              to={`/admin/requests?status=${filter.value}`}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-center text-xs font-bold transition sm:min-h-0 sm:flex-1",
                filter.value === "all" && "max-sm:col-span-2",
                active
                  ? "bg-brand-700 text-white shadow-sm"
                  : "text-ink-500 hover:bg-ink-100 hover:text-ink-800",
              )}
            >
              {filter.label}
              {filter.value === "pending" && pendingCount > 0 ? (
                <span className="rounded-full bg-warning-400 px-1.5 text-[0.625rem] font-bold leading-4 text-warning-950">
                  {toPersianDigits(pendingCount)}
                </span>
              ) : null}
            </Link>
          );
        })}
      </div>

      <Card className="overflow-hidden" data-tour-id="requests-card">
        {requests.length === 0 ? (
          <EmptyState
            title="درخواستی وجود ندارد"
            description="در این وضعیت هیچ درخواست ثبت نامی ثبت نشده است."
            icon="ticket"
            action={
              <Link to="/admin/requests?status=all" className="text-xs font-bold text-brand-700 hover:underline">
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
                        <span>{formatJalali(request.createdAt.slice(0, 10))}</span>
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
    </div>
  );
}
