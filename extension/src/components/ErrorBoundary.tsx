import { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    errorInfo: null,
  };

  public static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[FastAC UI Crash ErrorBoundary]:', error, errorInfo);
    this.setState({ errorInfo });
  }

  private handleReload = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[420px] p-6 flex flex-col items-center justify-center text-center bg-slate-950 text-slate-100 font-sans select-none">
          <div className="fa-card p-6 max-w-xs w-full flex flex-col items-center gap-3">
            <div className="w-11 h-11 rounded-[12px] bg-amber-500/15 border border-amber-500/25 flex items-center justify-center text-amber-400">
              <AlertTriangle className="w-5 h-5" />
            </div>

            <h2 className="text-sm font-semibold text-slate-100">
              {this.props.fallbackTitle || 'Companion Paused'}
            </h2>

            <p className="text-[11.5px] text-slate-400 leading-relaxed">
              FastAC encountered a render interruption. Your problem context and drafts remain preserved.
            </p>

            <button
              onClick={this.handleReload}
              className="fa-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reload Companion</span>
            </button>

            {this.state.error && (
              <details className="mt-2 w-full text-left">
                <summary className="text-[10.5px] text-slate-400 hover:text-slate-200 cursor-pointer">
                  Technical details
                </summary>
                <pre className="fa-well mt-2 p-2.5 text-[10px] text-rose-400 overflow-x-auto whitespace-pre-wrap font-mono">
                  {this.state.error.message || String(this.state.error)}
                </pre>
              </details>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
