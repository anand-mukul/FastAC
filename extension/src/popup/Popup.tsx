import React from 'react';
import App from '../App';
import { ErrorBoundary } from '../components/ErrorBoundary';

export const Popup: React.FC = () => {
  return (
    <div className="w-[388px] min-h-[480px] h-[560px] max-h-[580px] overflow-hidden bg-slate-950 text-slate-100 flex flex-col">
      <ErrorBoundary fallbackTitle="FastAC Paused">
        <App isSidePanel={false} />
      </ErrorBoundary>
    </div>
  );
};

export default Popup;
