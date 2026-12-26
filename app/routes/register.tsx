import type { Route } from "./+types/register";
import { useEffect, useState } from "react";
import { Link, redirect } from "react-router";
import { registerSchema } from "~/shared/schemas";
import { toPersianDigits } from "~/shared/persian";
import { selfRegisterStudent } from "~/.server/services/students";
import { getSettings } from "~/.server/services/settings";
import { clientIp, createSession, getSessionUser } from "~/.server/session";
import {
  consumeRateLimit,
  refundRateLimit,
} from "~/.server/realtime/rate-limit";
import {
  fail,
  mutationGuard,
  readJson,
  zodFieldErrors,
} from "~/.server/guards";
import type { ActionResult } from "~/shared/types";
import { AuthLayout } from "~/components/auth-layout";
import {
  Button,
  ConfirmDialog,
  Field,
  Input,
  NumericInput,
  Select,
  Steps,
  Toast,
  toastKey,
} from "~/components/ui";
import { Icon } from "~/components/icons";
import { SchoolInput } from "~/components/school-input";
import { useJsonFetcher } from "~/lib/use-json";

export async function loader({ request }: Route.LoaderArgs) {
  const user = await getSessionUser(request);
  if (user) throw redirect(user.role === "admin" ? "/admin" : "/me");
  const { listActiveMessages } = await import("~/.server/services/messages");
  const [settings, messages] = await Promise.all([
    getSettings(),
    listActiveMessages({ surface: "home" }),
  ]);
  return { grades: settings.grades, messages };
}

export async function action({ request }: Route.ActionArgs) {
  const guard = mutationGuard(request);
  if (guard) return guard;

  const ip = clientIp(request);
  const rateKey = `register:ip:${ip}`;
  const limit = await consumeRateLimit(rateKey, 5, 10 * 60 * 1000);
  if (!limit.allowed) {
    return fail(
      "تعداد ثبت‌نام‌های ناموفق زیاد است. چند دقیقه بعد دوباره تلاش کنید.",
    );
  }

  const body = await readJson(request);
  if (!body) return fail("درخواست نامعتبر است.");

  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return fail("اطلاعات ثبت‌نام کامل نیست.", zodFieldErrors(parsed.error));
  }

  const settings = await getSettings();
  if (!settings.grades.includes(parsed.data.grade)) {
    return fail("پایه تحصیلی نامعتبر است.", {
      grade: "پایه تحصیلی را از لیست تنظیمات انتخاب کنید.",
    });
  }

  const result = await selfRegisterStudent({ ...parsed.data }, ip);
  if (!result.ok) {
    return fail(
      result.error,
      result.field ? { [result.field]: result.error } : undefined,
    );
  }

  // Only failed attempts count toward the per-IP cap: refund this success's
  // own unit, but never clear the shared IP bucket — that would erase other
  // callers' failures and let the cap be bypassed in a fail/succeed cycle.
  await refundRateLimit(rateKey);
  const session = await createSession("student", result.data.id, request);
  return redirect("/apply?welcome=1", {
    headers: { "Set-Cookie": session.cookie },
  });
}

export function meta() {
  return [{ title: `ثبت نام عضو جدید | سرو` }];
}

export default function RegisterPage({ loaderData }: Route.ComponentProps) {
  const { grades, messages } = loaderData;
  const { fetcher, submit } = useJsonFetcher<ActionResult>();
  const busy = fetcher.state !== "idle";
  const result = fetcher.data;
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});
  const [review, setReview] = useState<RegisterValues | null>(null);

  type RegisterValues = {
    nationalId: string;
    firstName: string;
    lastName: string;
    phone: string;
    grade: string;
    school: string;
  };

  // The browser uses the very same schema as the server, plus the configured
  // grade list, so early feedback never disagrees with the final validation.
  function validate(values: RegisterValues) {
    const errors: Record<string, string> = {};
    const parsed = registerSchema.safeParse(values);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (key && !errors[key]) errors[key] = issue.message;
      }
    }
    if (values.grade && !grades.includes(values.grade)) {
      errors.grade = "پایه تحصیلی را از لیست تنظیمات انتخاب کنید.";
    }
    return errors;
  }

  function readValues(form: HTMLFormElement): RegisterValues {
    const data = new FormData(form);
    return {
      nationalId: String(data.get("nationalId") ?? ""),
      firstName: String(data.get("firstName") ?? ""),
      lastName: String(data.get("lastName") ?? ""),
      phone: String(data.get("phone") ?? ""),
      grade: String(data.get("grade") ?? ""),
      school: String(data.get("school") ?? ""),
    };
  }

  function clearErrorFor(name: string) {
    setClientErrors((current) => {
      if (!current[name]) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
  }

  function onBlurCapture(event: React.FocusEvent<HTMLFormElement>) {
    const target = event.target as HTMLElement;
    const name = target.getAttribute("name");
    const form = target.closest("form");
    if (!name || !form) return;
    const errors = validate(readValues(form));
    setClientErrors((current) => ({ ...current, [name]: errors[name] ?? "" }));
  }

  function onChangeCapture(event: React.ChangeEvent<HTMLFormElement>) {
    const name = (event.target as HTMLElement).getAttribute("name");
    if (name) clearErrorFor(name);
  }

  useEffect(() => {
    if (result && !result.ok) setReview(null);
  }, [result]);

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || review) return;
    const values = readValues(event.currentTarget);
    const errors = validate(values);
    setClientErrors(errors);
    if (Object.keys(errors).length > 0) {
      const first = Object.keys(errors)[0];
      event.currentTarget
        .querySelector<HTMLElement>(`[name="${first}"]`)
        ?.focus();
      return;
    }
    // Keep the values for the review step; the form stays mounted underneath
    // so nothing the user typed is lost while they confirm.
    setReview(values);
  }

  function fieldError(key: string) {
    const serverError =
      result && !result.ok ? result.fieldErrors?.[key] : undefined;
    return serverError || clientErrors[key] || undefined;
  }

  return (
    <AuthLayout wide messages={messages}>
      <div className="mb-3 flex justify-start">
        <Link
          to="/"
          aria-label="بازگشت به صفحه اصلی"
          title="بازگشت به صفحه اصلی"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-ink-200 bg-card text-ink-600 transition-colors hover:border-ink-300 hover:bg-ink-50 hover:text-ink-900"
        >
          <Icon name="arrow-right" className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="mb-5 flex items-start gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand-700 text-white">
          <Icon name="user" className="h-5 w-5" />
        </span>
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink-900">
            ثبت نام عضو جدید
          </h1>
        </div>
      </div>

      <Steps
        steps={[
          "ساخت حساب",
          "انتخاب صندلی و بارگذاری رسید پرداخت",
          "تایید مدیر",
        ]}
        current={0}
        className="mb-5 rounded-xl border border-ink-200 bg-ink-50/60 px-3 py-2.5"
      />

      {result && !result.ok ? (
        <Toast
          key={toastKey(result)}
          tone="error"
          position="bottom-left"
          autoHideMs={7000}
        >
          {result.error}
        </Toast>
      ) : null}

      <form
        onSubmit={onSubmit}
        onBlurCapture={onBlurCapture}
        onChangeCapture={onChangeCapture}
        className="space-y-5"
        noValidate
      >
        <fieldset className="space-y-4">
          <legend className="mb-3 flex w-full items-center gap-2 text-xs font-extrabold text-ink-800">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-brand-500"
            />
            مشخصات فردی
          </legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="نام"
              htmlFor="firstName"
              required
              error={fieldError("firstName")}
            >
              <Input
                id="firstName"
                name="firstName"
                required
                autoComplete="given-name"
                autoFocus
                invalid={Boolean(fieldError("firstName"))}
              />
            </Field>

            <Field
              label="نام خانوادگی"
              htmlFor="lastName"
              required
              error={fieldError("lastName")}
            >
              <Input
                id="lastName"
                name="lastName"
                required
                autoComplete="family-name"
                invalid={Boolean(fieldError("lastName"))}
              />
            </Field>

            <Field
              label="کد ملی"
              htmlFor="nationalId"
              required
              error={fieldError("nationalId")}
              hint="همین کد، نام کاربری و رمز عبور اولیه شما خواهد بود."
            >
              <NumericInput
                id="nationalId"
                name="nationalId"
                placeholder="0012345678"
                inputMode="numeric"
                autoComplete="username"
                maxLength={10}
                required
                invalid={Boolean(fieldError("nationalId"))}
              />
            </Field>

            <Field
              label="شماره تماس"
              htmlFor="phone"
              required
              error={fieldError("phone")}
              hint="شماره موبایل ۱۱ رقمی، مثل ۰۹۱۲۳۴۵۶۷۸۹."
            >
              <NumericInput
                id="phone"
                name="phone"
                placeholder="09123456789"
                inputMode="tel"
                autoComplete="tel"
                maxLength={11}
                required
                invalid={Boolean(fieldError("phone"))}
              />
            </Field>
          </div>
        </fieldset>

        <fieldset className="space-y-4 border-t border-ink-100 pt-5">
          <legend className="mb-3 flex w-full items-center gap-2 text-xs font-extrabold text-ink-800">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-brand-500"
            />
            اطلاعات تحصیلی
          </legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="پایه تحصیلی"
              htmlFor="grade"
              required
              error={fieldError("grade")}
            >
              <Select
                id="grade"
                name="grade"
                defaultValue=""
                required
                invalid={Boolean(fieldError("grade"))}
              >
                <option value="">انتخاب کنید</option>
                {grades.map((grade) => (
                  <option key={grade} value={grade}>
                    {grade}
                  </option>
                ))}
              </Select>
            </Field>

            <Field
              label="مدرسه"
              htmlFor="school"
              required
              error={fieldError("school")}
            >
              <SchoolInput required invalid={Boolean(fieldError("school"))} />
            </Field>
          </div>
        </fieldset>

        <div className="flex flex-col gap-2 border-t border-ink-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <Button type="submit" size="lg" loading={busy} icon="check">
            ایجاد حساب و ادامه
          </Button>
          <div className="flex items-center justify-center gap-2 text-[0.6875rem]">
            <span className="font-medium text-ink-500">
              حساب کاربری دارید؟ همین حالا وارد شوید
            </span>
            <Link
              to="/login"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-ink-300 bg-card px-3 text-xs font-semibold text-ink-700 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800 dark:border-border dark:bg-secondary dark:text-foreground dark:hover:bg-accent"
            >
              <Icon name="login" className="h-3.5 w-3.5" />
              ورود
            </Link>
          </div>
        </div>
      </form>

      <ConfirmDialog
        open={review !== null}
        onClose={() => setReview(null)}
        title="بازبینی اطلاعات ثبتنام"
        description="با تایید، حساب شما ساخته میشود؛ فعالسازی عضویت بعداً توسط مدیر انجام میشود."
        confirmLabel="ساخت حساب"
        loading={busy}
        onConfirm={() => {
          if (review) submit(review);
        }}
      >
        {review ? (
          <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-ink-200 bg-ink-100 text-xs sm:grid-cols-2">
            {[
              ["نام و نام خانوادگی", `${review.firstName} ${review.lastName}`],
              ["کد ملی", toPersianDigits(review.nationalId)],
              ["شماره تماس", toPersianDigits(review.phone)],
              ["پایه تحصیلی", review.grade],
              ["مدرسه", review.school],
            ].map(([label, value]) => (
              <div key={label} className="bg-card px-3.5 py-2.5">
                <dt className="text-[0.625rem] text-ink-500">{label}</dt>
                <dd className="mt-0.5 font-bold text-ink-800 tabular">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
      </ConfirmDialog>
    </AuthLayout>
  );
}
