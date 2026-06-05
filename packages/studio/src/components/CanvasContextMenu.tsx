import { useEffect, useRef } from 'react';

export interface ContextMenuPosition {
  x: number;
  y: number;
}

interface CanvasContextMenuProps {
  position: ContextMenuPosition;
  onClose: () => void;
  children: React.ReactNode;
}

export function CanvasContextMenu({ position, onClose, children }: CanvasContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      className="canvas-context-menu"
      style={{ left: position.x, top: position.y }}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </div>
  );
}

interface ContextMenuItemProps {
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}

export function ContextMenuItem({ label, onClick, danger, disabled }: ContextMenuItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      className={`context-menu-item ${danger ? 'danger' : ''}`}
      disabled={disabled}
      onClick={() => {
        if (!disabled) onClick();
      }}
    >
      {label}
    </button>
  );
}
