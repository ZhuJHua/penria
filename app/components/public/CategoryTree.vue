<script setup lang="ts">
import { ChevronRight } from "lucide-vue-next";
import type { CategoryTreeNode } from "#shared/lib/reader-types";

const props = withDefaults(
  defineProps<{
    nodes: readonly CategoryTreeNode[];
    hideEmpty?: boolean;
    compact?: boolean;
    depth?: number;
  }>(),
  {
    depth: 0,
  },
);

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
  <ul
    :class="[
      'm-0 list-none font-sans font-ui-regular text-[14px] leading-[1.55]',
      depth > 0
        ? compact
          ? 'mb-1.5 ml-[5px] border-l border-hairline pl-3.5 md:ml-2.5'
          : 'ml-[5px] border-l border-hairline pl-[9px] md:ml-2.5 md:pl-3.5'
        : compact
          ? 'flex flex-col p-0'
          : 'p-0',
    ]"
  >
    <li v-for="entry in visibleNodes" :key="entry.node.id">
      <details v-if="entry.children.length" class="group/cat" open>
        <summary
          :class="[
            'group/row flex list-none items-center [&::-webkit-details-marker]:hidden',
            compact
              ? 'min-h-9 gap-2 py-1 md:min-h-8 md:py-[5px]'
              : 'min-h-11 gap-1.5 py-2.5 md:min-h-[38px] md:py-1.5',
          ]"
        >
          <ChevronRight
            :size="14"
            :stroke-width="1.65"
            class="size-3.5 shrink-0 text-secondary transition-transform duration-160 ease-ink group-open/cat:rotate-90"
            aria-hidden="true"
          />
          <NuxtLink
            :to="entry.href"
            :class="[
              'no-underline [overflow-wrap:anywhere] transition-colors duration-160 ease-ink hover:text-ink hover:no-underline',
              compact
                ? depth > 0
                  ? 'font-ui-regular text-[13px] text-secondary'
                  : 'font-ui-medium text-ink'
                : 'font-ui-medium',
            ]"
          >
            {{ entry.node.name }}
          </NuxtLink>
          <span
            :class="[
              'ml-auto flex-none tabular-nums transition-colors duration-160 ease-ink',
              compact
                ? [
                    depth > 0 ? 'text-[11.5px]' : 'text-[12px]',
                    'leading-[1.45] text-sand-9 group-hover/row:text-secondary',
                  ]
                : 'text-[13px] leading-[1.65] text-metadata',
            ]"
          >
            {{ entry.node.totalPostCount }}
          </span>
        </summary>
        <CategoryTree
          :nodes="entry.children"
          :hide-empty="hideEmpty"
          :compact="compact"
          :depth="depth + 1"
        />
      </details>
      <NuxtLink
        v-else
        :class="[
          'group/row flex items-baseline no-underline transition-colors duration-160 ease-ink hover:text-ink hover:no-underline',
          compact
            ? [
                'min-h-9 gap-3 py-1 md:min-h-8 md:py-[5px]',
                depth > 0
                  ? 'font-ui-regular text-[13px] text-secondary'
                  : 'font-ui-regular text-ink',
              ]
            : 'min-h-11 gap-2 py-[5px] font-ui-medium md:min-h-[38px]',
        ]"
        :to="entry.href"
      >
        <span class="[overflow-wrap:anywhere]">{{ entry.node.name }}</span>
        <span
          :class="[
            'ml-auto flex-none tabular-nums transition-colors duration-160 ease-ink',
            compact
              ? [
                  depth > 0 ? 'text-[11.5px]' : 'text-[12px]',
                  'leading-[1.45] text-sand-9 group-hover/row:text-secondary',
                ]
              : 'text-[13px] leading-[1.65] text-metadata',
          ]"
        >
          {{ entry.node.totalPostCount }}
        </span>
      </NuxtLink>
    </li>
  </ul>
</template>
