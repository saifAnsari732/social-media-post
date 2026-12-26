"use client";
import { useEffect, useRef } from "react";

const dialogs = [];
const selector = 'a[href],button,input,select,textarea,[tabindex],video[controls]';

export function useDialogFocus(open, onClose) {
  const ref = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const previous = document.activeElement;
    dialogs.push(dialog);
    const focusable = () => Array.from(dialog.querySelectorAll(selector)).filter(el =>
      !el.disabled && el.tabIndex >= 0 && el.getClientRects().length > 0);
    const focusFirst = () => (focusable()[0] || dialog).focus();
    const top = () => dialogs[dialogs.length - 1] === dialog;
    const keydown = event => {
      if (!top()) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close.current?.();
      } else if (event.key === "Tab") {
        const items = focusable();
        if (!items.length) { event.preventDefault(); dialog.focus(); return; }
        const index = items.indexOf(document.activeElement);
        if (event.shiftKey && index <= 0) { event.preventDefault(); items.at(-1).focus(); }
        else if (!event.shiftKey && (index < 0 || index === items.length - 1)) {
          event.preventDefault(); items[0].focus();
        }
      }
    };
    const focusin = event => { if (top() && !dialog.contains(event.target)) focusFirst(); };
    focusFirst();
    document.addEventListener("keydown", keydown, true);
    document.addEventListener("focusin", focusin, true);
    return () => {
      document.removeEventListener("keydown", keydown, true);
      document.removeEventListener("focusin", focusin, true);
      const wasTop = top();
      const index = dialogs.indexOf(dialog);
      if (index >= 0) dialogs.splice(index, 1);
      if (wasTop && previous?.isConnected) previous.focus();
    };
  }, [open]);
  return ref;
}
