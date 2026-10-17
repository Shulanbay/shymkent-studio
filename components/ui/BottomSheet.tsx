'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  closeLabel: string;
  children: ReactNode;
  /** Pinned under the scrolling content (e.g. the confirm button). */
  footer?: ReactNode;
}

/**
 * Modal sheet: slides up from the bottom on phones, a centred dialog on wide
 * screens. Built on the native <dialog>, so the browser provides the focus
 * trap, Escape, the inert page behind it and the return of focus to the
 * element that opened it. Swiping the header down closes it too, but is never
 * the only way: there is a close button, Escape and a tap on the backdrop.
 */
export function BottomSheet({ open, onClose, title, description, closeLabel, children, footer }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  const drag = useRef<{ startY: number; dy: number } | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
    if (!open) return;
    // The page behind must not scroll while the sheet is open.
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = previous;
    };
  }, [open]);

  const setOffset = (dy: number) => {
    if (ref.current) ref.current.style.transform = dy > 0 ? `translateY(${dy}px)` : '';
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
      className="sheet m-0 mt-auto w-full max-w-none max-h-[88dvh] rounded-t-3xl bg-white p-0 text-text-primary shadow-2xl backdrop:bg-black/50 md:m-auto md:max-w-lg md:rounded-3xl"
    >
      {open && (
        <div className="flex max-h-[88dvh] flex-col">
          <div
            className="shrink-0 touch-none px-5 pt-3 pb-3 md:pt-5"
            onPointerDown={(event) => {
              if ((event.target as HTMLElement).closest('button')) return;
              drag.current = { startY: event.clientY, dy: 0 };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (!drag.current) return;
              drag.current.dy = event.clientY - drag.current.startY;
              setOffset(drag.current.dy);
            }}
            onPointerUp={() => {
              const dy = drag.current?.dy ?? 0;
              drag.current = null;
              setOffset(0);
              if (dy > 90) onClose();
            }}
            onPointerCancel={() => {
              drag.current = null;
              setOffset(0);
            }}
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-border-light md:hidden" aria-hidden="true" />
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 id={titleId} className="text-xl font-bold leading-tight tracking-normal">
                  {title}
                </h2>
                {description && (
                  <p id={descId} className="mt-1 text-sm text-text-secondary">
                    {description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={closeLabel}
                className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-text-secondary hover:bg-bg-light"
              >
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4">{children}</div>
          {footer && <div className="shrink-0 border-t border-border-light bg-white px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">{footer}</div>}
          {!footer && <div className="shrink-0 pb-[env(safe-area-inset-bottom)]" />}
        </div>
      )}
    </dialog>
  );
}
