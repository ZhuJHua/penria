<script setup lang="ts">
import { AtSign, Check, RotateCcw } from "@lucide/vue";
import { computed, ref } from "vue";
import type { Locale } from "#shared/i18n";
import {
  Button,
  Checkbox,
  Checkline,
  DatePicker,
  DateTimePicker,
  Field,
  FieldLine,
  FilePicker,
  FormGroup,
  Icon,
  Input,
  NumberInput,
  PasswordInput,
  RadioGroup,
  type RadioOption,
  SearchInput,
  Select,
  type SelectOption,
  Stamp,
  Switch,
  Textarea,
} from "~/components/ui";

const props = defineProps<{
  locale: Locale;
}>();

const isZh = computed(() => props.locale === "zh-CN");

const titleText = ref("论数字排印中的纸墨呼吸");
const slugPart = ref("paper-and-ink-typography");
const compactNote = ref("v0.4.2-rc1");
const invalidSlug = ref("Invalid Space & Uppercase!");
const secretPassphrase = ref("penria-editorial-desk-2026");
const searchQuery = ref("Typography");
const searchClears = ref(0);

const autosizeBody = ref(
  "纸墨设计体系强调克制：所有表单控件均消除浏览器默认发光环与系统原生下拉框，通过统一的 --control-edge 描边与 Reka UI 无障碍原语保证跨平台一致性。",
);
const monoSnippet = ref(`---
title: "Paper & Ink Specimen"
lang: "zh-CN"
---`);

const revisionLimit = ref<number | null>(25);
const offsetDelta = ref<number | null>(-5);

const pickedFiles = ref<{ name: string; sizeKb: string }[]>([]);
function handleFilesSelected(files: File[]) {
  pickedFiles.value = files.map((file) => ({
    name: file.name,
    sizeKb: `${Math.max(0.1, file.size / 1024).toFixed(1)} KB`,
  }));
}

const selectedCategory = ref<string | null>("essays-typography");
const categoryOptions = computed<readonly SelectOption<string>[]>(() => [
  {
    value: "essays-typography",
    label: isZh.value ? "排印随笔 · Typography & Grid" : "Typography & Editorial Grid",
  },
  {
    value: "archival-systems",
    label: isZh.value
      ? "长卷文献与多语种混排系统工程考察记录 (长选项截断验证)"
      : "Archival Publishing & Multilingual Typesetting Engineering Notes (Long Option)",
  },
  {
    value: "field-notes",
    label: isZh.value ? "田野札记 · Field Notes" : "Field Notes & Sketches",
  },
  {
    value: "private-folio",
    label: isZh.value ? "内刊归档（不可选）" : "Restricted Folio (Disabled)",
    disabled: true,
  },
]);

const startedDate = ref("2026-04-12");
const scheduledDateTime = ref("2026-12-31T20:30");
const narrowDateTime = ref("2026-12-31T14:30");
const invalidSelectCategory = ref<string | null>(null);
const invalidDate = ref("");
const invalidNumber = ref<number | null>(999);

const rssFullText = ref(true);
const gravatarEnabled = ref(false);
const lockedSwitch = ref(true);

const childChecks = ref({
  rss: true,
  sitemap: false,
  searchIndex: true,
});

const allChildrenChecked = computed(
  () => childChecks.value.rss && childChecks.value.sitemap && childChecks.value.searchIndex,
);
const someChildrenChecked = computed(
  () =>
    (childChecks.value.rss || childChecks.value.sitemap || childChecks.value.searchIndex) &&
    !allChildrenChecked.value,
);

function toggleAllChildren(next: boolean) {
  childChecks.value = { rss: next, sitemap: next, searchIndex: next };
}

type ModerationPolicy = "first-time" | "always" | "none";
const moderation = ref<ModerationPolicy>("first-time");
const moderationCardOptions = computed<readonly RadioOption<ModerationPolicy>[]>(() => [
  {
    value: "first-time",
    label: isZh.value ? "首次读者审阅" : "First-Time Visitors",
    description: isZh.value
      ? "曾获批准的读者后续来信直接刊出，兼顾秩序与即时交流。"
      : "Hold first letters for review; trusted readers publish immediately.",
  },
  {
    value: "always",
    label: isZh.value ? "全部人工审阅" : "Moderate Every Letter",
    description: isZh.value
      ? "每封读者来信均进入书信审阅队列，适合严谨专栏。"
      : "Queue every incoming letter in the editorial desk before publication.",
  },
  {
    value: "none",
    label: isZh.value ? "直接公开（已关闭）" : "Publish Immediately (Disabled)",
    description: isZh.value
      ? "仅在开启 Turnstile 验证时允许启用。"
      : "Disabled unless anti-spam verification is active.",
    disabled: true,
  },
]);

type CodeThemeChoice = "vitesse" | "github" | "rose-pine";
const codeTheme = ref<CodeThemeChoice>("vitesse");
const inlineRadioOptions = computed<readonly RadioOption<CodeThemeChoice>[]>(() => [
  { value: "vitesse", label: "Vitesse Ink" },
  { value: "github", label: "GitHub Paper" },
  { value: "rose-pine", label: "Rosé Pine Dawn" },
]);
</script>

<template>
  <section id="forms" class="grid gap-8 pt-8 border-t border-hairline">
    <header class="grid gap-2 max-w-[68ch]">
      <div class="flex items-center gap-2">
        <Stamp density="compact" nowrap>03</Stamp>
        <span class="font-mono text-[12px] text-metadata uppercase tracking-[0.08em]">
          Paper Controls &amp; Forms
        </span>
      </div>
      <h2 class="font-serif text-[26px] leading-[1.35] font-reading-semibold text-ink">
        {{ isZh ? "纸面表单控件与复合选择器" : "Paper Form Controls & Pickers" }}
      </h2>
      <p class="text-[14px] leading-[1.65] text-secondary">
        {{
          isZh
            ? "彻底告别浏览器原生下拉框、日期控件与数值微调器：全部控件共享 42px 标准高度（紧凑态 36px）、2px 切角与 ≥ 3:1 描边对比度。"
            : "Zero native OS selects, date pickers, or spinbuttons: every control shares 42px standard rhythm (36px compact), 2px corners, and ≥ 3:1 border contrast."
        }}
      </p>
    </header>

    <!-- Text Inputs, Affixes, Password, Search & FieldLine -->
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 p-5 border border-hairline rounded-card">
      <FormGroup
        :legend="isZh ? '文本输入与前后缀插槽' : 'Text Inputs, Affixes & Validation'"
        :description="
          isZh
            ? 'FieldRoot 上下文自动向子控件注入 id、aria-describedby、aria-invalid 与 data-invalid 红线描边。'
            : 'FieldRoot context automatically injects id, aria-describedby, aria-invalid, and data-invalid borders.'
        "
      >
        <Field
          :label="isZh ? '文章标题 (Default Input)' : 'Article Title (Default Input)'"
          html-for="gallery-input-title"
          required
          :hint="
            isZh
              ? '标准 42px 高度，聚焦时边框收紧为 --ink'
              : 'Standard 42px height; border sharpens to --ink on focus'
          "
        >
          <Input v-model="titleText" />
        </Field>

        <Field
          :label="
            isZh ? '固定链接前后缀 (Prefix & Suffix + Monospace)' : 'Permalink Affixes & Monospace'
          "
          html-for="gallery-input-slug"
        >
          <Input v-model="slugPart" monospace>
            <template #prefix>
              <span class="font-mono text-[13px] text-metadata">https://penria.ink/posts/</span>
            </template>
            <template #suffix>
              <span class="font-mono text-[12px] text-metadata">.html</span>
            </template>
          </Input>
        </Field>

        <div class="grid sm:grid-cols-2 gap-3">
          <Field
            :label="isZh ? '紧凑尺寸 (Compact 36px)' : 'Compact Size (36px)'"
            html-for="gallery-input-compact"
          >
            <Input v-model="compactNote" size="compact" monospace>
              <template #prefix>
                <Icon :icon="AtSign" :size="13" />
              </template>
            </Input>
          </Field>

          <Field
            :label="isZh ? '禁用态 (Disabled)' : 'Disabled Input'"
            html-for="gallery-input-disabled"
            disabled
          >
            <Input model-value="readonly-system-token" />
          </Field>
        </div>

        <Field
          :label="isZh ? '校验错误态 (Invalid Input)' : 'Validation Error State'"
          html-for="gallery-input-invalid"
          :error="
            isZh
              ? '路径别名仅允许小写字母、数字与连字符 (-)。'
              : 'Slug may only contain lowercase letters, digits, and hyphens.'
          "
        >
          <Input v-model="invalidSlug" monospace />
        </Field>
      </FormGroup>

      <FormGroup
        :legend="isZh ? '口令、检索、多行文本与行内组合' : 'Password, Search, Textarea & FieldLine'"
        :description="
          isZh
            ? '内置显隐切换、一键清空计数，以及支持自适应增高与等宽源码的 Textarea。'
            : 'Built-in password reveal, clearable search, FieldLine bar, and autosize/monospace Textareas.'
        "
      >
        <Field
          :label="isZh ? '访问口令 (PasswordInput)' : 'Access Passphrase (PasswordInput)'"
          html-for="gallery-password"
        >
          <PasswordInput v-model="secretPassphrase" />
        </Field>

        <Field
          :label="isZh ? '即时检索与 FieldLine (SearchInput)' : 'SearchInput inside FieldLine'"
          html-for="gallery-search"
          :hint="
            isZh ? `已触发清空事件次数：${searchClears}` : `Clear event count: ${searchClears}`
          "
        >
          <FieldLine>
            <SearchInput
              v-model="searchQuery"
              :placeholder="isZh ? '搜索标题、标签或正文…' : 'Search essays, tags, or prose…'"
              @clear="searchClears += 1"
            />
            <Button variant="default" @click="searchQuery = 'Paper & Ink'">
              <Icon :icon="RotateCcw" :size="14" />
              <span>{{ isZh ? "填入示例" : "Fill Sample" }}</span>
            </Button>
          </FieldLine>
        </Field>

        <Field
          :label="
            isZh ? '自适应多行批注 (Textarea autosize)' : 'Editorial Note (Textarea autosize)'
          "
          html-for="gallery-textarea-auto"
        >
          <Textarea v-model="autosizeBody" autosize :rows="2" />
        </Field>

        <Field
          :label="
            isZh ? '等宽源码片段 (Textarea monospace)' : 'Frontmatter Source (Textarea monospace)'
          "
          html-for="gallery-textarea-mono"
        >
          <Textarea v-model="monoSnippet" monospace :rows="3" />
        </Field>
      </FormGroup>
    </div>

    <!-- Select, DatePicker, DateTimePicker, NumberInput & FilePicker -->
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 p-5 border border-hairline rounded-card">
      <FormGroup
        :legend="
          isZh
            ? '选择器与日期时间 (Select / DatePicker / DateTimePicker)'
            : 'Select, DatePicker & 24h DateTimePicker'
        "
        :description="
          isZh
            ? 'Reka UI 浮层统一通过 Portal 挂载至 body，依靠语义化层级令牌 (--z-popover > --z-dialog) 自然叠放于模态框与抽屉之上。'
            : 'Reka UI poppers portal cleanly to document.body and layer above modal sheets via semantic elevation tokens (--z-popover > --z-dialog).'
        "
      >
        <Field
          :label="
            isZh
              ? '专栏分类 (Select with emptyLabel & long option)'
              : 'Editorial Category (Select with emptyLabel)'
          "
          html-for="gallery-select-category"
          :hint="
            isZh
              ? `当前绑定值：${selectedCategory ?? 'null (SELECT_EMPTY_SENTINEL)'}`
              : `Model value: ${selectedCategory ?? 'null (SELECT_EMPTY_SENTINEL)'}`
          "
        >
          <Select
            id="gallery-select-category"
            v-model="selectedCategory"
            :options="categoryOptions"
            :empty-label="isZh ? '未归入专栏 (无分类)' : 'Uncategorized (None)'"
          />
        </Field>

        <div class="grid sm:grid-cols-2 gap-3">
          <Field
            :label="
              isZh ? '创刊日期 (DatePicker clearable)' : 'Started Date (DatePicker clearable)'
            "
            html-for="gallery-date-picker"
            :hint="`YYYY-MM-DD: ${startedDate || '∅'}`"
          >
            <DatePicker
              id="gallery-date-picker"
              v-model="startedDate"
              clearable
              min="2020-01-01"
              max="2030-12-31"
            />
          </Field>

          <Field
            :label="
              isZh ? '定时刊发 (DateTimePicker 24h)' : 'Scheduled Publish (DateTimePicker 24h)'
            "
            html-for="gallery-datetime-picker"
            :hint="`Local 24h: ${scheduledDateTime || '∅'}`"
          >
            <DateTimePicker id="gallery-datetime-picker" v-model="scheduledDateTime" clearable />
          </Field>
        </div>

        <div class="w-[216px] max-w-full">
          <Field
            :label="isZh ? '窄列 216px 排期检验' : 'Narrow 216px DateTimePicker'"
            html-for="gallery-datetime-narrow"
          >
            <DateTimePicker id="gallery-datetime-narrow" v-model="narrowDateTime" clearable />
          </Field>
        </div>
      </FormGroup>

      <FormGroup
        :legend="
          isZh ? '数值步进与文件选取 (NumberInput & FilePicker)' : 'NumberInput Bounds & FilePicker'
        "
        :description="
          isZh
            ? '支持上下界裁剪、负数步进与表格等宽数字对齐；FilePicker 隐藏原生文件框并输出已选清单。'
            : 'Supports min/max clamping, negative steps, tabular numerals, and accessible hidden-input FilePicker.'
        "
      >
        <div class="grid sm:grid-cols-2 gap-3">
          <Field
            :label="isZh ? '修订保留上限 [5, 50]' : 'Revision Retention [5, 50]'"
            html-for="gallery-number-bounded"
            :hint="`value = ${revisionLimit ?? 'null'} (step 5)`"
          >
            <NumberInput
              id="gallery-number-bounded"
              v-model="revisionLimit"
              :min="5"
              :max="50"
              :step="5"
            />
          </Field>

          <Field
            :label="isZh ? '基线微调 [-20, 20] (负数步进)' : 'Baseline Offset [-20, 20] (Negative)'"
            html-for="gallery-number-negative"
            :hint="`value = ${offsetDelta ?? 'null'} (step 2.5)`"
          >
            <NumberInput
              id="gallery-number-negative"
              v-model="offsetDelta"
              :min="-20"
              :max="20"
              :step="2.5"
              :decrement-label="isZh ? '减小偏移' : 'Decrease offset'"
              :increment-label="isZh ? '增大偏移' : 'Increase offset'"
            />
          </Field>
        </div>

        <Field
          :label="isZh ? '附件与字体上传 (FilePicker)' : 'Manuscript Assets (FilePicker)'"
          :hint="
            isZh
              ? '支持多文件选取并在触发后自动重置 input value，便于重复选择同一文件。'
              : 'Supports multiple selection and auto-resets input value so re-selecting the same file fires cleanly.'
          "
        >
          <div class="flex flex-wrap items-center gap-2.5">
            <FilePicker
              multiple
              accept="image/*,.woff2,.md"
              :label="isZh ? '选择纸面素材…' : 'Choose Assets…'"
              @select="handleFilesSelected"
            />
            <Button v-if="pickedFiles.length > 0" variant="quiet" @click="pickedFiles = []">
              {{ isZh ? "清空记录" : "Clear List" }}
            </Button>
          </div>
          <ul
            v-if="pickedFiles.length > 0"
            class="mt-1 grid gap-1 text-[13px] text-secondary font-mono tabular-nums"
          >
            <li v-for="file in pickedFiles" :key="file.name" class="flex items-center gap-1.5">
              <Icon :icon="Check" :size="13" class="text-ink" />
              <span>{{ file.name }}</span>
              <span class="text-metadata">({{ file.sizeKb }})</span>
            </li>
          </ul>
        </Field>

        <div class="grid sm:grid-cols-3 gap-3 pt-3 border-t border-hairline">
          <Field
            :label="isZh ? 'Select 错误态' : 'Invalid Select'"
            html-for="gallery-select-invalid"
            :error="isZh ? '请选择目标专栏。' : 'Select a target category.'"
          >
            <Select
              id="gallery-select-invalid"
              v-model="invalidSelectCategory"
              :options="categoryOptions"
              :empty-label="isZh ? '未选择' : 'Select…'"
            />
          </Field>

          <Field
            :label="isZh ? 'DatePicker 错误态' : 'Invalid DatePicker'"
            html-for="gallery-date-invalid"
            :error="isZh ? '请填写完整日期。' : 'Enter a valid date.'"
          >
            <DatePicker id="gallery-date-invalid" v-model="invalidDate" />
          </Field>

          <Field
            :label="isZh ? 'NumberInput 错误态' : 'Invalid NumberInput'"
            html-for="gallery-number-invalid"
            :error="isZh ? '数值超出上限 50。' : 'Exceeds max limit 50.'"
          >
            <NumberInput id="gallery-number-invalid" v-model="invalidNumber" :min="0" :max="50" />
          </Field>
        </div>
      </FormGroup>
    </div>

    <!-- Switch, Checkbox (indeterminate), Checkline & RadioGroup (inline & card) -->
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 p-5 border border-hairline rounded-card">
      <FormGroup
        :legend="
          isZh
            ? '拨动开关与三态复选框 (Switch / Checkbox / Checkline)'
            : 'Switches, Indeterminate Checkbox & Checklines'
        "
      >
        <div class="grid gap-3.5 pb-4 border-b border-hairline">
          <Switch
            v-model="rssFullText"
            :label="isZh ? 'RSS 输出全文内容' : 'Full-Text RSS Syndication'"
            :description="
              isZh
                ? '开启后在 /rss.xml 与 /atom.xml 中嵌入完整渲染正文。'
                : 'Include complete sanitized article HTML inside /rss.xml and /atom.xml.'
            "
          />
          <Switch
            v-model="gravatarEnabled"
            :label="isZh ? '显示读者头像印记' : 'Display Reader Gravatar Avatars'"
            :description="
              isZh
                ? '关闭时仅以读者署名首字排印书信抬头。'
                : 'When off, letters render clean typographic initials only.'
            "
          />
          <Switch
            v-model="lockedSwitch"
            disabled
            :label="
              isZh ? '强制 CSRF 同源校验 (系统锁定)' : 'Enforce Same-Origin CSRF Guard (Locked)'
            "
          />
        </div>

        <div class="grid gap-2.5">
          <div class="flex items-center gap-2.5">
            <Checkbox
              id="gallery-parent-check"
              :model-value="allChildrenChecked"
              :indeterminate="someChildrenChecked"
              :aria-label="isZh ? '全选索引通道' : 'Toggle all syndication channels'"
              @update:model-value="toggleAllChildren"
            />
            <label
              for="gallery-parent-check"
              class="text-[15px] font-ui-semibold text-ink cursor-pointer"
            >
              {{
                isZh
                  ? `公开检索与订阅通道 (${someChildrenChecked ? "半选 Indeterminate" : allChildrenChecked ? "全选" : "未选"})`
                  : `Syndication Channels (${someChildrenChecked ? "Indeterminate" : allChildrenChecked ? "All Selected" : "None"})`
              }}
            </label>
          </div>
          <div class="ps-6 grid gap-2">
            <Checkline
              v-model="childChecks.rss"
              :label="isZh ? '生成 RSS 2.0 与 Atom 订阅源' : 'Generate RSS 2.0 & Atom feeds'"
            />
            <Checkline
              v-model="childChecks.sitemap"
              :label="isZh ? '包含至搜索引擎 Sitemap.xml' : 'Include in public sitemap.xml'"
            />
            <Checkline
              v-model="childChecks.searchIndex"
              :label="isZh ? '写入全文检索 MiniSearch 索引' : 'Index into MiniSearch corpus'"
            />
          </div>
        </div>
      </FormGroup>

      <FormGroup
        :legend="
          isZh
            ? '单选组：行内与卡片变体 (RadioGroup inline & card)'
            : 'RadioGroup: Inline & Card Variants'
        "
      >
        <div class="grid gap-2">
          <span class="text-[14px] font-ui-medium text-secondary">
            {{
              isZh
                ? "代码高亮主题 (variant='inline', horizontal)"
                : "Code Highlight Theme (variant='inline')"
            }}
          </span>
          <RadioGroup
            v-model="codeTheme"
            :options="inlineRadioOptions"
            variant="inline"
            orientation="horizontal"
            :aria-label="isZh ? '代码主题' : 'Code theme'"
          />
        </div>

        <div class="grid gap-2 pt-2">
          <span class="text-[14px] font-ui-medium text-secondary">
            {{
              isZh
                ? "读者来信审阅策略 (variant='card')"
                : "Letter Moderation Policy (variant='card')"
            }}
          </span>
          <RadioGroup
            v-model="moderation"
            :options="moderationCardOptions"
            variant="card"
            :aria-label="isZh ? '审阅策略' : 'Moderation policy'"
          />
        </div>
      </FormGroup>
    </div>
  </section>
</template>
