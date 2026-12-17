import React, { useState } from 'react';
import {
  Lock,
  Mail,
  User,
  Eye,
  EyeOff,
  Code2,
  ExternalLink,
  ClipboardPaste,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AuthService } from '../services/auth-service';

interface AuthGateProps {
  onNotify?: (message: string, isError?: boolean) => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({ onNotify }) => {
  const { login, register, loginWithToken } = useAuth();

  const [tab, setTab] = useState<'signin' | 'signup' | 'token'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [sessionTokenInput, setSessionTokenInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setLoading(true);

    try {
      if (tab === 'signin') {
        await login(email, password);
        onNotify?.('Signed in successfully', false);
      } else if (tab === 'signup') {
        await register(email, password, displayName);
        onNotify?.('Account created and signed in', false);
      } else if (tab === 'token') {
        await handleTokenLogin();
      }
    } catch (err: any) {
      const msg = err.data?.detail || err.message || 'Authentication failed. Check your credentials.';
      setLocalError(msg);
      onNotify?.(msg, true);
    } finally {
      setLoading(false);
    }
  };

  const handleTokenLogin = async () => {
    const clean = sessionTokenInput.trim();
    if (!clean) {
      setLocalError('Paste your session token from the web portal.');
      return;
    }
    setLocalError(null);
    setLoading(true);
    try {
      await loginWithToken(clean);
      onNotify?.('Linked session successfully', false);
    } catch (err: any) {
      const msg = err.data?.detail || err.message || 'Invalid or expired session token.';
      setLocalError(msg);
      onNotify?.(msg, true);
    } finally {
      setLoading(false);
    }
  };

  const handlePasteClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim().length > 10) {
        setSessionTokenInput(text.trim());
        onNotify?.('Token pasted from clipboard', false);
      }
    } catch {
      onNotify?.('Clipboard read blocked — paste manually with Ctrl+V', true);
    }
  };

  const handleOpenWebDashboard = async () => {
    const webUrl = AuthService.getWebPortalUrl();
    const token = AuthService.getCachedAccessToken();
    let dest = `${webUrl}/login`;
    if (token) {
      dest = `${webUrl}/dashboard`;
      try {
        const code = await AuthService.createHandoffCode();
        dest = `${webUrl}/dashboard?handoff_code=${encodeURIComponent(code)}`;
      } catch {}
    }
    if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
      chrome.tabs.create({ url: dest });
    } else {
      window.open(dest, '_blank');
    }
  };

  return (
    <div className="fa-card p-4 flex flex-col gap-3.5 text-slate-100 animate-fade-in">
      {/* Apple Squircle Hero */}
      <div className="flex flex-col items-center text-center gap-2 pt-1">
        <div
          style={{
            background: 'linear-gradient(145deg, var(--fa-accent) 0%, var(--fa-accent-hover) 100%)',
            boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.28), 0 4px 14px rgba(0,0,0,0.28)',
          }}
          className="w-10 h-10 rounded-[12px] flex items-center justify-center text-white"
        >
          <Code2 className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-[14px] font-semibold text-slate-100 tracking-tight">
            Sign in to FastAC
          </h2>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Sync your workspace, quotas, and AI models
          </p>
        </div>
      </div>

      {/* Apple Segmented Control */}
      <div role="tablist" aria-label="Authentication method" className="fa-segment-track flex items-center text-[11px]">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'signin'}
          onClick={() => {
            setTab('signin');
            setLocalError(null);
          }}
          className={`fa-segment-pill flex-1 py-1.5 text-center font-medium cursor-pointer ${
            tab === 'signin'
              ? 'fa-segment-pill-active font-semibold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Sign in
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'signup'}
          onClick={() => {
            setTab('signup');
            setLocalError(null);
          }}
          className={`fa-segment-pill flex-1 py-1.5 text-center font-medium cursor-pointer ${
            tab === 'signup'
              ? 'fa-segment-pill-active font-semibold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Create
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'token'}
          onClick={() => {
            setTab('token');
            setLocalError(null);
          }}
          className={`fa-segment-pill flex-1 py-1.5 text-center font-medium cursor-pointer ${
            tab === 'token'
              ? 'fa-segment-pill-active font-semibold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Web token
        </button>
      </div>

      {localError && (
        <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-300 text-[11.5px] leading-snug animate-fade-in">
          {localError}
        </div>
      )}

      {tab === 'token' ? (
        <div className="flex flex-col gap-2.5">
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Already signed in on the web portal? Paste your session handoff token below to link this browser.
          </p>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-medium text-slate-300">Session token</label>
              <button
                type="button"
                onClick={handlePasteClipboard}
                className="text-[10.5px] text-indigo-400 hover:text-indigo-300 flex items-center gap-1 font-medium cursor-pointer"
              >
                <ClipboardPaste className="w-3 h-3" />
                <span>Paste</span>
              </button>
            </div>
            <textarea
              rows={3}
              required
              placeholder="Paste session token..."
              value={sessionTokenInput}
              onChange={(e) => setSessionTokenInput(e.target.value)}
              className="fa-input w-full p-2.5 font-mono text-[11px] resize-none"
            />
          </div>

          <button
            type="button"
            disabled={loading || !sessionTokenInput.trim()}
            onClick={handleTokenLogin}
            className="fa-btn-primary w-full py-2 px-3 disabled:opacity-45 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {loading ? 'Linking...' : 'Link session'}
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-2.5">
          {tab === 'signup' && (
            <div>
              <label className="text-[11px] font-medium text-slate-300 block mb-1">Name</label>
              <div className="relative">
                <User className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  placeholder="Full name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="fa-input w-full pl-9 pr-3 py-2 text-xs"
                />
              </div>
            </div>
          )}

          <div>
            <label className="text-[11px] font-medium text-slate-300 block mb-1">Email</label>
            <div className="relative">
              <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                placeholder="name@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="fa-input w-full pl-9 pr-3 py-2 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="text-[11px] font-medium text-slate-300 block mb-1">Password</label>
            <div className="relative">
              <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="fa-input w-full pl-9 pr-8 py-2 text-xs"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="text-slate-400 hover:text-slate-200 absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="fa-btn-primary w-full mt-1 py-2 px-3 disabled:opacity-45 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {loading ? 'Please wait...' : tab === 'signin' ? 'Sign in' : 'Create account'}
          </button>
        </form>
      )}

      <div className="pt-2.5 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
        <span>Manage via web?</span>
        <button
          type="button"
          onClick={handleOpenWebDashboard}
          className="text-indigo-400 hover:text-indigo-300 flex items-center gap-1 font-medium cursor-pointer"
        >
          <span>Open web portal</span>
          <ExternalLink className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};

export default AuthGate;
