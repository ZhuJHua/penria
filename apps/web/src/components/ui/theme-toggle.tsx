import { Monitor, Moon, Sun } from "lucide-react";
import { t, tf } from "@/i18n";
import { useSite } from "@/lib/preferences";
import { Icon } from "./icon";
import { cn } from "./utils";

export interface ThemeToggleProps {
  className?: string;
}

export function ThemeToggle({ className }: ThemeToggleProps) {
  const { locale, theme, cycleTheme } = useSite();
  const label =
    theme === "light"
      ? t(locale, "themeLight")
      : theme === "dark"
        ? t(locale, "themeDark")
        : t(locale, "themeSystem");
  const ariaLabel = tf(locale, "themeSwitchAria", { current: label });

  return (
    <button
      type="button"
      className={cn("quiet icon-button", className)}
      aria-label={ariaLabel}
      title={label}
      onClick={cycleTheme}
    >
      <Icon icon={Sun} className="theme-glyph theme-light" />
      <Icon icon={Moon} className="theme-glyph theme-dark" />
      <Icon icon={Monitor} className="theme-glyph theme-system" />
    </button>
  );
}
