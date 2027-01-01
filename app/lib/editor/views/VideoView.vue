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

function togglePoster() {
  if (props.node.attrs.poster) props.updateAttributes({ poster: null });
  else pickMedia("image", (asset) => props.updateAttributes({ poster: asset.url }));
}

function replace() {
  pickMedia("video", (asset) =>
    props.updateAttributes({ src: asset.url, mediaId: asset.id, name: asset.originalName }),
  );
}
</script>

<template>
  <NodeViewWrapper
    as="figure"
    class="article-figure article-video"
    data-media="video"
    :data-width-percent="node.attrs.widthPercent"
  >
    <NodeBar class="mb-2">
      <WidthControl
        :model-value="node.attrs.widthPercent"
        :disabled="!editable"
        @update:model-value="updateAttributes({ widthPercent: $event })"
      />
      <div class="flex flex-wrap items-center gap-3">
        <Button variant="quiet" :disabled="!editable" @click="togglePoster">
          {{ t(locale, node.attrs.poster ? "editorVideoClearPoster" : "editorVideoPoster") }}
        </Button>
        <Button variant="quiet" :disabled="!editable" @click="replace">
          {{ t(locale, "editorVideoReplace") }}
        </Button>
      </div>
    </NodeBar>
    <video
      :src="node.attrs.src"
      :poster="node.attrs.poster ?? undefined"
      controls
      playsinline
      preload="metadata"
    />
    <InlineInput
      class="mt-1.5 font-sans text-meta text-secondary"
      :model-value="node.attrs.caption ?? ''"
      :label="t(locale, 'editorVideoCaption')"
      :disabled="!editable"
      @update:model-value="updateAttributes({ caption: $event })"
    />
  </NodeViewWrapper>
</template>
