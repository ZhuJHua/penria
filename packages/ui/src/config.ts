import {
  type ComputedRef,
  computed,
  type InjectionKey,
  inject,
  type MaybeRefOrGetter,
  provide,
  toValue,
} from "vue";

export type FeedbackTone = "info" | "success" | "warning" | "error";

export interface ToastItem {
  id: number;
  message: string;
  tone?: FeedbackTone;
}

export interface UiLabels {
  clearSearch: string;
  clearValue: string;
  openCalendar: string;
  prevMonth: string;
  nextMonth: string;
  increment: string;
  decrement: string;
  time: string;
  showPassword: string;
  hidePassword: string;
  close: string;
  cancel: string;
  confirm: string;
  dismiss: string;
}

export const DEFAULT_UI_LABELS: Readonly<UiLabels> = {
  clearSearch: "Clear search",
  clearValue: "Clear",
  openCalendar: "Open calendar",
  prevMonth: "Previous",
  nextMonth: "Next",
  increment: "Increase",
  decrement: "Decrease",
  time: "Time",
  showPassword: "Show password",
  hidePassword: "Hide password",
  close: "Close",
  cancel: "Cancel",
  confirm: "Confirm",
  dismiss: "Dismiss",
};

export interface UiConfig {
  labels?: MaybeRefOrGetter<Partial<UiLabels>>;
  scheduleMeasure?: (task: () => void) => void;
}

const UI_CONFIG_KEY: InjectionKey<UiConfig> = Symbol("PenriaUiConfig");

export function provideUiConfig(config: UiConfig): void {
  provide(UI_CONFIG_KEY, config);
}

export function useUiConfig(): UiConfig {
  return inject(UI_CONFIG_KEY, {});
}

export function useUiLabel(
  key: keyof UiLabels,
  override?: MaybeRefOrGetter<string | undefined>,
): ComputedRef<string> {
  const config = useUiConfig();
  return computed(
    () => toValue(override) ?? toValue(config.labels)?.[key] ?? DEFAULT_UI_LABELS[key],
  );
}
