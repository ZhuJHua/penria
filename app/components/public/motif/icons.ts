import type { MotifId } from "#shared/lib/motif";

/** Frameless 22x22 masthead emblem SVG markup */
export const MOTIF_SEAL_SVGS: Readonly<Record<MotifId, string>> = {
  christmas: `<svg viewBox="0 0 22 22" class="size-[19px]" fill="none">
    <path d="M11 14.2C6.8 14 3.6 11 3.2 6.8c4-.4 7 2.1 7.8 7.4Z" fill="#208368"/>
    <path d="M11 14.2c4.2-.2 7.4-3.2 7.8-7.4-4-.4-7 2.1-7.8 7.4Z" fill="#29a383"/>
    <circle cx="9.3" cy="14.5" r="2.1" fill="#e5484d"/>
    <circle cx="12.6" cy="14.8" r="1.9" fill="#ce2c31"/>
    <path d="M11 2.2l.65 1.95 1.95.65-1.95.65L11 7.4l-.65-1.95-1.95-.65 1.95-.65z" fill="#e9b432"/>
  </svg>`,
  "spring-festival": `<svg viewBox="0 0 22 22" class="size-[18px]" fill="none">
    <rect x="3.5" y="2" width="15" height="18" rx="2.5" fill="#d93b3b"/>
    <path d="M4.5 6.5 Q11 10.5 17.5 6.5" stroke="#f4c759" stroke-width="1.3"/>
    <circle cx="11" cy="11.5" r="3" fill="#f4c759"/>
  </svg>`,
  "dragon-boat": `<svg viewBox="0 0 22 22" class="size-[19px]" fill="none">
    <path d="M11 3 C14 3 19.5 14.5 18.5 17.5 C17.5 20 4.5 20 3.5 17.5 C2.5 14.5 8 3 11 3 Z" fill="#317d5e"/>
    <path d="M4.5 13.5 Q11 16 17.5 13.5" stroke="#e8b649" stroke-width="1.8"/>
    <circle cx="11" cy="14.5" r="1.6" fill="#d94e47"/>
  </svg>`,
  "mid-autumn": `<svg viewBox="0 0 22 22" class="size-[19px]" fill="none">
    <circle cx="11" cy="11" r="8" fill="#e6a145" stroke="#cf7f29" stroke-width="1.6" stroke-dasharray="2.2 1.3"/>
    <circle cx="11" cy="11" r="4.8" stroke="#9c5411" stroke-width="1.1"/>
    <circle cx="11" cy="11" r="1.5" fill="#9c5411"/>
  </svg>`,
};

/** 14x14 pinned-post micro-glyph SVG markup */
export const MOTIF_PIN_SVGS: Readonly<Record<MotifId, string>> = {
  christmas: `<svg viewBox="0 0 14 14" class="size-3"><path d="M7 1.5v11M1.5 7h11M3.1 3.1l7.8 7.8m0-7.8-7.8 7.8" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>`,
  "spring-festival": `<svg viewBox="0 0 14 14" class="size-3"><rect x="2.2" y="2.2" width="9.6" height="9.6" rx="1.8" stroke="currentColor" stroke-width="1.35"/><circle cx="7" cy="7" r="1.8" fill="currentColor"/></svg>`,
  "dragon-boat": `<svg viewBox="0 0 14 14" class="size-3"><path d="M7 2 C9 2 12.5 10 11.8 11.8 C11 13.2 3 13.2 2.2 11.8 C1.5 10 5 2 7 2 Z" stroke="currentColor" stroke-width="1.3" fill="none"/></svg>`,
  "mid-autumn": `<svg viewBox="0 0 14 14" class="size-3"><path d="M9.8 2a5 5 0 1 0 2.2 9A4 4 0 0 1 9.8 2Z" fill="currentColor"/></svg>`,
};

/** 56x16 end-of-article colophon fleuron SVG markup */
export const MOTIF_FLEURON_SVGS: Readonly<Record<MotifId, string>> = {
  christmas: `<svg viewBox="0 0 56 16" class="h-3.5 w-14" fill="none">
    <path d="M28 2.5v11M22.5 8h11m-9.4-3.9 7.8 7.8m0-7.8-7.8 7.8" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
    <circle cx="13" cy="8" r="1.4" fill="#e5484d"/>
    <circle cx="43" cy="8" r="1.4" fill="#e5484d"/>
  </svg>`,
  "spring-festival": `<svg viewBox="0 0 56 16" class="h-3.5 w-14" fill="none">
    <rect x="22.5" y="2.5" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.25"/>
    <rect x="26" y="6" width="4" height="4" stroke="currentColor" stroke-width="1.1"/>
    <circle cx="14" cy="8" r="1.4" fill="#e9b432"/>
    <circle cx="42" cy="8" r="1.4" fill="#e9b432"/>
  </svg>`,
  "dragon-boat": `<svg viewBox="0 0 56 16" class="h-3.5 w-14" fill="none">
    <path d="M28 2.5 C31 5.5 31 10.5 28 13.5 C25 10.5 25 5.5 28 2.5 Z" stroke="currentColor" stroke-width="1.25"/>
    <circle cx="15" cy="8" r="1.4" fill="#e8b649"/>
    <circle cx="41" cy="8" r="1.4" fill="#e8b649"/>
  </svg>`,
  "mid-autumn": `<svg viewBox="0 0 56 16" class="h-3.5 w-14" fill="none">
    <circle cx="28" cy="8" r="4.5" stroke="currentColor" stroke-width="1.25" stroke-dasharray="2 1.2"/>
    <circle cx="28" cy="8" r="1.4" fill="currentColor"/>
    <circle cx="15" cy="8" r="1.3" fill="#e9b432"/>
    <circle cx="41" cy="8" r="1.3" fill="#e9b432"/>
  </svg>`,
};
