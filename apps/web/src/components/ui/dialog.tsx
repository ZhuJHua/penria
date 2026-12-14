import { X } from "lucide-react";
import { type PointerEvent, type ReactNode, type RefObject, useEffect, useId, useRef } from "react";
import { t } from "@/i18n";
import { useSite } from "@/lib/preferences";
import { FeedbackNote } from "./badge";
import { Button } from "./button";
import { Icon } from "./icon";
import { cn } from "./utils";

const FOCUSABLE_SELECTOR = [
  'input:not([type="hidden"]):not(:disabled)',
  "textarea:not(:disabled)",
  "select:not(:disabled)",
  "button:not(:disabled)",
  "a[href]",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

export type FocusReturnTarget = HTMLElement | null | (() => HTMLElement | null);

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  id?: string;
  variant?: "dialog" | "drawer";
  initialFocusSelector?: string;
  initialFocusRef?: RefObject<HTMLElement | null>;
  dismissible?: boolean;
  returnFocusTo?: FocusReturnTarget;
  className?: string;
  children: ReactNode;
}

export function Dialog({
  open,
  onClose,
  title,
  id,
  variant = "dialog",
  initialFocusSelector,
  initialFocusRef,
  dismissible = true,
  returnFocusTo,
  className,
  children,
}: DialogProps) {
  const { locale } = useSite();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const returnFocusRef = useRef<FocusReturnTarget | undefined>(returnFocusTo);
  returnFocusRef.current = returnFocusTo;

  const generatedId = useId();
  const titleId = `${id ?? generatedId}-title`;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        triggerRef.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        dialog.showModal();
        const body = bodyRef.current;
        const target =
          initialFocusRef?.current ??
          (initialFocusSelector ? dialog.querySelector<HTMLElement>(initialFocusSelector) : null) ??
          body?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ??
          dialog.querySelector<HTMLElement>("[data-dialog-close]");
        target?.focus({ preventScroll: true });
      }
    } else if (dialog.open) {
      dialog.close();
      const customReturn = returnFocusRef.current;
      const customTarget = typeof customReturn === "function" ? customReturn() : customReturn;
      const prev = triggerRef.current;
      triggerRef.current = null;
      if (customTarget?.isConnected) {
        customTarget.focus({ preventScroll: true });
      } else if (prev?.isConnected) {
        prev.focus({ preventScroll: true });
      }
    }
  }, [open, initialFocusSelector, initialFocusRef]);

  function handlePointerDown(event: PointerEvent<HTMLDialogElement>) {
    if (!dismissible) return;
    const dialog = dialogRef.current;
    if (!dialog || event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const outside =
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom;
    if (outside) onClose();
  }

  return (
    <dialog
      ref={dialogRef}
      id={id}
      aria-labelledby={titleId}
      className={cn("dialog", variant === "drawer" && "drawer", className)}
      onPointerDown={handlePointerDown}
      onCancel={(event) => {
        event.preventDefault();
        if (dismissible) onClose();
      }}
    >
      {open ? (
        <div className="dialog-inner">
          <div className="dialog-head">
            <h2 id={titleId}>{title}</h2>
            <button
              type="button"
              className="quiet icon-button"
              data-dialog-close=""
              aria-label={t(locale, "close")}
              disabled={!dismissible}
              onClick={() => {
                if (dismissible) onClose();
              }}
            >
              <Icon icon={X} />
            </button>
          </div>
          <div ref={bodyRef} data-dialog-body="">
            {children}
          </div>
        </div>
      ) : null}
    </dialog>
  );
}

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: ReactNode;
  message: ReactNode;
  destructive?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  dismissible?: boolean;
  returnFocusTo?: FocusReturnTarget;
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  destructive = false,
  confirmLabel,
  cancelLabel,
  busy = false,
  dismissible,
  returnFocusTo,
}: ConfirmDialogProps) {
  const { locale } = useSite();
  const canDismiss = dismissible ?? !busy;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      dismissible={canDismiss}
      returnFocusTo={returnFocusTo}
      initialFocusSelector="[data-confirm-cancel]"
    >
      <div className="form-stack">
        <FeedbackNote tone={destructive ? "error" : "info"}>{message}</FeedbackNote>
        <div className="od-cluster">
          <Button data-confirm-cancel="" disabled={busy} onClick={onClose}>
            {cancelLabel ?? t(locale, "cancel")}
          </Button>
          <Button
            variant="primary"
            tone={destructive ? "error" : undefined}
            disabled={busy}
            onClick={onConfirm}
          >
            {confirmLabel ?? t(locale, "confirm")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
