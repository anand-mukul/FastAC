import React, { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmationModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmationModal: React.FC<ConfirmationModalProps> = ({
  isOpen,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = true,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="fa-modal-title"
      aria-describedby="fa-modal-desc"
      onClick={onCancel}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm animate-fade-in font-sans"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="fa-card w-full max-w-[330px] p-4 flex flex-col gap-3 animate-pop-in shadow-2xl"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <div
              className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                destructive ? 'bg-amber-500/15 text-amber-400' : 'bg-indigo-500/15 text-indigo-400'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
            </div>
            <h3 id="fa-modal-title" className="text-[13px] font-semibold text-slate-100 leading-tight">
              {title}
            </h3>
          </div>
          <button
            onClick={onCancel}
            className="fa-icon-btn p-1.5 cursor-pointer shrink-0"
            aria-label="Close confirmation dialog"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <p id="fa-modal-desc" className="text-[11.5px] text-slate-300 leading-relaxed pl-9">
          {message}
        </p>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
          <button
            autoFocus
            onClick={onCancel}
            className="fa-btn-secondary px-3 py-1.5 text-[11.5px] font-medium cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            onClick={onConfirm}
            className={`px-3.5 py-1.5 rounded-[10px] text-[11.5px] font-semibold text-white transition-all active:scale-[0.98] cursor-pointer ${
              destructive
                ? 'bg-rose-600 hover:bg-rose-500 shadow-sm'
                : 'fa-btn-primary'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
