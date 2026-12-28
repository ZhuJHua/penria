<script setup lang="ts">
import { ChevronDown, ChevronRight, FolderPlus, Pencil, Trash2 } from "@lucide/vue";
import { storeToRefs } from "pinia";
import type { CategoryTreeNode } from "#shared/contracts";
import { t, tf } from "#shared/i18n/admin";
import { ActionMenu, Button, Icon } from "~/components/ui";
import { useSiteStore } from "~/stores/site";

const props = withDefaults(
  defineProps<{
    nodes: readonly CategoryTreeNode[];
    collapsedIds: ReadonlySet<string>;
    flatCategoryIds: readonly string[];
    busy: boolean;
    isRoot?: boolean;
  }>(),
  {
    isRoot: false,
  },
);

const emit = defineEmits<{
  toggle: [id: string];
  edit: [node: CategoryTreeNode];
  addSub: [parentId: string];
  delete: [payload: { cat: CategoryTreeNode; nextFocusId: string | null }];
}>();

const { locale } = storeToRefs(useSiteStore());

function nextFocusFor(id: string) {
  const flatIdx = props.flatCategoryIds.indexOf(id);
  return props.flatCategoryIds[flatIdx + 1] ?? props.flatCategoryIds[flatIdx - 1] ?? null;
}

function branchCountText(node: CategoryTreeNode) {
  const total = node.totalPostCount ?? node.postCount ?? 0;
  const direct = node.directPostCount ?? total;
  return node.children.length > 0
    ? tf(locale.value, "adminCategoryBranchCounts", { direct, total })
    : tf(locale.value, "articleCount", { count: total });
}
</script>

<template>
  <ul
    v-if="props.nodes.length > 0"
    :class="
      props.isRoot
        ? 'list-none m-0 p-0 border-t border-hairline'
        : 'list-none m-0 p-0 ms-[5px] ps-[9px] md:ms-2.5 md:ps-3.5 border-s border-hairline'
    "
  >
    <li v-for="node in props.nodes" :key="node.id" :data-category-row="node.id">
      <div
        class="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto] gap-1.5 md:gap-x-6 md:gap-y-2 items-start border-b border-hairline py-3 transition-colors duration-180 ease-out"
      >
        <div class="grid gap-[3px] content-start min-w-0 wrap-anywhere">
          <div class="flex flex-wrap items-center gap-2 min-w-0">
            <Button
              v-if="node.children.length > 0"
              variant="icon"
              :aria-expanded="!props.collapsedIds.has(node.id)"
              :aria-label="
                t(
                  locale,
                  props.collapsedIds.has(node.id) ? 'adminExpandCategory' : 'adminCollapseCategory',
                )
              "
              @click="emit('toggle', node.id)"
            >
              <Icon
                :icon="props.collapsedIds.has(node.id) ? ChevronRight : ChevronDown"
                :size="15"
              />
            </Button>
            <span class="font-ui-semibold text-ink wrap-anywhere">{{ node.name }}</span>
          </div>
          <div
            class="inline-flex flex-wrap items-center gap-1.5 tabular-nums text-metadata text-[13px]"
          >
            <span class="font-mono">/{{ node.slug }}</span>
            <span aria-hidden="true">·</span>
            <span>{{ branchCountText(node) }}</span>
          </div>
          <span
            v-if="node.description"
            class="text-[13px]/[1.65] font-sans text-metadata tabular-nums wrap-anywhere"
          >
            {{ node.description }}
          </span>
        </div>

        <div class="inline-flex flex-wrap items-center justify-start md:justify-end gap-1.5">
          <Button variant="quiet" :disabled="props.busy" @click="emit('edit', node)">
            <Icon :icon="Pencil" :size="14" />
            {{ t(locale, "edit") }}
          </Button>
          <ActionMenu
            v-if="node.depth < 3"
            :label="t(locale, 'moreActions')"
            :disabled="props.busy"
            :items="[
              {
                id: 'add-sub',
                label: t(locale, 'adminAddSubcategory'),
                icon: FolderPlus,
                onSelect: () => emit('addSub', node.id),
              },
              { id: 'sep-del', type: 'separator' },
              {
                id: 'delete',
                label: t(locale, 'delete'),
                icon: Trash2,
                tone: 'error',
                onSelect: () => emit('delete', { cat: node, nextFocusId: nextFocusFor(node.id) }),
              },
            ]"
          />
          <Button
            v-else
            variant="icon"
            tone="error"
            :disabled="props.busy"
            :aria-label="t(locale, 'delete')"
            :title="t(locale, 'delete')"
            @click="emit('delete', { cat: node, nextFocusId: nextFocusFor(node.id) })"
          >
            <Icon :icon="Trash2" :size="15" />
          </Button>
        </div>
      </div>

      <CategoryBranch
        v-if="node.children.length > 0 && !props.collapsedIds.has(node.id)"
        :nodes="node.children"
        :collapsed-ids="props.collapsedIds"
        :flat-category-ids="props.flatCategoryIds"
        :busy="props.busy"
        @toggle="emit('toggle', $event)"
        @edit="emit('edit', $event)"
        @add-sub="emit('addSub', $event)"
        @delete="emit('delete', $event)"
      />
    </li>
  </ul>
</template>
