import type { MotifSpritePainter, MotifVisualTheme } from "../types";

function traceHollyLeaf(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(0, 2);
  ctx.bezierCurveTo(-6, 2, -14, -1, -19, -8);
  ctx.bezierCurveTo(-14, -10, -12, -14, -14, -17);
  ctx.bezierCurveTo(-8, -15, -4, -16, -1, -20);
  ctx.bezierCurveTo(1, -14, 2, -7, 0, 2);
  ctx.closePath();
}

const CHRISTMAS_SPRITES: readonly MotifSpritePainter[] = [
  {
    id: "xmas-dendrite",
    draw(g, isDark) {
      const stroke = isDark ? "#d8ecfa" : "#5e869e";
      g.save();
      g.translate(32, 32);
      g.strokeStyle = stroke;
      g.fillStyle = stroke;
      g.lineCap = "round";
      g.lineJoin = "round";
      for (let i = 0; i < 6; i++) {
        g.save();
        g.rotate((Math.PI / 3) * i);
        g.lineWidth = 2.1;
        g.beginPath();
        g.moveTo(0, -5);
        g.lineTo(0, -25);
        g.stroke();
        g.lineWidth = 1.65;
        g.beginPath();
        g.moveTo(-5.5, -15.5);
        g.lineTo(0, -11);
        g.lineTo(5.5, -15.5);
        g.moveTo(-7, -22);
        g.lineTo(0, -17.5);
        g.lineTo(7, -22);
        g.stroke();
        g.beginPath();
        g.arc(0, -26, 1.5, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
      g.lineWidth = 1.8;
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i;
        const x = Math.sin(a) * 5.2;
        const y = -Math.cos(a) * 5.2;
        if (i === 0) {
          g.moveTo(x, y);
        } else {
          g.lineTo(x, y);
        }
      }
      g.closePath();
      g.stroke();
      g.restore();
    },
  },
  {
    id: "xmas-star",
    draw(g, isDark) {
      const color = isDark ? "#c8e3f6" : "#6c93ab";
      g.save();
      g.translate(32, 32);
      g.strokeStyle = color;
      g.fillStyle = color;
      g.lineCap = "round";
      for (let i = 0; i < 6; i++) {
        g.save();
        g.rotate((Math.PI / 3) * i);
        g.lineWidth = 1.7;
        g.beginPath();
        g.moveTo(0, -3);
        g.lineTo(3.4, -12);
        g.lineTo(0, -22);
        g.lineTo(-3.4, -12);
        g.closePath();
        g.stroke();
        g.rotate(Math.PI / 6);
        g.lineWidth = 1.3;
        g.beginPath();
        g.moveTo(0, -5);
        g.lineTo(0, -14);
        g.stroke();
        g.beginPath();
        g.arc(0, -15.5, 1.3, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
      g.restore();
    },
  },
  {
    id: "xmas-holly",
    draw(g) {
      g.save();
      g.translate(32, 33);
      g.save();
      g.rotate(-0.35);
      g.fillStyle = "#228268";
      traceHollyLeaf(g);
      g.fill();
      g.restore();
      g.save();
      g.scale(-1, 1);
      g.rotate(-0.35);
      g.fillStyle = "#2ea383";
      traceHollyLeaf(g);
      g.fill();
      g.restore();
      const berries: readonly [number, number, number, string][] = [
        [-3.5, 3.5, 4.6, "#e5484d"],
        [3.8, 4.2, 4.2, "#c92a2f"],
      ];
      for (const [bx, by, br, col] of berries) {
        g.fillStyle = col;
        g.beginPath();
        g.arc(bx, by, br, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "rgba(255,255,255,0.55)";
        g.beginPath();
        g.arc(bx - 1.3, by - 1.3, 1.1, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    },
  },
];

function snowySpruce(x: number, baseY: number, scale: number, palette: [string, string, string]) {
  return `<g transform="translate(${x} ${baseY}) scale(${scale})">
    <rect x="-2.4" y="-10" width="4.8" height="11" rx="1" fill="#5c3d2c"/>
    <rect x="0" y="-10" width="2.4" height="11" rx="0.8" fill="#3f281c" opacity="0.72"/>
    <path d="M0 -26 C-4 -21 -8 -16 -13 -14 L-11 -12 C-14 -10 -17 -8 -19.5 -7.5 C-16 -5.5 -13 -5.5 -10.5 -7 C-8.5 -5 -5 -4.8 -2.8 -6.5 C-1 -5.2 1 -5.2 2.8 -6.5 C5 -4.8 8.5 -5 10.5 -7 C13 -5.5 16 -5.5 19.5 -7.5 C17 -8 14 -10 11 -12 L13 -14 C8 -16 4 -21 0 -26 Z" fill="${palette[0]}"/>
    <path d="M0 -26 C4 -21 8 -16 13 -14 L11 -12 C14 -10 17 -8 19.5 -7.5 C16 -5.5 13 -5.5 10.5 -7 C8.5 -5 5 -4.8 2.8 -6.5 C1 -5.2 0 -5.4 0 -6.2 Z" fill="#0f3e30" opacity="0.34"/>
    <path d="M-12.5 -17.5 Q0 -13.5 12.5 -17.5 L10 -20.5 Q0 -17.5 -10 -20.5 Z" fill="#104232" opacity="0.55"/>
    <path d="M0 -38 C-3.5 -33 -7 -28 -11.5 -25.5 L-9.5 -23.8 C-12 -22 -14.5 -20 -16.5 -19 C-13.5 -17.2 -10.8 -17.4 -8.5 -18.8 C-6.5 -17 -3.8 -16.8 -2 -18.3 C-0.6 -17.2 0.6 -17.2 2 -18.3 C3.8 -16.8 6.5 -17 8.5 -18.8 C10.8 -17.4 13.5 -17.2 16.5 -19 C14.5 -20 12 -22 9.5 -23.8 L11.5 -25.5 C7 -28 3.5 -33 0 -38 Z" fill="${palette[1]}"/>
    <path d="M0 -38 C3.5 -33 7 -28 11.5 -25.5 L9.5 -23.8 C12 -22 14.5 -20 16.5 -19 C13.5 -17.2 10.8 -17.4 8.5 -18.8 C6.5 -17 3.8 -16.8 2 -18.3 L0 -17.8 Z" fill="#0f3e30" opacity="0.32"/>
    <path d="M-10 -29.5 Q0 -26 10 -29.5 L8 -32 Q0 -29.5 -8 -32 Z" fill="#104232" opacity="0.52"/>
    <path d="M0 -49 C-2.8 -44.5 -5.8 -40 -9.2 -37.5 L-7.4 -36 C-9.5 -34.2 -11.4 -32.2 -13 -31.2 C-10.4 -29.5 -8 -29.7 -6 -31 C-4.2 -29.4 -2 -29.4 0 -30.6 C2 -29.4 4.2 -29.4 6 -31 C8 -29.7 10.4 -29.5 13 -31.2 C11.4 -32.2 9.5 -34.2 7.4 -36 L9.2 -37.5 C5.8 -40 2.8 -44.5 0 -49 Z" fill="${palette[2]}"/>
    <path d="M0 -49 C2.8 -44.5 5.8 -40 9.2 -37.5 L7.4 -36 C9.5 -34.2 11.4 -32.2 13 -31.2 C10.4 -29.5 8 -29.7 6 -31 C4.2 -29.4 2 -29.4 0 -30.6 Z" fill="#0f3e30" opacity="0.28"/>
    <path d="M-7.2 -41.5 Q0 -38.8 7.2 -41.5 L5.6 -43.5 Q0 -41.5 -5.6 -43.5 Z" fill="#104232" opacity="0.48"/>
    <path d="M0 -60 C-1.8 -55.5 -4 -51 -6.5 -48.2 L-5.2 -47 C-6.8 -45.2 -8 -43.6 -9 -42.5 C-6.8 -41 -4.6 -41.2 -2.8 -42.4 C-1.4 -41.2 1.4 -41.2 2.8 -42.4 C4.6 -41.2 6.8 -41 9 -42.5 C8 -43.6 6.8 -45.2 5.2 -47 L6.5 -48.2 C4 -51 1.8 -55.5 0 -60 Z" fill="${palette[2]}"/>
    <path d="M0 -60 C1.8 -55.5 4 -51 6.5 -48.2 L5.2 -47 C6.8 -45.2 8 -43.6 9 -42.5 C6.8 -41 4.6 -41.2 2.8 -42.4 L0 -41.8 Z" fill="#0f3e30" opacity="0.24"/>
    <path d="M-2.2 -54 L-5.2 -48.5 M-2.5 -44.5 L-7.8 -37.2 M-4.5 -34 L-11.5 -25.8 M-2 -33 L-5.8 -24 M-5.5 -22 L-13.8 -13.5 M-2.5 -20.5 L-7.2 -11.2 M-1 -14 L-3.8 -7.8" stroke="#42bf99" stroke-width="1.15" opacity="0.55"/>
    <path d="M2 -43.5 L6.8 -36.5 M3.5 -32.5 L10 -24.5 M4.8 -21 L12.5 -12.8 M1.8 -15 L5.2 -8.5" stroke="#104535" stroke-width="1.05" opacity="0.48"/>
    <path d="M-7.8 -44.2 Q-5.8 -46.2 -4.6 -47.8 M7.8 -35.8 Q10.2 -33.5 12 -32 M-15.4 -20.2 Q-12.6 -22.2 -10.5 -24.2 M12.2 -13.8 Q15.2 -11 18.2 -8.5" stroke="var(--snow-lit)" stroke-width="1.5"/>
  </g>`;
}

export const christmasTheme: MotifVisualTheme = {
  id: "christmas",
  cornerSvg: `<svg width="104" height="112" viewBox="0 0 104 112" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <defs>
      <radialGradient id="penria-snow-sky-moon-pines" cx="50%" cy="42%" r="50%">
        <stop offset="0%" stop-color="var(--sky-wash)" stop-opacity="0.42"/>
        <stop offset="68%" stop-color="var(--sky-wash)" stop-opacity="0.12"/>
        <stop offset="100%" stop-color="var(--sky-wash)" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <circle cx="52" cy="52" r="48" fill="url(#penria-snow-sky-moon-pines)"/>
    <circle cx="51.5" cy="19.5" r="12" fill="#f0be46" fill-opacity="0.13" class="tree-twinkle"/>
    <path d="M55.77 11.69 A8.5 8.5 0 1 0 58.5 27.21 A8 8 0 0 1 55.77 11.69 Z" fill="#f0be46"/>
    <circle cx="59.2" cy="19.2" r="1.25" fill="#f6d265" class="tree-twinkle-delayed"/>
    <g fill="#f0be46" class="tree-twinkle-delayed">
      <circle cx="26" cy="20" r="1.15"/>
      <circle cx="79" cy="23" r="1.2"/>
    </g>
    <path d="M8 81 Q34 71 60 76 Q80 80 96 76 Q84 87 52 89 Q24 89 8 81 Z" fill="var(--snow-mid)"/>
    ${snowySpruce(24, 81, 0.88, ["#185e49", "#20785d", "#2b9272"])}
    ${snowySpruce(41, 80, 0.65, ["#217a5f", "#2b9374", "#37aa87"])}
    <path d="M6 86 Q30 78 56 82.5 Q78 86.5 98 81.5 Q84 95 52 96 Q24 96 6 86 Z" fill="var(--snow-lit)"/>
    <path d="M16 90 Q48 94.5 88 88 Q70 96.5 48 96.5 Q27 96.5 16 90 Z" fill="var(--snow-shade)" opacity="0.6"/>
    <path d="M8 86 Q30 78.5 56 82.8 Q78 86.8 96 82" stroke="var(--snow-ridge)" stroke-width="1.15"/>
    <ellipse cx="70" cy="84.5" rx="9" ry="2" fill="var(--snow-shade)" opacity="0.68"/>
    <g fill="var(--snow-shade)" opacity="0.85">
      <ellipse cx="81.5" cy="86.5" rx="1.6" ry="0.9"/>
      <ellipse cx="86" cy="87.8" rx="1.5" ry="0.85"/>
      <ellipse cx="90" cy="86.6" rx="1.3" ry="0.75"/>
    </g>
    <g>
      <path d="M64.5 64.5 Q62.5 60 63.8 56.5 M63.3 60.5 L60.5 59 M66.5 64.5 Q69.2 60.5 68.5 57.2 M68.2 60.8 L70.8 59.5" stroke="#7a4b2e" stroke-width="1.15"/>
      <path d="M64.5 76.5 L63.5 84 M67.2 76.8 L67.8 84.2 M73.5 76.5 L72.8 84 M75.8 76.2 L77 83.8" stroke="#7a4b2e" stroke-width="1.65"/>
      <path d="M63.5 69.5 C63.5 75.5 65.5 77.5 71 77.5 C75.5 77.5 78 75.5 77.5 72 C77 69.2 73 69.5 68.5 70 C67.2 69 67.2 66.8 66.2 65.5 L62 66.8 C60.5 67.3 60.5 69 62.5 69.2 Z" fill="#9c623e"/>
      <path d="M64.5 67 C65 65.5 66.2 65.2 67 66.5 C67.6 68 67.5 70.5 68.5 71.5" stroke="#b8784e" stroke-width="1.6"/>
      <circle cx="63.3" cy="67.2" r="0.7" fill="#2b1b12"/>
      <ellipse cx="77.8" cy="71.4" rx="1.6" ry="1.1" fill="var(--snow-lit)"/>
    </g>
  </svg>`,
  sealSvg: `<svg viewBox="0 0 22 22" class="size-[19px]" fill="none">
    <path d="M11 14.2C6.8 14 3.6 11 3.2 6.8c4-.4 7 2.1 7.8 7.4Z" fill="#208368"/>
    <path d="M11 14.2c4.2-.2 7.4-3.2 7.8-7.4-4-.4-7 2.1-7.8 7.4Z" fill="#29a383"/>
    <circle cx="9.3" cy="14.5" r="2.1" fill="#e5484d"/>
    <circle cx="12.6" cy="14.8" r="1.9" fill="#ce2c31"/>
    <path d="M11 2.2l.65 1.95 1.95.65-1.95.65L11 7.4l-.65-1.95-1.95-.65 1.95-.65z" fill="#e9b432"/>
  </svg>`,
  pinSvg: `<svg viewBox="0 0 14 14" class="size-3"><path d="M7 1.5v11M1.5 7h11M3.1 3.1l7.8 7.8m0-7.8-7.8 7.8" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>`,
  fleuronSvg: `<svg viewBox="0 0 56 16" class="h-3.5 w-14" fill="none">
    <path d="M28 2.5v11M22.5 8h11m-9.4-3.9 7.8 7.8m0-7.8-7.8 7.8" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
    <circle cx="13" cy="8" r="1.4" fill="#e5484d"/>
    <circle cx="43" cy="8" r="1.4" fill="#e5484d"/>
  </svg>`,
  sprites: CHRISTMAS_SPRITES,
  particles: [
    {
      spriteId: "xmas-dendrite",
      weight: 0.46,
      minSize: 17,
      maxSize: 28,
      sway: 0.35,
      tumble: 0.012,
      motion: "tumble",
    },
    {
      spriteId: "xmas-star",
      weight: 0.38,
      minSize: 14,
      maxSize: 23,
      sway: 0.28,
      tumble: -0.01,
      motion: "tumble",
    },
    {
      spriteId: "xmas-holly",
      weight: 0.16,
      minSize: 16,
      maxSize: 23,
      sway: 0.4,
      tumble: 0.006,
      motion: "pendulum",
    },
  ],
};
