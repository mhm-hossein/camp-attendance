import type { Route } from "./+types/me.card";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { requireStudent } from "~/.server/guards";
import { publicOrigin } from "~/.server/origin";
import { getSettings } from "~/.server/services/settings";
import { getStudent } from "~/.server/services/students";
import { ensureCardToken } from "~/.server/services/registrations";
import { todayLocalDate } from "~/shared/date";
import {
  membershipEndText,
  membershipState,
  membershipStatusText,
} from "~/shared/membership";
import { BackButton, LinkButton, Card, PageHeader } from "~/components/ui";
import { Icon } from "~/components/icons";
import { MembershipCard } from "~/components/membership-card";
import { FillButton, RippleButton, TextSwap } from "~/components/animations";

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireStudent(request);
  const [settings, student] = await Promise.all([
    getSettings(),
    getStudent(user.studentId),
  ]);
  const token =
    student && student.seatNo > 0
      ? await ensureCardToken(user.studentId)
      : null;
  if (!student) throw new Response("عضو پیدا نشد", { status: 404 });

  const origin = publicOrigin(request);
  return {
    student: student ? { ...student, passwordPlain: null } : student,
    token,
    passUrl: token ? `${origin}/pass/${token}` : null,
    today: todayLocalDate(settings.timezone),
    orgName: settings.orgName,
    orgLogo: settings.orgLogo,
  };
}

export function meta() {
  return [{ title: "کارت عضویت | سرو" }];
}

export default function MembershipCardPage({ loaderData }: Route.ComponentProps) {
  const { student, token, passUrl, today, orgName, orgLogo } = loaderData;
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const copyTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  async function copyPassUrl() {
    try {
      await navigator.clipboard.writeText(passUrl!);
      setCopyState("copied");
    } catch {
      setCopyState("error");
    }
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopyState("idle"), 1800);
  }

  if (!token || !passUrl || student.seatNo <= 0) {
    const expired =
      membershipState(student.membershipStart, student.membershipEnd, today)
        .state === "expired";
    return (
      <div>
        <PageHeader title="کارت عضویت" />
        <Card className="p-6 text-center" data-tour-id="membership-card-page">
          <span
            className={`mx-auto flex h-12 w-12 items-center justify-center rounded-2xl ${
              expired
                ? "bg-danger-50 text-danger-600"
                : "bg-warning-50 text-warning-600"
            }`}
          >
            <Icon name={expired ? "clock" : "ticket"} className="h-6 w-6" />
          </span>
          <p className="mt-3 text-sm font-bold text-ink-800">
            {expired
              ? "اعتبار عضویت شما به پایان رسیده است"
              : "کارت عضویت شما هنوز صادر نشده است"}
          </p>
          <p className="mx-auto mt-1 max-w-md text-[0.6875rem] leading-6 text-ink-500">
            {expired
              ? "صندلی شما پس از پایان اعتبار آزاد شده است. برای تمدید عضویت و انتخاب صندلی جدید، درخواست تمدید ثبت کنید."
              : "پس از تایید درخواست ثبت نام و تعیین صندلی توسط مدیر، کارت عضویت با بارکد اختصاصی شما در این صفحه نمایش داده می‌شود."}
          </p>
          <div className="mt-4 flex justify-center">
            <LinkButton
              to={expired ? "/apply" : "/me/membership"}
              icon="ticket"
            >
              {expired ? "تمدید عضویت" : "ثبت نام / تمدید عضویت"}
            </LinkButton>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div>
      <div className="no-print">
        <PageHeader
          title="کارت عضویت"
          description="با اسکن بارکد یا کیوآر کد، صفحه ثبت سریع ورود و خروج باز می‌شود."
        />
      </div>

      <div className="print-root mx-auto max-w-md" data-tour-id="membership-card-page">
        <MembershipCard
          student={{
            firstName: student.firstName,
            lastName: student.lastName,
            nationalId: student.nationalId,
            seatNo: student.seatNo,
            grade: student.grade,
            school: student.school,
            membershipStart: student.membershipStart,
            membershipEnd: student.membershipEnd,
            token,
          }}
          passUrl={passUrl}
          orgName={orgName}
          orgLogo={orgLogo}
        />
        <div className="no-print mt-4 flex justify-center">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand-700 px-5 text-sm font-bold text-white shadow-sm transition hover:bg-brand-800"
          >
            <Icon name="printer" className="h-4 w-4" />
            چاپ کارت
          </button>
        </div>
      </div>

      <div className="no-print mx-auto mt-4 max-w-md space-y-3">
        <div className="rounded-2xl border border-ink-200 bg-card p-4 text-[0.6875rem] leading-6 text-ink-600">
          <p className="font-bold text-ink-800">
            {membershipStatusText(
              student.membershipStart,
              student.membershipEnd,
              today,
            )}
          </p>
          <p className="mt-0.5 text-ink-500">
            {membershipEndText(student.membershipEnd)}
          </p>
          <p className="mt-2">
            کد این کارت دائمی است و به صفحه ثبت سریع حضور شما وصل می‌شود. آن
            را در اختیار دیگران قرار ندهید.
          </p>
          <p className="mt-2">
            برای چاپ سیاه‌وسفید، در پنجره چاپ گزینه «Background graphics» را
            خاموش کنید؛ چیدمان کارت حفظ می‌شود.
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <BackButton fallback="/me" label="بازگشت به داشبورد" />
            <RippleButton
              type="button"
              variant="primary"
              size="sm"
              icon={
                copyState === "copied"
                  ? "check"
                  : copyState === "error"
                    ? "x"
                    : "clipboard"
              }
              className="min-w-0 flex-1"
              onClick={() => void copyPassUrl()}
            >
              <TextSwap
                value={
                  copyState === "copied"
                    ? "کپی شد"
                    : copyState === "error"
                      ? "کپی نشد"
                      : "کپی لینک ثبت سریع"
                }
                options={["کپی لینک ثبت سریع", "کپی شد", "کپی نشد"]}
              />
            </RippleButton>
          </div>
          <FillButton
            asChild
            variant="outline"
            size="sm"
            className="w-full"
          >
            <Link to={`/pass/${token}`}>
              <Icon name="ticket" className="h-4 w-4" />
              باز کردن صفحه ثبت سریع
            </Link>
          </FillButton>
        </div>
      </div>
    </div>
  );
}
