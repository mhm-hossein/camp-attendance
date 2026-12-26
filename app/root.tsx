import "@fontsource-variable/vazirmatn/index.css";
import {
  isRouteErrorResponse,
  Link,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from "react-router";

import type { Route } from "./+types/root";
import { SITE_NAME } from "./shared/constants";
import "./app.css";

export const links: Route.LinksFunction = () => [
  { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
  { rel: "apple-touch-icon", href: "/brand/sarv-logo-white.png" },
];

export const meta: Route.MetaFunction = () => [
  { title: "سرو | سامانه هوشمند حضور و غیاب" },
  {
    name: "description",
    content: SITE_NAME,
  },
];

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fa" dir="rtl" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, viewport-fit=cover"
        />
        <meta name="theme-color" content="#0b2d5b" />
        <meta name="color-scheme" content="light" />
        <meta
          name="description"
          content={SITE_NAME}
        />
        <script src="/theme-init.js" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        {/*
          Dedicated portal host for every overlay (menus, popovers, dialogs,
          toasts, tours). It sits directly under <body> and never creates a
          stacking context, so overlays compete only at the document root.
        */}
        <div id="overlay-root" />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let title = "خطایی رخ داد";
  let message = "مشکلی در بارگذاری صفحه پیش آمد. لطفاً دوباره تلاش کنید.";
  let status = 500;

  if (isRouteErrorResponse(error)) {
    status = error.status;
    if (error.status === 404) {
      title = "صفحه پیدا نشد";
      message = "آدرسی که وارد کرده‌اید وجود ندارد یا جابه‌جا شده است.";
    } else if (error.status === 401 || error.status === 403) {
      title = "دسترسی غیرمجاز";
      message = "شما اجازه مشاهده این بخش را ندارید.";
    } else if (error.status === 400) {
      title = "درخواست نامعتبر";
      message = "اطلاعات ارسال‌شده معتبر نیست.";
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-ink-100 px-4">
      <div className="w-full max-w-md rounded-2xl border border-ink-200 bg-card p-8 text-center shadow-card">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-xl bg-warning-50 text-warning-700 ring-1 ring-inset ring-warning-200">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-6 w-6"
            aria-hidden="true"
          >
            <path d="M12 4.5 21 20H3L12 4.5z" />
            <path d="M12 10v4.5M12 17.2v.1" />
          </svg>
        </div>
        <p className="mb-1 text-xs font-bold text-cypress-700">خطا {status}</p>
        <h1 className="text-xl font-extrabold tracking-tight text-ink-900">
          {title}
        </h1>
        <p className="mt-3 text-sm leading-7 text-ink-500">{message}</p>
        <Link
          to="/"
          aria-label="بازگشت به صفحه اصلی"
          title="بازگشت به صفحه اصلی"
          className="mt-6 inline-flex h-11 w-11 items-center justify-center rounded-[10px] bg-brand-700 text-white transition-colors hover:bg-brand-800"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-4 w-4"
            aria-hidden="true"
          >
            <path d="M4 12h16M9.5 6.5 4 12l5.5 5.5" />
          </svg>
        </Link>
      </div>
    </main>
  );
}
