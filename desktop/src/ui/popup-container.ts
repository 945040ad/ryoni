import { useCallback, useState } from "react";

export function usePopupContainer() {
  const [container, setContainer] = useState<HTMLElement>();
  const anchor = useCallback((element: HTMLElement | null) => {
    setContainer(element?.closest<HTMLElement>(".overlay-content, .settings-modal-popup") ?? undefined);
  }, []);
  return { anchor, container };
}
