import type { NodeViewProps, NodeViewRenderer } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { VueNodeViewRenderer } from "@tiptap/vue-3";
import type { Component } from "vue";

function closest(target: EventTarget | null, selector: string): Element | null {
  const element = target instanceof Element ? target : (target as Node | null)?.parentElement;
  return element?.closest(selector) ?? null;
}

/**
 * Renders a node with a Vue component. Elements marked `data-node-controls` belong to the
 * component alone, so ProseMirror leaves their events and everything outside the node's content
 * to Vue.
 */
export function vueNodeView(component: Component<NodeViewProps>): NodeViewRenderer {
  return VueNodeViewRenderer(component, {
    stopEvent: ({ event }) => closest(event.target, "[data-node-controls], audio, video") !== null,
    ignoreMutation: ({ mutation }) =>
      closest(mutation.target, "[data-node-view-wrapper], [data-node-view-content]")?.hasAttribute(
        "data-node-view-wrapper",
      ) ?? false,
    // The default skips decoration changes, which carry the active tab.
    update: ({ oldNode, newNode, updateProps }) => {
      if (oldNode.type !== newNode.type) return false;
      updateProps();
      return true;
    },
  });
}

/**
 * Edits a node from its view. Vue wraps the `node` and `view` props in proxies ProseMirror cannot
 * use, so the change gets the original node from the document.
 */
export function editNode(
  { editor, getPos }: Pick<NodeViewProps, "editor" | "getPos">,
  change: (tr: Transaction, node: ProseMirrorNode, pos: number) => void,
) {
  editor.commands.command(({ tr }) => {
    const pos = getPos()!;
    change(tr, tr.doc.nodeAt(pos)!, pos);
    return true;
  });
}
