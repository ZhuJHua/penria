import type { UiLabels } from "@penria/ui";
import { type Locale, t } from "#shared/i18n";

export function uiLabels(locale: Locale): UiLabels {
  return {
    clearSearch: t(locale, "clearSearch"),
    clearValue: t(locale, "clearValue"),
    openCalendar: t(locale, "openCalendar"),
    prevMonth: t(locale, "paginationPrev"),
    nextMonth: t(locale, "paginationNext"),
    increment: t(locale, "incrementValue"),
    decrement: t(locale, "decrementValue"),
    time: t(locale, "timeOfDay"),
    showPassword: t(locale, "showPassword"),
    hidePassword: t(locale, "hidePassword"),
    close: t(locale, "close"),
    cancel: t(locale, "cancel"),
    confirm: t(locale, "confirm"),
    dismiss: t(locale, "dismiss"),
  };
}
