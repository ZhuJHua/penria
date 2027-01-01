<script setup lang="ts">
import { Moon, Sun } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { computed, ref } from "vue";
import type { Locale } from "#shared/i18n";
import type { ResolvedTheme } from "#shared/lib/theme";
import { FilterTabs, Icon, SegmentedControl, type SegmentedOption, Stamp } from "~/components/ui";
import { useSystemThemeSync } from "~/composables/useSystemThemeSync";
import { useSiteStore } from "~/stores/site";
import DesignActionsSection from "./DesignActionsSection.vue";
import DesignFormsSection from "./DesignFormsSection.vue";
import DesignFoundationsSection from "./DesignFoundationsSection.vue";
import DesignOverlaysSection from "./DesignOverlaysSection.vue";

definePageMeta({
  layout: false,
});

const siteStore = useSiteStore();
const { locale, theme, resolvedTheme } = storeToRefs(siteStore);
useSystemThemeSync();

const isZh = computed(() => locale.value === "zh-CN");

useHead(() => ({
  htmlAttrs: {
    lang: locale.value,
    "data-theme": resolvedTheme.value,
    "data-theme-pref": theme.value,
    class: resolvedTheme.value === "dark" ? "dark" : undefined,
  },
  title: isZh.value
    ? "Penria · Paper & Ink 设计标本册 (Dev Only)"
    : "Penria · Paper & Ink Design Gallery (Dev Only)",
}));

const themeOptions = computed<readonly SegmentedOption<ResolvedTheme>[]>(() => [
  {
    value: "light",
    label: isZh.value ? "宣纸浅色 #faf9f6" : "Light #faf9f6",
  },
  {
    value: "dark",
    label: isZh.value ? "夜墨深色 #161614" : "Dark #161614",
  },
]);

function handleThemeSelect(next: ResolvedTheme) {
  siteStore.setTheme(next);
}

const localeOptions: readonly SegmentedOption<Locale>[] = [
  { value: "zh-CN", label: "简体中文 (zh-CN)" },
  { value: "en", label: "English (en)" },
];

function handleLocaleSelect(next: Locale) {
  siteStore.setLocale(next);
}

type SectionKey = "foundations" | "actions" | "forms" | "overlays";
const activeSection = ref<SectionKey>("foundations");
const sectionOptions = computed<readonly SegmentedOption<SectionKey>[]>(() => [
  { value: "foundations", label: isZh.value ? "01 · 纸墨基石" : "01 · Foundations" },
  { value: "actions", label: isZh.value ? "02 · 动作与导航" : "02 · Actions & Nav" },
  { value: "forms", label: isZh.value ? "03 · 纸面表单" : "03 · Paper Controls" },
  { value: "overlays", label: isZh.value ? "04 · 印章与浮层原语" : "04 · Overlays & Sheets" },
]);

function jumpToSection(section: SectionKey) {
  activeSection.value = section;
  if (typeof document !== "undefined") {
    document.getElementById(section)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}
</script>

<template>
  <div class="min-h-dvh bg-paper text-ink">
    <!-- Sticky Gallery Masthead -->
    <header
      id="site-header"
      class="sticky top-0 z-(--z-header) border-b border-hairline bg-paper/95 backdrop-blur-[4px]"
    >
      <div class="mx-auto max-w-(--home-measure) px-(--gutter) py-3.5 grid gap-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2.5 min-w-0">
            <span class="font-serif text-[20px] leading-none font-reading-semibold text-ink">
              Penria · Paper &amp; Ink
            </span>
            <Stamp tone="info" density="compact" nowrap>Dev Only · /__design</Stamp>
            <span class="hidden sm:inline font-mono text-[12px] text-metadata tabular-nums">
              {{ resolvedTheme === "dark" ? "paper: #161614" : "paper: #faf9f6" }}
            </span>
          </div>

          <div class="flex flex-wrap items-center gap-2.5">
            <div class="flex items-center gap-1.5">
              <Icon
                :icon="resolvedTheme === 'dark' ? Moon : Sun"
                :size="15"
                class="text-secondary shrink-0"
              />
              <SegmentedControl
                group-id="gallery-header-theme"
                :label="isZh ? '主题模式切换' : 'Theme Preview Switch'"
                :options="themeOptions"
                :model-value="resolvedTheme"
                data-testid="gallery-theme-switch"
                @update:model-value="handleThemeSelect"
              />
            </div>

            <SegmentedControl
              group-id="gallery-header-locale"
              :label="isZh ? '语言预览切换' : 'Locale Preview Toggle'"
              :options="localeOptions"
              :model-value="locale"
              data-testid="gallery-locale-switch"
              @update:model-value="handleLocaleSelect"
            />
          </div>
        </div>

        <FilterTabs
          group-id="gallery-section-nav"
          :label="isZh ? '标本册章节导航' : 'Specimen Chapters'"
          :options="sectionOptions"
          :model-value="activeSection"
          :bordered="false"
          @update:model-value="jumpToSection"
        />
      </div>
    </header>

    <!-- Main Specimen Stream -->
    <main id="main" class="mx-auto max-w-(--home-measure) px-(--gutter) pt-8 pb-20 grid gap-12">
      <section class="grid gap-3 max-w-[72ch]">
        <p class="font-mono text-[12px] text-metadata uppercase tracking-[0.08em]">
          Interactive Specimen Sheet · Reka UI + Tailwind CSS v4 (@theme) + tailwind-variants (tv)
        </p>
        <h1
          class="font-serif text-[clamp(28px,4vw+10px,40px)] leading-[1.25] font-reading-semibold text-ink"
        >
          {{
            isZh
              ? "Penria · 纸与墨交互组件标本册"
              : "Penria · Paper & Ink Interactive Specimen Sheet"
          }}
        </h1>
        <p class="text-[15px] leading-[1.7] text-secondary">
          {{
            isZh
              ? "本页面仅在开发模式 (nuxt dev) 下挂载于 /__design，生产构建零字节打包。集中检验 Reka UI 无障碍原语 + Tailwind CSS v4 (@theme) + tailwind-variants (tv) 标准组件栈、源自 Radix 12 阶精选的五组 6 阶功能墨色、阻尼弹簧滑行游标与分层 Portal 浮层阶梯。"
              : "Registered exclusively during nuxt dev at /__design with zero bytes shipped in production builds. Exercises the canonical Reka UI + Tailwind CSS v4 (@theme) + tailwind-variants (tv) stack, five ink wash scales curating 6 functional steps from the Radix 12-step scale, damped-spring indicators, and layered Portal sheets."
          }}
        </p>
      </section>

      <DesignFoundationsSection :locale="locale" :resolved-theme="resolvedTheme" />
      <DesignActionsSection :locale="locale" />
      <DesignFormsSection :locale="locale" />
      <DesignOverlaysSection :locale="locale" />
    </main>
  </div>
</template>
