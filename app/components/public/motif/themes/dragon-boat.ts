import { type MotifSpritePainter, type MotifVisualTheme, traceRoundedRect } from "../types";

function traceZongziBody(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(0, -19);
  ctx.bezierCurveTo(5, -19, 19, 6, 17, 12);
  ctx.bezierCurveTo(15, 17, -15, 17, -17, 12);
  ctx.bezierCurveTo(-19, 6, -5, -19, 0, -19);
  ctx.closePath();
}

const DRAGON_BOAT_SPRITES: readonly MotifSpritePainter[] = [
  {
    id: "db-zongzi",
    draw(g) {
      g.save();
      g.translate(32, 33);
      traceZongziBody(g);
      g.fillStyle = "#317d5e";
      g.fill();

      g.save();
      traceZongziBody(g);
      g.clip();
      g.fillStyle = "#3f9673";
      g.beginPath();
      g.moveTo(-22, -4);
      g.lineTo(6, -22);
      g.lineTo(16, 6);
      g.lineTo(-14, 20);
      g.closePath();
      g.fill();

      g.fillStyle = "#296b50";
      g.beginPath();
      g.moveTo(-4, 20);
      g.lineTo(20, -2);
      g.lineTo(22, 20);
      g.closePath();
      g.fill();

      g.strokeStyle = "rgba(182, 232, 206, 0.36)";
      g.lineWidth = 1.1;
      g.beginPath();
      g.moveTo(-12, 6);
      g.lineTo(4, -12);
      g.moveTo(-8, 11);
      g.lineTo(8, -7);
      g.moveTo(2, 15);
      g.lineTo(15, 3);
      g.stroke();

      g.strokeStyle = "#e8b649";
      g.lineWidth = 3.2;
      g.beginPath();
      g.moveTo(-16, 2);
      g.quadraticCurveTo(0, 6.5, 16, 2);
      g.stroke();

      g.strokeStyle = "#d94e47";
      g.lineWidth = 1.3;
      g.setLineDash([2.5, 2.5]);
      g.beginPath();
      g.moveTo(-16, 2);
      g.quadraticCurveTo(0, 6.5, 16, 2);
      g.stroke();
      g.setLineDash([]);
      g.restore();

      g.strokeStyle = "#e8b649";
      g.lineWidth = 1.8;
      g.beginPath();
      g.ellipse(-3.5, 4.5, 3.2, 1.8, -0.35, 0, Math.PI * 2);
      g.ellipse(3.5, 4.5, 3.2, 1.8, 0.35, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = "#d94e47";
      g.beginPath();
      g.arc(0, 4.5, 2, 0, Math.PI * 2);
      g.fill();
      g.restore();
    },
  },
  {
    id: "db-leaf",
    draw(g) {
      g.save();
      g.translate(32, 32);
      g.rotate(-0.4);
      g.beginPath();
      g.moveTo(0, -18);
      g.bezierCurveTo(7, -8, 7, 8, 0, 18);
      g.bezierCurveTo(-7, 8, -7, -8, 0, -18);
      g.closePath();
      g.fillStyle = "#3c9470";
      g.fill();
      g.strokeStyle = "rgba(215, 245, 228, 0.5)";
      g.lineWidth = 1.1;
      g.beginPath();
      g.moveTo(0, -15);
      g.lineTo(0, 16);
      g.stroke();
      g.restore();
    },
  },
  {
    id: "db-knot",
    draw(g) {
      g.save();
      g.translate(32, 31);
      g.rotate(Math.PI / 4);
      g.fillStyle = "#d94e47";
      g.beginPath();
      traceRoundedRect(g, -7, -7, 14, 14, 3);
      g.fill();
      g.strokeStyle = "#f2c65a";
      g.lineWidth = 1.5;
      g.strokeRect(-4, -4, 8, 8);
      g.restore();
      g.strokeStyle = "#317d5e";
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(32, 41);
      g.lineTo(30, 47);
      g.moveTo(32, 41);
      g.lineTo(34, 47);
      g.stroke();
    },
  },
];

export const dragonBoatTheme: MotifVisualTheme = {
  id: "dragon-boat",
  cornerSvg: `<svg width="88" height="114" viewBox="0 0 92 118" fill="none">
    <path d="M16 8 Q32 42 42 98" stroke="#2d7a5c" stroke-width="2.6" stroke-linecap="round"/>
    <line x1="23" y1="30" x2="29" y2="28" stroke="#1e5941" stroke-width="2.2" stroke-linecap="round"/>
    <line x1="32" y1="60" x2="38" y2="58" stroke="#1e5941" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M27 29 C46 21 64 25 78 36 C58 37 41 34 27 29 Z" fill="#3a9470"/>
    <path d="M26 30 C38 38 49 48 56 60 C42 52 32 42 26 30 Z" fill="#297355"/>
    <path d="M36 59 C54 53 70 59 82 71 C64 70 48 66 36 59 Z" fill="#3a9470"/>
    <line x1="52" y1="33" x2="52" y2="50" stroke="#e8b649" stroke-width="1.4"/>
    <path d="M52 48 C55 48 62 60 61 63.5 C60 66 44 66 43 63.5 C42 60 49 48 52 48 Z" fill="#317d5e"/>
    <path d="M44.5 59.5 Q52 62 59.5 59.5" stroke="#e8b649" stroke-width="1.8"/>
    <circle cx="52" cy="60.5" r="1.5" fill="#d94e47"/>
  </svg>`,
  sealSvg: `<svg viewBox="0 0 22 22" class="size-[19px]" fill="none">
    <path d="M11 3 C14 3 19.5 14.5 18.5 17.5 C17.5 20 4.5 20 3.5 17.5 C2.5 14.5 8 3 11 3 Z" fill="#317d5e"/>
    <path d="M4.5 13.5 Q11 16 17.5 13.5" stroke="#e8b649" stroke-width="1.8"/>
    <circle cx="11" cy="14.5" r="1.6" fill="#d94e47"/>
  </svg>`,
  pinSvg: `<svg viewBox="0 0 14 14" class="size-3"><path d="M7 2 C9 2 12.5 10 11.8 11.8 C11 13.2 3 13.2 2.2 11.8 C1.5 10 5 2 7 2 Z" stroke="currentColor" stroke-width="1.3" fill="none"/></svg>`,
  fleuronSvg: `<svg viewBox="0 0 56 16" class="h-3.5 w-14" fill="none">
    <path d="M28 2.5 C31 5.5 31 10.5 28 13.5 C25 10.5 25 5.5 28 2.5 Z" stroke="currentColor" stroke-width="1.25"/>
    <circle cx="15" cy="8" r="1.4" fill="#e8b649"/>
    <circle cx="41" cy="8" r="1.4" fill="#e8b649"/>
  </svg>`,
  sprites: DRAGON_BOAT_SPRITES,
  particles: [
    {
      spriteId: "db-zongzi",
      weight: 0.48,
      minSize: 20,
      maxSize: 29,
      sway: 0.42,
      tumble: 0.008,
      motion: "pendulum",
    },
    {
      spriteId: "db-leaf",
      weight: 0.34,
      minSize: 15,
      maxSize: 23,
      sway: 0.55,
      tumble: 0.015,
      motion: "tumble",
    },
    {
      spriteId: "db-knot",
      weight: 0.18,
      minSize: 14,
      maxSize: 20,
      sway: 0.32,
      tumble: 0.006,
      motion: "pendulum",
    },
  ],
};
