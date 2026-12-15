import { useLayoutEffect, useRef } from 'react';

/** Use the browser's modal stack and restore focus on close, including when React unmounts the dialog. */
export function useModalDialog(open: boolean) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    dialog.showModal();
    return () => dialog.close();
  }, [open]);
  return ref;
}
