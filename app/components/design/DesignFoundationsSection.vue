<script setup lang="ts">
import { Play, RotateCcw } from "@lucide/vue";
import { computed, ref } from "vue";
import type { Locale } from "#shared/i18n";
import type { ResolvedTheme } from "#shared/lib/theme";
import { Button, Icon, Stamp } from "~/components/ui";
import { springTo } from "~/utils/motion";
import { INK_SCALE_CURATION_NOTE, INK_WASH_SCALES, pickCopy } from "./gallery-copy";

const props = defineProps<{
  locale: Locale;
  resolvedTheme: ResolvedTheme;
}>();

const isZh = computed(() => props.locale === "zh-CN");
const isDark = computed(() => props.resolvedTheme === "dark");

const surfaces = computed(() => [
  {
    token: "--paper",
    hex: isDark.value ? "#161614" : "#faf9f6",
    bgVar: "var(--paper)",
    fgVar: "var(--ink)",
    label: isZh.value ? "主纸面 · Primary Paper" : "Primary Paper Surface",
  },
  {
    token: "--inset",
    hex: isDark.value ? "#222221 (--sand3)" : "#f1f0ef (--sand3)",
    bgVar: "var(--inset)",
    fgVar: "var(--ink)",
    label: isZh.value ? "内嵌纸槽 · Inset Wash" : "Inset Wash & Recessed Track",
  },
  {
    token: "--ink",
    hex: isDark.value ? "#eeeeec (--sand12)" : "#21201c (--sand12)",
    bgVar: "var(--ink)",
    fgVar: "var(--paper)",
    label: isZh.value ? "正文浓墨 · Primary Ink" : "Primary Reading & Active Ink",
  },
  {
    token: "--secondary",
    hex: isDark.value ? "#b5b3ad (--sand11)" : "#63635e (--sand11)",
    bgVar: "var(--secondary)",
    fgVar: "var(--paper)",
    label: isZh.value ? "次级墨色 · Secondary Ink" : "Secondary Interface & Caption Ink",
  },
]);

const geometryCards = computed(() => [
  {
    token: "--radius-control",
    radius: "2px",
    height: "36px / 42px",
    title: isZh.value ? "控件切角 · Control" : "Control Corner",
    note: isZh.value
      ? "按钮 36px (--button-height)、输入框 42px (--control-height)、触屏自动扩展至 44px"
      : "Buttons 36px (--button-height), inputs 42px (--control-height), coarse touch 44px",
  },
  {
    token: "--radius-panel",
    radius: "3px",
    height: "Floating / Dialog",
    title: isZh.value ? "浮层切角 · Panel" : "Floating Panel & Modal",
    note: isZh.value
      ? "下拉菜单、日历浮层、气泡提示与模态对话框纸面"
      : "Select viewports, calendar popovers, tooltips, and modal dialog sheets",
  },
  {
    token: "--radius-card",
    radius: "4px",
    height: "Card / Callout",
    title: isZh.value ? "卡片切角 · Card" : "Editorial Card",
    note: isZh.value
      ? "单选卡片组、富媒体容器与独立章节标本框"
      : "Radio card groups, media figures, and standalone specimen frames",
  },
]);

const motionExpanded = ref(false);
const snappyPuckRef = ref<HTMLElement | null>(null);
const snappyTrackRef = ref<HTMLElement | null>(null);

function toggleMotionStage() {
  motionExpanded.value = !motionExpanded.value;
  const puck = snappyPuckRef.value;
  const track = snappyTrackRef.value;
  if (!puck || !track) return;
  const travel = Math.max(0, track.clientWidth - puck.offsetWidth - 8);
  springTo(puck, `translate3d(${motionExpanded.value ? travel : 0}px, 0, 0)`);
}
</script>

<template>
  <section id="foundations" class="grid gap-8 pt-8 border-t border-hairline">
    <header class="grid gap-2 max-w-[68ch]">
      <div class="flex items-center gap-2">
        <Stamp density="compact" nowrap>01</Stamp>
        <span class="font-mono text-[12px] text-metadata uppercase tracking-[0.08em]">
          Foundations · Tokens
        </span>
      </div>
      <h2 class="font-serif text-[26px] leading-[1.35] font-reading-semibold text-ink">
        {{ isZh ? "纸墨基石与色阶体系" : "Paper & Ink Foundations" }}
      </h2>
      <p class="text-[14px] leading-[1.65] text-secondary">
        {{
          isZh
            ? "以暖白宣纸 (#faf9f6) 与深炭夜墨 (#161614) 为基底，从 Radix 12 阶色尺中精选 6 个功能墨阶（Sand 取 3, 6, 9, 10, 11, 12；语义色取 3, 6, 7, 9, 11, 12），配合 ≥ 3:1 无障碍控件边界、印刷级微切角与三声部排版。"
            : "Built upon warm rag paper (#faf9f6) and charcoal night stock (#161614), curating 6 functional steps (3, 6, 9, 10, 11, 12 for Sand; 3, 6, 7, 9, 11, 12 for semantic tones) from the Radix 12-step scale, paired with ≥ 3:1 WCAG AA control edges, crisp print radii, and tri-voice typography."
        }}
      </p>
    </header>

    <!-- Paper & Ink Surfaces -->
    <div class="grid gap-3">
      <h3 class="font-serif text-[18px] font-reading-semibold text-ink">
        {{ isZh ? "纸面与主墨色 (Surfaces & Primary Ink)" : "Paper Surfaces & Primary Ink" }}
      </h3>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div
          v-for="item in surfaces"
          :key="item.token"
          class="grid gap-3 p-3.5 border border-hairline rounded-card"
          :style="{ backgroundColor: item.bgVar, color: item.fgVar }"
        >
          <div class="flex items-center justify-between gap-2 font-mono text-[12px] tabular-nums">
            <span>{{ item.token }}</span>
            <span class="opacity-80">{{ item.hex }}</span>
          </div>
          <p class="text-[13px] font-ui-medium">{{ item.label }}</p>
        </div>
      </div>
    </div>

    <!-- 5 Curated Ink Wash Scales (from Radix 12-Step) -->
    <div class="grid gap-4">
      <div class="grid gap-1">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <h3 class="font-serif text-[18px] font-reading-semibold text-ink">
            {{
              isZh
                ? "五组精选语义墨阶 · 6 功能阶源自 Radix 12 阶 (Sand / Blue / Jade / Amber / Red)"
                : "Five Curated Ink Wash Scales · 6 Functional Steps from Radix 12-Step"
            }}
          </h3>
          <span class="font-mono text-[12px] text-metadata tabular-nums">
            {{ isDark ? 'data-theme="dark"' : 'data-theme="light"' }}
          </span>
        </div>
        <p class="text-[13px] text-secondary">
          {{ pickCopy(props.locale, INK_SCALE_CURATION_NOTE) }}
        </p>
      </div>

      <div class="grid gap-3">
        <div
          v-for="scale in INK_WASH_SCALES"
          :key="scale.id"
          class="grid gap-3 p-3.5 border border-hairline rounded-card bg-paper"
        >
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <div class="flex flex-wrap items-baseline gap-2">
              <span class="font-sans text-[14px] font-ui-semibold text-ink">
                {{ pickCopy(props.locale, scale.name) }}
              </span>
              <span class="font-mono text-[11px] text-metadata tabular-nums">
                ({{ scale.curatedSteps }})
              </span>
            </div>
            <span class="text-[13px] text-metadata">
              {{ pickCopy(props.locale, scale.meaning) }}
            </span>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <div
              v-for="step in scale.steps"
              :key="step.token"
              class="grid gap-1.5 p-2 border border-hairline rounded-control bg-paper"
            >
              <div
                class="h-9 w-full rounded-control border border-hairline"
                :style="{ backgroundColor: `var(${step.token})` }"
              />
              <div
                class="flex items-center justify-between gap-1 font-mono text-[11px] tabular-nums"
              >
                <span class="text-ink font-ui-medium">{{ step.token }}</span>
                <span class="text-metadata">{{ isDark ? step.darkHex : step.lightHex }}</span>
              </div>
              <span class="text-[12px] leading-[1.4] text-secondary">
                {{ pickCopy(props.locale, step.role) }}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Edge Contrast vs Hairline + Print Geometry -->
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div class="grid gap-3 content-start p-4 border border-hairline rounded-card">
        <h3 class="font-serif text-[18px] font-reading-semibold text-ink">
          {{
            isZh
              ? "边界对比纪律：--control-edge vs --hairline"
              : "Edge Contrast: --control-edge (≥ 3:1 AA) vs --hairline"
          }}
        </h3>
        <p class="text-[13px] leading-[1.6] text-secondary">
          {{
            isZh
              ? "所有交互表单控件均采用 --control-edge (var(--sand9)) 保证与纸面对比度 ≥ 3:1 (WCAG AA 1.4.11)，而版面分隔采用退后的 --hairline (var(--sand6))。"
              : "Interactive inputs, selects, switches, and checkboxes use --control-edge (var(--sand9)) to meet ≥ 3:1 WCAG AA non-text contrast against --paper, while structural dividers recede to --hairline (var(--sand6))."
          }}
        </p>
        <div class="grid sm:grid-cols-2 gap-3 pt-1">
          <div class="grid gap-1.5 p-3 border border-(--control-edge) rounded-control bg-paper">
            <div class="flex items-center justify-between gap-2">
              <span class="font-mono text-[12px] text-ink font-ui-semibold">--control-edge</span>
              <Stamp tone="success" density="compact" nowrap>≥ 3:1 AA</Stamp>
            </div>
            <span class="font-mono text-[11px] text-metadata tabular-nums">
              {{
                isDark ? "var(--sand9) · #6f6d66 on #161614" : "var(--sand9) · #8d8d86 on #faf9f6"
              }}
            </span>
            <span class="text-[12px] text-secondary">
              {{
                isZh
                  ? "用于输入框、选择器、开关与复选框边界"
                  : "Used on inputs, selects, switches & checkboxes"
              }}
            </span>
          </div>
          <div class="grid gap-1.5 p-3 border border-hairline rounded-control bg-paper">
            <div class="flex items-center justify-between gap-2">
              <span class="font-mono text-[12px] text-ink font-ui-semibold">--hairline</span>
              <Stamp density="compact" nowrap>Structural</Stamp>
            </div>
            <span class="font-mono text-[11px] text-metadata tabular-nums">
              {{
                isDark ? "var(--sand6) · #3b3a37 on #161614" : "var(--sand6) · #dad9d6 on #faf9f6"
              }}
            </span>
            <span class="text-[12px] text-secondary">
              {{
                isZh
                  ? "用于章节标尺、卡片外框与安静分隔线"
                  : "Used on section rules, cards & quiet dividers"
              }}
            </span>
          </div>
        </div>
      </div>

      <div class="grid gap-3 content-start p-4 border border-hairline rounded-card">
        <h3 class="font-serif text-[18px] font-reading-semibold text-ink">
          {{ isZh ? "印刷几何切角 (2px / 3px / 4px)" : "Print Geometry (2px / 3px / 4px)" }}
        </h3>
        <div class="grid sm:grid-cols-3 gap-2.5">
          <div
            v-for="geo in geometryCards"
            :key="geo.token"
            class="grid gap-1.5 p-3 border border-(--control-edge) bg-inset/50"
            :style="{ borderRadius: `var(${geo.token})` }"
          >
            <div class="flex items-center justify-between gap-1 font-mono text-[12px] tabular-nums">
              <span class="font-ui-semibold text-ink">{{ geo.radius }}</span>
              <span class="text-metadata">{{ geo.token }}</span>
            </div>
            <span class="text-[13px] font-ui-medium text-ink">{{ geo.title }}</span>
            <span class="text-[12px] leading-[1.5] text-metadata">{{ geo.note }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- Tri-Voice Typography & Damped Spring Motion -->
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div class="grid gap-3.5 content-start p-4 border border-hairline rounded-card">
        <h3 class="font-serif text-[18px] font-reading-semibold text-ink">
          {{ isZh ? "三声部排版体系 (Tri-Voice Typography)" : "Tri-Voice Typography" }}
        </h3>
        <div class="grid gap-3 divide-y divide-hairline">
          <div class="grid gap-1 pb-3">
            <span class="font-mono text-[11px] text-metadata">01 · --serif (Reading Voice)</span>
            <p class="font-serif text-[22px] leading-[1.45] font-reading-semibold text-ink">
              {{
                isZh
                  ? "纸上留白与墨迹呼吸：长文阅读的静谧尺度"
                  : "Quiet Margins & Breathing Ink: Long-Form Editorial Measure"
              }}
            </p>
          </div>
          <div class="grid gap-1 py-3">
            <span class="font-mono text-[11px] text-metadata">
              02 · --sans + tabular-nums (Interface &amp; Metadata Voice)
            </span>
            <p class="font-sans text-[14px] leading-[1.6] text-ink tabular-nums">
              {{
                isZh
                  ? "2026-12-31 17:45 · 字数 04,820 · 阅读 12 分钟 · 修订 #09 / #12"
                  : "2026-12-31 17:45 · Words 04,820 · 12 min read · Revision #09 / #12"
              }}
            </p>
          </div>
          <div class="grid gap-1 pt-3">
            <span class="font-mono text-[11px] text-metadata">03 · --mono (Technical Voice)</span>
            <p class="font-mono text-[13px] leading-[1.6] text-secondary tabular-nums">
              penria.control.edge = "var(--sand9)" // sha256: 0d195a0d · 160ms
            </p>
          </div>
        </div>
      </div>

      <div class="grid gap-3.5 content-start p-4 border border-hairline rounded-card">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-serif text-[18px] font-reading-semibold text-ink">
            {{
              isZh ? "阻尼弹簧与水墨缓动 (Damped Springs)" : "Damped Spring & Ink Motion Presets"
            }}
          </h3>
          <Button variant="default" @click="toggleMotionStage">
            <Icon :icon="motionExpanded ? RotateCcw : Play" :size="14" />
            <span>{{ isZh ? "触发滑行对比" : "Glide Specimen" }}</span>
          </Button>
        </div>

        <div class="grid gap-3">
          <div class="grid gap-1">
            <div
              class="flex items-center justify-between font-mono text-[11px] text-metadata tabular-nums"
            >
              <span>spring("snappy") · k=480, c=38 (useInkIndicator)</span>
              <span>320ms linear(...)</span>
            </div>
            <div
              ref="snappyTrackRef"
              class="relative h-8 p-1 border border-hairline rounded-control bg-inset overflow-hidden"
            >
              <span ref="snappyPuckRef" class="block h-full w-16 rounded-control bg-ink" />
            </div>
          </div>

          <div class="grid gap-1">
            <div
              class="flex items-center justify-between font-mono text-[11px] text-metadata tabular-nums"
            >
              <span>--ink-ease · cubic-bezier(0.22, 1, 0.36, 1)</span>
              <span>--ink-page (180ms)</span>
            </div>
            <div
              class="relative h-8 p-1 border border-hairline rounded-control bg-inset overflow-hidden"
            >
              <span
                class="block h-full w-16 rounded-control bg-secondary transition-[margin-inline-start] duration-180 ease-ink"
                :class="motionExpanded ? 'ms-[calc(100%-4rem)]' : 'ms-0'"
              />
            </div>
          </div>

          <div class="grid gap-1">
            <div
              class="flex items-center justify-between font-mono text-[11px] text-metadata tabular-nums"
            >
              <span>--ink-exit · cubic-bezier(0.4, 0, 1, 1)</span>
              <span>--ink-fast (160ms)</span>
            </div>
            <div
              class="relative h-8 p-1 border border-hairline rounded-control bg-inset overflow-hidden"
            >
              <span
                class="block h-full w-16 rounded-control border border-(--control-edge) bg-paper transition-[margin-inline-start] duration-160 ease-ink-exit"
                :class="motionExpanded ? 'ms-[calc(100%-4rem)]' : 'ms-0'"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
