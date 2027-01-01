<script setup lang="ts">
import { ChevronDown } from "@lucide/vue";
import { ActionMenu, type ActionMenuItem, Icon, IconButton } from "@penria/ui";
import type { Component } from "vue";

/**
 * Takes its icon as a prop: a slot would make every button render again on each keystroke, when
 * only the pressed state of one or two has changed.
 */
defineProps<{
  label: string;
  icon: Component;
  size?: "default" | "sm";
  pressed?: boolean;
  disabled?: boolean;
  /** Opens a menu instead of running one command. */
  menuItems?: readonly ActionMenuItem[];
}>();

const emit = defineEmits<{ click: [] }>();
</script>

<template>
  <ActionMenu
    v-if="menuItems"
    trigger-variant="toolbar"
    :trigger-pressed="pressed"
    :label="label"
    :items="menuItems"
    :disabled="disabled"
    align="start"
  >
    <template #trigger>
      <Icon :icon="icon" />
      <Icon :icon="ChevronDown" :size="12" />
    </template>
  </ActionMenu>
  <IconButton
    v-else
    variant="toolbar"
    :size="size"
    :label="label"
    :pressed="pressed"
    :disabled="disabled"
    @click="emit('click')"
  >
    <Icon :icon="icon" />
  </IconButton>
</template>
