<script setup lang="ts">
import { Button } from "@penria/ui";
import { NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { storeToRefs } from "pinia";
import { t } from "#shared/i18n/admin";
import { useSiteStore } from "~/stores/site";
import { useEditorContext } from "../context";
import InlineInput from "./InlineInput.vue";
import NodeBar from "./NodeBar.vue";
import WidthControl from "./WidthControl.vue";

const props = defineProps(nodeViewProps);
const { locale } = storeToRefs(useSiteStore());
const { editable, pickMedia } = useEditorContext();

function setCaption(caption: string | null) {
  props.updateAttributes({ caption, alt: caption ?? props.node.attrs.name });
}

function replace() {
  pickMedia("image", (asset) =>
    props.updateAttributes({
      src: asset.url,
      mediaId: asset.id,
      name: asset.originalName,
      alt: props.node.attrs.caption ?? asset.originalName,
      width: asset.width ?? null,
      height: asset.height ?? null,
    }),
  );
}
</script>

<template>
  <NodeViewWrapper
    as="figure"
    class="article-figure"
    data-media="image"
    :data-width-percent="node.attrs.widthPercent"
  >
    <NodeBar class="mb-2">
      <WidthControl
        :model-value="node.attrs.widthPercent"
        :disabled="!editable"
        @update:model-value="updateAttributes({ widthPercent: $event })"
      />
      <Button variant="quiet" :disabled="!editable" @click="replace">
        {{ t(locale, "editorReplaceImage") }}
      </Button>
    </NodeBar>
    <img
      :src="node.attrs.src"
      :alt="node.attrs.alt ?? node.attrs.caption ?? node.attrs.name ?? ''"
      :width="node.attrs.width"
      :height="node.attrs.height"
      loading="lazy"
      decoding="async"
      draggable="false"
    >
    <InlineInput
      class="mt-1.5 text-center font-sans text-meta text-secondary"
      :model-value="node.attrs.caption ?? ''"
      :label="t(locale, 'editorImageCaption')"
      :disabled="!editable"
      @update:model-value="setCaption"
    />
  </NodeViewWrapper>
</template>
