<script setup lang="ts">
import {
  Bell,
  Copy,
  Eye,
  FileText,
  Layers,
  PanelRightOpen,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "@lucide/vue";
import { computed, ref } from "vue";
import type { Locale } from "#shared/i18n";
import {
  ActionMenu,
  type ActionMenuEntry,
  Button,
  ConfirmDialog,
  DatePicker,
  DateTimePicker,
  Dialog,
  FeedbackNote,
  Field,
  Icon,
  IconButton,
  Popover,
  Select,
  type SelectOption,
  Stamp,
  Switch,
  Tooltip,
} from "~/components/ui";
import { useToastStore } from "~/stores/toast";

const props = defineProps<{
  locale: Locale;
}>();

const isZh = computed(() => props.locale === "zh-CN");
const toastStore = useToastStore();

const popoverBaselineGrid = ref(true);

function triggerToast(kind: "neutral" | "info" | "success" | "warning" | "error") {
  if (kind === "neutral") {
    toastStore.toast(
      isZh.value ? "墨迹已落纸：草稿自动保存于 17:45" : "Ink settled: draft auto-saved at 17:45",
    );
    return;
  }
  const messages = {
    info: isZh.value ? "正在同步字体分片元数据…" : "Synchronizing font subset metadata…",
    success: isZh.value ? "文章已刊发并刷新静态缓存。" : "Essay published and cache invalidated.",
    warning: isZh.value
      ? "检测到另一标签页有更新的草稿修订。"
      : "Newer draft revision detected in another tab.",
    error: isZh.value
      ? "对象存储连接超时，请检查端点凭证后重试（可手动关闭）。"
      : "Object storage probe timed out; verify credentials (dismissible).",
  } as const;
  toastStore.toast(messages[kind], kind);
}

const lastMenuAction = ref<string>("—");
const actionItems = computed<readonly ActionMenuEntry[]>(() => [
  {
    id: "preview",
    label: isZh.value ? "阅读态预览" : "Reader Preview",
    meta: "⌘P",
    icon: Eye,
    onSelect: () => {
      lastMenuAction.value = "preview";
      toastStore.toast(isZh.value ? "已打开阅读态预览" : "Opened reader preview", "info");
    },
  },
  {
    id: "duplicate",
    label: isZh.value ? "复制为新草稿" : "Duplicate as Draft",
    meta: "⇧⌘D",
    icon: Copy,
    onSelect: () => {
      lastMenuAction.value = "duplicate";
      toastStore.toast(isZh.value ? "已创建草稿副本" : "Created draft copy", "success");
    },
  },
  {
    id: "export-locked",
    label: isZh.value ? "导出加密印本（只读）" : "Export Locked Folio",
    icon: FileText,
    disabled: true,
  },
  {
    id: "sep-1",
    type: "separator",
  },
  {
    id: "delete",
    label: isZh.value ? "移入废纸篓…" : "Move to Trash…",
    meta: "⌫",
    icon: Trash2,
    tone: "error",
    onSelect: () => {
      lastMenuAction.value = "delete";
      destructiveConfirmOpen.value = true;
    },
  },
]);

const standardConfirmOpen = ref(false);
const destructiveConfirmOpen = ref(false);
const confirmBusy = ref(false);

function handleConfirmAction(kind: "standard" | "destructive") {
  confirmBusy.value = true;
  setTimeout(() => {
    confirmBusy.value = false;
    if (kind === "standard") {
      standardConfirmOpen.value = false;
      toastStore.toast(isZh.value ? "排期已确认生效" : "Publication schedule confirmed", "success");
    } else {
      destructiveConfirmOpen.value = false;
      toastStore.toast(isZh.value ? "手稿已永久移除" : "Manuscript permanently deleted", "warning");
    }
  }, 360);
}

// Nested Reka Dialog (both modal & drawer variants) with Select, DateTimePicker, DatePicker & Tooltip inside
const overlaySheetOpen = ref(false);
const overlaySheetVariant = ref<"dialog" | "drawer">("dialog");
const nestedVisibility = ref<string | null>("scheduled");
const nestedPublishAt = ref("2026-12-31T21:15");
const nestedArchiveDate = ref("2027-01-15");

const nestedVisibilityOptions = computed<readonly SelectOption<string>[]>(() => [
  {
    value: "public",
    label: isZh.value ? "公开刊发 · Public Stream" : "Public Stream",
  },
  {
    value: "scheduled",
    label: isZh.value ? "定时排期刊出 · Scheduled Release" : "Scheduled Release",
  },
  {
    value: "unlisted",
    label: isZh.value ? "仅凭链接访问 · Unlisted Folio" : "Unlisted Direct Link",
  },
  {
    value: "private",
    label: isZh.value ? "私密手稿 · Private Desk Only" : "Private Desk Only",
  },
]);

function openNestedSheet(variant: "dialog" | "drawer") {
  overlaySheetVariant.value = variant;
  overlaySheetOpen.value = true;
}
</script>

<template>
  <section id="overlays" class="grid gap-8 pt-8 border-t border-hairline">
    <header class="grid gap-2 max-w-[68ch]">
      <div class="flex items-center gap-2">
        <Stamp density="compact" nowrap>04</Stamp>
        <span class="font-mono text-[12px] text-metadata uppercase tracking-[0.08em]">
          Stamps, Feedback &amp; Reka Overlay Primitives
        </span>
      </div>
      <h2 class="font-serif text-[26px] leading-[1.35] font-reading-semibold text-ink">
        {{
          isZh
            ? "印章、反馈批注与分层 Portal 浮层 (Reka Overlays)"
            : "Stamps, Feedback Notes & Layered Reka Overlays"
        }}
      </h2>
      <p class="text-[14px] leading-[1.65] text-secondary">
        {{
          isZh
            ? "Dialog、ConfirmDialog (AlertDialog)、Popover、ActionMenu (DropdownMenu)、Tooltip 与 ToastViewport 统一构建于 Reka UI Portal 与 tailwind-variants (tv) 之上，通过 --z-dialog (35) < --z-popover (40) < --z-toast (45) 实现零跃迁叠放与逐级 Escape 收起。"
            : "Dialog, ConfirmDialog (AlertDialog), Popover, ActionMenu (DropdownMenu), Tooltip, and ToastViewport share Reka UI Portals and tailwind-variants (tv), stacking cleanly via --z-dialog (35) < --z-popover (40) < --z-toast (45) with layered Escape dismissal."
        }}
      </p>
    </header>

    <!-- Stamps & FeedbackNotes -->
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div class="grid gap-4 content-start p-4 border border-hairline rounded-card">
        <h3 class="font-serif text-[18px] font-reading-semibold text-ink">Stamp</h3>
        <div class="flex flex-wrap items-center gap-2">
          <Stamp>{{ isZh ? "未分类印记" : "Neutral Stamp" }}</Stamp>
          <Stamp tone="info">{{ isZh ? "定时排期" : "Scheduled" }}</Stamp>
          <Stamp tone="success">{{ isZh ? "已刊发" : "Published" }}</Stamp>
          <Stamp tone="warning">{{ isZh ? "待审书信" : "Pending Review" }}</Stamp>
          <Stamp tone="error">{{ isZh ? "校验异常" : "Sync Failed" }}</Stamp>
        </div>
        <div class="flex flex-wrap items-center gap-2 pt-2 border-t border-hairline">
          <span class="font-mono text-[11px] text-metadata">compact / iconless:</span>
          <Stamp density="compact">v0.4.2</Stamp>
          <Stamp tone="info" density="compact" :show-icon="false">24h UTC+8</Stamp>
          <Stamp tone="success" density="compact">WCAG AA</Stamp>
          <Stamp tone="warning" density="compact">Draft #12</Stamp>
          <Stamp tone="error" density="compact">Locked</Stamp>
        </div>
      </div>

      <div class="grid gap-3 content-start p-4 border border-hairline rounded-card">
        <h3 class="font-serif text-[18px] font-reading-semibold text-ink">
          FeedbackNote (Neutral + 4 Semantic Tones)
        </h3>
        <div class="grid gap-2">
          <FeedbackNote>
            {{
              isZh
                ? "中性纸槽批注：用于静默说明或无倾向性的归档上下文。"
                : "Neutral inset note: quiet archival context without status urgency."
            }}
          </FeedbackNote>
          <FeedbackNote tone="info">
            {{
              isZh
                ? "信息 (Info)：自定义字体已缓存，首次渲染自动注入 preload 链接。"
                : "Info: Custom reading font cached with automatic SSR preload headers."
            }}
          </FeedbackNote>
          <FeedbackNote tone="success">
            {{
              isZh
                ? "成功 (Success)：数据库迁移与全文索引校验全部通过。"
                : "Success: Database schema migrations and search index verified."
            }}
          </FeedbackNote>
          <FeedbackNote tone="warning">
            {{
              isZh
                ? "警示 (Warning)：当前有 3 封新读者来信等待编辑台审阅。"
                : "Warning: 3 incoming reader letters are awaiting moderation."
            }}
          </FeedbackNote>
          <FeedbackNote tone="error">
            {{
              isZh
                ? "错误 (Error)：S3 存储桶写入被拒绝，请核对访问密钥权限。"
                : "Error: Storage bucket rejected write probe; check access key permissions."
            }}
          </FeedbackNote>
        </div>
      </div>
    </div>

    <!-- Tooltip, Popover, ActionMenu, ConfirmDialog & ToastViewport -->
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div class="grid gap-4 content-start p-4 border border-hairline rounded-card">
        <h3 class="font-serif text-[18px] font-reading-semibold text-ink">
          Tooltip · Popover · ActionMenu (DropdownMenu)
        </h3>

        <div class="flex flex-wrap items-center gap-2.5">
          <Tooltip
            :content="isZh ? '立即保存手稿修订' : 'Save manuscript revision'"
            shortcut="⌘S"
            :delay="120"
          >
            <Button variant="default">
              <span>{{ isZh ? "悬停预览 Tooltip (Top)" : "Hover Tooltip (Top)" }}</span>
            </Button>
          </Tooltip>

          <Tooltip
            :content="isZh ? '底部方向弹出提示' : 'Bottom-aligned paper tooltip'"
            shortcut="⌘/"
            side="bottom"
            :delay="120"
          >
            <Button variant="default">
              <span>{{ isZh ? "底部 Tooltip" : "Bottom Tooltip" }}</span>
            </Button>
          </Tooltip>

          <IconButton
            :label="isZh ? '版面参数预设' : 'Typography Presets'"
            :tooltip="isZh ? '图标按钮 Reka Tooltip' : 'IconButton Reka Tooltip'"
            shortcut="⌘,"
          >
            <Icon :icon="SlidersHorizontal" :size="15" />
          </IconButton>

          <Popover align="start">
            <template #trigger>
              <Button variant="default" data-testid="gallery-popover-trigger">
                <Icon :icon="SlidersHorizontal" :size="14" />
                <span>{{ isZh ? "版面批注浮层 (Popover)" : "Inspector Popover" }}</span>
              </Button>
            </template>
            <template #default="{ close }">
              <div class="grid w-[min(280px,calc(100vw-32px))] gap-3 p-3">
                <div class="grid gap-1">
                  <span class="font-serif text-[15px] font-reading-semibold text-ink">
                    {{ isZh ? "阅读排印检查器" : "Reading Grid Inspector" }}
                  </span>
                  <p class="text-[12.5px] leading-[1.55] text-secondary">
                    {{
                      isZh
                        ? "非模态 Reka Popover (--z-popover: 40)，支持碰撞避让、键盘环游与 Escape 收起。"
                        : "Non-modal Reka Popover (--z-popover: 40) with collision avoidance and Escape dismissal."
                    }}
                  </p>
                </div>
                <Switch
                  v-model="popoverBaselineGrid"
                  :label="isZh ? '显示基线标尺' : 'Show Baseline Grid'"
                />
                <div class="flex items-center justify-between gap-2 border-t border-hairline pt-2">
                  <span class="font-mono text-[11px] text-metadata tabular-nums">
                    grid={{ popoverBaselineGrid ? "on" : "off" }}
                  </span>
                  <Button variant="quiet" @click="close">
                    <span>{{ isZh ? "收起" : "Close" }}</span>
                  </Button>
                </div>
              </div>
            </template>
          </Popover>

          <ActionMenu
            :label="isZh ? '稿件更多操作' : 'Manuscript Actions'"
            trigger-variant="button"
            :items="actionItems"
          >
            <template #trigger>
              <span>{{ isZh ? "操作菜单 ActionMenu" : "ActionMenu" }}</span>
            </template>
          </ActionMenu>

          <ActionMenu :label="isZh ? '更多图标操作' : 'More Icon Actions'" :items="actionItems" />
        </div>

        <p class="font-mono text-[12px] text-metadata tabular-nums">
          {{ isZh ? "最近触发菜单项：" : "Last ActionMenu selection:" }} {{ lastMenuAction }}
        </p>
      </div>

      <div class="grid gap-4 content-start p-4 border border-hairline rounded-card">
        <h3 class="font-serif text-[18px] font-reading-semibold text-ink">
          ToastViewport (Toast) &amp; ConfirmDialog (AlertDialog)
        </h3>

        <div class="flex flex-wrap items-center gap-2">
          <Button variant="default" @click="triggerToast('neutral')">
            <Icon :icon="Bell" :size="14" />
            <span>{{ isZh ? "浓墨通知" : "Ink Toast" }}</span>
          </Button>
          <Button variant="default" @click="triggerToast('info')">
            <span>Info Toast</span>
          </Button>
          <Button variant="default" @click="triggerToast('success')">
            <span>Success Toast</span>
          </Button>
          <Button variant="default" @click="triggerToast('warning')">
            <span>Warning Toast</span>
          </Button>
          <Button variant="default" tone="error" @click="triggerToast('error')">
            <span>Error Toast</span>
          </Button>
        </div>

        <div class="flex flex-wrap items-center gap-2.5 pt-2 border-t border-hairline">
          <Button variant="default" @click="standardConfirmOpen = true">
            <span>{{ isZh ? "常规确认框 (ConfirmDialog)" : "Open ConfirmDialog" }}</span>
          </Button>
          <Button variant="default" tone="error" @click="destructiveConfirmOpen = true">
            <Icon :icon="Trash2" :size="14" />
            <span>{{ isZh ? "破坏性确认框 (Destructive)" : "Destructive ConfirmDialog" }}</span>
          </Button>
        </div>
      </div>
    </div>

    <!-- Flagship Nested <Dialog> (Modal & Drawer) Portal Stack Playground -->
    <div class="grid gap-4 p-5 border border-(--control-edge) rounded-card bg-inset/40">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div class="grid gap-1.5 max-w-[64ch]">
          <div class="flex flex-wrap items-center gap-2">
            <Stamp tone="info" density="compact" nowrap>Layered Portal Verification</Stamp>
            <span class="font-mono text-[12px] text-metadata">
              &lt;Dialog&gt; (35) &lt; (&lt;Select&gt; + &lt;DateTimePicker&gt; + &lt;Tooltip&gt;)
              (40) &lt; &lt;ToastViewport&gt; (45)
            </span>
          </div>
          <h3 class="font-serif text-[20px] font-reading-semibold text-ink">
            {{
              isZh
                ? "嵌套模态框与侧边抽屉实验室 (Modal & Drawer Portal Stack)"
                : "Interactive Nested Dialog & Drawer Portal Playground"
            }}
          </h3>
          <p class="text-[13px] leading-[1.65] text-secondary">
            {{
              isZh
                ? "点击打开居中模态框 (Modal) 或贴边抽屉 (Drawer)，在内部展开 Select、DateTimePicker、DatePicker、Tooltip 或触发 Toast：子浮层按语义层级叠放于模态层之上，首次按 Escape 仅收起子浮层，再次按 Escape 才关闭对话框并归还焦点。"
                : "Open either the centered Modal or right-edge Drawer below and interact with nested Select, DateTimePicker, DatePicker, Tooltip, and Toast: child portals stack above --z-dialog, pressing Escape closes the active popper first, and the second Escape closes the dialog and restores trigger focus."
            }}
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2.5">
          <Button
            variant="primary"
            data-testid="open-nested-modal"
            @click="openNestedSheet('dialog')"
          >
            <Icon :icon="Layers" :size="15" />
            <span>{{ isZh ? "打开嵌套模态框 (Modal)" : "Open Nested Modal" }}</span>
          </Button>
          <Button
            variant="default"
            data-testid="open-nested-drawer"
            @click="openNestedSheet('drawer')"
          >
            <Icon :icon="PanelRightOpen" :size="15" />
            <span>{{ isZh ? "打开嵌套抽屉 (Drawer)" : "Open Nested Drawer" }}</span>
          </Button>
        </div>
      </div>

      <div
        class="flex flex-wrap items-center gap-4 font-mono text-[12px] text-metadata tabular-nums"
      >
        <span>visibility="{{ nestedVisibility ?? "null" }}"</span>
        <span>publishAt="{{ nestedPublishAt || "∅" }}"</span>
        <span>archiveDate="{{ nestedArchiveDate || "∅" }}"</span>
      </div>
    </div>

    <!-- ConfirmDialog instances -->
    <ConfirmDialog
      :open="standardConfirmOpen"
      :title="isZh ? '确认刊发排期' : 'Confirm Publication Schedule'"
      :message="
        isZh
          ? '手稿将于选定时间自动转为公开状态并更新 RSS 订阅源。'
          : 'This manuscript will automatically publish at the scheduled local timestamp and refresh syndication feeds.'
      "
      :busy="confirmBusy"
      @close="standardConfirmOpen = false"
      @confirm="handleConfirmAction('standard')"
    />

    <ConfirmDialog
      :open="destructiveConfirmOpen"
      destructive
      :title="isZh ? '永久销毁此手稿？' : 'Permanently Delete Manuscript?'"
      :message="
        isZh
          ? '此操作无法撤销，所有关联的历史修订快照与评论索引将一并移除。'
          : 'This action cannot be undone. All associated revision snapshots and letter threads will be removed.'
      "
      :confirm-label="isZh ? '确认永久销毁' : 'Delete Permanently'"
      :busy="confirmBusy"
      @close="destructiveConfirmOpen = false"
      @confirm="handleConfirmAction('destructive')"
    />

    <!-- Nested Reka Dialog (Modal & Drawer) -->
    <Dialog
      id="gallery-nested-top-layer-dialog"
      :open="overlaySheetOpen"
      :variant="overlaySheetVariant"
      :title="
        overlaySheetVariant === 'dialog'
          ? isZh
            ? '模态排期设定 (Reka Dialog)'
            : 'Publication Schedule Sheet (Modal)'
          : isZh
            ? '侧栏排期抽屉 (Reka Drawer)'
            : 'Publication Schedule Drawer'
      "
      :feedback="{
        tone: 'info',
        message: isZh
          ? '此对话框内的 Select、DateTimePicker、Tooltip 与 Toast 按语义层级 (--z-dialog < --z-popover < --z-toast) 叠放。'
          : 'Select, DateTimePicker, Tooltip, and Toast stack cleanly above this sheet via semantic z-index tokens.',
      }"
      @close="overlaySheetOpen = false"
    >
      <div class="grid gap-4 content-start">
        <Field
          :label="isZh ? '刊发可见范围 (Nested Select)' : 'Visibility Scope (Nested Select)'"
          html-for="nested-dialog-select"
          :hint="
            isZh
              ? '展开下拉列表后按一次 Escape：仅关闭列表，对话框保持开启。'
              : 'Open dropdown and press Escape once: only the menu closes while the Dialog remains open.'
          "
        >
          <Select
            id="nested-dialog-select"
            v-model="nestedVisibility"
            data-testid="nested-dialog-select"
            :options="nestedVisibilityOptions"
            :empty-label="isZh ? '暂不设定 (继承站点默认)' : 'Unset (Inherit Site Default)'"
          />
        </Field>

        <Field
          :label="
            isZh
              ? '24h 本地刊发时刻 (Nested DateTimePicker)'
              : '24h Local Publish Timestamp (Nested DateTimePicker)'
          "
          html-for="nested-dialog-datetime"
          :hint="`Model: ${nestedPublishAt || '∅'}`"
        >
          <DateTimePicker
            id="nested-dialog-datetime"
            v-model="nestedPublishAt"
            data-testid="nested-dialog-datetime"
            clearable
          />
        </Field>

        <Field
          :label="
            isZh ? '归档复核日期 (Nested DatePicker)' : 'Archival Review Date (Nested DatePicker)'
          "
          html-for="nested-dialog-date"
        >
          <DatePicker id="nested-dialog-date" v-model="nestedArchiveDate" clearable />
        </Field>

        <div
          class="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-hairline"
        >
          <div class="flex flex-wrap items-center gap-2">
            <Tooltip
              :content="
                isZh
                  ? '模态框内的 Reka Tooltip (--z-popover: 40 > --z-dialog: 35)'
                  : 'Nested Reka Tooltip (--z-popover: 40 > --z-dialog: 35)'
              "
              shortcut="⌘⇧T"
              :delay="80"
            >
              <Button variant="default" data-testid="nested-dialog-tooltip-trigger">
                <Icon :icon="Sparkles" :size="14" />
                <span>{{ isZh ? "悬停检验嵌套 Tooltip" : "Hover Nested Tooltip" }}</span>
              </Button>
            </Tooltip>

            <Button
              variant="quiet"
              @click="
                toastStore.toast(
                  isZh
                    ? 'Toast (--z-toast: 45) 始终浮于模态框与下拉层之上，点击不会误关对话框。'
                    : 'Toast (--z-toast: 45) floats above open dialogs without triggering outside-dismiss!',
                  'success',
                )
              "
            >
              <span>{{ isZh ? "触发分层 Toast" : "Fire Layered Toast" }}</span>
            </Button>
          </div>

          <Button variant="primary" @click="overlaySheetOpen = false">
            <span>{{ isZh ? "完成并收起" : "Done" }}</span>
          </Button>
        </div>
      </div>
    </Dialog>
  </section>
</template>
