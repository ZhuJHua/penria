import type { HTMLAttributes, ReactNode } from "react";
import type { FeedbackTone } from "@/lib/preferences";
import { SemanticIcon } from "./icon";
import { cn } from "./utils";

export interface SemanticStampProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: FeedbackTone;
  showIcon?: boolean;
  children: ReactNode;
}

export function SemanticStamp({
  tone,
  showIcon = true,
  className,
  children,
  ...rest
}: SemanticStampProps) {
  return (
    <span className={cn("semantic-stamp", className)} data-tone={tone} {...rest}>
      {tone && showIcon ? <SemanticIcon tone={tone} /> : null}
      {children}
    </span>
  );
}

export interface ServiceStampProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: FeedbackTone;
  showIcon?: boolean;
  children: ReactNode;
}

export function ServiceStamp({
  tone,
  showIcon = true,
  className,
  children,
  ...rest
}: ServiceStampProps) {
  return (
    <span className={cn("service-stamp", className)} data-tone={tone} {...rest}>
      {tone && showIcon ? <SemanticIcon tone={tone} /> : null}
      {children}
    </span>
  );
}

export interface FeedbackNoteProps extends HTMLAttributes<HTMLParagraphElement> {
  tone?: FeedbackTone;
  showIcon?: boolean;
  children: ReactNode;
}

export function FeedbackNote({
  tone,
  showIcon = true,
  className,
  children,
  ...rest
}: FeedbackNoteProps) {
  return (
    <p className={cn("feedback-note", className)} data-tone={tone} {...rest}>
      {tone && showIcon ? <SemanticIcon tone={tone} /> : null}
      <span>{children}</span>
    </p>
  );
}
