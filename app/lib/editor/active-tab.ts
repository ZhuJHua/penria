import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

/** Meta value: position of the tab panel to show, in the resulting document. */
export const activeTabKey = new PluginKey<DecorationSet>("activeTab");

function decorate(doc: ProseMirrorNode, candidates: number[]) {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== "tabs") return !node.isTextblock;
    const starts: number[] = [];
    node.forEach((_panel, offset) => {
      starts.push(pos + 1 + offset);
    });
    // A removed last panel leaves its position at the end of the tabs content.
    const lastRemoved = candidates.includes(pos + node.nodeSize - 1);
    const start =
      candidates.find((candidate) => starts.includes(candidate)) ??
      starts.at(lastRemoved ? -1 : 0)!;
    const activeIndex = starts.indexOf(start);
    decorations.push(
      Decoration.node(pos, pos + node.nodeSize, {}, { activeIndex }),
      Decoration.node(
        start,
        start + node.child(activeIndex).nodeSize,
        { "data-active": "true" },
        { activePanel: true },
      ),
    );
  });
  return DecorationSet.create(doc, decorations);
}

export function createActiveTabPlugin() {
  return new Plugin<DecorationSet>({
    key: activeTabKey,
    state: {
      init: (_config, state) => decorate(state.doc, []),
      apply: (tr, decorations) => {
        const requested: number | undefined = tr.getMeta(activeTabKey);
        if (!tr.docChanged && requested === undefined) return decorations;
        const current = decorations
          .find(undefined, undefined, (spec) => spec.activePanel)
          .map(({ from }) => tr.mapping.map(from, -1));
        return decorate(tr.doc, requested === undefined ? current : [requested, ...current]);
      },
    },
    props: {
      decorations: (state) => activeTabKey.getState(state),
    },
  });
}
