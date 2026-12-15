<script setup lang="ts">
import { MoreHorizontal } from "lucide-vue-next";
import { type Component, computed, onUnmounted, ref, useId, watch } from "vue";
import Icon from "./Icon.vue";

export interface ActionMenuItem {
  id: string;
  label: string;
  meta?: string;
  icon?: Component;
  tone?: "error";
  disabled?: boolean;
  hidden?: boolean;
  keepOpen?: boolean;
  href?: string;
  target?: string;
  rel?: string;
  onSelect?: () => void;
}

export interface ActionMenuSeparator {
  id: string;
  type: "separator";
  hidden?: boolean;
}

export type ActionMenuEntry = ActionMenuItem | ActionMenuSeparator;

function isSeparator(entry: ActionMenuEntry): entry is ActionMenuSeparator {
  return "type" in entry && entry.type === "separator";
}

const props = withDefaults(
  defineProps<{
    label: string;
    triggerVariant?: "button" | "quiet" | "icon";
    triggerClass?: string;
    align?: "end" | "start";
    disabled?: boolean;
    items: readonly ActionMenuEntry[];
  }>(),
  {
    triggerVariant: "icon",
    align: "end",
    disabled: false,
  },
);

const open = ref(false);
const rootRef = ref<HTMLDivElement | null>(null);
const triggerRef = ref<HTMLButtonElement | null>(null);
const panelRef = ref<HTMLDivElement | null>(null);
const menuId = useId();

const visibleEntries = computed(() => props.items.filter((entry) => !entry.hidden));
const hasVisibleItems = computed(() => !visibleEntries.value.every(isSeparator));

const triggerStyleClass = computed(() =>
  props.triggerVariant === "button"
    ? "button"
    : props.triggerVariant === "quiet"
      ? "quiet"
      : "quiet icon-button",
);

function getMenuItems(): HTMLElement[] {
  return [
    ...(panelRef.value?.querySelectorAll<HTMLElement>(
      '[role="menuitem"]:not([aria-disabled="true"]):not(:disabled)',
    ) ?? []),
  ];
}

function focusItemAt(index: number) {
  const nodes = getMenuItems();
  if (nodes.length === 0) return;
  const bounded = ((index % nodes.length) + nodes.length) % nodes.length;
  nodes[bounded]?.focus();
}

let rafId: number | null = null;

function onPointerDown(event: PointerEvent) {
  if (!rootRef.value?.contains(event.target as Node)) {
    open.value = false;
  }
}

function onDocKeyDown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.preventDefault();
    open.value = false;
    triggerRef.value?.focus({ preventScroll: true });
  }
}

function cleanupListeners() {
  if (rafId !== null && typeof window !== "undefined") {
    window.cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (typeof document !== "undefined") {
    document.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("keydown", onDocKeyDown);
  }
}

watch(open, (isOpen) => {
  cleanupListeners();
  if (!isOpen || typeof window === "undefined") return;
  rafId = window.requestAnimationFrame(() => {
    getMenuItems()[0]?.focus();
  });
  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("keydown", onDocKeyDown);
});

onUnmounted(cleanupListeners);

function handleMenuKeyDown(event: KeyboardEvent) {
  const nodes = getMenuItems();
  if (nodes.length === 0) return;
  const activeIndex = nodes.indexOf(document.activeElement as HTMLElement);
  if (event.key === "ArrowDown") {
    event.preventDefault();
    focusItemAt(activeIndex < 0 ? 0 : activeIndex + 1);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    focusItemAt(activeIndex < 0 ? nodes.length - 1 : activeIndex - 1);
  } else if (event.key === "Home") {
    event.preventDefault();
    focusItemAt(0);
  } else if (event.key === "End") {
    event.preventDefault();
    focusItemAt(nodes.length - 1);
  } else if (event.key === "Tab") {
    open.value = false;
  }
}

function handleTriggerKeyDown(event: KeyboardEvent) {
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    open.value = true;
  }
}

function onSelectItem(entry: ActionMenuItem) {
  if (entry.disabled) return;
  entry.onSelect?.();
  if (!entry.keepOpen) {
    open.value = false;
    triggerRef.value?.focus({ preventScroll: true });
  }
}
</script>

<template>
  <div v-if="hasVisibleItems" ref="rootRef" class="action-menu">
    <button
      ref="triggerRef"
      type="button"
      :class="[triggerStyleClass, props.triggerClass]"
      :aria-label="props.label"
      :title="props.label"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-controls="open ? menuId : undefined"
      :disabled="props.disabled"
      @click="open = !open"
      @keydown="handleTriggerKeyDown"
    >
      <slot name="trigger">
        <Icon :icon="MoreHorizontal" :size="16" />
      </slot>
    </button>

    <div
      v-if="open"
      ref="panelRef"
      :id="menuId"
      role="menu"
      :aria-label="props.label"
      :class="['action-menu-panel', props.align === 'start' && 'action-menu-start']"
      @keydown="handleMenuKeyDown"
    >
      <template v-for="entry in visibleEntries" :key="entry.id">
        <hr v-if="isSeparator(entry)" class="action-menu-sep">
        <a
          v-else-if="entry.href && !entry.disabled"
          role="menuitem"
          :href="entry.href"
          :target="entry.target"
          :rel="entry.rel"
          :data-tone="entry.tone"
          class="action-menu-item"
          @click="
            entry.onSelect?.();
            if (!entry.keepOpen) open = false;
          "
        >
          <Icon v-if="entry.icon" :icon="entry.icon" :size="15" />
          <span class="action-menu-label">{{ entry.label }}</span>
          <span v-if="entry.meta" class="action-menu-meta meta">{{ entry.meta }}</span>
        </a>
        <button
          v-else
          type="button"
          role="menuitem"
          :data-tone="entry.tone"
          class="action-menu-item"
          :disabled="entry.disabled"
          :aria-disabled="entry.disabled || undefined"
          @click="onSelectItem(entry)"
        >
          <Icon v-if="entry.icon" :icon="entry.icon" :size="15" />
          <span class="action-menu-label">{{ entry.label }}</span>
          <span v-if="entry.meta" class="action-menu-meta meta">{{ entry.meta }}</span>
        </button>
      </template>
    </div>
  </div>
</template>
