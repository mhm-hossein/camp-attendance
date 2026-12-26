import {
  cloneElement,
  forwardRef,
  isValidElement,
  useId,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { toAsciiDigits } from "~/shared/persian";
import { cn } from "./cn";

export function Field({
  label,
  htmlFor,
  error,
  hint,
  hintClassName,
  required,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  error?: string;
  hint?: string;
  /** Allows callers to hide the helper text on compact screens. */
  hintClassName?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const autoId = useId();

  // Wire the label, help text and error to the control without requiring every
  // call site to remember the ARIA attributes. Our Input/Select/Textarea and
  // composite controls forward `id`, so an auto id also works for them.
  const hasControl = isValidElement(children);
  const childProps = hasControl
    ? (children.props as Record<string, unknown>)
    : null;
  const existingId =
    typeof childProps?.id === "string" && childProps.id
      ? childProps.id
      : undefined;
  const controlId = htmlFor ?? existingId ?? autoId;
  const errorId = `${controlId}-error`;
  const hintId = `${controlId}-hint`;
  const describedBy = error ? errorId : hint ? hintId : undefined;

  let control = children;
  if (hasControl && childProps) {
    const patch: Record<string, unknown> = {};
    if (!existingId) patch.id = controlId;
    if (describedBy) {
      const existing = childProps["aria-describedby"];
      patch["aria-describedby"] =
        typeof existing === "string" && existing
          ? `${existing} ${describedBy}`
          : describedBy;
    }
    if (error) patch["aria-invalid"] = true;
    if (required && childProps["aria-required"] === undefined) {
      patch["aria-required"] = true;
    }
    if (Object.keys(patch).length > 0) {
      control = cloneElement(
        children as ReactElement<Record<string, unknown>>,
        patch,
      );
    }
  }

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label
        htmlFor={hasControl || htmlFor ? controlId : undefined}
        className="flex items-center gap-1 text-xs font-semibold text-ink-700"
      >
        {label}
        {required ? (
          <>
            <span aria-hidden="true" className="text-danger-600">
              *
            </span>
            <span className="sr-only">(الزامی)</span>
          </>
        ) : null}
      </label>
      {control}
      {error ? (
        <p
          id={errorId}
          role="alert"
          className="text-[0.6875rem] font-medium text-danger-600"
        >
          {error}
        </p>
      ) : hint ? (
        <p
          id={hintId}
          className={cn("text-[0.6875rem] text-ink-500", hintClassName)}
        >
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export const controlClass =
  "w-full rounded-[10px] border border-ink-300 bg-card px-3.5 py-2.5 text-sm text-ink-900 transition-colors placeholder:text-ink-500 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/15 disabled:cursor-not-allowed disabled:bg-ink-100 disabled:text-ink-500 aria-invalid:border-danger-500";

export const Input = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }
>(function Input({ className, invalid, ...props }, ref) {
  return (
    <input
      ref={ref}
      className={cn(
        controlClass,
        invalid &&
          "border-danger-500 focus:border-danger-600 focus:ring-danger-500/15",
        className,
      )}
      aria-invalid={invalid || undefined}
      {...props}
    />
  );
});

/** Text input for whole numbers: accepts Persian/Arabic digits and stores ASCII. */
export const NumericInput = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }
>(function NumericInput({ className, invalid, onChange, ...props }, ref) {
  return (
    <Input
      ref={ref}
      dir="ltr"
      inputMode="numeric"
      autoComplete="off"
      {...props}
      type="text"
      className={cn("text-left tabular", className)}
      invalid={invalid}
      onChange={(event) => {
        const next = toAsciiDigits(event.currentTarget.value);
        if (next !== event.currentTarget.value) {
          event.currentTarget.value = next;
        }
        onChange?.(event);
      }}
    />
  );
});

export const Select = forwardRef<
  HTMLSelectElement,
  SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }
>(function Select({ className, invalid, children, ...props }, ref) {
  return (
    <select
      ref={ref}
      className={cn(
        controlClass,
        // Logical inline-end padding keeps the chevron clear in both RTL and
        // LTR contexts; the whole app is RTL, so the arrow sits on the left.
        "appearance-none bg-[length:16px] bg-[left_0.9rem_center] bg-no-repeat pe-9",
        invalid && "border-danger-500",
        className,
      )}
      style={{
        backgroundImage:
          "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2364748b' stroke-width='2' stroke-linecap='round'%3E%3Cpath d='M6 9.5l6 6 6-6'/%3E%3C/svg%3E\")",
      }}
      aria-invalid={invalid || undefined}
      {...props}
    >
      {children}
    </select>
  );
});

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }
>(function Textarea({ className, invalid, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      className={cn(
        controlClass,
        "min-h-24 resize-y",
        invalid && "border-danger-500",
        className,
      )}
      aria-invalid={invalid || undefined}
      {...props}
    />
  );
});
