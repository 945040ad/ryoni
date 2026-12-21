import { useEffect, useState } from "react";

// App dialogs portal onto document.body, so a centred modal leaves the live page showing beside
// its edges. These are the surfaces every dialog path renders: the marked popups, their scrims,
// and the SSH prompt. role="dialog" stays out of the list because base-ui dropdown popups carry it.
export const appModalSelector = '[data-app-modal], .settings-modal-popup, .settings-modal-backdrop, .overlay-content, .overlay-scrim, .ssh-dialog';

export interface ModalRoot { querySelector(selector: string): unknown }

/** Whether a modal or dialog is on screen right now. */
export function appModalOpen(root: ModalRoot = document): boolean {
  return root.querySelector(appModalSelector) != null;
}

/** React side of appModalOpen. Dialogs portal onto body itself, so its child list is enough. */
export function useAppModal(): boolean {
  const [open, setOpen] = useState(() => appModalOpen());
  useEffect(() => {
    const look = () => setOpen(appModalOpen());
    const observer = new MutationObserver(look);
    observer.observe(document.body, { childList: true });
    look();
    return () => observer.disconnect();
  }, []);
  return open;
}
