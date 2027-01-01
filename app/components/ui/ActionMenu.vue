<script lang="ts">
import type { Component } from "vue";
import { cn, overlayPanelVariants, tv } from "./tv";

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

const actionMenuStyles = tv({
  slots: {
    root: "relative inline-flex",
    content: [
      overlayPanelVariants(),
      "grid gap-0.5 w-max min-w-[min(180px,calc(100vw-24px))] max-w-[min(260px,calc(100vw-24px))]",
      "max-h-[min(calc(100dvh-24px),var(--reka-dropdown-menu-content-available-height))] overflow-y-auto overscroll-contain p-1",
    ],
    separator: "my-1 mx-0.5 h-px bg-hairline",
    item: [
      "flex items-center gap-2 w-full min-h-[42px] md:min-h-9 pointer-coarse:min-h-11 px-2.5 py-1.5",
      "border-0 rounded-control bg-transparent font-sans text-control leading-[1.45] font-ui-medium",
      "text-start no-underline select-none cursor-pointer outline-none",
      "transition-[background-color,color] duration-160 ease-ink",
      "data-[disabled]:text-metadata data-[disabled]:opacity-65 data-[disabled]:cursor-default",
    ],
    itemLabel: "flex-1 min-w-0 wrap-anywhere",
    itemMeta: "shrink-0 text-[12px] text-metadata tabular-nums",
  },
  variants: {
    tone: {
      default: {
        item: "text-ink data-[highlighted]:bg-inset",
      },
      error: {
        item: "text-danger data-[highlighted]:bg-danger-bg data-[highlighted]:text-danger",
      },
    },
  },
  defaultVariants: {
    tone: "default",
  },
});
</script>

<script setup lang="ts">
import { MoreHorizontal } from "@lucide/vue";
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "reka-ui";
import { computed, ref } from "vue";
import { buttonVariants } from "./Button.vue";
import type { UiClassValue } from "./field-utils";
import Icon from "./Icon.vue";
import Tooltip from "./Tooltip.vue";

const props = withDefaults(
  defineProps<{
    label: string;
    triggerVariant?: "button" | "quiet" | "icon";
    triggerClass?: UiClassValue;
    align?: "end" | "start";
    disabled?: boolean;
    items: readonly ActionMenuEntry[];
    class?: UiClassValue;
  }>(),
  {
    triggerVariant: "icon",
    align: "end",
    disabled: false,
  },
);

const open = ref(false);
const triggerRef = ref<HTMLButtonElement | null>(null);
const styles = actionMenuStyles();
const errorItemClass = actionMenuStyles({ tone: "error" }).item();
const defaultItemClass = styles.item();

const visibleEntries = computed(() => props.items.filter((entry) => !entry.hidden));
const hasVisibleItems = computed(() => !visibleEntries.value.every(isSeparator));
const showIconTooltip = computed(() => props.triggerVariant === "icon");

const triggerClass = computed(() =>
  cn(
    buttonVariants({
      variant: props.triggerVariant === "button" ? "default" : props.triggerVariant,
    }),
    props.triggerClass,
  ),
);

function handleSelect(event: Event, entry: ActionMenuItem) {
  if (entry.disabled) {
    event.preventDefault();
    return;
  }
  if (entry.keepOpen) {
    event.preventDefault();
  } else {
    // Move focus back to the connected trigger before invoking onSelect so a dialog opened by
    // the action captures the trigger instead of the portaled menuitem about to unmount.
    triggerRef.value?.focus({ preventScroll: true });
  }
  entry.onSelect?.();
}
</script>

<template>
  <div v-if="hasVisibleItems" :class="cn(styles.root(), props.class)">
    <DropdownMenuRoot v-model:open="open" :modal="false">
      <Tooltip
        v-if="showIconTooltip"
        :content="props.label"
        decorative
        :disabled="props.disabled || open"
      >
        <DropdownMenuTrigger as-child :disabled="props.disabled">
          <button
            ref="triggerRef"
            type="button"
            :class="triggerClass"
            :aria-label="props.label"
            :disabled="props.disabled"
          >
            <slot name="trigger">
              <Icon :icon="MoreHorizontal" :size="16" />
            </slot>
          </button>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuTrigger v-else as-child :disabled="props.disabled">
        <button
          ref="triggerRef"
          type="button"
          :class="triggerClass"
          :aria-label="props.label"
          :disabled="props.disabled"
        >
          <slot name="trigger">
            <Icon :icon="MoreHorizontal" :size="16" />
          </slot>
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuPortal>
        <DropdownMenuContent
          :align="props.align"
          :side-offset="4"
          :collision-padding="8"
          :aria-label="props.label"
          data-menu-content=""
          :class="styles.content()"
        >
          <template v-for="entry in visibleEntries" :key="entry.id">
            <DropdownMenuSeparator v-if="isSeparator(entry)" :class="styles.separator()" />
            <DropdownMenuItem
              v-else-if="entry.href && !entry.disabled"
              as="a"
              :href="entry.href"
              :target="entry.target"
              :rel="entry.rel ?? (entry.target === '_blank' ? 'noopener noreferrer' : undefined)"
              :text-value="entry.label"
              :data-tone="entry.tone"
              :class="entry.tone === 'error' ? errorItemClass : defaultItemClass"
              @select="(e) => handleSelect(e, entry)"
            >
              <Icon v-if="entry.icon" :icon="entry.icon" :size="15" />
              <span :class="styles.itemLabel()">{{ entry.label }}</span>
              <span v-if="entry.meta" :class="styles.itemMeta()">
                {{ entry.meta }}
              </span>
            </DropdownMenuItem>
            <DropdownMenuItem
              v-else
              :disabled="entry.disabled"
              :text-value="entry.label"
              :data-tone="entry.tone"
              :class="entry.tone === 'error' ? errorItemClass : defaultItemClass"
              @select="(e) => handleSelect(e, entry)"
            >
              <Icon v-if="entry.icon" :icon="entry.icon" :size="15" />
              <span :class="styles.itemLabel()">{{ entry.label }}</span>
              <span v-if="entry.meta" :class="styles.itemMeta()">
                {{ entry.meta }}
              </span>
            </DropdownMenuItem>
          </template>
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenuRoot>
  </div>
</template>
