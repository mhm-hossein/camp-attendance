import type { Route } from "./+types/admin.admins";
import { useEffect, useRef, useState } from "react";
import { Form, useFetcher } from "react-router";
import {
  adminMutationLimit,
  fail,
  mutationGuard,
  requireAdmin,
  zodFieldErrors,
} from "~/.server/guards";
import {
  changeOwnAdminPassword,
  createAdmin,
  deleteAdmin,
  listAdmins,
  updateAdmin,
} from "~/.server/services/admins";
import {
  adminCreateSchema,
  adminUpdateSchema,
  passwordChangeSchema,
} from "~/shared/schemas";
import { clientIp } from "~/.server/session";
import { consumeRateLimit } from "~/.server/realtime/rate-limit";
import { formatJalali } from "~/shared/date";
import type { ActionResult, AdminListItem } from "~/shared/types";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  Field,
  Input,
  Modal,
  ConfirmDialog,
  PageHeader,
  PasswordInput,
  Toast,
  toastKey,
} from "~/components/ui";
import { DangerHoverButton } from "~/components/animations";

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireAdmin(request);
  const admins = user.isPrimary ? await listAdmins() : [];
  return { user, admins, isPrimary: user.isPrimary };
}

export async function action({ request }: Route.ActionArgs) {
  const admin = await requireAdmin(request);
  const guard = mutationGuard(request);
  if (guard) return guard;
  const limited = await adminMutationLimit(admin);
  if (limited) return limited;

  const form = await request.formData().catch(() => null);
  if (!form) return fail("درخواست نامعتبر است.");
  const intent = String(form.get("intent") ?? "");
  const ip = clientIp(request);

  if (intent === "change-password") {
    const limit = await consumeRateLimit(
      `admin-password:${admin.adminId}:${clientIp(request)}`,
      5,
      10 * 60 * 1000,
    );
    if (!limit.allowed) {
      return fail(
        "تعداد تلاش‌ها زیاد است. چند دقیقه بعد دوباره تلاش کنید.",
      );
    }
    const parsed = passwordChangeSchema.safeParse({
      currentPassword: String(form.get("currentPassword") ?? ""),
      newPassword: String(form.get("newPassword") ?? ""),
      confirmPassword: String(form.get("confirmPassword") ?? ""),
    });
    if (!parsed.success) {
      return fail(
        "اطلاعات واردشده معتبر نیست.",
        zodFieldErrors(parsed.error),
      );
    }
    const result = await changeOwnAdminPassword(parsed.data, admin, ip);
    return result.ok
      ? { ok: true as const, message: "رمز عبور شما با موفقیت تغییر کرد." }
      : fail(
          result.error,
          result.field ? { [result.field]: result.error } : undefined,
        );
  }

  if (intent === "create") {
    const parsed = adminCreateSchema.safeParse({
      username: String(form.get("username") ?? ""),
      displayName: String(form.get("displayName") ?? ""),
      password: String(form.get("password") ?? ""),
      confirmPassword: String(form.get("confirmPassword") ?? ""),
    });
    if (!parsed.success) {
      return fail(
        "اطلاعات واردشده معتبر نیست.",
        zodFieldErrors(parsed.error),
      );
    }
    const result = await createAdmin(
      {
        username: parsed.data.username,
        displayName: parsed.data.displayName,
        password: parsed.data.password,
      },
      admin,
      ip,
    );
    return result.ok
      ? { ok: true as const, message: "مدیر جدید با موفقیت اضافه شد." }
      : fail(
          result.error,
          result.field ? { [result.field]: result.error } : undefined,
        );
  }

  if (intent === "update") {
    const parsed = adminUpdateSchema.safeParse({
      adminId: String(form.get("adminId") ?? ""),
      username: String(form.get("username") ?? ""),
      displayName: String(form.get("displayName") ?? ""),
      password: String(form.get("password") ?? ""),
      confirmPassword: String(form.get("confirmPassword") ?? ""),
    });
    if (!parsed.success) {
      return fail(
        "اطلاعات واردشده معتبر نیست.",
        zodFieldErrors(parsed.error),
      );
    }
    const result = await updateAdmin(
      {
        id: parsed.data.adminId,
        username: parsed.data.username,
        displayName: parsed.data.displayName,
        password: parsed.data.password || undefined,
      },
      admin,
      ip,
    );
    return result.ok
      ? {
          ok: true as const,
          message:
            parsed.data.adminId === admin.adminId
              ? "اطلاعات حساب شما ذخیره شد."
              : "اطلاعات مدیر ذخیره شد.",
        }
      : fail(
          result.error,
          result.field ? { [result.field]: result.error } : undefined,
        );
  }

  if (intent === "delete") {
    const adminId = String(form.get("adminId") ?? "");
    if (!adminId) return fail("مدیر مشخص نشده است.");
    const result = await deleteAdmin(adminId, admin, ip);
    return result.ok
      ? { ok: true as const, message: "مدیر حذف شد." }
      : fail(result.error);
  }

  return fail("درخواست نامعتبر است.");
}

export function meta() {
  return [{ title: "مدیران | سرو" }];
}

export default function AdminAdmins({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const { user, admins, isPrimary } = loaderData;
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<AdminListItem | null>(null);
  const [deleting, setDeleting] = useState<AdminListItem | null>(null);
  const [notice, setNotice] = useState<{ id: number; text: string } | null>(null);
  const noticeSeq = useRef(0);

  const fieldErrors =
    actionData && !actionData.ok ? actionData.fieldErrors : undefined;

  return (
    <div>
      <PageHeader
        title="مدیران سامانه"
        description={
          isPrimary
            ? "مدیریت حساب مدیران و اطلاعات ورود آن‌ها"
            : "اطلاعات ورود حساب خود را مدیریت کنید"
        }
        actions={
          isPrimary ? (
            <Button
              type="button"
              icon="plus"
              onClick={() => setCreateOpen(true)}
            >
              افزودن مدیر
            </Button>
          ) : undefined
        }
      />

      {actionData?.ok ? (
        <Toast key={toastKey(actionData)} tone="success">{actionData.message}</Toast>
      ) : null}
      {actionData && !actionData.ok ? (
        <Toast key={toastKey(actionData)} tone="error" position="bottom-left" autoHideMs={7000}>
          {actionData.error}
        </Toast>
      ) : null}
      {notice ? (
        <Toast key={`notice-${notice.id}`} tone="success">{notice.text}</Toast>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="overflow-hidden" data-tour-id="admins-self">
          <CardHeader
            title="تغییر اطلاعات حساب کاربری"
            icon="user"
          />
          <Form method="post" className="space-y-3.5 p-4 sm:p-5">
            <input type="hidden" name="intent" value="update" />
            <input type="hidden" name="adminId" value={user.adminId} />
            <Field
              label="نام کاربری"
              htmlFor="self-username"
              required
              error={fieldErrors?.username}
            >
              <Input
                id="self-username"
                name="username"
                defaultValue={user.username}
                dir="ltr"
                className="text-left"
                autoComplete="username"
                required
              />
            </Field>
            <Field
              label="نام نمایشی"
              htmlFor="self-displayName"
              required
              error={fieldErrors?.displayName}
            >
              <Input
                id="self-displayName"
                name="displayName"
                defaultValue={user.displayName}
                required
              />
            </Field>
            <div className="flex justify-end border-t border-ink-100 pt-3">
              <Button type="submit" icon="check">
                ذخیره اطلاعات
              </Button>
            </div>
          </Form>
        </Card>

        <Card className="overflow-hidden">
          <CardHeader
            title="تغییر رمز عبور"
            icon="lock"
          />
          <Form method="post" className="space-y-3.5 p-4 sm:p-5" noValidate>
            <input type="hidden" name="intent" value="change-password" />
            <Field
              label="رمز فعلی"
              htmlFor="currentPassword"
              required
              error={fieldErrors?.currentPassword}
            >
              <Input
                id="currentPassword"
                name="currentPassword"
                type="password"
                dir="ltr"
                className="text-left"
                autoComplete="current-password"
                required
              />
            </Field>
            <Field
              label="رمز جدید"
              htmlFor="newPassword"
              required
              error={fieldErrors?.newPassword}
            >
              <PasswordInput
                id="newPassword"
                name="newPassword"
                autoComplete="new-password"
                strength
                required
              />
            </Field>
            <Field
              label="تکرار رمز جدید"
              htmlFor="confirmPassword"
              required
              error={fieldErrors?.confirmPassword}
            >
              <Input
                id="confirmPassword"
                name="confirmPassword"
                type="password"
                dir="ltr"
                className="text-left"
                autoComplete="new-password"
                required
              />
            </Field>
            <div className="flex justify-end border-t border-ink-100 pt-3">
              <Button type="submit" icon="lock">
                تغییر رمز
              </Button>
            </div>
          </Form>
        </Card>
      </div>

      {isPrimary ? (
        <Card className="mt-4 overflow-hidden" data-tour-id="admins-list">
          <CardHeader
            title="فهرست مدیران"
            icon="shield"
          />
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[44rem] border-separate border-spacing-0 text-sm">
              <thead>
                <tr className="bg-ink-50 text-[0.6875rem] text-ink-500">
                  <th className="border-b border-ink-200 px-3 py-2.5 text-right font-semibold">
                    نام نمایشی
                  </th>
                  <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                    نام کاربری
                  </th>
                  <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                    نقش
                  </th>
                  <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                    آخرین ورود
                  </th>
                  <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                    تاریخ ایجاد
                  </th>
                  <th className="border-b border-ink-200 px-3 py-2.5 text-center font-semibold">
                    عملیات
                  </th>
                </tr>
              </thead>
              <tbody>
                {admins.map((row) => {
                  const isSelf = row.id === user.adminId;
                  return (
                    <tr
                      key={row.id}
                      className="odd:bg-card even:bg-ink-50/40"
                    >
                      <td className="border-b border-ink-100 px-3 py-3">
                        <span className="text-xs font-bold text-ink-900">
                          {row.displayName}
                        </span>
                        {isSelf ? (
                          <Badge tone="sky" className="mr-2">
                            شما
                          </Badge>
                        ) : null}
                      </td>
                      <td
                        dir="ltr"
                        className="border-b border-ink-100 px-3 py-3 text-center text-xs tabular text-ink-600"
                      >
                        {row.username}
                      </td>
                      <td className="border-b border-ink-100 px-3 py-3 text-center">
                        <Badge tone={row.role === "owner" ? "brand" : "slate"}>
                          {row.role === "owner" ? "مدیر اصلی" : "مدیر"}
                        </Badge>
                      </td>
                      <td className="border-b border-ink-100 px-3 py-3 text-center text-[0.6875rem] text-ink-500">
                        {row.lastLoginAt
                          ? formatJalali(row.lastLoginAt.slice(0, 10))
                          : "—"}
                      </td>
                      <td className="border-b border-ink-100 px-3 py-3 text-center text-[0.6875rem] text-ink-500">
                        {formatJalali(row.createdAt.slice(0, 10))}
                      </td>
                      <td className="border-b border-ink-100 px-3 py-3">
                        {isSelf ? (
                          <p className="text-center text-[0.625rem] text-ink-500">
                            از بخش «حساب من» ویرایش کنید
                          </p>
                        ) : (
                          <div className="flex items-center justify-center gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              icon="edit"
                              onClick={() => setEditing(row)}
                            >
                              ویرایش
                            </Button>
                            <Button
                              type="button"
                              variant="danger"
                              size="xs"
                              icon="trash"
                              onClick={() => setDeleting(row)}
                            >
                              حذف
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul className="divide-y divide-ink-100 md:hidden">
            {admins.map((row) => {
              const isSelf = row.id === user.adminId;
              return (
                <li key={row.id} className="px-4 py-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-bold text-ink-900">
                          {row.displayName}
                        </span>
                        {isSelf ? <Badge tone="sky">شما</Badge> : null}
                      </div>
                      <p
                        dir="ltr"
                        className="mt-0.5 text-start text-xs tabular text-ink-600"
                      >
                        {row.username}
                      </p>
                    </div>
                    <Badge
                      tone={row.role === "owner" ? "brand" : "slate"}
                      className="shrink-0"
                    >
                      {row.role === "owner" ? "مدیر اصلی" : "مدیر"}
                    </Badge>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl bg-ink-50 px-3 py-2 text-[0.6875rem] text-ink-500">
                    <span>
                      آخرین ورود:{" "}
                      {row.lastLoginAt
                        ? formatJalali(row.lastLoginAt.slice(0, 10))
                        : "—"}
                    </span>
                    <span>
                      ایجاد: {formatJalali(row.createdAt.slice(0, 10))}
                    </span>
                  </div>
                  <div className="mt-2 flex justify-end">
                    {isSelf ? (
                      <p className="text-[0.625rem] text-ink-500">
                        از بخش «حساب من» ویرایش کنید
                      </p>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          icon="edit"
                          onClick={() => setEditing(row)}
                        >
                          ویرایش
                        </Button>
                        <Button
                          type="button"
                          variant="danger"
                          size="xs"
                          icon="trash"
                          onClick={() => setDeleting(row)}
                        >
                          حذف
                        </Button>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}

      {createOpen ? (
        <CredentialsModal
          open
          mode="create"
          onClose={() => setCreateOpen(false)}
          onSuccess={(message) => setNotice({ id: ++noticeSeq.current, text: message })}
        />
      ) : null}

      {editing ? (
        <CredentialsModal
          key={editing.id}
          open
          mode="edit"
          admin={editing}
          onClose={() => setEditing(null)}
          onSuccess={(message) => setNotice({ id: ++noticeSeq.current, text: message })}
        />
      ) : null}

      {deleting ? (
        <DeleteAdminModal
          key={deleting.id}
          admin={deleting}
          onClose={() => setDeleting(null)}
          onSuccess={(message) => setNotice({ id: ++noticeSeq.current, text: message })}
        />
      ) : null}
    </div>
  );
}

function CredentialsModal({
  open,
  mode,
  admin,
  onClose,
  onSuccess,
}: {
  open: boolean;
  mode: "create" | "edit";
  admin?: AdminListItem;
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const fetcher = useFetcher<ActionResult>();
  const handled = useRef<ActionResult | null>(null);
  const result = fetcher.data;
  const busy = fetcher.state !== "idle";
  const fieldErrors = result && !result.ok ? result.fieldErrors : undefined;

  useEffect(() => {
    if (!open || !result || result === handled.current) return;
    handled.current = result;
    if (result.ok) {
      onSuccess(result.message ?? "ذخیره شد.");
      onClose();
    }
  }, [open, result, onSuccess, onClose]);

  const isCreate = mode === "create";

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isCreate ? "افزودن مدیر جدید" : "ویرایش مدیر"}
      description={
        isCreate
          ? "نام کاربری و رمز عبور ورود مدیر را تعیین کنید."
          : `${admin?.displayName ?? ""} — برای تغییر رمز، مقدار جدید را وارد کنید.`
      }
      footer={
        <>
          <DangerHoverButton type="button" onClick={onClose}>
            انصراف
          </DangerHoverButton>
          <Button
            type="submit"
            form="admin-credentials-form"
            loading={busy}
            icon="check"
          >
            {isCreate ? "افزودن مدیر" : "ذخیره تغییرات"}
          </Button>
        </>
      }
    >
      <fetcher.Form
        id="admin-credentials-form"
        method="post"
        className="space-y-3.5"
        noValidate
      >
        <input
          type="hidden"
          name="intent"
          value={isCreate ? "create" : "update"}
        />
        {!isCreate && admin ? (
          <input type="hidden" name="adminId" value={admin.id} />
        ) : null}

        <Field
          label="نام کاربری"
          htmlFor="admin-username"
          required
          error={fieldErrors?.username}
          hint="فقط حروف انگلیسی، عدد، نقطه، خط تیره و زیرخط."
        >
          <Input
            id="admin-username"
            name="username"
            defaultValue={admin?.username ?? ""}
            dir="ltr"
            className="text-left"
            autoComplete="off"
            required
          />
        </Field>

        <Field
          label="نام نمایشی"
          htmlFor="admin-displayName"
          required
          error={fieldErrors?.displayName}
        >
          <Input
            id="admin-displayName"
            name="displayName"
            defaultValue={admin?.displayName ?? ""}
            required
          />
        </Field>

        <Field
          label={isCreate ? "رمز عبور" : "رمز عبور جدید"}
          htmlFor="admin-password"
          required={isCreate}
          error={fieldErrors?.password}
          hint={
            isCreate
              ? "حداقل ۸ کاراکتر."
              : "برای عدم تغییر رمز، این قسمت را خالی بگذارید."
          }
        >
          <PasswordInput
            id="admin-password"
            name="password"
            autoComplete="new-password"
            strength
            required={isCreate}
          />
        </Field>

        <Field
          label="تکرار رمز عبور"
          htmlFor="admin-confirmPassword"
          required={isCreate}
          error={fieldErrors?.confirmPassword}
        >
          <Input
            id="admin-confirmPassword"
            name="confirmPassword"
            type="password"
            dir="ltr"
            className="text-left"
            autoComplete="new-password"
            required={isCreate}
          />
        </Field>

        {result && !result.ok ? (
          <Toast key={toastKey(result)} tone="error" position="bottom-left" autoHideMs={7000}>
            {result.error}
          </Toast>
        ) : null}
      </fetcher.Form>
    </Modal>
  );
}

function DeleteAdminModal({
  admin,
  onClose,
  onSuccess,
}: {
  admin: AdminListItem;
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const fetcher = useFetcher<ActionResult>();
  const handled = useRef<ActionResult | null>(null);
  const result = fetcher.data;
  const busy = fetcher.state !== "idle";

  useEffect(() => {
    if (!result || result === handled.current) return;
    handled.current = result;
    if (result.ok) {
      onSuccess(result.message ?? "مدیر حذف شد.");
      onClose();
    }
  }, [result, onSuccess, onClose]);

  return (
    <ConfirmDialog
      open
      onClose={onClose}
      title="حذف مدیر"
      description={`${admin.displayName} (${admin.username})`}
      tone="danger"
      confirmLabel="حذف مدیر"
      icon="trash"
      loading={busy}
      onConfirm={() =>
        fetcher.submit(
          { intent: "delete", adminId: admin.id },
          { method: "post" },
        )
      }
    >
      <Alert tone="warning">
          با حذف این مدیر، دسترسی او فوراً قطع می‌شود و نشست‌های فعالش بسته
          می‌شوند. این عملیات قابل بازگشت نیست.
        </Alert>
        {result && !result.ok ? (
          <Toast key={toastKey(result)} tone="error" position="bottom-left" autoHideMs={7000}>
            {result.error}
          </Toast>
        ) : null}
    </ConfirmDialog>
  );
}
