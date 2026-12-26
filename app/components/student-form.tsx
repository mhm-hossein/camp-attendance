import { Form, Link } from "react-router";
import type { AppSettings } from "~/shared/types";
import { SchoolInput } from "~/components/school-input";
import { DangerHoverButton } from "~/components/animations";
import {
  Alert,
  Button,
  Card,
  CardHeader,
  Field,
  Input,
  NumericInput,
  Select,
} from "~/components/ui";

export type StudentFormValues = {
  nationalId?: string;
  firstName: string;
  lastName: string;
  phone: string;
  grade: string;
  school: string;
  seatNo: string;
};

export function StudentForm({
  mode,
  values,
  fieldErrors,
  settings,
  error,
  errorKey,
  busy,
}: {
  mode: "create" | "edit";
  values: StudentFormValues;
  fieldErrors?: Record<string, string>;
  settings: AppSettings;
  error?: string;
  /** Identity of the action that produced `error`, so repeating the exact
      same failure remounts the toast instead of staying hidden. */
  errorKey?: string | number;
  busy?: boolean;
}) {
  return (
    <Form method="post" className="space-y-4">
      {error ? (
        <Alert key={errorKey ?? error} tone="error" className="rounded-xl">
          {error}
        </Alert>
      ) : null}

      {/* Identity and academic/seat info sit side by side in one row; each
          card falls back to a single field column while it is narrow. */}
      <div className="grid gap-3 lg:grid-cols-2">
        <Card className="min-w-0 overflow-hidden">
          <CardHeader title="اطلاعات هویتی" icon="user" />
          {/* Fields sit in two equal columns on phones (at least two boxes per
            row); an odd last field spans the full row instead of leaving a
            hole. lg stacks the cards single-column, so the span is skipped
            there. Phone boxes get a slightly shorter input and tighter gap. */}
          <div className="grid grid-cols-2 gap-3.5 p-4 sm:p-5 lg:grid-cols-1 xl:grid-cols-2 max-lg:[&>*:nth-child(odd):last-child]:col-span-2 xl:[&>*:nth-child(odd):last-child]:col-span-2 max-sm:gap-2.5 max-sm:[&_input]:py-2 max-sm:[&_select]:py-2">
            <Field
              label="نام"
              htmlFor="firstName"
              required
              error={fieldErrors?.firstName}
            >
              <Input
                id="firstName"
                name="firstName"
                defaultValue={values.firstName}
                placeholder="مثلاً علی"
                invalid={Boolean(fieldErrors?.firstName)}
                required
              />
            </Field>
            <Field
              label="نام خانوادگی"
              htmlFor="lastName"
              required
              error={fieldErrors?.lastName}
            >
              <Input
                id="lastName"
                name="lastName"
                defaultValue={values.lastName}
                placeholder="مثلاً رضایی"
                invalid={Boolean(fieldErrors?.lastName)}
                required
              />
            </Field>

            {mode === "create" ? (
              <Field
                label="کد ملی (نام کاربری)"
                htmlFor="nationalId"
                required
                error={fieldErrors?.nationalId}
              >
                <NumericInput
                  id="nationalId"
                  name="nationalId"
                  defaultValue={values.nationalId ?? ""}
                  placeholder="0012345678"
                  invalid={Boolean(fieldErrors?.nationalId)}
                  required
                />
              </Field>
            ) : null}

            <Field
              label="شماره تماس"
              htmlFor="phone"
              error={fieldErrors?.phone}
            >
              <NumericInput
                id="phone"
                name="phone"
                defaultValue={values.phone}
                placeholder="09121234567"
                inputMode="tel"
                invalid={Boolean(fieldErrors?.phone)}
              />
            </Field>
          </div>
        </Card>

        <Card className="min-w-0 overflow-hidden">
          <CardHeader title="اطلاعات تحصیلی و صندلی" icon="school" />
          {/* Fields sit in two equal columns on phones (at least two boxes per
            row); an odd last field spans the full row instead of leaving a
            hole. lg stacks the cards single-column, so the span is skipped
            there. Phone boxes get a slightly shorter input and tighter gap. */}
          <div className="grid grid-cols-2 gap-3.5 p-4 sm:p-5 lg:grid-cols-1 xl:grid-cols-2 max-lg:[&>*:nth-child(odd):last-child]:col-span-2 xl:[&>*:nth-child(odd):last-child]:col-span-2 max-sm:gap-2.5 max-sm:[&_input]:py-2 max-sm:[&_select]:py-2">
            <Field
              label="پایه تحصیلی"
              htmlFor="grade"
              error={fieldErrors?.grade}
            >
              <Select id="grade" name="grade" defaultValue={values.grade}>
                <option value="">انتخاب نشده</option>
                {settings.grades.map((grade) => (
                  <option key={grade} value={grade}>
                    {grade}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="مدرسه" htmlFor="school" error={fieldErrors?.school}>
              <SchoolInput
                defaultValue={values.school}
                invalid={Boolean(fieldErrors?.school)}
              />
            </Field>

            <Field
              label="شماره صندلی"
              htmlFor="seatNo"
              required
              error={fieldErrors?.seatNo}
            >
              <NumericInput
                id="seatNo"
                name="seatNo"
                defaultValue={values.seatNo === "0" ? "" : values.seatNo}
                placeholder="12"
                invalid={Boolean(fieldErrors?.seatNo)}
                required
              />
            </Field>
          </div>
        </Card>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <DangerHoverButton asChild>
          <Link to="/admin/students">انصراف</Link>
        </DangerHoverButton>
        <Button type="submit" loading={busy} icon="check">
          {mode === "create" ? "ثبت عضو" : "ذخیره تغییرات"}
        </Button>
      </div>
    </Form>
  );
}
