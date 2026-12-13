import { Dialog } from "@base-ui/react/dialog";
import { XIcon } from "@phosphor-icons/react";
import type { ComponentProps } from "react";
import { Button } from "./button";
import type { Overlay } from "./overlay";

// Settings itself is a Base UI modal. Nested dialogs must share its focus stack.
export function SettingsDialog({ title, description, open, close, children, footer }: Omit<ComponentProps<typeof Overlay>, "side">) {
  return <Dialog.Root open={open} onOpenChange={next => { if (!next) close(); }}>
    <Dialog.Portal>
      <Dialog.Backdrop forceRender className="overlay-scrim settings-confirm-scrim" />
      <Dialog.Popup className="overlay-content settings-confirm-popup">
        <div className="overlay-heading">
          <div><Dialog.Title>{title}</Dialog.Title>{description && <Dialog.Description>{description}</Dialog.Description>}</div>
          <Dialog.Close aria-label="Close" render={<Button variant="ghost-muted" size="icon-sm" />}><XIcon /></Dialog.Close>
        </div>
        <div className="overlay-body">{children}</div>
        {footer && <div className="overlay-footer">{footer}</div>}
      </Dialog.Popup>
    </Dialog.Portal>
  </Dialog.Root>;
}
