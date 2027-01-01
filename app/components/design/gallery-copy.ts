import type { Locale } from "#shared/i18n";

export interface BilingualText {
  "zh-CN": string;
  en: string;
}

export function pickCopy(locale: Locale, text: BilingualText): string {
  return locale === "zh-CN" ? text["zh-CN"] : text.en;
}

export interface InkScaleStep {
  step: number;
  token: string;
  lightHex: string;
  darkHex: string;
  role: BilingualText;
}

export interface InkScaleSpec {
  id: "sand" | "blue" | "jade" | "amber" | "red";
  name: BilingualText;
  curatedSteps: string;
  meaning: BilingualText;
  steps: readonly InkScaleStep[];
}

export const INK_SCALE_CURATION_NOTE: BilingualText = {
  "zh-CN":
    "源自 Radix 12 阶色尺，精选 6 个功能色阶：中性 Sand 取 3, 6, 9, 10, 11, 12；语义色阶取 3, 6, 7, 9, 11, 12（Red 省去 12 阶，直接使用 11 阶可读朱墨）。",
  en: "Curates 6 functional steps from the Radix 12-step scale: 3, 6, 9, 10, 11, 12 for Sand; 3, 6, 7, 9, 11, 12 for semantic tones (Red omits 12 and uses step 11 directly).",
};

export const INK_WASH_SCALES: readonly InkScaleSpec[] = [
  {
    id: "sand",
    name: { "zh-CN": "Sand · 宣砂中性阶", en: "Sand · Warm Neutral Ink" },
    curatedSteps: "steps 3, 6, 9, 10, 11, 12",
    meaning: {
      "zh-CN": "纸面底纹、细线、≥ 3:1 控件描边与正文主墨色",
      en: "Inset paper washes, hairlines, ≥ 3:1 control edges, and primary ink",
    },
    steps: [
      {
        step: 3,
        token: "--sand3",
        lightHex: "#f1f0ef",
        darkHex: "#222221",
        role: { "zh-CN": "内嵌底纹 (--inset)", en: "Inset wash (--inset)" },
      },
      {
        step: 6,
        token: "--sand6",
        lightHex: "#dad9d6",
        darkHex: "#3b3a37",
        role: { "zh-CN": "结构细线 (--hairline)", en: "Structural rule (--hairline)" },
      },
      {
        step: 9,
        token: "--sand9",
        lightHex: "#8d8d86",
        darkHex: "#6f6d66",
        role: { "zh-CN": "控件边界 (--control-edge)", en: "Control edge (--control-edge)" },
      },
      {
        step: 10,
        token: "--sand10",
        lightHex: "#82827c",
        darkHex: "#7c7b74",
        role: { "zh-CN": "悬停加深边界", en: "Hovered neutral solid" },
      },
      {
        step: 11,
        token: "--sand11",
        lightHex: "#63635e",
        darkHex: "#b5b3ad",
        role: { "zh-CN": "次级文字与元数据", en: "Secondary & metadata ink" },
      },
      {
        step: 12,
        token: "--sand12",
        lightHex: "#21201c",
        darkHex: "#eeeeec",
        role: { "zh-CN": "正文浓墨 (--ink)", en: "Primary reading ink (--ink)" },
      },
    ],
  },
  {
    id: "blue",
    name: { "zh-CN": "Blue · 青黛信息阶", en: "Blue · Editorial Info" },
    curatedSteps: "steps 3, 6, 7, 9, 11, 12",
    meaning: {
      "zh-CN": "提示批注、状态印章与信息反馈色阶 (data-tone='info')",
      en: "Informational notes, stamps, and callout washes (data-tone='info')",
    },
    steps: [
      {
        step: 3,
        token: "--blue3",
        lightHex: "#e6f4fe",
        darkHex: "#0d2847",
        role: { "zh-CN": "淡墨底纹", en: "Wash fill" },
      },
      {
        step: 6,
        token: "--blue6",
        lightHex: "#acd8fc",
        darkHex: "#104d87",
        role: { "zh-CN": "反馈细线", en: "Feedback rule" },
      },
      {
        step: 7,
        token: "--blue7",
        lightHex: "#8ec8f6",
        darkHex: "#205d9e",
        role: { "zh-CN": "强调边界", en: "Active border" },
      },
      {
        step: 9,
        token: "--blue9",
        lightHex: "#0090ff",
        darkHex: "#0090ff",
        role: { "zh-CN": "纯色焦点", en: "Solid accent" },
      },
      {
        step: 11,
        token: "--blue11",
        lightHex: "#0d74ce",
        darkHex: "#70b8ff",
        role: { "zh-CN": "可读墨色", en: "Accessible text" },
      },
      {
        step: 12,
        token: "--blue12",
        lightHex: "#113264",
        darkHex: "#c2e6ff",
        role: { "zh-CN": "高对比浓墨", en: "High-contrast ink" },
      },
    ],
  },
  {
    id: "jade",
    name: { "zh-CN": "Jade · 翠玉成功阶", en: "Jade · Archival Success" },
    curatedSteps: "steps 3, 6, 7, 9, 11, 12",
    meaning: {
      "zh-CN": "已发布印章、校验通过与完成态反馈 (data-tone='success')",
      en: "Published stamps, verified states, and completion notes (data-tone='success')",
    },
    steps: [
      {
        step: 3,
        token: "--jade3",
        lightHex: "#e6f7ed",
        darkHex: "#0f2e22",
        role: { "zh-CN": "淡墨底纹", en: "Wash fill" },
      },
      {
        step: 6,
        token: "--jade6",
        lightHex: "#acdec8",
        darkHex: "#1b5745",
        role: { "zh-CN": "反馈细线", en: "Feedback rule" },
      },
      {
        step: 7,
        token: "--jade7",
        lightHex: "#8bceb6",
        darkHex: "#246854",
        role: { "zh-CN": "强调边界", en: "Active border" },
      },
      {
        step: 9,
        token: "--jade9",
        lightHex: "#29a383",
        darkHex: "#29a383",
        role: { "zh-CN": "纯色焦点", en: "Solid accent" },
      },
      {
        step: 11,
        token: "--jade11",
        lightHex: "#208368",
        darkHex: "#1fd8a4",
        role: { "zh-CN": "可读墨色", en: "Accessible text" },
      },
      {
        step: 12,
        token: "--jade12",
        lightHex: "#1d3b31",
        darkHex: "#adf0d4",
        role: { "zh-CN": "高对比浓墨", en: "High-contrast ink" },
      },
    ],
  },
  {
    id: "amber",
    name: { "zh-CN": "Amber · 琥珀警示阶", en: "Amber · Editorial Caution" },
    curatedSteps: "steps 3, 6, 7, 9, 11, 12",
    meaning: {
      "zh-CN": "草稿提示、待审核信件与限流提醒 (data-tone='warning')",
      en: "Draft notices, moderation queues, and caution callouts (data-tone='warning')",
    },
    steps: [
      {
        step: 3,
        token: "--amber3",
        lightHex: "#fff7c2",
        darkHex: "#302008",
        role: { "zh-CN": "淡墨底纹", en: "Wash fill" },
      },
      {
        step: 6,
        token: "--amber6",
        lightHex: "#f3d673",
        darkHex: "#5c3d05",
        role: { "zh-CN": "反馈细线", en: "Feedback rule" },
      },
      {
        step: 7,
        token: "--amber7",
        lightHex: "#e9c162",
        darkHex: "#714f19",
        role: { "zh-CN": "强调边界", en: "Active border" },
      },
      {
        step: 9,
        token: "--amber9",
        lightHex: "#ffc53d",
        darkHex: "#ffc53d",
        role: { "zh-CN": "纯色焦点", en: "Solid accent" },
      },
      {
        step: 11,
        token: "--amber11",
        lightHex: "#ab6400",
        darkHex: "#ffca16",
        role: { "zh-CN": "可读墨色", en: "Accessible text" },
      },
      {
        step: 12,
        token: "--amber12",
        lightHex: "#4f3422",
        darkHex: "#ffe7b3",
        role: { "zh-CN": "高对比浓墨", en: "High-contrast ink" },
      },
    ],
  },
  {
    id: "red",
    name: { "zh-CN": "Red · 朱砂朱印危险阶", en: "Red · Vermilion Danger" },
    curatedSteps: "steps 3, 6, 7, 9, 11",
    meaning: {
      "zh-CN": "表单校验错误、破坏性操作与朱印警示 (data-tone='error')",
      en: "Validation errors, destructive actions, and vermilion alerts (data-tone='error')",
    },
    steps: [
      {
        step: 3,
        token: "--red3",
        lightHex: "#feebec",
        darkHex: "#3b1219",
        role: { "zh-CN": "淡墨底纹 (--color-danger-bg)", en: "Danger wash (--color-danger-bg)" },
      },
      {
        step: 6,
        token: "--red6",
        lightHex: "#fdbdbe",
        darkHex: "#72232d",
        role: {
          "zh-CN": "反馈细线 (--color-danger-line)",
          en: "Danger rule (--color-danger-line)",
        },
      },
      {
        step: 7,
        token: "--red7",
        lightHex: "#f4a9aa",
        darkHex: "#8c333a",
        role: {
          "zh-CN": "危险描边 (--color-danger-edge)",
          en: "Danger edge (--color-danger-edge)",
        },
      },
      {
        step: 9,
        token: "--red9",
        lightHex: "#e5484d",
        darkHex: "#e5484d",
        role: { "zh-CN": "校验红线 (--color-danger-accent)", en: "Invalid border (--red9)" },
      },
      {
        step: 11,
        token: "--red11",
        lightHex: "#ce2c31",
        darkHex: "#ff9592",
        role: { "zh-CN": "可读朱墨 (--color-danger)", en: "Accessible danger ink (--red11)" },
      },
    ],
  },
];
