import React, { useState } from 'react';
import { Mail, ShieldCheck, AlertCircle, RefreshCw, CheckCircle2, LogOut } from 'lucide-react';
import { UserProfile } from '../types/auth';
import { AuthService } from '../services/auth-service';

interface EmailVerificationGateProps {
  user: UserProfile;
  onVerified: () => Promise<void>;
  onNotify?: (message: string, isError?: boolean) => void;
  onLogout: () => Promise<void>;
}

export const EmailVerificationGate: React.FC<EmailVerificationGateProps> = ({
  user,
  onVerified,
  onNotify,
  onLogout,
}) => {
  const [tokenInput, setTokenInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenInput.trim()) {
      setErrorMessage('Enter your verification token.');
      return;
    }

    setLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      await AuthService.verifyEmail(tokenInput.trim());
      setSuccessMessage('Email verified! Unlocking workspace...');
      onNotify?.('Account verified successfully', false);
      await onVerified();
    } catch (err: any) {
      const msg = err.data?.detail || err.message || 'Invalid or expired verification token.';
      setErrorMessage(msg);
      onNotify?.(msg, true);
    } finally {
      setLoading(false);
    }
  };

  const handleCheckStatus = async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const profile = await AuthService.getProfile();
      if (profile.email_verified) {
        setSuccessMessage('Email verified! Unlocking workspace...');
        onNotify?.('Account verified', false);
        await onVerified();
      } else {
        setErrorMessage('Not verified yet. Check your inbox or paste the token below.');
      }
    } catch (err: any) {
      setErrorMessage(err.data?.detail || err.message || 'Failed to check verification status.');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setResending(true);
    setErrorMessage(null);
    try {
      await AuthService.resendVerification(user.email);
      setSuccessMessage('New verification email sent.');
      onNotify?.('Verification email sent — check your inbox', false);
    } catch (err: any) {
      const msg = err.data?.detail || err.message || 'Failed to resend verification email.';
      setErrorMessage(msg);
      onNotify?.(msg, true);
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 animate-fade-in font-sans">
      <div className="fa-card p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-[11px] bg-amber-500/15 text-amber-400 flex items-center justify-center border border-amber-500/25 shrink-0">
            <Mail className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-[13.5px] font-semibold text-slate-100 tracking-tight">
              Verify Your Email
            </h2>
            <p className="text-[11px] text-slate-400">Required to unlock AI code generation</p>
          </div>
        </div>

        <p className="text-[11.5px] text-slate-300 leading-relaxed">
          Confirm <strong className="text-slate-100">{user.email}</strong> via the link sent to your inbox, or paste your verification token below.
        </p>

        {errorMessage && (
          <div className="p-2.5 bg-rose-500/10 border border-rose-500/25 rounded-xl flex items-start gap-2 text-[11px] text-rose-300">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div className="p-2.5 bg-emerald-500/10 border border-emerald-500/25 rounded-xl flex items-start gap-2 text-[11px] text-emerald-300">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{successMessage}</span>
          </div>
        )}

        <form onSubmit={handleVerify} className="flex flex-col gap-2">
          <div>
            <label className="text-[11px] font-medium text-slate-300 block mb-1">
              Verification Token
            </label>
            <input
              type="text"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="Paste verification token..."
              className="fa-input w-full px-3 py-2 text-xs font-mono"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="fa-btn-primary w-full py-2 font-semibold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            {loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
            <span>{loading ? 'Verifying...' : 'Activate Account'}</span>
          </button>

          <button
            type="button"
            onClick={handleCheckStatus}
            disabled={loading}
            className="fa-btn-secondary w-full py-2 font-medium text-xs flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>I clicked the email link</span>
          </button>
        </form>

        <div className="flex items-center justify-between pt-2.5 border-t border-slate-800 text-[11px] text-slate-400">
          <button
            onClick={handleResend}
            disabled={resending}
            className="text-amber-400 hover:text-amber-300 font-medium flex items-center gap-1 cursor-pointer"
          >
            {resending && <RefreshCw className="w-3 h-3 animate-spin" />}
            <span>Resend email</span>
          </button>

          <button
            onClick={onLogout}
            className="text-slate-400 hover:text-rose-400 flex items-center gap-1 cursor-pointer transition-colors"
          >
            <LogOut className="w-3 h-3" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </div>
  );
};
