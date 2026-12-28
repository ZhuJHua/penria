<script setup lang="ts">
import { ChevronRight } from "@lucide/vue";
import { storeToRefs } from "pinia";
import type { CategoryTreeNode } from "#shared/contracts";
import { t } from "#shared/i18n";
import { useSiteStore } from "~/stores/site";
import { animateEntrance } from "~/utils/motion";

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

const emit = defineEmits<{
  navigate: [];
}>();

const route = useRoute();
const { locale } = storeToRefs(useSiteStore());
const treeId = useId();
const collapsedIds = ref<Set<string>>(new Set());

const normalizedPath = computed(() => route.path.replace(/\/$/, "") || "/");

const visibleNodes = computed(() =>
  props.nodes
    .filter((node) => !props.hideEmpty || node.totalPostCount > 0)
    .map((node) => ({
      node,
      href: `/categories/${encodeURIComponent(node.slug)}`,
      children: node.children.filter((child) => !props.hideEmpty || child.totalPostCount > 0),
    })),
);

// Leaves reserve the chevron slot only when a sibling at the same depth is collapsible.
const indentLeaves = computed(() => visibleNodes.value.some((entry) => entry.children.length > 0));

function isExpanded(id: string): boolean {
  return !collapsedIds.value.has(id);
}

async function toggleExpanded(id: string) {
  const next = new Set(collapsedIds.value);
  const expanding = next.delete(id);
  if (!expanding) next.add(id);
  collapsedIds.value = next;
  if (!expanding) return;
  await nextTick();
  const branch = document.getElementById(`${treeId}-${id}`);
  if (branch) animateEntrance([branch], { duration: 200, offsetY: -4 });
}
</script>

<template>
  <!-- Nested margins center the guide line under the parent chevron and start child rows at the parent label. -->
  <ul
    :class="[
      'm-0 list-none font-sans font-ui-regular text-[14px] leading-[1.55]',
      depth > 0
        ? compact
          ? 'mb-1 ml-[7.5px] border-l border-hairline pl-[17.5px]'
          : 'ml-[11.5px] border-l border-hairline pl-[23.5px] md:ml-[9.5px] md:pl-[19.5px]'
        : compact
          ? 'flex flex-col p-0'
          : 'p-0',
    ]"
  >
    <li v-for="entry in visibleNodes" :key="entry.node.id">
      <template v-if="entry.children.length">
        <div
          :class="[
            'group/row flex items-center gap-1',
            compact ? 'min-h-9 md:min-h-7' : 'min-h-11 md:min-h-[38px]',
          ]"
        >
          <button
            type="button"
            :aria-expanded="isExpanded(entry.node.id)"
            :aria-controls="`${treeId}-${entry.node.id}`"
            :aria-label="
              t(locale, isExpanded(entry.node.id) ? 'adminCollapseCategory' : 'adminExpandCategory')
            "
            :class="[
              'inline-flex shrink-0 items-center justify-center rounded-md border-0 bg-transparent text-secondary transition-colors duration-160 ease-ink hover:bg-inset hover:text-ink',
              compact ? '-ml-1.5 size-7' : '-ml-2 size-10 md:-ml-1.5 md:size-8',
            ]"
            @click="toggleExpanded(entry.node.id)"
          >
            <ChevronRight
              :size="14"
              :class="[
                'size-3.5 shrink-0 transition-transform duration-160 ease-ink',
                isExpanded(entry.node.id) && 'rotate-90',
              ]"
              aria-hidden="true"
            />
          </button>
          <NuxtLink
            :to="entry.href"
            :aria-current="normalizedPath === entry.href ? 'page' : undefined"
            :class="[
              'group/link flex min-w-0 flex-1 items-center no-underline transition-colors duration-160 ease-ink hover:text-ink hover:no-underline aria-[current=page]:font-ui-semibold aria-[current=page]:text-ink',
              compact
                ? [
                    'min-h-9 gap-3 py-1 md:min-h-7 md:py-[3px]',
                    depth > 0
                      ? 'font-ui-regular text-[13px] text-secondary'
                      : 'font-ui-medium text-ink',
                  ]
                : 'min-h-11 gap-2 py-2 font-ui-medium md:min-h-[38px] md:py-1.5',
            ]"
            @click="emit('navigate')"
          >
            <span
              class="min-w-0 [overflow-wrap:anywhere] group-aria-[current=page]/link:underline group-aria-[current=page]/link:underline-offset-4"
            >
              {{ entry.node.name }}
            </span>
            <span
              :class="[
                'ml-auto flex-none tabular-nums transition-colors duration-160 ease-ink',
                compact
                  ? [
                      depth > 0 ? 'text-[11.5px]' : 'text-[12px]',
                      'leading-[1.45] text-metadata group-hover/row:text-ink',
                    ]
                  : 'text-[13px] leading-[1.65] text-metadata',
              ]"
            >
              {{ entry.node.totalPostCount }}
            </span>
          </NuxtLink>
        </div>
        <div v-show="isExpanded(entry.node.id)" :id="`${treeId}-${entry.node.id}`">
          <CategoryTree
            :nodes="entry.children"
            :hide-empty="hideEmpty"
            :compact="compact"
            :depth="depth + 1"
            @navigate="emit('navigate')"
          />
        </div>
      </template>
      <NuxtLink
        v-else
        :aria-current="normalizedPath === entry.href ? 'page' : undefined"
        :class="[
          'group/row flex items-center no-underline transition-colors duration-160 ease-ink hover:text-ink hover:no-underline aria-[current=page]:font-ui-semibold aria-[current=page]:text-ink',
          compact
            ? [
                'min-h-9 gap-3 py-1 md:min-h-7 md:py-[3px]',
                depth > 0
                  ? 'font-ui-regular text-[13px] text-secondary'
                  : 'font-ui-regular text-ink',
              ]
            : 'min-h-11 gap-2 py-2 font-ui-medium md:min-h-[38px] md:py-1.5',
          indentLeaves && (compact ? 'pl-[26px]' : 'pl-9 md:pl-[30px]'),
        ]"
        :to="entry.href"
        @click="emit('navigate')"
      >
        <span
          class="[overflow-wrap:anywhere] group-aria-[current=page]/row:underline group-aria-[current=page]/row:underline-offset-4"
        >
          {{ entry.node.name }}
        </span>
        <span
          :class="[
            'ml-auto flex-none tabular-nums transition-colors duration-160 ease-ink',
            compact
              ? [
                  depth > 0 ? 'text-[11.5px]' : 'text-[12px]',
                  'leading-[1.45] text-metadata group-hover/row:text-ink',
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
