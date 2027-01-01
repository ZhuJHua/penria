<script setup lang="ts">
import { X } from "@lucide/vue";
import {
  DialogClose,
  DialogContent,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from "reka-ui";
import type { SearchResultItem } from "#shared/contracts";
import { type Locale, t } from "#shared/i18n";
import Button from "~/components/ui/Button.vue";
import type { ControlHandle } from "~/components/ui/field-utils";
import IconButton from "~/components/ui/IconButton.vue";
import Kbd from "~/components/ui/Kbd.vue";
import SearchInput from "~/components/ui/SearchInput.vue";

const props = defineProps<{
  locale: Locale;
}>();

const route = useRoute();
const listboxId = useId();

const inputRef = ref<ControlHandle<HTMLInputElement> | null>(null);
const listRef = ref<HTMLElement | null>(null);
const isOpen = ref(false);

const query = ref("");
const activeQuery = ref("");
const results = ref<SearchResultItem[]>([]);
const selected = ref(-1);
const status = ref("");
const failed = ref(false);
const composing = ref(false);

let timer: number | undefined;
let controller: AbortController | undefined;

function resetResults() {
  window.clearTimeout(timer);
  controller?.abort();
  controller = undefined;
  results.value = [];
  activeQuery.value = "";
  selected.value = -1;
  status.value = "";
  failed.value = false;
}

async function runSearch(term: string) {
  const current = new AbortController();
  controller = current;
  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(term)}`, {
      signal: current.signal,
    });
    if (!res.ok) throw new Error();
    const data = (await res.json()) as { results: SearchResultItem[] };
    if (current.signal.aborted) return;
    activeQuery.value = term;
    results.value = data.results;
    status.value = data.results.length ? "" : t(props.locale, "searchEmpty");
    selected.value = data.results.length ? 0 : -1;
    await nextTick();
    scrollSelectedIntoView();
  } catch {
    if (current.signal.aborted) return;
    status.value = t(props.locale, "searchError");
    failed.value = true;
  }
}

function schedule() {
  resetResults();
  const term = query.value.trim();
  if (!term || composing.value || !isOpen.value) return;
  status.value = t(props.locale, "searchSearching");
  timer = window.setTimeout(() => void runSearch(term), 160);
}

function scrollSelectedIntoView() {
  if (selected.value < 0 || !listRef.value) return;
  const item = listRef.value.children[selected.value];
  if (item instanceof HTMLElement) {
    item.scrollIntoView({ block: "nearest" });
  }
}

function open() {
  if (isOpen.value) {
    inputRef.value?.focus({ preventScroll: true });
    return;
  }
  isOpen.value = true;
}

function close() {
  isOpen.value = false;
}

function onOpenAutoFocus(event: Event) {
  event.preventDefault();
  inputRef.value?.focus({ preventScroll: true });
}

function onEscapeKeyDown(event: KeyboardEvent) {
  if (composing.value || event.isComposing) {
    event.preventDefault();
  }
}

function isToastTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest("[data-toast-viewport]"));
}

function onOutsideInteract(event: Event) {
  const originalTarget =
    "detail" in event &&
    event.detail &&
    typeof event.detail === "object" &&
    "originalEvent" in event.detail &&
    event.detail.originalEvent instanceof Event
      ? event.detail.originalEvent.target
      : event.target;
  if (isToastTarget(originalTarget) || isToastTarget(event.target)) {
    event.preventDefault();
  }
}

watch(isOpen, (openState) => {
  if (!openState) {
    composing.value = false;
    resetResults();
    query.value = "";
  }
});

watch(
  () => route.fullPath,
  () => {
    if (isOpen.value) close();
  },
);

function onCompositionStart() {
  composing.value = true;
  resetResults();
}

function onCompositionEnd() {
  composing.value = false;
  schedule();
}

function onInput(event: Event) {
  if (event instanceof InputEvent && event.isComposing) return;
  schedule();
}

function onKeyDown(event: KeyboardEvent) {
  if (composing.value || event.isComposing) return;
  const len = results.value.length;
  if (len && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
    event.preventDefault();
    selected.value = (selected.value + (event.key === "ArrowDown" ? 1 : -1) + len) % len;
    scrollSelectedIntoView();
  } else if (event.key === "Enter" && selected.value >= 0) {
    const item = results.value[selected.value];
    if (!item) return;
    event.preventDefault();
    close();
    void navigateTo(`/posts/${encodeURIComponent(item.slug)}`);
  }
}

const highlightRegex = computed(() => {
  const terms = [...new Set(activeQuery.value.trim().split(/\s+/).filter(Boolean))]
    .slice(0, 16)
    .sort((a, b) => b.length - a.length)
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return terms.length ? new RegExp(`(${terms.join("|")})`, "gi") : null;
});

function highlightSegments(text: string): Array<{ text: string; hit: boolean }> {
  const re = highlightRegex.value;
  if (!re || !text) return [{ text, hit: false }];
  const parts = text.split(re);
  const out: Array<{ text: string; hit: boolean }> = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    out.push({ text: part, hit: i % 2 === 1 });
  }
  return out;
}

function clearQuery() {
  query.value = "";
  resetResults();
  inputRef.value?.focus();
}

function onRetry() {
  inputRef.value?.focus();
  schedule();
}

onBeforeUnmount(() => {
  window.clearTimeout(timer);
  controller?.abort();
});

defineExpose({ open, close });
</script>

<template>
  <DialogRoot v-model:open="isOpen">
    <DialogPortal>
      <DialogOverlay
        data-dialog-backdrop=""
        class="fixed inset-0 z-(--z-dialog) bg-(--scrim) backdrop-blur-[1px] data-[state=open]:animate-[ink-backdrop-in_var(--ink-fast)_var(--ink-ease)_both] data-[state=closed]:animate-[ink-backdrop-out_var(--ink-fast)_var(--ink-exit)_both] motion-reduce:animate-none"
      />
      <DialogContent
        :aria-describedby="undefined"
        class="fixed inset-x-0 top-[max(16px,env(safe-area-inset-top))] z-(--z-dialog) mx-auto flex min-w-0 w-[min(560px,calc(100%-24px))] max-h-[calc(100dvh-32px-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex-col overflow-hidden rounded-panel border border-hairline bg-paper px-4 py-4 text-ink shadow-(--popover-shadow) outline-none sm:top-[min(12dvh,96px)] sm:w-[min(560px,calc(100%-40px))] sm:max-h-[min(82dvh,640px)] sm:px-6 sm:pt-5 sm:pb-6 data-[state=open]:animate-[ink-dialog-in_var(--ink-page)_var(--ink-ease)_both] data-[state=closed]:animate-[ink-dialog-out_var(--ink-fast)_var(--ink-exit)_both] motion-reduce:animate-none"
        @open-auto-focus="onOpenAutoFocus"
        @escape-key-down="onEscapeKeyDown"
        @pointer-down-outside="onOutsideInteract"
        @interact-outside="onOutsideInteract"
      >
        <div class="mb-3 flex flex-none items-center justify-between gap-2">
          <DialogTitle
            class="font-serif font-reading-semibold text-[22px] leading-[1.3] sm:text-[26px] sm:leading-[1.4]"
          >
            {{ t(locale, "searchTitle") }}
          </DialogTitle>
          <DialogClose as-child>
            <IconButton :label="t(locale, 'close')">
              <X :size="16" class="size-4 shrink-0" aria-hidden="true" />
            </IconButton>
          </DialogClose>
        </div>
        <div class="flex-none">
          <SearchInput
            :id="`${listboxId}-input`"
            ref="inputRef"
            v-model="query"
            name="q"
            tabindex="0"
            role="combobox"
            aria-autocomplete="list"
            :aria-controls="listboxId"
            :aria-expanded="results.length > 0"
            :aria-activedescendant="selected >= 0 ? `${listboxId}-${selected}` : undefined"
            :aria-label="t(locale, 'searchLabel')"
            :placeholder="t(locale, 'searchLabel')"
            :clear-label="t(locale, 'clearSearch')"
            autocomplete="off"
            @clear="clearQuery"
            @compositionstart="onCompositionStart"
            @compositionend="onCompositionEnd"
            @input="onInput"
            @keydown="onKeyDown"
          />
        </div>
        <p
          role="status"
          class="flex-none font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums [&:not(:empty)]:py-3"
        >
          {{ status }}
        </p>
        <Button v-if="failed" class="self-start" @click="onRetry">
          {{ t(locale, "retry") }}
        </Button>
        <div
          :id="listboxId"
          ref="listRef"
          role="listbox"
          :aria-label="t(locale, 'searchResultsLabel')"
          class="mt-3 min-h-0 flex-1 list-none overflow-y-auto overscroll-contain p-0 empty:hidden"
        >
          <NuxtLink
            v-for="(item, index) in results"
            :id="`${listboxId}-${index}`"
            :key="item.slug"
            :to="`/posts/${encodeURIComponent(item.slug)}`"
            class="grid w-full gap-0.5 border-0 border-t border-hairline border-s-2 border-s-transparent px-2.5 py-[11px] text-start no-underline [overflow-wrap:anywhere] transition-colors duration-160 ease-ink hover:bg-inset aria-[selected=true]:border-s-ink aria-[selected=true]:bg-inset sm:py-[9px]"
            tabindex="-1"
            role="option"
            :aria-selected="selected === index"
            @mouseenter="selected = index"
            @click="close"
          >
            <span
              class="font-serif font-reading-semibold text-[18px] leading-[1.45] [overflow-wrap:anywhere]"
            >
              <template v-for="(seg, segIdx) in highlightSegments(item.title)" :key="segIdx">
                <mark
                  v-if="seg.hit"
                  class="rounded-[2px] bg-[color-mix(in_srgb,var(--amber9)_24%,transparent)] px-[2px] text-ink"
                >
                  {{ seg.text }}
                </mark>
                <template v-else>{{ seg.text }}</template>
              </template>
            </span>
            <span
              class="line-clamp-2 font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums"
            >
              <template v-for="(seg, segIdx) in highlightSegments(item.snippet)" :key="segIdx">
                <mark
                  v-if="seg.hit"
                  class="rounded-[2px] bg-[color-mix(in_srgb,var(--amber9)_24%,transparent)] px-[2px] font-ui-medium text-ink"
                >
                  {{ seg.text }}
                </mark>
                <template v-else>{{ seg.text }}</template>
              </template>
            </span>
          </NuxtLink>
        </div>
        <div
          class="mt-3 hidden flex-none flex-wrap gap-x-3 gap-y-1 font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums sm:flex"
        >
          <span class="inline-flex items-center gap-1">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd>
            {{ t(locale, "searchKeySelect") }}
          </span>
          <span class="inline-flex items-center gap-1">
            <Kbd>↵</Kbd>
            {{ t(locale, "searchKeyOpen") }}
          </span>
          <span class="inline-flex items-center gap-1">
            <Kbd>Esc</Kbd>
            {{ t(locale, "searchKeyClose") }}
          </span>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
