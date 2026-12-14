import { type LucideIcon, MoreHorizontal } from "lucide-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Icon } from "./icon";
import { cn } from "./utils";

export interface ActionMenuItem {
  id: string;
  label: string;
  meta?: string;
  icon?: LucideIcon;
  tone?: "error";
  disabled?: boolean;
  hidden?: boolean;
  /** Keep menu open after selection (useful for toggle controls inside preferences menus). */
  keepOpen?: boolean;
  href?: string;
  target?: string;
  rel?: string;
  onSelect?: () => void;
}

export interface ActionMenuSeparator {
  id: string;
  type: "separator";
  hidden?: boolean;
}

export type ActionMenuEntry = ActionMenuItem | ActionMenuSeparator;

export interface ActionMenuProps {
  label: string;
  /** Visible trigger content; defaults to a subtle horizontal ellipsis icon. */
  triggerContent?: ReactNode;
  triggerVariant?: "button" | "quiet" | "icon";
  triggerClassName?: string;
  align?: "end" | "start";
  disabled?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  items: readonly ActionMenuEntry[];
  className?: string;
}

function isSeparator(entry: ActionMenuEntry): entry is ActionMenuSeparator {
  return "type" in entry && entry.type === "separator";
}

export function ActionMenu({
  label,
  triggerContent,
  triggerVariant = "icon",
  triggerClassName,
  align = "end",
  disabled = false,
  open: controlledOpen,
  onOpenChange,
  items,
  className,
}: ActionMenuProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const controlledRef = useRef(controlledOpen !== undefined);
  controlledRef.current = controlledOpen !== undefined;

  const setOpen = (next: boolean) => {
    if (!controlledRef.current) setInternalOpen(next);
    onOpenChangeRef.current?.(next);
  };

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const visibleEntries = items.filter((entry) => !entry.hidden);

  const focusItemAt = (index: number) => {
    const nodes = [
      ...(panelRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([aria-disabled="true"]):not(:disabled)',
      ) ?? []),
    ];
    if (nodes.length === 0) return;
    const bounded = ((index % nodes.length) + nodes.length) % nodes.length;
    nodes[bounded]?.focus();
  };

  useEffect(() => {
    if (!open) return;

    const raf = window.requestAnimationFrame(() => {
      const nodes = [
        ...(panelRef.current?.querySelectorAll<HTMLElement>(
          '[role="menuitem"]:not([aria-disabled="true"]):not(:disabled)',
        ) ?? []),
      ];
      nodes[0]?.focus();
    });

    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    };

    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);

    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const nodes = [
      ...(panelRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([aria-disabled="true"]):not(:disabled)',
      ) ?? []),
    ];
    if (nodes.length === 0) return;
    const activeIndex = nodes.indexOf(document.activeElement as HTMLElement);

    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusItemAt(activeIndex < 0 ? 0 : activeIndex + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusItemAt(activeIndex < 0 ? nodes.length - 1 : activeIndex - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusItemAt(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusItemAt(nodes.length - 1);
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  function handleTriggerKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
    }
  }

  if (visibleEntries.every(isSeparator)) return null;

  const triggerStyleClass =
    triggerVariant === "button"
      ? "button"
      : triggerVariant === "quiet"
        ? "quiet"
        : "quiet icon-button";

  return (
    <div ref={rootRef} className={cn("action-menu", className)}>
      <button
        ref={triggerRef}
        type="button"
        className={cn(triggerStyleClass, triggerClassName)}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        onClick={() => setOpen(!open)}
        onKeyDown={handleTriggerKeyDown}
      >
        {triggerContent ?? <Icon icon={MoreHorizontal} size={16} />}
      </button>

      {open ? (
        <div
          ref={panelRef}
          id={menuId}
          role="menu"
          aria-label={label}
          className={cn("action-menu-panel", align === "start" && "action-menu-start")}
          onKeyDown={handleMenuKeyDown}
        >
          {visibleEntries.map((entry) => {
            if (isSeparator(entry)) {
              return <hr key={entry.id} className="action-menu-sep" />;
            }

            const content = (
              <>
                {entry.icon ? <Icon icon={entry.icon} size={15} /> : null}
                <span className="action-menu-label">{entry.label}</span>
                {entry.meta ? <span className="action-menu-meta meta">{entry.meta}</span> : null}
              </>
            );

            if (entry.href && !entry.disabled) {
              return (
                <a
                  key={entry.id}
                  role="menuitem"
                  href={entry.href}
                  target={entry.target}
                  rel={entry.rel}
                  data-tone={entry.tone}
                  className="action-menu-item"
                  onClick={() => {
                    entry.onSelect?.();
                    if (!entry.keepOpen) setOpen(false);
                  }}
                >
                  {content}
                </a>
              );
            }

            return (
              <button
                key={entry.id}
                type="button"
                role="menuitem"
                data-tone={entry.tone}
                className="action-menu-item"
                disabled={entry.disabled}
                aria-disabled={entry.disabled || undefined}
                onClick={() => {
                  if (entry.disabled) return;
                  entry.onSelect?.();
                  if (!entry.keepOpen) {
                    setOpen(false);
                    triggerRef.current?.focus({ preventScroll: true });
                  }
                }}
              >
                {content}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
