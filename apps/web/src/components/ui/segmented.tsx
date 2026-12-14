import { useRef } from "react";
import { useInkIndicator } from "@/lib/ink-motion";
import { cn } from "./utils";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string> {
  groupId: string;
  ariaLabel: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
}

export function SegmentedControl<T extends string>({
  groupId,
  ariaLabel,
  options,
  value,
  onChange,
  disabled,
  className,
}: SegmentedControlProps<T>) {
  const ref = useRef<HTMLDivElement>(null);
  useInkIndicator(ref, value, "fill");

  return (
    <fieldset className="od-fieldset">
      <legend className="sr-only">{ariaLabel}</legend>
      <div ref={ref} className={cn("segmented", className)} data-ink-group={groupId}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className="filter"
            aria-pressed={option.value === value}
            disabled={disabled || option.disabled}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export interface FilterTabsProps<T extends string> {
  groupId: string;
  ariaLabel: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  bordered?: boolean;
  className?: string;
}

export function FilterTabs<T extends string>({
  groupId,
  ariaLabel,
  options,
  value,
  onChange,
  bordered = true,
  className,
}: FilterTabsProps<T>) {
  const ref = useRef<HTMLDivElement>(null);
  useInkIndicator(ref, value, "underline");

  return (
    <fieldset className="od-fieldset">
      <legend className="sr-only">{ariaLabel}</legend>
      <div
        ref={ref}
        className={cn("od-cluster", bordered && "filters", className)}
        data-ink-group={groupId}
      >
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className="filter"
            aria-pressed={option.value === value}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
