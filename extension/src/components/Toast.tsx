import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, AlertTriangle, X } from 'lucide-react';

export type ToastVariant = 'success' | 'error' | 'info' | 'warning';

export interface ToastNotification {
  id?: number;
  message: string;
  isError?: boolean;
  variant?: ToastVariant;
}

interface ToastProps {
  notification: ToastNotification | null;
  onDismiss: () => void;
  duration?: number;
}

export const Toast: React.FC<ToastProps> = ({
  notification,
  onDismiss,
  duration = 3200,
}) => {
  const onDismissRef = React.useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!notification || paused) return;
    const timer = setTimeout(() => {
      onDismissRef.current();
    }, duration);
    return () => clearTimeout(timer);
  }, [notification, duration, paused]);

  if (!notification) return null;

  const variant: ToastVariant =
    notification.variant || (notification.isError ? 'error' : 'success');

  const stylesByVariant: Record<
    ToastVariant,
    { border: string; badgeBg: string; iconColor: string; Icon: React.FC<{ className?: string }> }
  > = {
    success: {
      border: 'border-emerald-500/30',
      badgeBg: 'bg-emerald-500/15',
      iconColor: 'text-emerald-400',
      Icon: CheckCircle2,
    },
    error: {
      border: 'border-rose-500/35',
      badgeBg: 'bg-rose-500/15',
      iconColor: 'text-rose-400',
      Icon: AlertCircle,
    },
    warning: {
      border: 'border-amber-500/35',
      badgeBg: 'bg-amber-500/15',
      iconColor: 'text-amber-400',
      Icon: AlertTriangle,
    },
    info: {
      border: 'border-indigo-500/35',
      badgeBg: 'bg-indigo-500/15',
      iconColor: 'text-indigo-400',
      Icon: Info,
    },
  };

  const { border, badgeBg, iconColor, Icon } = stylesByVariant[variant];

  return (
    <div
      key={notification.id || notification.message}
      role="status"
      aria-live="polite"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      style={{
        backgroundColor: 'var(--fa-surface-elevated)',
        boxShadow: 'var(--fa-specular), 0 12px 32px rgba(0, 0, 0, 0.36)',
      }}
      className={`fixed bottom-10 left-3 right-3 mx-auto max-w-sm px-3 py-2 rounded-2xl text-xs font-medium animate-pop-in z-50 flex items-center gap-2.5 border backdrop-blur-xl ${border}`}
    >
      <div className={`w-6 h-6 rounded-full shrink-0 flex items-center justify-center ${badgeBg} ${iconColor}`}>
        <Icon className="w-3.5 h-3.5" />
      </div>
      <span className="flex-1 text-[11.5px] leading-snug font-medium text-slate-100 break-words">
        {notification.message}
      </span>
      <button
        onClick={onDismiss}
        className="fa-icon-btn p-1 -mr-0.5 cursor-pointer shrink-0"
        title="Dismiss notification"
        aria-label="Dismiss notification"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

export default Toast;
