import { type MotifSpritePainter, type MotifVisualTheme, traceRoundedRect } from "../types";

const SPRING_FESTIVAL_SPRITES: readonly MotifSpritePainter[] = [
  {
    id: "cny-hongbao",
    draw(g) {
      g.save();
      g.translate(32, 32);
      const w = 28;
      const h = 38;
      const r = 4.5;
      g.beginPath();
      traceRoundedRect(g, -w / 2, -h / 2, w, h, r);
      g.fillStyle = "#d93b3b";
      g.fill();
      g.strokeStyle = "rgba(248, 204, 102, 0.42)";
      g.lineWidth = 1.1;
      g.beginPath();
      traceRoundedRect(g, -w / 2 + 2.5, -h / 2 + 2.5, w - 5, h - 5, 2.5);
      g.stroke();
      g.beginPath();
      g.moveTo(-w / 2 + 1, -h / 2 + 8);
      g.quadraticCurveTo(0, -1, w / 2 - 1, -h / 2 + 8);
      g.strokeStyle = "#f4c759";
      g.lineWidth = 1.8;
      g.stroke();
      g.beginPath();
      g.arc(0, 1.5, 6.2, 0, Math.PI * 2);
      g.fillStyle = "#f3c554";
      g.fill();
      g.strokeStyle = "#b82828";
      g.lineWidth = 1.35;
      g.beginPath();
      g.rect(-2.3, -0.8, 4.6, 4.6);
      g.stroke();
      g.restore();
    },
  },
  {
    id: "cny-coin",
    draw(g) {
      g.save();
      g.translate(32, 32);
      g.beginPath();
      g.arc(0, 0, 13.5, 0, Math.PI * 2);
      g.rect(-4.3, -4.3, 8.6, 8.6);
      g.fillStyle = "#e8b647";
      g.fill("evenodd");
      g.strokeStyle = "#c48e20";
      g.lineWidth = 1.4;
      g.beginPath();
      g.arc(0, 0, 11.2, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.rect(-4.3, -4.3, 8.6, 8.6);
      g.stroke();
      g.restore();
    },
  },
  {
    id: "cny-plum",
    draw(g) {
      g.save();
      g.translate(32, 32);
      g.fillStyle = "#e35458";
      for (let i = 0; i < 5; i++) {
        g.save();
        g.rotate(((Math.PI * 2) / 5) * i);
        g.beginPath();
        g.arc(0, -8.2, 5.8, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
      g.fillStyle = "#ffd363";
      g.beginPath();
      g.arc(0, 0, 3.2, 0, Math.PI * 2);
      g.fill();
      for (let i = 0; i < 5; i++) {
        const a = ((Math.PI * 2) / 5) * i + 0.3;
        g.beginPath();
        g.arc(Math.cos(a) * 5.2, Math.sin(a) * 5.2, 1.2, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    },
  },
];

export const springFestivalTheme: MotifVisualTheme = {
  id: "spring-festival",
  cornerSvg: `<svg width="88" height="114" viewBox="0 0 92 118" fill="none">
    <path d="M4 22 Q28 28 50 18 Q64 12 76 16" stroke="#6e4b3a" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M28 24 Q36 34 45 36" stroke="#6e4b3a" stroke-width="1.6" stroke-linecap="round"/>
    <line x1="50" y1="18" x2="50" y2="36" stroke="#d99b26" stroke-width="1.6"/>
    <rect x="41" y="34.5" width="18" height="4" rx="1.5" fill="#c98a1e"/>
    <ellipse cx="50" cy="56" rx="21" ry="18.5" fill="#d93b3b"/>
    <ellipse cx="50" cy="56" rx="11.5" ry="18.2" stroke="#f4c759" stroke-opacity="0.55" stroke-width="1.2"/>
    <line x1="50" y1="37.8" x2="50" y2="74.2" stroke="#f4c759" stroke-opacity="0.55" stroke-width="1.2"/>
    <circle cx="50" cy="56" r="4.5" fill="#f4c759" class="tree-twinkle"/>
    <rect x="41" y="73.5" width="18" height="4" rx="1.5" fill="#c98a1e"/>
    <line x1="45" y1="77.5" x2="44" y2="98" stroke="#d93b3b" stroke-width="1.5" stroke-linecap="round"/>
    <line x1="50" y1="77.5" x2="50" y2="103" stroke="#d93b3b" stroke-width="1.7" stroke-linecap="round"/>
    <line x1="55" y1="77.5" x2="56" y2="98" stroke="#d93b3b" stroke-width="1.5" stroke-linecap="round"/>
    <circle cx="50" cy="82" r="2.1" fill="#f4c759"/>
    <circle cx="21" cy="21" r="4.2" fill="#e35458"/>
    <circle cx="21" cy="21" r="1.4" fill="#ffd363"/>
    <circle cx="68" cy="14" r="3.4" fill="#e35458"/>
    <circle cx="68" cy="14" r="1.1" fill="#ffd363"/>
  </svg>`,
  sealSvg: `<svg viewBox="0 0 22 22" class="size-[18px]" fill="none">
    <rect x="3.5" y="2" width="15" height="18" rx="2.5" fill="#d93b3b"/>
    <path d="M4.5 6.5 Q11 10.5 17.5 6.5" stroke="#f4c759" stroke-width="1.3"/>
    <circle cx="11" cy="11.5" r="3" fill="#f4c759"/>
  </svg>`,
  pinSvg: `<svg viewBox="0 0 14 14" class="size-3"><rect x="2.2" y="2.2" width="9.6" height="9.6" rx="1.8" stroke="currentColor" stroke-width="1.35"/><circle cx="7" cy="7" r="1.8" fill="currentColor"/></svg>`,
  fleuronSvg: `<svg viewBox="0 0 56 16" class="h-3.5 w-14" fill="none">
    <rect x="22.5" y="2.5" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.25"/>
    <rect x="26" y="6" width="4" height="4" stroke="currentColor" stroke-width="1.1"/>
    <circle cx="14" cy="8" r="1.4" fill="#e9b432"/>
    <circle cx="42" cy="8" r="1.4" fill="#e9b432"/>
  </svg>`,
  sprites: SPRING_FESTIVAL_SPRITES,
  particles: [
    {
      spriteId: "cny-hongbao",
      weight: 0.46,
      minSize: 20,
      maxSize: 30,
      sway: 0.52,
      tumble: 0.008,
      motion: "pendulum",
    },
    {
      spriteId: "cny-coin",
      weight: 0.27,
      minSize: 14,
      maxSize: 20,
      sway: 0.3,
      tumble: 0.014,
      motion: "tumble",
    },
    {
      spriteId: "cny-plum",
      weight: 0.27,
      minSize: 14,
      maxSize: 21,
      sway: 0.36,
      tumble: -0.012,
      motion: "tumble",
    },
  ],
};
