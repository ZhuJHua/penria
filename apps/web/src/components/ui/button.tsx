import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from "react";
import { cn } from "./utils";

export type ButtonVariant = "default" | "primary" | "quiet" | "icon";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  tone?: "error";
}

function variantClass(variant: ButtonVariant): string {
  switch (variant) {
    case "primary":
      return "button primary";
    case "quiet":
      return "quiet";
    case "icon":
      return "quiet icon-button";
    default:
      return "button";
  }
}

export function Button({
  variant = "default",
  tone,
  type = "button",
  className,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      data-tone={tone}
      className={cn(variantClass(variant), className)}
      {...rest}
    />
  );
}

export interface LinkButtonProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  variant?: "default" | "primary" | "quiet";
  tone?: "error";
}

export function LinkButton({ variant = "default", tone, className, ...rest }: LinkButtonProps) {
  return <a data-tone={tone} className={cn(variantClass(variant), className)} {...rest} />;
}
