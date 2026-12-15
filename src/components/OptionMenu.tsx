import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';

export type MusicChoice = 'default' | 'custom' | 'off';

export interface OptionMenuItem {
  id: string;
  label: string;
  active?: boolean;
  swatch?: string;
  onSelect: () => void;
}

interface OptionMenuProps {
  ariaLabel: string;
  title?: string;
  icon: React.ReactNode;
  label?: string;
  highlighted?: boolean;
  compact?: boolean;
  items: OptionMenuItem[];
}

export const OptionMenu: React.FC<OptionMenuProps> = ({
  ariaLabel,
  title,
  icon,
  label,
  highlighted = false,
  compact = false,
  items,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const edge = useRef<'first' | 'last' | null>(null);
  const closeMenu = () => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };

  useLayoutEffect(() => {
    if (!open) return;
    const buttons = rootRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]');
    if (!buttons?.length) return;
    const active = Array.from(buttons).find((button) => button.getAttribute('aria-checked') === 'true');
    const target = edge.current === 'last' ? buttons[buttons.length - 1] : edge.current === 'first' ? buttons[0] : active;
    edge.current = null;
    const button = target ?? buttons[0];
    button.focus({ preventScroll: true });
    button.scrollIntoView({ block: 'nearest' });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}>
      <button
        ref={trigger}
        aria-controls={open ? menuId : undefined}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          edge.current = event.key === 'ArrowUp' ? 'last' : 'first';
          setOpen(true);
        }}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="menu"
        data-tooltip={title ?? ariaLabel}
        className={
          compact
            ? 'md3-interactive w-8.5 h-8.5 rounded-full flex items-center justify-center cursor-pointer'
            : 'md3-interactive flex items-center gap-1.5 h-8.5 px-2.5 rounded-full text-[12px] font-medium cursor-pointer'
        }
        style={{
          background: highlighted || open
            ? 'var(--md-sys-color-primary-container)'
            : 'var(--md-sys-color-surface-container)',
          color: highlighted || open
            ? 'var(--md-sys-color-on-primary-container)'
            : 'var(--md-sys-color-on-surface-variant)',
          border: compact ? 'none' : '1px solid var(--md-sys-color-outline-variant)',
        }}
      >
        {icon}
        {!compact && label && <span className="toolbar-detail max-w-24 truncate">{label}</span>}
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          onKeyDown={(event) => {
            if (event.key === 'Tab') {
              closeMenu();
              return;
            }
            event.stopPropagation();
            if (event.key === 'Escape') {
              event.preventDefault();
              closeMenu();
              return;
            }
            if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'));
            const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
            const step = event.key === 'ArrowDown' ? 1 : -1;
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
              (index + step + buttons.length) % buttons.length;
            buttons[next]?.focus();
          }}
          aria-label={ariaLabel}
          className="absolute right-0 mt-2 min-w-36 max-h-[calc(100dvh-88px)] studio-scroll overflow-y-auto overscroll-contain p-1.5 rounded-[16px] hig-material z-50 flex flex-col gap-0.5"
          style={{ boxShadow: 'var(--hig-shadow-lg)' }}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitemradio"
              tabIndex={-1}
              aria-checked={Boolean(item.active)}
              onClick={() => {
                closeMenu();
                item.onSelect();
              }}
              className="md3-interactive w-full shrink-0 min-h-10 pointer-coarse:min-h-11 px-2.5 rounded-[10px] text-[12.5px] font-medium flex items-center justify-between gap-3 cursor-pointer whitespace-nowrap"
              style={{
                background: item.active ? 'var(--md-sys-color-primary-container)' : 'transparent',
                color: item.active
                  ? 'var(--md-sys-color-on-primary-container)'
                  : 'var(--md-sys-color-on-surface)',
              }}
            >
              {item.swatch && (
                <span aria-hidden className="size-4 rounded-full border border-[var(--md-sys-color-outline-variant)]"
                  style={{ backgroundColor: item.swatch }} />
              )}
              <span className="flex-1 text-start">{item.label}</span>
              {item.swatch && <span className="text-[11px] font-mono-num text-[var(--md-sys-color-on-surface-variant)]">{item.swatch}</span>}
              {item.active && <Check className="w-3.5 h-3.5 shrink-0" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
