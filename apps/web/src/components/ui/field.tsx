import type { ChangeEventHandler, HTMLAttributes, ReactNode } from "react";
import { SemanticIcon } from "./icon";
import { cn } from "./utils";

export function getFieldDescribedBy(
  id: string | undefined,
  opts: { hint?: boolean; error?: boolean; extra?: string },
): string | undefined {
  const parts: string[] = [];
  if (id && opts.hint) parts.push(`${id}-hint`);
  if (id && opts.error) parts.push(`${id}-error`);
  if (opts.extra?.trim()) parts.push(opts.extra.trim());
  return parts.length > 0 ? parts.join(" ") : undefined;
}

export interface FieldProps extends HTMLAttributes<HTMLDivElement> {
  label: ReactNode;
  htmlFor?: string;
  required?: boolean;
  hint?: ReactNode;
  hintId?: string;
  error?: string | null;
  errorId?: string;
  spanAll?: boolean;
  children: ReactNode;
}

export function Field({
  label,
  htmlFor,
  required,
  hint,
  hintId,
  error,
  errorId,
  spanAll,
  className,
  children,
  ...rest
}: FieldProps) {
  const resolvedHintId = hintId ?? (htmlFor ? `${htmlFor}-hint` : undefined);
  const resolvedErrorId = errorId ?? (htmlFor ? `${htmlFor}-error` : undefined);

  return (
    <div className={cn("field", spanAll && "span-all", className)} {...rest}>
      {htmlFor ? (
        <label htmlFor={htmlFor}>
          {label}
          {required ? (
            <span aria-hidden="true" style={{ marginInlineStart: 4 }}>
              *
            </span>
          ) : null}
        </label>
      ) : (
        <span className="field-label">{label}</span>
      )}
      {children}
      {hint ? (
        <span className="meta" id={resolvedHintId}>
          {hint}
        </span>
      ) : null}
      {error ? <FieldError id={resolvedErrorId}>{error}</FieldError> : null}
    </div>
  );
}

export interface FormGroupProps extends HTMLAttributes<HTMLFieldSetElement> {
  legend: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}

export function FormGroup({ legend, description, className, children, ...rest }: FormGroupProps) {
  return (
    <fieldset className={cn("form-group", className)} {...rest}>
      <legend className="form-legend">{legend}</legend>
      {description ? <p className="meta">{description}</p> : null}
      {children}
    </fieldset>
  );
}

export interface FieldErrorProps extends HTMLAttributes<HTMLParagraphElement> {
  children?: ReactNode;
}

export function FieldError({ children, className, hidden, ...rest }: FieldErrorProps) {
  const isEmpty = !children;
  return (
    <p className={cn("field-error", className)} role="alert" hidden={hidden ?? isEmpty} {...rest}>
      {!isEmpty ? <SemanticIcon tone="error" /> : null}
      <span>{children}</span>
    </p>
  );
}

export function FieldLine({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("field-line", className)} {...rest} />;
}

export interface ChecklineProps {
  id?: string;
  name?: string;
  label: ReactNode;
  checked: boolean;
  onChange: ChangeEventHandler<HTMLInputElement>;
  disabled?: boolean;
  className?: string;
}

export function Checkline({
  id,
  name,
  label,
  checked,
  onChange,
  disabled,
  className,
}: ChecklineProps) {
  return (
    <label className={cn("checkline", className)}>
      <input
        id={id}
        name={name}
        type="checkbox"
        checked={checked}
        onChange={onChange}
        disabled={disabled}
      />
      <span>{label}</span>
    </label>
  );
}
