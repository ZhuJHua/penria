import { type Component, createApp, defineComponent, h, reactive } from "vue";

export interface NodeViewSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface NodeViewUiComponents {
  Select: Component;
  EditorToolButton: Component;
  TooltipProvider?: Component;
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

export function mountNodeViewSelect(
  container: HTMLElement,
  ui: NodeViewUiComponents,
  initial: NodeViewSelectState,
  onChange: (value: string | null) => void,
): NodeViewSelectHandle {
  const state = reactive<NodeViewSelectState>({ ...initial });

  const app = createApp(
    defineComponent({
      name: "NodeViewSelectIsland",
      setup() {
        return () =>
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
          });
      },
    }),
  );

  app.mount(container);

  return {
    update(patch) {
      Object.assign(state, patch);
    },
    destroy() {
      app.unmount();
    },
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

  const app = createApp(
    defineComponent({
      name: "NodeViewTooltipButtonIsland",
      setup() {
        return () =>
          h(ui.EditorToolButton, {
            label: state.label,
            disabled: state.disabled,
            class: state.buttonClass,
            "aria-expanded":
              state.ariaExpanded === undefined ? undefined : String(state.ariaExpanded),
            onClick,
          });
      },
    }),
  );

  app.mount(container);

  return {
    update(patch) {
      Object.assign(state, patch);
    },
    destroy() {
      app.unmount();
    },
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

  const app = createApp(
    defineComponent({
      name: "NodeViewActionStripIsland",
      setup() {
        const renderStrip = () =>
          h(
            "div",
            { class: "editor-node-actions" },
            state.items.map((item) =>
              h(
                ui.EditorToolButton,
                {
                  key: item.key,
                  label: item.label,
                  disabled: item.disabled,
                  tone: item.tone,
                  class: "editor-chip-btn min-w-[26px] min-h-[26px] px-1.5 py-0.5 [&>svg]:size-3.5",
                  onClick: item.onClick,
                },
                {
                  default: () =>
                    h(item.icon, { size: 14, class: "shrink-0", "aria-hidden": "true" }),
                },
              ),
            ),
          );

        return () =>
          ui.TooltipProvider
            ? h(
                ui.TooltipProvider,
                { delayDuration: 400, skipDelayDuration: 300 },
                { default: renderStrip },
              )
            : renderStrip();
      },
    }),
  );

  app.mount(container);

  return {
    update(items) {
      state.items = items;
    },
    destroy() {
      app.unmount();
    },
  };
}
