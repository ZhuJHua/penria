import { getSchema } from "@tiptap/core";
import { EditorState, type Transaction } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";
import { activeTabKey, createActiveTabPlugin } from "./active-tab";
import { createPenriaEditorExtensions } from "./extensions";

const schema = getSchema(createPenriaEditorExtensions());
const panel = (label: string, ...nested: object[]) => ({
  type: "tabPanel",
  attrs: { label },
  content: [{ type: "paragraph" }, ...nested],
});
const tabs = (...content: object[]) => ({ type: "tabs", content });

function createState(...content: object[]) {
  return EditorState.create({
    doc: schema.nodeFromJSON({ type: "doc", content }),
    plugins: [createActiveTabPlugin()],
  });
}

function panelRange(state: EditorState, label: string): [from: number, to: number] {
  let range: [number, number] = [-1, -1];
  state.doc.descendants((node, pos) => {
    if (node.attrs.label === label) range = [pos, pos + node.nodeSize];
  });
  return range;
}

const activate = (state: EditorState, label: string) =>
  state.apply(state.tr.setMeta(activeTabKey, panelRange(state, label)[0]));

const activeLabels = (state: EditorState) =>
  activeTabKey
    .getState(state)!
    .find(undefined, undefined, (spec) => spec.activePanel)
    .map(({ from }) => state.doc.nodeAt(from)!.attrs.label)
    .sort();

describe("active tab plugin", () => {
  it("tracks each tabs node separately, including nested ones", () => {
    const state = createState(tabs(panel("A"), panel("B", tabs(panel("C"), panel("D")))));
    expect(activeLabels(state)).toEqual(["A", "C"]);
    expect(activeLabels(activate(state, "D"))).toEqual(["A", "D"]);
    expect(activeLabels(activate(activate(state, "D"), "B"))).toEqual(["B", "D"]);
  });

  it.each<[string, (state: EditorState) => Transaction, string]>([
    ["typing before the tabs", ({ tr }) => tr.insertText("hi", 1), "C"],
    [
      "renaming it",
      (state) => state.tr.setNodeMarkup(panelRange(state, "C")[0], undefined, { label: "C2" }),
      "C2",
    ],
    ["removing an earlier panel", (state) => state.tr.delete(...panelRange(state, "A")), "C"],
    ["removing it", (state) => state.tr.delete(...panelRange(state, "C")), "B"],
  ])("updates the active last panel after %s", (_name, edit, expected) => {
    const initial = createState({ type: "paragraph" }, tabs(panel("A"), panel("B"), panel("C")));
    const state = activate(initial, "C");
    expect(activeLabels(state.apply(edit(state)))).toEqual([expected]);
  });
});
