import {
  type ComputedRef,
  computed,
  type InjectionKey,
  inject,
  type MaybeRefOrGetter,
  provide,
  type Ref,
  shallowRef,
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
  calendar: string;
  emptyValue: string;
  numberField: string;
  notification: string;
  /** Names the notification region; `{hotkey}` is replaced by the key that focuses it. */
  notifications: string;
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
  prevMonth: "Previous month",
  nextMonth: "Next month",
  increment: "Increase",
  decrement: "Decrease",
  calendar: "Calendar",
  emptyValue: "Empty",
  numberField: "Number field",
  notification: "Notification",
  notifications: "Notifications ({hotkey})",
  time: "Time",
  showPassword: "Show password",
  hidePassword: "Hide password",
  close: "Close",
  cancel: "Cancel",
  confirm: "Confirm",
  dismiss: "Dismiss",
};

export interface UiConfig {
  labels: Readonly<Ref<UiLabels>>;
  scheduleMeasure: (task: () => void) => void;
}

const DEFAULT_UI_CONFIG: UiConfig = {
  labels: shallowRef(DEFAULT_UI_LABELS),
  scheduleMeasure: (task) => task(),
};

const UI_CONFIG_KEY: InjectionKey<UiConfig> = Symbol("PenriaUiConfig");

export function provideUiConfig(config: UiConfig): void {
  provide(UI_CONFIG_KEY, config);
}

export function useUiConfig(): UiConfig {
  return inject(UI_CONFIG_KEY, DEFAULT_UI_CONFIG);
}

export function useUiLabel(
  key: keyof UiLabels,
  override?: MaybeRefOrGetter<string | undefined>,
): ComputedRef<string> {
  const { labels } = useUiConfig();
  return computed(() => toValue(override) ?? labels.value[key]);
}
