import { XIcon as X } from "@phosphor-icons/react";
import * as Dialog from "radix-ui/dialog";
import { useRef, type ReactNode } from "react";
import { Button } from "./button";

interface OverlayProps {
  title: string;
  description?: string;
  open: boolean;
  close: () => void;
  children: ReactNode;
  footer?: ReactNode;
  side?: boolean;
  aboveSettings?: boolean;
  returnFocus?: () => HTMLElement | undefined;
}

export function Overlay({ title, description, open, close, children, footer, side, aboveSettings, returnFocus }: OverlayProps) {
  const opener = useRef<HTMLElement | null>(null);
  const content = useRef<HTMLDivElement>(null);
  return (
    <Dialog.Root open={open} onOpenChange={value => { if (!value) close(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className={aboveSettings ? "overlay-scrim settings-confirm-scrim" : "overlay-scrim"} />
        <Dialog.Content
          ref={content}
          onEscapeKeyDown={event => {
            if (content.current?.querySelector('[data-slot="choice-select-popup"][data-open]')) event.preventDefault();
          }}
          data-app-modal=""
          data-side={side || undefined}
          className={aboveSettings ? "overlay-content settings-confirm-popup" : "overlay-content"}
          {...(!description && { "aria-describedby": undefined })}
          onOpenAutoFocus={event => {
            opener.current = document.activeElement as HTMLElement | null;
            const input = content.current?.querySelector<HTMLElement>("[data-initial-focus]");
            if (input) { event.preventDefault(); input.focus(); }
          }}
          onCloseAutoFocus={event => {
            const target = returnFocus?.() ?? opener.current;
            if (target?.isConnected) {
              event.preventDefault();
              target.focus();
            }
          }}
        >
          <div className="overlay-heading">
            <div>
              <Dialog.Title>{title}</Dialog.Title>
              {description && <Dialog.Description>{description}</Dialog.Description>}
            </div>
            <Dialog.Close asChild><Button variant="ghost-muted" size="icon" aria-label="Close"><X /></Button></Dialog.Close>
          </div>
          <div className="overlay-body">{children}</div>
          {footer && <div className="overlay-footer">{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
