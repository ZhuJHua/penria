<script lang="ts">
import type { Component } from "vue";
import { cn, overlayPanelVariants, tv } from "../tv";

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
      "flex items-center gap-2 w-full min-h-control md:min-h-button pointer-coarse:min-h-touch px-2.5 py-1.5",
      "border-0 rounded-control bg-transparent font-sans text-control leading-[1.45] font-ui-medium",
      "text-start no-underline select-none cursor-pointer outline-none",
      "transition-[background-color,color] duration-fast ease-ink",
      "data-[disabled]:text-metadata data-[disabled]:opacity-65 data-[disabled]:cursor-default",
    ],
    itemLabel: "flex-1 min-w-0 wrap-anywhere",
    itemMeta: "shrink-0 text-caption text-metadata tabular-nums",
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
  ToolbarButton,
} from "reka-ui";
import { computed, ref } from "vue";
import { resolveControlElement, type UiClassValue } from "../field";
import { buttonVariants } from "./Button.vue";
import Icon from "./Icon.vue";
import { toolbarButtonVariants } from "./IconButton.vue";
import { injectToolbarContext } from "./Toolbar.vue";
import Tooltip from "./Tooltip.vue";

const props = withDefaults(
  defineProps<{
    label: string;
    triggerVariant?: "button" | "quiet" | "icon" | "toolbar";
    triggerClass?: UiClassValue;
    triggerPressed?: boolean;
    restoreFocusOnSelect?: boolean;
    loop?: boolean;
    align?: "end" | "start";
    disabled?: boolean;
    items: readonly ActionMenuEntry[];
    class?: UiClassValue;
  }>(),
  {
    triggerVariant: "icon",
    triggerPressed: undefined,
    restoreFocusOnSelect: true,
    align: "end",
    disabled: false,
  },
);

const open = ref(false);
const triggerRef = ref<unknown>(null);
const triggerTag = injectToolbarContext(null) ? ToolbarButton : "button";
const styles = actionMenuStyles();
const errorItemClass = actionMenuStyles({ tone: "error" }).item();
const defaultItemClass = styles.item();

const visibleEntries = computed(() => props.items.filter((entry) => !entry.hidden));
const hasVisibleItems = computed(() => !visibleEntries.value.every(isSeparator));

const triggerClass = computed(() =>
  cn(
    props.triggerVariant === "toolbar"
      ? toolbarButtonVariants()
      : buttonVariants({
          variant: props.triggerVariant === "button" ? "default" : props.triggerVariant,
        }),
    props.triggerClass,
  ),
);

function itemElement({ href, target, rel, disabled }: ActionMenuItem) {
  if (!href || disabled) return {};
  return {
    as: "a" as const,
    href,
    target,
    rel: rel ?? (target === "_blank" ? "noopener noreferrer" : undefined),
  };
}

let skipFocusReturn = false;

function handleCloseAutoFocus(event: Event) {
  if (skipFocusReturn) event.preventDefault();
  skipFocusReturn = false;
}

function handleSelect(event: Event, entry: ActionMenuItem) {
  if (entry.disabled) {
    event.preventDefault();
    return;
  }
  if (entry.keepOpen) {
    event.preventDefault();
  } else if (!props.restoreFocusOnSelect) {
    skipFocusReturn = true;
  } else {
    // Move focus back to the connected trigger before invoking onSelect so a dialog opened by
    // the action captures the trigger instead of the portaled menuitem about to unmount.
    resolveControlElement(triggerRef.value)?.focus({ preventScroll: true });
  }
  entry.onSelect?.();
}
</script>

<template>
  <div v-if="hasVisibleItems" :class="cn(styles.root(), props.class)">
    <DropdownMenuRoot v-model:open="open" :modal="false">
      <Tooltip
        :content="props.label"
        decorative
        :disabled="props.triggerVariant === 'button' || props.disabled || open"
      >
        <DropdownMenuTrigger as-child :disabled="props.disabled">
          <component
            :is="triggerTag"
            ref="triggerRef"
            type="button"
            :class="triggerClass"
            :aria-label="props.label"
            :aria-pressed="props.triggerPressed"
            :disabled="props.disabled"
          >
            <slot name="trigger">
              <Icon :icon="MoreHorizontal" :size="16" />
            </slot>
          </component>
        </DropdownMenuTrigger>
      </Tooltip>

      <DropdownMenuPortal>
        <DropdownMenuContent
          :align="props.align"
          :loop="props.loop"
          :side-offset="4"
          :collision-padding="8"
          :aria-label="props.label"
          data-menu-content=""
          :class="styles.content()"
          @close-auto-focus="handleCloseAutoFocus"
        >
          <template v-for="entry in visibleEntries" :key="entry.id">
            <DropdownMenuSeparator v-if="isSeparator(entry)" :class="styles.separator()" />
            <DropdownMenuItem
              v-else
              v-bind="itemElement(entry)"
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
