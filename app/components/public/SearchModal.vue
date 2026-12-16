<script setup lang="ts">
import { X } from "lucide-vue-next";
import { type Locale, t } from "#shared/i18n";
import type { SearchResultItem } from "#shared/lib/reader-types";

const props = defineProps<{
  locale: Locale;
}>();

const dialogRef = ref<HTMLDialogElement | null>(null);
const inputRef = ref<HTMLInputElement | null>(null);
const listRef = ref<HTMLElement | null>(null);

const query = ref("");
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
  if (!term || composing.value || !dialogRef.value?.open) return;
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
  const dialog = dialogRef.value;
  if (!dialog || dialog.open) return;
  dialog.showModal();
  inputRef.value?.focus();
}

function close() {
  dialogRef.value?.close();
}

function onClose() {
  resetResults();
  query.value = "";
}

function onDialogClick(event: MouseEvent) {
  if (event.target === dialogRef.value) {
    close();
  }
}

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
  if (event.key === "Escape") {
    event.preventDefault();
    close();
  } else if (len && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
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

function onRetry() {
  inputRef.value?.focus();
  schedule();
}

onMounted(() => {
  dialogRef.value?.addEventListener("click", onDialogClick);
});

onBeforeUnmount(() => {
  dialogRef.value?.removeEventListener("click", onDialogClick);
  window.clearTimeout(timer);
  controller?.abort();
});

defineExpose({ open, close });
</script>

<template>
  <dialog
    ref="dialogRef"
    class="dialog mx-auto mt-[max(16px,env(safe-area-inset-top))] mb-auto w-[min(560px,calc(100%-24px))] max-w-none max-h-[calc(100dvh-32px-env(safe-area-inset-top)-env(safe-area-inset-bottom))] overflow-hidden rounded-[3px] border border-hairline bg-paper p-0 text-ink sm:mt-[min(12dvh,96px)] sm:w-[min(560px,calc(100%-40px))] sm:max-h-[min(86dvh,720px)]"
    aria-labelledby="search-title"
    @close="onClose"
  >
    <div
      class="flex min-w-0 max-h-[calc(100dvh-32px-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex-col overflow-hidden px-4 py-4 sm:max-h-[min(82dvh,640px)] sm:px-6 sm:pt-5 sm:pb-6"
    >
      <div class="mb-3 flex flex-none items-center justify-between gap-2">
        <h2
          id="search-title"
          class="font-serif font-reading-semibold text-[22px] leading-[1.3] sm:text-[26px] sm:leading-[1.4]"
        >
          {{ t(locale, "searchTitle") }}
        </h2>
        <button
          type="button"
          class="inline-flex min-h-10 w-10 items-center justify-center rounded-[2px] border-0 bg-transparent p-0 text-secondary transition-colors duration-160 ease-ink hover:bg-inset hover:text-ink active:scale-[0.985] md:min-h-9 md:w-8"
          :aria-label="t(locale, 'close')"
          @click="close"
        >
          <X :size="16" :stroke-width="1.65" class="size-4 shrink-0" aria-hidden="true" />
        </button>
      </div>
      <input
        ref="inputRef"
        v-model="query"
        type="search"
        class="min-h-[42px] w-full min-w-0 max-w-full flex-none rounded-[2px] border border-hairline bg-paper px-2.5 py-2 text-ink transition-[background-color,border-color,color] duration-180 ease-out focus:border-secondary"
        role="combobox"
        aria-autocomplete="list"
        aria-controls="results"
        :aria-expanded="results.length > 0"
        :aria-activedescendant="selected >= 0 ? `result-${selected}` : undefined"
        :aria-label="t(locale, 'searchLabel')"
        :placeholder="t(locale, 'searchLabel')"
        autocomplete="off"
        @compositionstart="onCompositionStart"
        @compositionend="onCompositionEnd"
        @input="onInput"
        @keydown="onKeyDown"
      >
      <p
        role="status"
        class="flex-none font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums [&:not(:empty)]:py-3"
      >
        {{ status }}
      </p>
      <button
        v-if="failed"
        type="button"
        class="inline-flex min-h-11 items-center justify-center gap-[7px] self-start rounded-[2px] border border-hairline bg-paper px-3 py-1.5 font-sans font-ui-medium text-[14px] leading-[1.55] tracking-[0.02em] text-ink transition-[transform,color,background-color,border-color] duration-160 ease-ink hover:bg-inset active:scale-[0.985] md:min-h-9"
        @click="onRetry"
      >
        {{ t(locale, "retry") }}
      </button>
      <div
        id="results"
        ref="listRef"
        role="listbox"
        :aria-label="t(locale, 'searchResultsLabel')"
        class="mt-3 min-h-0 flex-1 list-none overflow-y-auto overscroll-contain p-0 empty:hidden"
      >
        <NuxtLink
          v-for="(item, index) in results"
          :id="`result-${index}`"
          :key="item.slug"
          :to="`/posts/${encodeURIComponent(item.slug)}`"
          class="grid w-full gap-0.5 border-0 border-t border-hairline px-2 py-[11px] text-start no-underline [overflow-wrap:anywhere] transition-colors duration-160 ease-ink hover:bg-inset aria-[selected=true]:bg-inset sm:py-[9px]"
          tabindex="-1"
          role="option"
          :aria-selected="selected === index"
          @mouseenter="selected = index"
          @click="close"
        >
          <span
            class="font-serif font-reading-semibold text-[18px] leading-[1.45] [overflow-wrap:anywhere]"
          >
            {{ item.title }}
          </span>
          <span
            class="line-clamp-2 font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums"
          >
            {{ item.snippet }}
          </span>
        </NuxtLink>
      </div>
      <div
        class="mt-3 hidden flex-none flex-wrap gap-x-3 gap-y-1 font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums sm:flex"
      >
        <span>↑ ↓ {{ t(locale, "searchKeySelect") }}</span>
        <span>↵ {{ t(locale, "searchKeyOpen") }}</span>
        <span>Esc {{ t(locale, "searchKeyClose") }}</span>
      </div>
    </div>
  </dialog>
</template>
