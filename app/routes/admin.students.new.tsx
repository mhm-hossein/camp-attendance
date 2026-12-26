import type { Route } from "./+types/admin.students.new";
import { redirect } from "react-router";
import { requireAdmin, mutationGuard, adminMutationLimit, fail, zodFieldErrors } from "~/.server/guards";
import { clientIp } from "~/.server/session";
import { createStudent } from "~/.server/services/students";
import { getSettings } from "~/.server/services/settings";
import { studentCreateSchema } from "~/shared/schemas";
import { BackButton, PageHeader, toastKey } from "~/components/ui";
import { StudentForm, type StudentFormValues } from "~/components/student-form";

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request);
  const settings = await getSettings();
  return { settings };
}

const EMPTY: StudentFormValues = {
  nationalId: "",
  firstName: "",
  lastName: "",
  phone: "",
  grade: "",
  school: "",
  seatNo: "",
};

export async function action({ request }: Route.ActionArgs) {
  const admin = await requireAdmin(request);
  const guard = mutationGuard(request);
  if (guard) return guard;
  const limited = await adminMutationLimit(admin);
  if (limited) return limited;

  const form = await request.formData();
  const values: StudentFormValues = {
    nationalId: String(form.get("nationalId") ?? ""),
    firstName: String(form.get("firstName") ?? ""),
    lastName: String(form.get("lastName") ?? ""),
    phone: String(form.get("phone") ?? ""),
    grade: String(form.get("grade") ?? ""),
    school: String(form.get("school") ?? ""),
    seatNo: String(form.get("seatNo") ?? ""),
  };

  const parsed = studentCreateSchema.safeParse(values);
  if (!parsed.success) {
    return {
      ...fail("اطلاعات واردشده معتبر نیست.", zodFieldErrors(parsed.error)),
      values,
    };
  }

  const result = await createStudent(
    {
      ...parsed.data,
      phone: parsed.data.phone ?? null,
      grade: parsed.data.grade ?? null,
      school: parsed.data.school ?? null,
    },
    admin,
    clientIp(request),
  );

  if (!result.ok) {
    return {
      ...fail(result.error, result.field ? { [result.field]: result.error } : undefined),
      values,
    };
  }

  return redirect(`/admin/students/${result.data.id}?created=1`);
}

export function meta() {
  return [{ title: "افزودن عضو | سرو" }];
}

export default function NewStudent({ loaderData, actionData }: Route.ComponentProps) {
  const { settings } = loaderData;
  const values =
    actionData && "values" in actionData
      ? (actionData.values as StudentFormValues)
      : EMPTY;

  return (
    <div>
      <PageHeader
        title="افزودن عضو جدید"
        inlineActions
        actions={
          <BackButton
            fallback="/admin/students"
            label="بازگشت به لیست اعضا"
          />
        }
      />
      <StudentForm
        mode="create"
        values={values}
        fieldErrors={actionData && !actionData.ok ? actionData.fieldErrors : undefined}
        error={actionData && !actionData.ok ? actionData.error : undefined}
        errorKey={actionData ? toastKey(actionData) : undefined}
        settings={settings}
      />
    </div>
  );
}
