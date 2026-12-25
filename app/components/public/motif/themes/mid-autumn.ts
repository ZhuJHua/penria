import { type MotifSpritePainter, type MotifStageTheme, traceRoundedRect } from "../types";

const MID_AUTUMN_SPRITES: readonly MotifSpritePainter[] = [
  {
    id: "ma-mooncake",
    draw(g) {
      g.save();
      g.translate(32, 32);
      g.fillStyle = "#cf7f29";
      for (let i = 0; i < 12; i++) {
        const a = ((Math.PI * 2) / 12) * i;
        g.beginPath();
        g.arc(Math.cos(a) * 13.5, Math.sin(a) * 13.5, 6.2, 0, Math.PI * 2);
        g.fill();
      }
      g.beginPath();
      g.arc(0, 0, 15.2, 0, Math.PI * 2);
      g.fillStyle = "#e6a145";
      g.fill();

      g.strokeStyle = "#9c5411";
      g.lineWidth = 1.45;
      g.beginPath();
      g.arc(0, 0, 11.8, 0, Math.PI * 2);
      g.stroke();

      for (let i = 0; i < 4; i++) {
        g.save();
        g.rotate((Math.PI / 2) * i);
        g.beginPath();
        g.ellipse(0, -5.2, 2.7, 4.4, 0, 0, Math.PI * 2);
        g.stroke();
        g.restore();
      }
      g.fillStyle = "#9c5411";
      g.beginPath();
      g.arc(0, 0, 2.1, 0, Math.PI * 2);
      g.fill();
      g.restore();
    },
  },
  {
    id: "ma-osmanthus",
    draw(g) {
      g.save();
      g.translate(32, 32);
      g.fillStyle = "#f2be42";
      for (let i = 0; i < 4; i++) {
        g.save();
        g.rotate((Math.PI / 2) * i + Math.PI / 4);
        g.beginPath();
        g.ellipse(0, -5.8, 4.4, 5.4, 0, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
      g.fillStyle = "#b86b14";
      g.beginPath();
      g.arc(0, 0, 2.3, 0, Math.PI * 2);
      g.fill();
      g.restore();
    },
  },
  {
    id: "ma-cloud",
    draw(g, isDark) {
      g.save();
      g.translate(32, 33);
      g.fillStyle = isDark ? "rgba(255, 208, 102, 0.85)" : "rgba(218, 152, 48, 0.82)";
      g.beginPath();
      g.arc(-6, 1, 5.2, 0, Math.PI * 2);
      g.arc(1, -2.5, 6.8, 0, Math.PI * 2);
      g.arc(8.5, 1.5, 4.6, 0, Math.PI * 2);
      traceRoundedRect(g, -10, 1, 22, 5.2, 2.6);
      g.fill();
      g.restore();
    },
  },
];

export const midAutumnTheme: MotifStageTheme = {
  id: "mid-autumn",
  cornerSvg: `<svg width="92" height="112" viewBox="0 0 96 116" fill="none">
    <circle cx="48" cy="46" r="28" fill="#f2c14e" fill-opacity="0.16" class="tree-twinkle"/>
    <circle cx="48" cy="46" r="21" fill="#ebb742" opacity="0.88"/>
    <path d="M16 60 C16 55.5 20 53 24 54 C26 49.5 33 49.5 35 54 C39 53.5 42 56.5 42 60 Z" fill="#d99a32" opacity="0.72"/>
    <path d="M46 66 C46 62 50 59.5 54 60.5 C56.5 56 63.5 56 66 60.5 C70 60 73 62.5 73 66 Z" fill="#c98824" opacity="0.65"/>
    <path d="M6 18 Q28 24 46 34" stroke="#6e4b3a" stroke-width="1.9" stroke-linecap="round"/>
    <path d="M23 24 C19 17 24 12 29 18 Z" fill="#2f7a5c"/>
    <path d="M35 29 C38 22 44 21 43 28 Z" fill="#3b8f6c"/>
    <circle cx="30" cy="26" r="2.3" fill="#ffd45e"/>
    <circle cx="34" cy="23" r="2" fill="#f2be42"/>
    <circle cx="45" cy="34" r="2.4" fill="#ffd45e"/>
    <circle cx="49" cy="31" r="1.9" fill="#f2be42"/>
  </svg>`,
  sprites: MID_AUTUMN_SPRITES,
  particles: [
    {
      spriteId: "ma-mooncake",
      weight: 0.44,
      minSize: 20,
      maxSize: 29,
      sway: 0.34,
      tumble: 0.009,
      motion: "tumble",
    },
    {
      spriteId: "ma-osmanthus",
      weight: 0.38,
      minSize: 13,
      maxSize: 19,
      sway: 0.45,
      tumble: -0.016,
      motion: "tumble",
    },
    {
      spriteId: "ma-cloud",
      weight: 0.18,
      minSize: 18,
      maxSize: 25,
      sway: 0.25,
      tumble: 0,
      motion: "drift-x",
    },
  ],
};
