import { extendTailwindMerge } from "tailwind-merge";
import { type ClassValue, createCN, createTV, type VariantProps } from "tailwind-variants/lite";
import type { UiClassValue } from "./field";

const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      spacing: ["quiet", "button", "control", "touch"],
    },
    classGroups: {
      "font-size": [
        {
          text: [
            "micro",
            "caption",
            "meta",
            "control",
            "interface",
            "body",
            "heading-sm",
            "heading-md",
            "heading-lg",
            "heading-page",
            "heading-page-latin",
          ],
        },
      ],
      "font-weight": [
        {
          "font-ui": ["light", "regular", "medium", "semibold", "bold"],
          "font-reading": ["light", "regular", "medium", "semibold", "bold"],
        },
      ],
      rounded: [{ rounded: ["control", "panel", "card"] }],
      shadow: [{ shadow: ["popover"] }],
      duration: [{ duration: ["fast", "theme", "page"] }],
    },
  },
});

export const tv = createTV({ twMerge });

export const cn: (...inputs: Array<UiClassValue | ClassValue>) => string = createCN({ twMerge });

export type { ClassValue, VariantProps };

export const controlStyles = tv({
  slots: {
    base: [
      "w-full min-w-0 max-w-full min-h-control pointer-coarse:min-h-touch",
      "border border-control-edge rounded-control bg-paper text-ink",
      "font-sans text-interface max-md:text-[max(16px,1em)] leading-[1.5]",
      "transition-[border-color,background-color,color] duration-fast ease-out",
      "hover:not-disabled:not-aria-[disabled=true]:not-data-[disabled]:border-secondary",
      "focus:border-ink focus-visible:border-ink",
      "disabled:bg-inset disabled:border-hairline disabled:text-metadata disabled:cursor-default",
      "aria-[disabled=true]:bg-inset aria-[disabled=true]:border-hairline aria-[disabled=true]:text-metadata aria-[disabled=true]:cursor-default",
      "data-[disabled]:bg-inset data-[disabled]:border-hairline data-[disabled]:text-metadata data-[disabled]:cursor-default",
      "aria-[invalid=true]:border-danger-accent aria-[invalid=true]:focus:border-danger-accent",
      "data-[invalid]:border-danger-accent data-[invalid]:focus:border-danger-accent",
    ],
    shell: [
      "flex items-center gap-1.5 w-full min-w-0 max-w-full min-h-control pointer-coarse:min-h-touch px-2.5",
      "border border-control-edge rounded-control bg-paper text-ink",
      "font-sans text-interface max-md:text-[max(16px,1em)] leading-[1.5]",
      "transition-[border-color,background-color,color] duration-fast ease-out",
      "hover:not-data-[disabled]:border-secondary",
      "focus-within:border-ink",
      "data-[disabled]:bg-inset data-[disabled]:border-hairline data-[disabled]:text-metadata data-[disabled]:cursor-default",
      "aria-[invalid=true]:border-danger-accent aria-[invalid=true]:focus-within:border-danger-accent",
      "data-[invalid]:border-danger-accent data-[invalid]:focus-within:border-danger-accent",
      "has-[:focus-visible:not([data-control-action])]:outline-2 has-[:focus-visible:not([data-control-action])]:outline-secondary has-[:focus-visible:not([data-control-action])]:outline-offset-2",
      "[:root[data-pointer-focus]_&]:has-[:focus-visible:not([data-control-action])]:outline-none",
    ],
    innerInput: [
      "flex-1 min-w-0 min-h-10 py-[7px] border-0 bg-transparent text-inherit [font:inherit] outline-none",
      "max-md:text-[max(16px,1em)]",
    ],
    action: [
      "inline-grid place-items-center shrink-0 min-w-7 min-h-7 pointer-coarse:min-w-touch pointer-coarse:min-h-touch",
      "border-0 rounded-control bg-transparent text-secondary",
      "transition-[background-color,color] duration-fast ease-ink",
      "hover:not-disabled:bg-inset hover:not-disabled:text-ink",
      "disabled:text-metadata disabled:opacity-50 disabled:cursor-default",
    ],
    dateSegment: [
      "shrink-0 p-px rounded-control tabular-nums outline-none max-md:text-[max(16px,1em)]",
      "focus:bg-ink focus:text-paper",
      "data-[placeholder]:text-metadata data-[placeholder]:focus:text-paper",
    ],
  },
  variants: {
    size: {
      default: {
        base: "px-2.5 py-2",
      },
      compact: {
        base: "min-h-button pointer-coarse:min-h-touch px-2.5 py-1.5 text-control",
        shell: "min-h-button pointer-coarse:min-h-touch text-control",
        innerInput: "min-h-quiet py-[5px]",
      },
    },
    monospace: {
      true: {
        base: "font-mono",
        shell: "font-mono",
      },
    },
    dateShell: {
      true: {
        shell: "gap-0.5 ps-2 pe-1",
        action: "min-w-6 pointer-coarse:min-w-touch",
      },
    },
  },
  defaultVariants: {
    size: "default",
    monospace: false,
    dateShell: false,
  },
});

export const overlayPanelVariants = tv({
  base: [
    "z-(--z-popover) border border-hairline rounded-panel bg-paper text-ink shadow-popover outline-none",
    "origin-(--reka-popper-transform-origin)",
    "data-[side=top]:[--overlay-shift-y:4px] data-[side=top]:[--overlay-shift-x:0px]",
    "data-[side=bottom]:[--overlay-shift-y:-4px] data-[side=bottom]:[--overlay-shift-x:0px]",
    "data-[side=left]:[--overlay-shift-x:4px] data-[side=left]:[--overlay-shift-y:0px]",
    "data-[side=right]:[--overlay-shift-x:-4px] data-[side=right]:[--overlay-shift-y:0px]",
    "data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out",
  ],
});
