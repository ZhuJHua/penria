<script setup lang="ts">
import { Button } from "@penria/ui";
import { NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { storeToRefs } from "pinia";
import { t } from "#shared/i18n/admin";
import { useSiteStore } from "~/stores/site";
import { useEditorContext } from "../context";
import InlineInput from "./InlineInput.vue";
import NodeBar from "./NodeBar.vue";

const props = defineProps(nodeViewProps);
const { locale } = storeToRefs(useSiteStore());
const { editable, pickMedia } = useEditorContext();

function toggleCover() {
  if (props.node.attrs.cover) props.updateAttributes({ cover: null });
  else pickMedia("image", (asset) => props.updateAttributes({ cover: asset.url }));
}

function replace() {
  pickMedia("audio", (asset) => {
    const { title } = props.node.attrs;
    props.updateAttributes({
      src: asset.url,
      mediaId: asset.id,
      name: title ?? asset.originalName,
      title: title ?? asset.originalName.replace(/\.[^.]+$/, ""),
    });
  });
}
</script>

<template>
  <NodeViewWrapper as="figure" class="audio-card" data-media="audio">
    <NodeBar class="mb-2.5">
      <img
        v-if="node.attrs.cover"
        class="size-11 shrink-0 rounded-control object-cover"
        :src="node.attrs.cover"
        alt=""
      >
      <div class="grid min-w-0 flex-[1_1_180px] gap-0.5">
        <InlineInput
          class="font-serif font-reading-semibold text-interface text-ink"
          :model-value="node.attrs.title ?? node.attrs.name ?? ''"
          :label="t(locale, 'editorAudioTitle')"
          :disabled="!editable"
          @update:model-value="updateAttributes({ title: $event, name: $event })"
        />
        <InlineInput
          class="font-sans text-meta text-secondary"
          :model-value="node.attrs.artist ?? ''"
          :label="t(locale, 'editorAudioArtist')"
          :disabled="!editable"
          @update:model-value="updateAttributes({ artist: $event })"
        />
      </div>
      <div class="flex flex-wrap items-center gap-3">
        <Button variant="quiet" :disabled="!editable" @click="toggleCover">
          {{ t(locale, node.attrs.cover ? "editorAudioClearCover" : "editorAudioCover") }}
        </Button>
        <Button variant="quiet" :disabled="!editable" @click="replace">
          {{ t(locale, "editorAudioReplace") }}
        </Button>
      </div>
    </NodeBar>
    <audio :src="node.attrs.src" controls preload="metadata" />
  </NodeViewWrapper>
</template>
