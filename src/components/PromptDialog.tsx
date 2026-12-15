import React from 'react';
import { useModalDialog } from '../hooks/useModalDialog';
import { createPortal } from 'react-dom';

interface PromptDialogProps {
  titleId: string;
  descriptionId?: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
  celebrate?: boolean;
}

const sparkColors = ['#ffda58', '#6df1ff', '#ff8dc5', '#ab99ff', '#69ffc6', '#ff9c54'];

function CopyFireworks() {
  return (
    <div className="copy-fireworks" aria-hidden="true">
      {[0, 1].map(side => (
        <svg key={side} viewBox="-90 -90 180 180" strokeLinecap="round" strokeWidth="4">
          {Array.from({ length: 18 }, (_, i) => (
            <line
              key={i}
              x2="84"
              transform={`rotate(${i * 20 + side * 10}) scale(${i % 2 ? 0.68 : 1})`}
              stroke={sparkColors[(i + side) % sparkColors.length]}
            />
          ))}
        </svg>
      ))}
    </div>
  );
}

/** Keep the prompt and its next steps reachable on short screens and trap focus while copying. */
export function PromptDialog({ titleId, descriptionId, onClose, children, wide, celebrate }: PromptDialogProps) {
  const ref = useModalDialog(true);
  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      className="studio-prompt"
      style={{ width: wide ? '560px' : '392px' }}
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {celebrate && <CopyFireworks />}
      <div className="hig-material-elevated p-4 flex flex-col gap-3 palette-enter">{children}</div>
    </dialog>,
    document.body
  );
}
