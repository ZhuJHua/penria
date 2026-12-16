<script setup lang="ts">
import { cva } from "class-variance-authority";
import type { ClassValue } from "clsx";
import { MoreHorizontal } from "lucide-vue-next";
import { type Component, computed, onUnmounted, ref, useId, watch } from "vue";
import { buttonVariants } from "./Button.vue";
import Icon from "./Icon.vue";
import { cn } from "./utils";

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

const actionMenuItemVariants = cva(
  [
    "flex items-center gap-2 w-full min-h-[42px] md:min-h-9 px-2.5 py-1.5 border-0 rounded-[2px]",
    "bg-transparent font-sans text-[14px] leading-[1.45] font-ui-medium text-start no-underline",
    "transition-[background-color,color] duration-150 ease-ink",
    "disabled:text-metadata disabled:opacity-65 disabled:cursor-default",
  ],
  {
    variants: {
      tone: {
        default: "text-ink hover:not-disabled:bg-inset hover:not-disabled:no-underline",
        error:
          "text-danger hover:not-disabled:bg-danger-bg hover:not-disabled:text-danger hover:not-disabled:no-underline",
      },
    },
    defaultVariants: {
      tone: "default",
    },
  },
);

const props = withDefaults(
  defineProps<{
    label: string;
    triggerVariant?: "button" | "quiet" | "icon";
    triggerClass?: ClassValue;
    align?: "end" | "start";
    disabled?: boolean;
    items: readonly ActionMenuEntry[];
    class?: ClassValue;
  }>(),
  {
    triggerVariant: "icon",
    align: "end",
    disabled: false,
  },
);

const open = ref(false);
const resolvedAlign = ref<"end" | "start">(props.align);
const rootRef = ref<HTMLDivElement | null>(null);
const triggerRef = ref<HTMLButtonElement | null>(null);
const panelRef = ref<HTMLDivElement | null>(null);
const menuId = useId();

const visibleEntries = computed(() => props.items.filter((entry) => !entry.hidden));
const hasVisibleItems = computed(() => !visibleEntries.value.every(isSeparator));

const triggerStyleClass = computed(() =>
  buttonVariants({
    variant: props.triggerVariant === "button" ? "default" : props.triggerVariant,
  }),
);

function resolvePanelAlign(): "end" | "start" {
  const trigger = triggerRef.value;
  if (!trigger || typeof window === "undefined") return props.align;
  const rect = trigger.getBoundingClientRect();
  const spaceLeft = rect.right;
  const spaceRight = window.innerWidth - rect.left;
  if (props.align === "end" && spaceLeft < 200 && spaceRight > spaceLeft) {
    return "start";
  }
  if (props.align === "start" && spaceRight < 200 && spaceLeft > spaceRight) {
    return "end";
  }
  return props.align;
}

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
  resolvedAlign.value = resolvePanelAlign();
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
  <div v-if="hasVisibleItems" ref="rootRef" :class="cn('relative inline-flex', props.class)">
    <button
      ref="triggerRef"
      type="button"
      :class="cn(triggerStyleClass, props.triggerClass)"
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
      :class="
        cn(
          'absolute top-[calc(100%+4px)] z-[18] grid gap-0.5 min-w-[180px] max-w-[min(260px,calc(100vw-24px))]',
          'p-1 bg-paper border border-hairline rounded-[3px] shadow-[0_8px_24px_rgb(25_25_23/0.12)]',
          resolvedAlign === 'start' ? 'start-0 end-auto' : 'end-0 start-auto',
        )
      "
      @keydown="handleMenuKeyDown"
    >
      <template v-for="entry in visibleEntries" :key="entry.id">
        <hr v-if="isSeparator(entry)" class="my-1 mx-0.5 border-0 border-t border-hairline">
        <a
          v-else-if="entry.href && !entry.disabled"
          role="menuitem"
          :href="entry.href"
          :target="entry.target"
          :rel="entry.rel"
          :data-tone="entry.tone"
          :class="actionMenuItemVariants({ tone: entry.tone === 'error' ? 'error' : 'default' })"
          @click="
            entry.onSelect?.();
            if (!entry.keepOpen) open = false;
          "
        >
          <Icon v-if="entry.icon" :icon="entry.icon" :size="15" />
          <span class="flex-1 min-w-0 wrap-anywhere">{{ entry.label }}</span>
          <span v-if="entry.meta" class="shrink-0 text-[12px] text-metadata tabular-nums">
            {{ entry.meta }}
          </span>
        </a>
        <button
          v-else
          type="button"
          role="menuitem"
          :data-tone="entry.tone"
          :class="actionMenuItemVariants({ tone: entry.tone === 'error' ? 'error' : 'default' })"
          :disabled="entry.disabled"
          :aria-disabled="entry.disabled || undefined"
          @click="onSelectItem(entry)"
        >
          <Icon v-if="entry.icon" :icon="entry.icon" :size="15" />
          <span class="flex-1 min-w-0 wrap-anywhere">{{ entry.label }}</span>
          <span v-if="entry.meta" class="shrink-0 text-[12px] text-metadata tabular-nums">
            {{ entry.meta }}
          </span>
        </button>
      </template>
    </div>
  </div>
</template>
