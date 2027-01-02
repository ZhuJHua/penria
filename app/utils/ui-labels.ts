import type { UiLabels } from "@penria/ui";
import { type Locale, t } from "#shared/i18n";

export function uiLabels(locale: Locale): UiLabels {
  return {
    clearSearch: t(locale, "clearSearch"),
    clearValue: t(locale, "clearValue"),
    openCalendar: t(locale, "openCalendar"),
    prevMonth: t(locale, "previousMonth"),
    nextMonth: t(locale, "nextMonth"),
    increment: t(locale, "incrementValue"),
    decrement: t(locale, "decrementValue"),
    calendar: t(locale, "calendar"),
    emptyValue: t(locale, "emptyValue"),
    numberField: t(locale, "numberField"),
    notification: t(locale, "notification"),
    notifications: t(locale, "notifications"),
    time: t(locale, "timeOfDay"),
    showPassword: t(locale, "showPassword"),
    hidePassword: t(locale, "hidePassword"),
    close: t(locale, "close"),
    cancel: t(locale, "cancel"),
    confirm: t(locale, "confirm"),
    dismiss: t(locale, "dismiss"),
  };
}
