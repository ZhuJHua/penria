<script setup lang="ts">
import { ChevronRight } from "lucide-vue-next";
import type { CategoryTreeNode } from "#shared/lib/reader-types";

const props = defineProps<{
  nodes: readonly CategoryTreeNode[];
  hideEmpty?: boolean;
}>();

const visibleNodes = computed(() =>
  props.nodes
    .filter((node) => !props.hideEmpty || node.totalPostCount > 0)
    .map((node) => ({
      node,
      href: `/categories/${encodeURIComponent(node.slug)}`,
      children: node.children.filter((child) => !props.hideEmpty || child.totalPostCount > 0),
    })),
);
</script>

<template>
  <ul class="tree">
    <li v-for="entry in visibleNodes" :key="entry.node.id">
      <details v-if="entry.children.length" open>
        <summary>
          <ChevronRight
            :size="14"
            :stroke-width="1.65"
            class="od-icon tree-chevron"
            aria-hidden="true"
          />
          <NuxtLink :to="entry.href">{{ entry.node.name }}</NuxtLink>
          <span class="meta tree-count">{{ entry.node.totalPostCount }}</span>
        </summary>
        <CategoryTree :nodes="entry.children" :hide-empty="hideEmpty" />
      </details>
      <NuxtLink v-else class="tree-link" :to="entry.href">
        <span>{{ entry.node.name }}</span>
        <span class="meta tree-count">{{ entry.node.totalPostCount }}</span>
      </NuxtLink>
    </li>
  </ul>
</template>
