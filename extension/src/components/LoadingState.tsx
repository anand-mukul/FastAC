import React from 'react';

export const LoadingState: React.FC<{ message?: string }> = ({
  message = 'Connecting to coding workspace...',
}) => {
  return (
    <div className="flex flex-col gap-3 p-1 animate-fade-in">
      {/* Skeleton Problem Card */}
      <div className="fa-card p-3 flex items-center gap-2.5">
        <div className="w-7 h-7 rounded-[9px] fa-shimmer shrink-0" />
        <div className="flex-1 flex flex-col gap-1.5">
          <div className="h-3 w-3/4 rounded-full fa-shimmer" />
          <div className="h-2.5 w-1/2 rounded-full fa-shimmer" />
        </div>
      </div>

      {/* Skeleton Tab Bar */}
      <div className="fa-segment-track h-8 flex items-center gap-1">
        <div className="flex-1 h-6 rounded-lg fa-shimmer" />
        <div className="flex-1 h-6 rounded-lg opacity-40 fa-shimmer" />
        <div className="flex-1 h-6 rounded-lg opacity-40 fa-shimmer" />
      </div>

      {/* Skeleton Main Card */}
      <div className="fa-card p-4 flex flex-col items-center justify-center gap-2.5 min-h-[160px]">
        <div
          className="w-8 h-8 rounded-full border-2 animate-spin"
          style={{
            borderColor: 'var(--fa-border-strong)',
            borderTopColor: 'var(--fa-accent-text)',
          }}
          role="status"
          aria-label="Loading"
        />
        <span className="text-[11.5px] font-medium text-slate-400 text-center max-w-[230px] leading-snug">
          {message}
        </span>
      </div>
    </div>
  );
};
