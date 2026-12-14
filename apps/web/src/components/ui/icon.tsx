import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  type LucideIcon,
  type LucideProps,
} from "lucide-react";
import type { CSSProperties } from "react";
import type { FeedbackTone } from "@/lib/preferences";
import { cn } from "./utils";

export const ICON_STROKE_WIDTH = 1.65;

export const ICON_DEFAULTS = {
  strokeWidth: ICON_STROKE_WIDTH,
  "aria-hidden": true as const,
};

export interface IconProps extends Omit<LucideProps, "size"> {
  icon: LucideIcon;
  size?: number;
}

export function Icon({
  icon: IconComponent,
  size,
  strokeWidth = ICON_STROKE_WIDTH,
  className,
  style,
  "aria-hidden": ariaHidden = true,
  ...rest
}: IconProps) {
  const mergedStyle: CSSProperties | undefined =
    size !== undefined ? { ...style, ["--od-icon-size" as string]: `${size}px` } : style;

  return (
    <IconComponent
      strokeWidth={strokeWidth}
      aria-hidden={ariaHidden}
      className={cn("od-icon", className)}
      style={mergedStyle}
      {...rest}
    />
  );
}

const TONE_ICONS: Record<FeedbackTone, LucideIcon> = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
};

export interface SemanticIconProps extends Omit<IconProps, "icon"> {
  tone: FeedbackTone;
}

export function SemanticIcon({ tone, ...rest }: SemanticIconProps) {
  return <Icon icon={TONE_ICONS[tone]} {...rest} />;
}
