<script setup lang="ts">
import { diffLines } from "diff";
import { computed, ref, watch } from "vue";
import { docToMarkdown } from "#shared/editor/markdown";
import { type Locale, t, tf } from "#shared/i18n/admin";
import type { TiptapDoc } from "#shared/schema";
import { FeedbackNote } from "~/components/ui";
import { EDITOR_UI } from "./editor-helpers";

export interface RevisionDiffSnapshot {
  title: string;
  excerpt: string;
  coverMediaId: string | null;
  coverName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  tagIds: string[];
  tagNames: string[];
  contentJson: TiptapDoc;
}

interface MetaDiffRow {
  key: string;
  label: string;
  before: string;
  after: string;
}

interface DiffLine {
  kind: "context" | "added" | "removed";
  text: string;
  oldLine: number | null;
  newLine: number | null;
}

type DiffDisplayItem =
  { type: "line"; id: string; line: DiffLine } | { type: "collapsed"; id: number; count: number };

const CONTEXT_LINES = 3;
const MAX_EDIT_LENGTH = 2000;

const props = defineProps<{
  locale: Locale;
  before: RevisionDiffSnapshot;
  after: RevisionDiffSnapshot;
  beforeLabel: string;
  afterLabel: string;
}>();

const expandedRuns = ref<Set<number>>(new Set());

watch(
  () => [props.before, props.after],
  () => {
    expandedRuns.value = new Set();
  },
);

function sameIdSet(a: readonly string[], b: readonly string[]): boolean {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size !== setB.size) return false;
  for (const id of setA) {
    if (!setB.has(id)) return false;
  }
  return true;
}

function formatTextValue(value: string): string {
  return value.trim() || t(props.locale, "editorHistoryDiffEmptyValue");
}

function formatRefValue(id: string | null, name: string | null): string {
  if (!id) return t(props.locale, "editorHistoryDiffEmptyValue");
  return name || t(props.locale, "editorHistoryDiffDeletedRef");
}

function formatTagsValue(ids: readonly string[], names: readonly string[]): string {
  if (ids.length === 0) return t(props.locale, "editorHistoryDiffEmptyValue");
  const sep = props.locale === "zh-CN" ? "、" : ", ";
  const parts = [...names];
  const missing = ids.length - names.length;
  if (missing > 0) {
    parts.push(tf(props.locale, "editorHistoryDiffDeletedCount", { count: missing }));
  }
  return parts.join(sep);
}

const metaDiffs = computed<MetaDiffRow[]>(() => {
  const rows: MetaDiffRow[] = [];
  if (props.before.title !== props.after.title) {
    rows.push({
      key: "title",
      label: t(props.locale, "editorHistoryDiffFieldTitle"),
      before: formatTextValue(props.before.title),
      after: formatTextValue(props.after.title),
    });
  }
  if (props.before.excerpt !== props.after.excerpt) {
    rows.push({
      key: "excerpt",
      label: t(props.locale, "editorHistoryDiffFieldExcerpt"),
      before: formatTextValue(props.before.excerpt),
      after: formatTextValue(props.after.excerpt),
    });
  }
  if (props.before.coverMediaId !== props.after.coverMediaId) {
    rows.push({
      key: "cover",
      label: t(props.locale, "editorHistoryDiffFieldCover"),
      before: formatRefValue(props.before.coverMediaId, props.before.coverName),
      after: formatRefValue(props.after.coverMediaId, props.after.coverName),
    });
  }
  if (props.before.categoryId !== props.after.categoryId) {
    rows.push({
      key: "category",
      label: t(props.locale, "editorHistoryDiffFieldCategory"),
      before: formatRefValue(props.before.categoryId, props.before.categoryName),
      after: formatRefValue(props.after.categoryId, props.after.categoryName),
    });
  }
  if (!sameIdSet(props.before.tagIds, props.after.tagIds)) {
    rows.push({
      key: "tags",
      label: t(props.locale, "editorHistoryDiffFieldTags"),
      before: formatTagsValue(props.before.tagIds, props.before.tagNames),
      after: formatTagsValue(props.after.tagIds, props.after.tagNames),
    });
  }
  return rows;
});

function splitChangeLines(value: string): string[] {
  if (!value) return [];
  const parts = value.split("\n");
  if (value.endsWith("\n")) parts.pop();
  return parts;
}

const bodyDiff = computed(() => {
  const beforeMd = docToMarkdown(props.before.contentJson, { dialect: "penria" });
  const afterMd = docToMarkdown(props.after.contentJson, { dialect: "penria" });
  const changes = diffLines(beforeMd, afterMd, { maxEditLength: MAX_EDIT_LENGTH });
  if (!changes) {
    return { tooLarge: true as const, added: 0, removed: 0, lines: [] as DiffLine[] };
  }

  const lines: DiffLine[] = [];
  let oldLine = 1;
  let newLine = 1;
  let added = 0;
  let removed = 0;

  for (const change of changes) {
    const parts = splitChangeLines(change.value);
    if (change.added) {
      for (const text of parts) {
        lines.push({ kind: "added", text, oldLine: null, newLine: newLine++ });
        added += 1;
      }
    } else if (change.removed) {
      for (const text of parts) {
        lines.push({ kind: "removed", text, oldLine: oldLine++, newLine: null });
        removed += 1;
      }
    } else {
      for (const text of parts) {
        lines.push({ kind: "context", text, oldLine: oldLine++, newLine: newLine++ });
      }
    }
  }

  return { tooLarge: false as const, added, removed, lines };
});

const displayItems = computed<DiffDisplayItem[]>(() => {
  const { tooLarge, added, removed, lines } = bodyDiff.value;
  if (tooLarge || (added === 0 && removed === 0)) return [];

  const items: DiffDisplayItem[] = [];
  let index = 0;

  while (index < lines.length) {
    const current = lines[index]!;
    if (current.kind !== "context") {
      items.push({ type: "line", id: `l-${index}`, line: current });
      index += 1;
      continue;
    }

    const runStart = index;
    while (index < lines.length && lines[index]!.kind === "context") {
      index += 1;
    }
    const runEnd = index;
    const runLen = runEnd - runStart;
    const isLeading = runStart === 0;
    const isTrailing = runEnd === lines.length;
    const expanded = expandedRuns.value.has(runStart);

    const pushRange = (from: number, to: number) => {
      for (let i = from; i < to; i++) {
        items.push({ type: "line", id: `l-${i}`, line: lines[i]! });
      }
    };

    if (expanded) {
      pushRange(runStart, runEnd);
    } else if (isLeading && runLen > CONTEXT_LINES + 1) {
      const hiddenEnd = runEnd - CONTEXT_LINES;
      items.push({ type: "collapsed", id: runStart, count: hiddenEnd - runStart });
      pushRange(hiddenEnd, runEnd);
    } else if (isTrailing && runLen > CONTEXT_LINES + 1) {
      const hiddenStart = runStart + CONTEXT_LINES;
      pushRange(runStart, hiddenStart);
      items.push({ type: "collapsed", id: runStart, count: runEnd - hiddenStart });
    } else if (!isLeading && !isTrailing && runLen > CONTEXT_LINES * 2 + 1) {
      const hiddenStart = runStart + CONTEXT_LINES;
      const hiddenEnd = runEnd - CONTEXT_LINES;
      pushRange(runStart, hiddenStart);
      items.push({ type: "collapsed", id: runStart, count: hiddenEnd - hiddenStart });
      pushRange(hiddenEnd, runEnd);
    } else {
      pushRange(runStart, runEnd);
    }
  }

  return items;
});

function expandRun(runId: number) {
  const next = new Set(expandedRuns.value);
  next.add(runId);
  expandedRuns.value = next;
}

const hasAnyChange = computed(
  () =>
    metaDiffs.value.length > 0 ||
    bodyDiff.value.tooLarge ||
    bodyDiff.value.added > 0 ||
    bodyDiff.value.removed > 0,
);
</script>

<template>
  <div class="grid gap-4 content-start min-w-0">
    <div class="flex flex-wrap items-center justify-between gap-2 min-w-0">
      <span :class="[EDITOR_UI.meta, 'min-w-0 [overflow-wrap:anywhere]']">
        {{ tf(locale, "editorHistoryDiffFromTo", { from: beforeLabel, to: afterLabel }) }}
      </span>
      <div
        v-if="!bodyDiff.tooLarge && (bodyDiff.added > 0 || bodyDiff.removed > 0)"
        class="inline-flex items-center gap-1.5 font-mono text-[12px] font-ui-semibold tabular-nums shrink-0"
      >
        <span
          class="px-1.5 py-0.5 rounded-[2px] border border-(--jade6) bg-(--jade3) text-(--jade11)"
        >
          +{{ bodyDiff.added }}
        </span>
        <span class="px-1.5 py-0.5 rounded-[2px] border border-(--red6) bg-(--red3) text-(--red11)">
          -{{ bodyDiff.removed }}
        </span>
      </div>
    </div>

    <FeedbackNote v-if="!hasAnyChange" tone="info">
      {{ t(locale, "editorHistoryDiffNoChanges") }}
    </FeedbackNote>

    <template v-else>
      <section
        v-if="metaDiffs.length > 0"
        class="grid gap-2.5 bg-inset border border-hairline rounded-[2px] p-3.5 min-w-0"
      >
        <h3 class="font-sans font-ui-semibold text-[13px] text-secondary tracking-[0.02em]">
          {{ t(locale, "editorHistoryDiffMetaHeading") }}
        </h3>
        <dl class="grid gap-2.5 m-0 min-w-0">
          <div
            v-for="row in metaDiffs"
            :key="row.key"
            class="grid gap-1 sm:grid-cols-[88px_minmax(0,1fr)] sm:items-baseline text-[13.5px] min-w-0"
          >
            <dt class="text-metadata font-ui-medium">{{ row.label }}</dt>
            <dd class="m-0 grid gap-1 min-w-0 [overflow-wrap:anywhere]">
              <span
                class="inline-block w-fit max-w-full px-1.5 py-0.5 rounded-[2px] border border-(--red6) bg-(--red3) text-(--red11) line-through decoration-(--red11)/60"
              >
                {{ row.before }}
              </span>
              <span
                class="inline-block w-fit max-w-full px-1.5 py-0.5 rounded-[2px] border border-(--jade6) bg-(--jade3) text-(--jade11)"
              >
                {{ row.after }}
              </span>
            </dd>
          </div>
        </dl>
      </section>

      <FeedbackNote v-if="bodyDiff.tooLarge" tone="warning">
        {{ t(locale, "editorHistoryDiffTooLarge") }}
      </FeedbackNote>

      <p v-else-if="bodyDiff.added === 0 && bodyDiff.removed === 0" :class="EDITOR_UI.meta">
        {{ t(locale, "editorHistoryDiffBodyNoChanges") }}
      </p>

      <section
        v-else
        class="border border-hairline rounded-[2px] overflow-hidden bg-paper font-mono text-[12.5px] leading-[1.65] min-w-0"
        :aria-label="t(locale, 'editorHistoryModeDiff')"
      >
        <template
          v-for="item in displayItems"
          :key="item.type === 'line' ? item.id : `c-${item.id}`"
        >
          <button
            v-if="item.type === 'collapsed'"
            type="button"
            class="block w-full py-1.5 px-3 text-center bg-inset text-metadata hover:text-ink border-y border-hairline font-sans text-[12px] leading-[1.5] transition-colors duration-150 ease-ink"
            @click="expandRun(item.id)"
          >
            ⋯ {{ tf(locale, "editorHistoryDiffCollapsed", { count: item.count }) }} ⋯
          </button>

          <div
            v-else
            class="grid grid-cols-[2.5rem_1.25rem_minmax(0,1fr)] sm:grid-cols-[2.75rem_2.75rem_1.25rem_minmax(0,1fr)] items-start border-s-2"
            :class="
              item.line.kind === 'added'
                ? 'bg-(--jade3) border-s-(--jade6)'
                : item.line.kind === 'removed'
                  ? 'bg-(--red3) border-s-(--red6)'
                  : 'border-s-transparent'
            "
          >
            <span
              class="sm:hidden select-none text-right pe-2 py-px text-metadata tabular-nums text-[11px] opacity-75"
              aria-hidden="true"
            >
              {{ item.line.newLine ?? item.line.oldLine ?? "" }}
            </span>
            <span
              class="hidden sm:block select-none text-right pe-2 py-px text-metadata tabular-nums text-[11px] opacity-75"
              aria-hidden="true"
            >
              {{ item.line.oldLine ?? "" }}
            </span>
            <span
              class="hidden sm:block select-none text-right pe-2 py-px text-metadata tabular-nums text-[11px] opacity-75"
              aria-hidden="true"
            >
              {{ item.line.newLine ?? "" }}
            </span>
            <span
              class="select-none text-center py-px font-semibold"
              :class="
                item.line.kind === 'added'
                  ? 'text-(--jade11)'
                  : item.line.kind === 'removed'
                    ? 'text-(--red11)'
                    : 'text-metadata'
              "
              aria-hidden="true"
            >
              {{ item.line.kind === "added" ? "+" : item.line.kind === "removed" ? "-" : " " }}
            </span>
            <span
              class="pe-3 py-px whitespace-pre-wrap break-words min-w-0"
              :class="item.line.kind === 'context' ? 'text-secondary' : 'text-ink'"
              >{{
                item.line.text || "\u00a0"
              }}</span
            >
          </div>
        </template>
      </section>
    </template>
  </div>
</template>
