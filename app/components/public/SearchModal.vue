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
    class="dialog search-dialog"
    aria-labelledby="search-title"
    @close="onClose"
  >
    <div class="dialog-inner">
      <div class="dialog-head">
        <h2 id="search-title">{{ t(locale, "searchTitle") }}</h2>
        <button
          type="button"
          class="quiet icon-button"
          :aria-label="t(locale, 'close')"
          @click="close"
        >
          <X :size="16" :stroke-width="1.65" class="od-icon" aria-hidden="true" />
        </button>
      </div>
      <input
        ref="inputRef"
        v-model="query"
        type="search"
        class="input"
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
      <p role="status" class="meta">{{ status }}</p>
      <button v-if="failed" type="button" class="button" @click="onRetry">
        {{ t(locale, "retry") }}
      </button>
      <div
        id="results"
        ref="listRef"
        role="listbox"
        :aria-label="t(locale, 'searchResultsLabel')"
        class="search-list"
      >
        <NuxtLink
          v-for="(item, index) in results"
          :id="`result-${index}`"
          :key="item.slug"
          :to="`/posts/${encodeURIComponent(item.slug)}`"
          class="search-result"
          tabindex="-1"
          role="option"
          :aria-selected="selected === index"
          @mouseenter="selected = index"
          @click="close"
        >
          <span class="result-title">{{ item.title }}</span>
          <span class="meta">{{ item.snippet }}</span>
        </NuxtLink>
      </div>
      <div class="search-keyboard meta">
        <span>↑ ↓ {{ t(locale, "searchKeySelect") }}</span>
        <span>↵ {{ t(locale, "searchKeyOpen") }}</span>
        <span>Esc {{ t(locale, "searchKeyClose") }}</span>
      </div>
    </div>
  </dialog>
</template>
