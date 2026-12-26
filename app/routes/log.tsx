import type { Route } from "./+types/log";
import { Link, redirect, useSearchParams } from "react-router";
import { env } from "~/.server/env";
import { getIntParam, getParam, requireAdmin } from "~/.server/guards";
import { AUDIT_ACTION_LABELS } from "~/shared/constants";
import { searchLikePattern, toPersianDigits } from "~/shared/persian";
import { AuthLayout } from "~/components/auth-layout";
import {
  BackButton,
  Badge,
  buttonClass,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
} from "~/components/ui";
import { Icon } from "~/components/icons";

/**
 * The audit trail is a private console for the primary admin (owner) only:
 * other admins keep working in the portal and `/log` does not exist for them.
 */

type AuditRow = {
  id: string;
  actor_role: string;
  actor_username: string;
  action: string;
  target_type: string | null;
  target_id: string | null;
  created_at: string;
  ip: string | null;
};

const PAGE_SIZE = 30;

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireAdmin(request);
  if (!user.isPrimary) {
    // Everyone else keeps working in the portal; the page simply does not exist
    // for them.
    throw redirect("/admin");
  }

  const url = new URL(request.url);
  const q = getParam(url, "q");
  const action = getParam(url, "action");
  const page = getIntParam(url, "page", 1, 1, 100000);

  const where: string[] = ["1 = 1"];
  const params: Array<string | number> = [];
  if (q) {
    where.push(
      "(actor_username LIKE ? ESCAPE '\\' OR target_id LIKE ? ESCAPE '\\' OR action LIKE ? ESCAPE '\\')",
    );
    const like = searchLikePattern(q);
    params.push(like, like, like);
  }
  if (action) {
    where.push("action = ?");
    params.push(action);
  }
  const whereSql = where.join(" AND ");

  const [count, rows, actions] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) AS total FROM audit_logs WHERE ${whereSql}`)
      .bind(...params)
      .first<{ total: number }>(),
    env.DB.prepare(
      `SELECT id, actor_role, actor_username, action, target_type, target_id, created_at, ip
       FROM audit_logs WHERE ${whereSql}
       ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    )
      .bind(...params, PAGE_SIZE, (page - 1) * PAGE_SIZE)
      .all<AuditRow>(),
    env.DB.prepare(
      "SELECT DISTINCT action FROM audit_logs ORDER BY action",
    ).all<{ action: string }>(),
  ]);

  return {
    viewer: user.displayName,
    rows: rows.results,
    actions: actions.results.map((row) => row.action),
    total: count?.total ?? 0,
    page,
    pages: Math.max(1, Math.ceil((count?.total ?? 0) / PAGE_SIZE)),
    filters: { q, action },
  };
}

export function meta() {
  return [{ title: "رویدادهای مدیریتی | سرو" }];
}

export default function AuditLog({ loaderData }: Route.ComponentProps) {
  const { viewer, rows, actions, total, page, pages, filters } = loaderData;
  const [params] = useSearchParams();

  const queryFor = (updates: Record<string, string | number | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(updates)) {
      if (value === undefined || value === "") next.delete(key);
      else next.set(key, String(value));
    }
    if (!("page" in updates)) next.delete("page");
    return `?${next.toString()}`;
  };

  return (
    <AuthLayout
      aside={false}
      account={{ name: viewer, role: "admin", meta: "پنل مدیریت" }}
    >
      <PageHeader
        title="رویدادهای مدیریتی"
        description={`${toPersianDigits(total)} رویداد ثبت‌شده در سامانه`}
        inlineActions
        actions={<BackButton fallback="/admin" label="بازگشت به پنل" />}
      />

      <Card className="mb-4 overflow-hidden">
        <form
          method="get"
          className="flex flex-wrap items-end gap-2 p-3.5 sm:p-4"
        >
          <Field
            label="جستجو"
            htmlFor="audit-search"
            className="min-w-44 flex-1"
          >
            <div className="relative">
              <Input
                id="audit-search"
                name="q"
                defaultValue={filters.q}
                placeholder="نام کاربری، شناسه یا نوع رویداد"
                className="pl-10"
              />
              <Icon
                name="search"
                className="pointer-events-none absolute left-3 top-3 h-4.5 w-4.5 text-ink-500"
              />
            </div>
          </Field>
          <Field label="نوع رویداد" className="w-56">
            <Select name="action" defaultValue={filters.action}>
              <option value="">همه رویدادها</option>
              {actions.map((action) => (
                <option key={action} value={action}>
                  {AUDIT_ACTION_LABELS[action] ?? action}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex items-center gap-2">
            <button type="submit" className={buttonClass({})}>
              <Icon name="search" className="h-4 w-4" />
              جستجو
            </button>
            <Link to="/log" className={buttonClass({ variant: "ghost" })}>
              پاک‌سازی
            </Link>
          </div>
        </form>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader
          title="فهرست رویدادها"
          description="جدیدترین در ابتدا"
          icon="shield"
        />
        {rows.length === 0 ? (
          <EmptyState
            title="رویدادی یافت نشد"
            description="با تغییر فیلترها دوباره تلاش کنید."
            icon="shield"
            action={
              <Link
                to="/log"
                className="text-xs font-bold text-brand-700 hover:underline"
              >
                پاکسازی فیلترها
              </Link>
            }
          />
        ) : (
          <ul className="divide-y divide-ink-100">
            {rows.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
              >
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                    <Icon name="shield" className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-xs font-bold text-ink-800">
                      {AUDIT_ACTION_LABELS[row.action] ?? row.action}
                    </p>
                    <p
                      className="mt-0.5 text-[0.625rem] text-ink-500"
                      dir="ltr"
                    >
                      {row.actor_username} · {row.actor_role}
                      {row.target_id ? ` · ${row.target_id.slice(0, 8)}` : ""}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {row.ip ? <Badge tone="slate">{row.ip}</Badge> : null}
                  <span
                    className="text-[0.625rem] text-ink-500 tabular"
                    dir="ltr"
                  >
                    {row.created_at.replace("T", " ").slice(0, 16)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {pages > 1 ? (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2 sm:gap-3">
          {page > 1 ? (
            <Link
              to={queryFor({ page: page - 1 })}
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
          <span className="min-w-[6.5rem] text-center text-xs text-ink-500">
            صفحه {toPersianDigits(page)} از {toPersianDigits(pages)}
          </span>
          {page < pages ? (
            <Link
              to={queryFor({ page: page + 1 })}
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
      ) : null}
    </AuthLayout>
  );
}
