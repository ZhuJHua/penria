import { Globe } from "lucide-react";
import { t } from "@/i18n";
import { useSite } from "@/lib/preferences";
import { Icon } from "./icon";
import { cn } from "./utils";

export interface LocaleToggleProps {
  className?: string;
}

export function LocaleToggle({ className }: LocaleToggleProps) {
  const { locale, toggleLocale } = useSite();
  const isZh = locale === "zh-CN";
  const ariaLabel = isZh ? t(locale, "switchToEnglish") : t(locale, "switchToChinese");

  return (
    <button
      type="button"
      className={cn("quiet language-choices", className)}
      aria-label={ariaLabel}
      title={ariaLabel}
      onClick={toggleLocale}
    >
      <span
        lang="zh-CN"
        className={cn("od-row", !isZh ? undefined : "current")}
        style={{ ["--od-gap" as string]: "4px" }}
      >
        <Icon icon={Globe} size={15} />
        {t(locale, "localeShortZh")}
      </span>
      <span className="divider" aria-hidden="true">
        /
      </span>
      <span lang="en" className={isZh ? undefined : "current"}>
        {t(locale, "localeShortEn")}
      </span>
    </button>
  );
}
