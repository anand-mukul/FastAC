import React from 'react';
import App from '../App';
import { ErrorBoundary } from '../components/ErrorBoundary';

export const SidePanel: React.FC = () => {
  return (
    <div className="w-full h-screen overflow-hidden bg-slate-950 text-slate-100 flex flex-col">
      <ErrorBoundary fallbackTitle="FastAC SidePanel Paused">
        <App isSidePanel={true} />
      </ErrorBoundary>
    </div>
  );
};

export default SidePanel;
