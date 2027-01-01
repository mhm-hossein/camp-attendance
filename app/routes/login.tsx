import type { Route } from "./+types/login";
import { Link, redirect } from "react-router";
import { normalizeNationalId, toAsciiDigits } from "~/shared/persian";
import { loginSchema } from "~/shared/schemas";
import { env } from "~/.server/env";
import {
  DUMMY_PASSWORD_HASH,
  hashPassword,
  needsRehash,
  verifyPassword,
} from "~/.server/password";
import { clientIp, createSession, getSessionUser } from "~/.server/session";
import {
  consumeRateLimit,
  resetRateLimit,
} from "~/.server/realtime/rate-limit";
import {
  fail,
  mutationGuard,
  readJson,
  zodFieldErrors,
} from "~/.server/guards";
import type { ActionResult } from "~/shared/types";
import { AuthLayout } from "~/components/auth-layout";
import { Alert, Field, Input, Toast, toastKey } from "~/components/ui";
import { Icon } from "~/components/icons";
import { FillButton, RippleButton } from "~/components/animations";
import { useJsonFetcher } from "~/lib/use-json";
import { useState } from "react";

/** Per-IP login attempts per 10 minutes; configurable for shared-IP sites/tests. */
function loginIpLimit(): number {
  const raw = process.env.LOGIN_IP_LIMIT;
  const parsed = raw ? Number(raw) : NaN;
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 30;
}

function safeNext(value: string | null): string | null {
  if (!value) return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  return value;
}

/**
 * `/pass/<token>` stays a valid post-login destination: the quick pass page
 * sends guests to the login screen, and after signing in they must land back
 * on the card page instead of their dashboard.
 */
function passNext(value: string | null): string | null {
  if (!value) return null;
  return /^\/pass\/[A-Za-z0-9_-]{8,64}$/.test(value) ? value : null;
}

export async function loader({ request }: Route.LoaderArgs) {
  const user = await getSessionUser(request);
  const url = new URL(request.url);
  const next = safeNext(url.searchParams.get("next"));
  const intent = url.searchParams.get("intent");
  const pass = passNext(next);

  if (user) {
    if (user.role === "admin") {
      throw redirect(pass ?? (next?.startsWith("/admin") ? next : "/admin"));
    }
    throw redirect(
      pass ??
        (next?.startsWith("/me")
          ? next
          : intent === "entry" || intent === "exit"
            ? `/me/attendance?focus=${intent}`
            : "/me"),
    );
  }

  return { next, intent };
}

export async function action({ request }: Route.ActionArgs) {
  const guard = mutationGuard(request);
  if (guard) return guard;

  const body = (await readJson(request)) as Record<string, unknown> | null;
  if (!body) return fail("درخواست نامعتبر است.");

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return fail("اطلاعات ورود کامل نیست.", zodFieldErrors(parsed.error));
  }

  const url = new URL(request.url);
  const { username, password } = parsed.data;
  const remember = parsed.data.remember ?? true;
  const normalized = normalizeNationalId(username);
  const lower = toAsciiDigits(username).toLowerCase();
  // Default member passwords are national IDs stored as ASCII; accept a
  // Persian/Arabic-digit password that maps to the same digits.
  const verifyPasswordDigits = async (hash: string): Promise<string | null> => {
    if (await verifyPassword(password, hash)) return password;
    const ascii = toAsciiDigits(password);
    if (ascii !== password && (await verifyPassword(ascii, hash))) {
      return ascii;
    }
    return null;
  };
  const next = safeNext(
    typeof body.next === "string" ? body.next : url.searchParams.get("next"),
  );
  const intent =
    typeof body.intent === "string"
      ? body.intent
      : url.searchParams.get("intent");

  const ipLimit = await consumeRateLimit(
    `login:ip:${clientIp(request)}`,
    loginIpLimit(),
    10 * 60 * 1000,
  );
  if (!ipLimit.allowed) {
    return fail(
      "تلاش‌های ناموفق بیش از حد مجاز است. چند دقیقه بعد دوباره تلاش کنید.",
    );
  }
  const userKey = /^\d{10}$/.test(normalized) ? normalized : lower;
  const userLimit = await consumeRateLimit(
    `login:user:${userKey}`,
    10,
    10 * 60 * 1000,
  );
  if (!userLimit.allowed) {
    return fail(
      "تعداد تلاش برای این حساب زیاد است. چند دقیقه بعد دوباره تلاش کنید.",
    );
  }

  const admin = await env.DB.prepare(
    `SELECT id, username, password_hash, is_active FROM admins
     WHERE lower(username) = ? LIMIT 1`,
  )
    .bind(lower)
    .first<{
      id: string;
      username: string;
      password_hash: string;
      is_active: number;
    }>();

  if (admin) {
    const matched = await verifyPasswordDigits(admin.password_hash);
    if (!admin.is_active || !matched) {
      return fail("نام کاربری یا رمز عبور اشتباه است.");
    }
    const session = await createSession(
      "admin",
      admin.id,
      request,
      remember,
    );
    await env.DB.prepare("UPDATE admins SET last_login_at = ? WHERE id = ?")
      .bind(new Date().toISOString(), admin.id)
      .run();
    if (needsRehash(admin.password_hash)) {
      // Upgrade a legacy/weaker hash now that the plaintext is at hand. A
      // failure here must not block an otherwise valid login.
      try {
        await env.DB.prepare("UPDATE admins SET password_hash = ? WHERE id = ?")
          .bind(await hashPassword(matched), admin.id)
          .run();
      } catch (error) {
        console.error("admin password rehash failed", error);
      }
    }
    // Only the per-account bucket resets: clearing the IP bucket on success
    // would let one valid account launder unlimited guesses from that IP.
    await resetRateLimit(`login:user:${userKey}`);
    const target =
      passNext(next) ?? (next && next.startsWith("/admin") ? next : "/admin");
    return redirect(target, {
      headers: { "Set-Cookie": session.cookie },
    });
  }

  const student = await env.DB.prepare(
    `SELECT s.id, s.is_active, a.password_hash
     FROM students s JOIN student_accounts a ON a.student_id = s.id
     WHERE a.username = ? LIMIT 1`,
  )
    .bind(normalized)
    .first<{ id: string; is_active: number; password_hash: string }>();

  if (!student) {
    await verifyPassword(password, DUMMY_PASSWORD_HASH);
    return fail("نام کاربری یا رمز عبور اشتباه است.");
  }
  const matched = await verifyPasswordDigits(student.password_hash);
  if (!matched) {
    return fail("نام کاربری یا رمز عبور اشتباه است.");
  }
  if (!student.is_active) {
    return fail(
      "حساب شما غیرفعال شده است. برای پیگیری با مدیر کمپ تماس بگیرید.",
    );
  }

  const session = await createSession(
    "student",
    student.id,
    request,
    remember,
  );
  await env.DB.prepare(
    "UPDATE student_accounts SET last_login_at = ?, failed_attempts = 0, locked_until = NULL WHERE student_id = ?",
  )
    .bind(new Date().toISOString(), student.id)
    .run();
  if (needsRehash(student.password_hash)) {
    try {
      await env.DB.prepare(
        "UPDATE student_accounts SET password_hash = ? WHERE student_id = ?",
      )
        .bind(await hashPassword(matched), student.id)
        .run();
    } catch (error) {
      console.error("student password rehash failed", error);
    }
  }
  await resetRateLimit(`login:user:${userKey}`);

  const target =
    passNext(next) ??
    (next && next.startsWith("/me")
      ? next
      : intent === "entry" || intent === "exit"
        ? `/me/attendance?focus=${intent}`
        : "/me");

  return redirect(target, {
    headers: { "Set-Cookie": session.cookie },
  });
}

export function meta() {
  return [{ title: "ورود به حساب | سرو" }];
}

export default function LoginPage({ loaderData }: Route.ComponentProps) {
  const { intent, next } = loaderData;
  const { fetcher, submit } = useJsonFetcher<ActionResult>();
  const [showPassword, setShowPassword] = useState(false);
  const busy = fetcher.state !== "idle";
  const result = fetcher.data;

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    submit({
      username: String(form.get("username") ?? ""),
      password: String(form.get("password") ?? ""),
      remember: form.get("remember") === "on",
      intent: intent ?? "",
      next: next ?? "",
    });
  }

  return (
    <AuthLayout>
      <div className="mb-3 flex justify-start">
        <Link
          to="/"
          aria-label="بازگشت به صفحه اصلی"
          title="بازگشت به صفحه اصلی"
          className="inline-flex h-9 min-h-11 items-center justify-center gap-1.5 rounded-lg border border-ink-200 bg-card px-3 text-xs font-semibold text-ink-600 transition-colors hover:border-ink-300 hover:bg-ink-50 hover:text-ink-900 sm:min-h-0"
        >
          <Icon name="arrow-right" className="h-3.5 w-3.5" />
          <span>بازگشت به صفحه اصلی</span>
        </Link>
      </div>

      <div className="mb-5">
        <div className="mb-4 flex items-center justify-start gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand-700 text-white">
            <Icon name="lock" className="h-5 w-5" />
          </span>
          <h1 className="min-w-0 text-2xl font-extrabold tracking-tight text-ink-900">
            ورود به حساب کاربری
          </h1>
        </div>
        <p className="mt-1.5 text-[0.8125rem] leading-6 text-ink-500"></p>
      </div>

      {intent === "entry" || intent === "exit" ? (
        <Alert tone="info" className="mb-4">
          پس از ورود، مستقیماً به بخش ثبت {intent === "entry" ? "ورود" : "خروج"}{" "}
          هدایت می‌شوید.
        </Alert>
      ) : null}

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

      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field
          label="نام کاربری / کد ملی"
          htmlFor="username"
          error={
            result && !result.ok ? result.fieldErrors?.username : undefined
          }
        >
          <div className="relative">
            <Input
              id="username"
              name="username"
              autoComplete="username"
              placeholder="مثلاً 0012345678"
              dir="ltr"
              className="h-12 pl-10 text-left tabular"
              required
              autoFocus
            />
            <Icon
              name="user"
              className="pointer-events-none absolute left-3.5 top-4 h-4.5 w-4.5 text-ink-500"
            />
          </div>
        </Field>

        <Field
          label="رمز عبور"
          htmlFor="password"
          error={
            result && !result.ok ? result.fieldErrors?.password : undefined
          }
          hint="رمز عبور پیش‌فرض، همان کد ملی است."
        >
          <div className="relative">
            <Input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              dir="ltr"
              className="h-12 pl-12 text-left"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              className="absolute left-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-ink-500 transition hover:bg-ink-100 hover:text-ink-600"
              aria-label={showPassword ? "پنهان کردن رمز" : "نمایش رمز"}
            >
              <Icon
                name={showPassword ? "eye-off" : "eye"}
                className="h-4.5 w-4.5"
              />
            </button>
          </div>
        </Field>

        <label className="flex min-h-11 cursor-pointer select-none items-center gap-2 text-xs font-medium text-ink-600 sm:min-h-0">
          <input
            id="remember"
            name="remember"
            type="checkbox"
            defaultChecked
            className="h-4 w-4 accent-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cypress-600"
          />
          <span>مرا به خاطر بسپار</span>
        </label>

        <RippleButton
          type="submit"
          className="mt-2 w-full"
          size="lg"
          loading={busy}
        >
          ورود به سامانه
        </RippleButton>
      </form>

      <div className="mt-6 flex items-center justify-center gap-2 border-t border-ink-100 pt-4 text-[0.6875rem]">
        <span className="font-medium text-ink-500">
          حساب کاربری ندارید؟ همین حالا ثبت نام کنید
        </span>
        <FillButton asChild variant="outline" size="sm">
          <Link to="/register">
            <Icon name="user" className="h-3.5 w-3.5" />
            ثبت نام
          </Link>
        </FillButton>
      </div>
    </AuthLayout>
  );
}
