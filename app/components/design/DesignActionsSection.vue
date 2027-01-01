<script setup lang="ts">
import {
  ArrowUpRight,
  Bold,
  Bookmark,
  Code,
  Eraser,
  ExternalLink,
  Italic,
  Quote,
  Send,
  Sparkles,
  Trash2,
} from "@lucide/vue";
import { computed, ref } from "vue";
import type { Locale } from "#shared/i18n";
import {
  Button,
  EditorToolButton,
  FilterTabs,
  Icon,
  IconButton,
  Kbd,
  LinkButton,
  SegmentedControl,
  type SegmentedOption,
  Stamp,
} from "~/components/ui";

const props = defineProps<{
  locale: Locale;
}>();

const isZh = computed(() => props.locale === "zh-CN");

const simulatedBusy = ref(false);
function triggerBusyDemo() {
  if (simulatedBusy.value) return;
  simulatedBusy.value = true;
  setTimeout(() => {
    simulatedBusy.value = false;
  }, 1100);
}

const bookmarked = ref(true);

const activeTools = ref<Record<"bold" | "italic" | "code" | "quote", boolean>>({
  bold: true,
  italic: false,
  code: true,
  quote: false,
});

function toggleTool(tool: "bold" | "italic" | "code" | "quote") {
  activeTools.value[tool] = !activeTools.value[tool];
}

function clearTools() {
  activeTools.value = { bold: false, italic: false, code: false, quote: false };
}

type StreamFilter = "all" | "published" | "scheduled" | "drafts" | "archived";
const activeFilter = ref<StreamFilter>("all");
const filterOptions = computed<readonly SegmentedOption<StreamFilter>[]>(() => [
  { value: "all", label: isZh.value ? "全部稿件 (42)" : "All Manuscripts (42)" },
  { value: "published", label: isZh.value ? "已刊发 (31)" : "Published (31)" },
  { value: "scheduled", label: isZh.value ? "定时排期 (3)" : "Scheduled (3)" },
  { value: "drafts", label: isZh.value ? "草稿箱 (8)" : "Drafts (8)" },
  { value: "archived", label: isZh.value ? "封存 (只读)" : "Locked Archive", disabled: true },
]);

type DensityMode = "reading" | "editorial" | "compact";
const activeDensity = ref<DensityMode>("editorial");
const densityOptions = computed<readonly SegmentedOption<DensityMode>[]>(() => [
  { value: "reading", label: isZh.value ? "舒朗阅读" : "Reading" },
  { value: "editorial", label: isZh.value ? "编辑台标准" : "Editorial Desk" },
  { value: "compact", label: isZh.value ? "紧凑目录" : "Compact Index" },
]);
</script>

<template>
  <section id="actions" class="grid gap-8 pt-8 border-t border-hairline">
    <header class="grid gap-2 max-w-[68ch]">
      <div class="flex items-center gap-2">
        <Stamp density="compact" nowrap>02</Stamp>
        <span class="font-mono text-[12px] text-metadata uppercase tracking-[0.08em]">
          Actions &amp; Navigation
        </span>
      </div>
      <h2 class="font-serif text-[26px] leading-[1.35] font-reading-semibold text-ink">
        {{ isZh ? "按钮动作、快捷键与游标导航" : "Actions, Shortcuts & Sliding Ink Navigation" }}
      </h2>
      <p class="text-[14px] leading-[1.65] text-secondary">
        {{
          isZh
            ? "统一按钮层级（默认纸面、浓墨主操作、静默文字、图标与编辑器工具条），配合 useInkIndicator 驱动的水墨滑行底线与填充指示器。"
            : "Unified button hierarchy across default paper, solid ink primary, quiet inline actions, icon controls, and editor toolbars, paired with spring-driven InkIndicator tracks."
        }}
      </p>
    </header>

    <!-- Button Variants & States -->
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div class="grid gap-4 content-start p-4 border border-hairline rounded-card">
        <div class="flex items-center justify-between gap-2">
          <h3 class="font-serif text-[18px] font-reading-semibold text-ink">Button</h3>
          <span class="font-mono text-[11px] text-metadata">default · primary · quiet · icon</span>
        </div>

        <div class="flex flex-wrap items-center gap-2.5">
          <Button variant="primary">
            <Icon :icon="Send" :size="14" />
            <span>{{ isZh ? "刊发文章" : "Publish Essay" }}</span>
          </Button>
          <Button variant="default">
            <span>{{ isZh ? "保存修订" : "Save Revision" }}</span>
          </Button>
          <Button variant="quiet">
            <span>{{ isZh ? "历史快照" : "View Snapshots" }}</span>
          </Button>
          <Button variant="icon" :aria-label="isZh ? '灵感标记' : 'Highlight'">
            <Icon :icon="Sparkles" :size="15" />
          </Button>
        </div>

        <div class="flex flex-wrap items-center gap-2.5 pt-2 border-t border-hairline">
          <Button variant="primary" tone="error">
            <Icon :icon="Trash2" :size="14" />
            <span>{{ isZh ? "永久销毁" : "Delete Permanently" }}</span>
          </Button>
          <Button variant="default" tone="error">
            <span>{{ isZh ? "撤回稿件" : "Withdraw Post" }}</span>
          </Button>
          <Button variant="quiet" tone="error">
            <span>{{ isZh ? "放弃更改" : "Discard Draft" }}</span>
          </Button>
          <Button busy variant="primary">
            <span>{{ isZh ? "正在落墨…" : "Persisting…" }}</span>
          </Button>
          <Button :busy="simulatedBusy" @click="triggerBusyDemo">
            <span>{{ isZh ? "点击测试 Busy" : "Click Busy Demo" }}</span>
          </Button>
          <Button disabled>
            <span>{{ isZh ? "禁用态" : "Disabled" }}</span>
          </Button>
        </div>
      </div>

      <!-- IconButton, EditorToolButton, LinkButton & Kbd -->
      <div class="grid gap-4 content-start p-4 border border-hairline rounded-card">
        <div class="flex items-center justify-between gap-2">
          <h3 class="font-serif text-[18px] font-reading-semibold text-ink">
            IconButton · EditorToolButton · LinkButton · Kbd
          </h3>
        </div>

        <div class="flex flex-wrap items-center gap-3">
          <div class="inline-flex items-center gap-1 p-1 border border-hairline rounded-control">
            <IconButton
              :label="isZh ? '书签收藏' : 'Bookmark'"
              :tooltip="isZh ? '书签收藏 (⌘D)' : 'Toggle Bookmark (⌘D)'"
              :pressed="bookmarked"
              @click="bookmarked = !bookmarked"
            >
              <Icon :icon="Bookmark" :size="15" />
            </IconButton>
            <IconButton
              :label="isZh ? '新窗口预览' : 'Open Preview'"
              :tooltip="isZh ? '紧凑图标按钮 (sm)' : 'Small IconButton (sm)'"
              size="sm"
            >
              <Icon :icon="ExternalLink" :size="14" />
            </IconButton>
            <IconButton :label="isZh ? '移除条目' : 'Remove Item'" tone="error">
              <Icon :icon="Trash2" :size="15" />
            </IconButton>
            <IconButton :label="isZh ? '已锁定' : 'Locked'" disabled>
              <Icon :icon="Sparkles" :size="15" />
            </IconButton>
          </div>

          <!-- EditorToolButton Strip -->
          <div
            role="toolbar"
            :aria-label="isZh ? '排版格式工具条' : 'Formatting Toolbar'"
            class="inline-flex items-center gap-0.5 p-1 border border-hairline rounded-control bg-paper"
          >
            <EditorToolButton
              :label="isZh ? '加粗' : 'Bold'"
              shortcut="⌘B"
              :pressed="activeTools.bold"
              @click="toggleTool('bold')"
            >
              <Icon :icon="Bold" :size="15" />
            </EditorToolButton>
            <EditorToolButton
              :label="isZh ? '斜体' : 'Italic'"
              shortcut="⌘I"
              :pressed="activeTools.italic"
              @click="toggleTool('italic')"
            >
              <Icon :icon="Italic" :size="15" />
            </EditorToolButton>
            <EditorToolButton
              :label="isZh ? '行内代码' : 'Inline Code'"
              shortcut="⌘E"
              :pressed="activeTools.code"
              @click="toggleTool('code')"
            >
              <Icon :icon="Code" :size="15" />
            </EditorToolButton>
            <EditorToolButton
              :label="isZh ? '引文块' : 'Blockquote'"
              shortcut="⇧⌘B"
              :pressed="activeTools.quote"
              @click="toggleTool('quote')"
            >
              <Icon :icon="Quote" :size="15" />
            </EditorToolButton>
            <EditorToolButton
              :label="isZh ? '清除格式' : 'Clear Formatting'"
              tone="error"
              @click="clearTools"
            >
              <Icon :icon="Eraser" :size="15" />
            </EditorToolButton>
          </div>
        </div>

        <div
          class="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-hairline"
        >
          <div class="flex flex-wrap items-center gap-2">
            <LinkButton href="#forms" variant="default">
              <span>{{ isZh ? "跳至表单章节" : "Jump to Controls" }}</span>
            </LinkButton>
            <LinkButton href="/" variant="quiet" external>
              <span>{{ isZh ? "返回读者首页" : "Public Home" }}</span>
              <Icon :icon="ArrowUpRight" :size="14" />
            </LinkButton>
          </div>

          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-[12px] text-metadata">{{ isZh ? "快捷键：" : "Shortcuts:" }}</span>
            <Kbd>⌘K</Kbd>
            <Kbd>⇧⌘P</Kbd>
            <Kbd>Esc</Kbd>
            <Kbd>↵</Kbd>
          </div>
        </div>
      </div>
    </div>

    <!-- FilterTabs (underline) & SegmentedControl (fill) -->
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div class="grid gap-3 content-start p-4 border border-hairline rounded-card">
        <div class="flex items-center justify-between gap-2">
          <h3 class="font-serif text-[18px] font-reading-semibold text-ink">
            FilterTabs · InkIndicator (underline)
          </h3>
          <span class="font-mono text-[12px] text-metadata tabular-nums">
            active="{{ activeFilter }}"
          </span>
        </div>
        <FilterTabs
          v-model="activeFilter"
          group-id="gallery-filter-tabs"
          :label="isZh ? '稿件状态筛选' : 'Manuscript Status Filter'"
          :options="filterOptions"
        />
        <p class="text-[13px] text-secondary">
          {{
            isZh
              ? "点击上方标签观察底部 1px 浓墨标尺通过阻尼弹簧 (springTo) 平滑追随。"
              : "Click tabs above to observe the 1px ink underline gliding via damped spring physics."
          }}
        </p>
      </div>

      <div class="grid gap-3 content-start p-4 border border-hairline rounded-card">
        <div class="flex items-center justify-between gap-2">
          <h3 class="font-serif text-[18px] font-reading-semibold text-ink">
            SegmentedControl · InkIndicator (fill)
          </h3>
          <span class="font-mono text-[12px] text-metadata tabular-nums">
            active="{{ activeDensity }}"
          </span>
        </div>
        <SegmentedControl
          v-model="activeDensity"
          group-id="gallery-segmented-density"
          :label="isZh ? '视图排版密度' : 'Editorial Density Mode'"
          :options="densityOptions"
        />
        <p class="text-[13px] text-secondary">
          {{
            isZh
              ? "填充模式将 --inset 底纹作为滑动衬块，保持边框清晰且无系统原生高亮残留。"
              : "Fill mode glides an --inset paper wash pill behind the active segment with crisp --control-edge framing."
          }}
        </p>
      </div>
    </div>
  </section>
</template>
