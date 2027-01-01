import { type Component, createApp, h, reactive, type VNode } from "vue";

export interface NodeViewSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface NodeViewUiComponents {
  /** Gives each island the locale and labels of the page around the editor. */
  Provider: Component;
  Select: Component;
  Icon: Component;
  IconButton: Component;
}

export interface NodeViewSelectState {
  modelValue: string | null;
  options: readonly NodeViewSelectOption[];
  emptyLabel?: string;
  emptyValue?: null | "";
  ariaLabel: string;
  disabled: boolean;
  triggerClass?: string;
}

export interface NodeViewSelectHandle {
  update: (patch: Partial<NodeViewSelectState>) => void;
  destroy: () => void;
}

let islandCount = 0;

/** Node views live outside the page's component tree, so each control is a Vue app of its own. */
function mountIsland(
  container: HTMLElement,
  ui: NodeViewUiComponents,
  render: () => VNode,
): () => void {
  const app = createApp({ render: () => h(ui.Provider, null, { default: render }) });
  app.config.idPrefix = `node-view-${islandCount++}`;
  app.mount(container);
  return () => app.unmount();
}

export function mountNodeViewSelect(
  container: HTMLElement,
  ui: NodeViewUiComponents,
  initial: NodeViewSelectState,
  onChange: (value: string | null) => void,
): NodeViewSelectHandle {
  const state = reactive<NodeViewSelectState>({ ...initial });

  const destroy = mountIsland(container, ui, () =>
    h(ui.Select, {
      size: "compact",
      modelValue: state.modelValue,
      options: state.options,
      emptyLabel: state.emptyLabel,
      emptyValue: state.emptyValue,
      ariaLabel: state.ariaLabel,
      disabled: state.disabled,
      class: state.triggerClass,
      "onUpdate:modelValue": onChange,
    }),
  );

  return {
    update(patch) {
      Object.assign(state, patch);
    },
    destroy,
  };
}

export interface NodeViewTooltipButtonState {
  label: string;
  ariaExpanded?: boolean;
  disabled?: boolean;
  buttonClass?: string;
}

export interface NodeViewTooltipButtonHandle {
  update: (patch: Partial<NodeViewTooltipButtonState>) => void;
  destroy: () => void;
}

export function mountNodeViewTooltipButton(
  container: HTMLElement,
  ui: NodeViewUiComponents,
  initial: NodeViewTooltipButtonState,
  onClick: () => void,
): NodeViewTooltipButtonHandle {
  const state = reactive<NodeViewTooltipButtonState>({ ...initial });

  const destroy = mountIsland(container, ui, () =>
    h(ui.IconButton, {
      variant: "toolbar",
      label: state.label,
      disabled: state.disabled,
      class: state.buttonClass,
      "aria-expanded": state.ariaExpanded === undefined ? undefined : String(state.ariaExpanded),
      onClick,
    }),
  );

  return {
    update(patch) {
      Object.assign(state, patch);
    },
    destroy,
  };
}

export interface NodeViewActionItem {
  key: string;
  label: string;
  icon: Component;
  disabled?: boolean;
  tone?: "error";
  onClick: () => void;
}

export interface NodeViewActionStripHandle {
  update: (items: readonly NodeViewActionItem[]) => void;
  destroy: () => void;
}

export function mountNodeViewActionStrip(
  container: HTMLElement,
  ui: NodeViewUiComponents,
  initialItems: readonly NodeViewActionItem[],
): NodeViewActionStripHandle {
  const state = reactive<{ items: readonly NodeViewActionItem[] }>({
    items: initialItems,
  });

  const destroy = mountIsland(container, ui, () =>
    h(
      "div",
      { class: "editor-node-actions" },
      state.items.map((item) =>
        h(
          ui.IconButton,
          {
            variant: "toolbar",
            key: item.key,
            label: item.label,
            disabled: item.disabled,
            tone: item.tone,
            size: "xs",
            class: "editor-chip-btn",
            onClick: item.onClick,
          },
          {
            default: () => h(ui.Icon, { icon: item.icon, size: 14 }),
          },
        ),
      ),
    ),
  );

  return {
    update(items) {
      state.items = items;
    },
    destroy,
  };
}
