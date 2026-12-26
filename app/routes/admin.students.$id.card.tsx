import type { Route } from "./+types/admin.students.$id.card";
import { useEffect } from "react";
import { requireAdmin } from "~/.server/guards";
import { publicOrigin } from "~/.server/origin";
import { getStudent } from "~/.server/services/students";
import { ensureCardToken } from "~/.server/services/registrations";
import { getSettings } from "~/.server/services/settings";
import { BackButton, Card } from "~/components/ui";
import { Icon } from "~/components/icons";
import { MembershipCard } from "~/components/membership-card";

export async function loader({ request, params }: Route.LoaderArgs) {
  await requireAdmin(request);
  const student = await getStudent(params.id);
  if (!student) throw new Response("عضو پیدا نشد", { status: 404 });

  const [token, settings] = await Promise.all([
    student.seatNo > 0 ? ensureCardToken(student.id) : Promise.resolve(null),
    getSettings(),
  ]);
  const origin = publicOrigin(request);

  return {
    // The print view never displays the recoverable password.
    student: { ...student, passwordPlain: null },
    token,
    passUrl: token ? `${origin}/pass/${token}` : null,
    orgName: settings.orgName,
    orgLogo: settings.orgLogo,
  };
}

export function meta({ data }: Route.MetaArgs) {
  const name = data?.student
    ? `${data.student.firstName} ${data.student.lastName}`.trim()
    : "";
  return [
    {
      title: name
        ? `سرو - چاپ کارت عضویت ${name}`
        : "سرو - چاپ کارت عضویت",
    },
  ];
}

export default function AdminCardPrintPage({
  loaderData,
}: Route.ComponentProps) {
  const { student, token, passUrl } = loaderData;

  // Suggested PDF file name in the print dialog.
  const printTitle = `سرو - چاپ کارت عضویت ${student.firstName} ${student.lastName}`;
  useEffect(() => {
    const previous = document.title;
    document.title = printTitle;
    return () => {
      document.title = previous;
    };
  }, [printTitle]);

  const handlePrint = () => {
    document.title = printTitle;
    window.print();
  };

  return (
    <div>
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <BackButton
          fallback={`/admin/students/${student.id}`}
          label="بازگشت به پروفایل عضو"
        />
        <p className="text-xs font-bold text-ink-700">
          چاپ کارت عضویت — {student.firstName} {student.lastName}
        </p>
      </div>

      {token && passUrl && student.seatNo > 0 ? (
        <>
          <div className="print-root mx-auto max-w-md">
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
              orgName={loaderData.orgName}
              orgLogo={loaderData.orgLogo}
            />
            <div className="no-print mt-4 flex justify-center">
              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand-700 px-5 text-sm font-bold text-white shadow-sm transition hover:bg-brand-800"
              >
                <Icon name="printer" className="h-4 w-4" />
                چاپ کارت
              </button>
            </div>
          </div>
        </>
      ) : (
        <Card className="mx-auto max-w-md p-6 text-center text-sm text-ink-600">
          برای این عضو هنوز صندلی تعیین نشده است؛ پس از تخصیص صندلی، کارت
          عضویت قابل چاپ است.
        </Card>
      )}
    </div>
  );
}
