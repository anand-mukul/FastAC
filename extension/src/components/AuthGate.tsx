import { useEffect, useRef, useState } from 'react';
import { CircleHelp, Eye, EyeOff, ExternalLink } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AuthService, AuthRequestError } from '../services/auth-service';

const steps = {
  signin: ['Sign in', 'Sign in'],
  signup: ['Create your account', 'Create account'],
  verify: ['Check your email', 'Verify email'],
  forgot: ['Forgot your password?', 'Send reset email'],
  reset: ['Set a new password', 'Update password'],
} as const;
type Step = keyof typeof steps;

function SignInCodeHelp() {
  const [mode, setMode] = useState<'closed' | 'preview' | 'pinned'>('closed');
  const help = useRef<HTMLSpanElement>(null);
  const open = mode !== 'closed';

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (!help.current?.contains(event.target as Node)) setMode('closed');
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') setMode('closed');
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  return (
    <span ref={help}
      onPointerEnter={e => { if (e.pointerType === 'mouse' && !open) setMode('preview'); }}
      onPointerLeave={() => { if (mode === 'preview' && !help.current?.matches(':focus-within')) setMode('closed'); }}
    >
      <button className="code-help" type="button" aria-label="How does web sign-in work?"
        aria-describedby="code-help-text"
        onFocus={e => { if (e.currentTarget.matches(':focus-visible')) setMode('preview'); }}
        onBlur={() => setMode('closed')}
        onClick={() => setMode(mode === 'pinned' ? 'closed' : 'pinned')}
      >
        <CircleHelp size={17} aria-hidden="true" />
      </button>
      <span id="code-help-text" role="tooltip" hidden={!open}>
        <strong>No code to copy</strong>
        Sign in on the FastAC website in this browser, then choose “Connect extension”.
        FastAC sends a one-time code here automatically. It expires in 60 seconds.
      </span>
    </span>
  );
}

export function AuthGate() {
  const { login, register } = useAuth();
  const [step, setStep] = useState<Step>('signin');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [canSwitchDevice, setCanSwitchDevice] = useState(false);
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const heading = useRef<HTMLHeadingElement>(null);
  const seconds = Math.max(0, Math.ceil((retryAt - now) / 1000));
  const verifying = step === 'verify';
  const resetting = step === 'reset';
  const signingUp = step === 'signup';
  const signingIn = step === 'signin';
  const creatingPassword = resetting || signingUp;

  useEffect(() => {
    if (retryAt <= Date.now()) return;
    const interval = window.setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= retryAt) window.clearInterval(interval);
    }, 1000);
    return () => clearInterval(interval);
  }, [retryAt]);

  useEffect(() => { heading.current?.focus(); }, [step]);

  function go(next: Step, message = '') {
    setStep(next);
    setNotice(message);
    setError('');
    setCanSwitchDevice(false);
    setPassword('');
    setConfirm('');
    setVisible(false);
    setCode('');
    setRetryAt(0);
  }

  async function submit(resend = false, replaceOldest = false) {
    if (busy) return;
    setBusy(true);
    setNotice('');
    setError('');
    if (!replaceOldest) setCanSwitchDevice(false);
    const address = email.trim();
    try {
      if (resend) {
        await AuthService.resendVerification(address);
        setNotice('If your account needs verification, look for a new email. Use the latest link.');
      } else if (signingUp) {
        if (!name.trim()) throw new Error('Enter your name.');
        await register(address, password, name.trim());
        go('verify');
      } else if (signingIn) {
        await login(address, password, replaceOldest);
      } else if (verifying) {
        await AuthService.verifyEmail(code.trim());
        go('signin', 'Email verified. Sign in to continue.');
      } else if (step === 'forgot') {
        await AuthService.forgotPassword(address);
        go('reset', 'If this account exists, use the link in your email or enter its reset token below.');
      } else if (resetting) {
        if (password !== confirm) throw new Error('Passwords must match.');
        await AuthService.resetPassword(code.trim(), password);
        go('signin', 'Password updated. Sign in with your new password.');
      }
    } catch (err) {
      if (err instanceof AuthRequestError) {
        if (err.code === 'EMAIL_NOT_VERIFIED' && signingIn) {
          go('verify', 'Verify this email before signing in. Request a new message if your link expired.');
          return;
        }
        if (err.code === 'EMAIL_DELIVERY_FAILED' && signingUp) {
          go('verify', 'Email delivery failed. Try sending the message again.');
          return;
        }
        if (err.code === 'DEVICES' && signingIn) {
          setCanSwitchDevice(true);
        }
        if (err.retryAfter && resend) {
          const timestamp = Date.now();
          setNow(timestamp);
          setRetryAt(timestamp + err.retryAfter * 1000);
        }
      }
      setError(err instanceof Error ? err.message : 'Unable to complete your request. Please retry.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-panel">
      <h1 ref={heading} tabIndex={-1}>{steps[step][0]}</h1>
      {(signingIn || signingUp) && (
        <a className="google-portal" href={AuthService.getWebPortalUrl() + '/login?connect=extension'} target="_blank" rel="noopener noreferrer">
          Continue with Google on the web <ExternalLink size={15} aria-hidden="true"/>
        </a>
      )}
      {verifying && (
        <p>Open the verification link sent to <strong>{email}</strong> and confirm your address, or paste the token here.</p>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {canSwitchDevice && signingIn && (
        <button type="button" disabled={busy} onClick={() => void submit(false, true)}>
          {busy ? 'Switching…' : 'Switch to this browser'}
        </button>
      )}
      <form aria-busy={busy} onSubmit={event => { event.preventDefault(); void submit(); }}>
        <fieldset disabled={busy}>
          {signingUp && (
            <label>Name
              <input required autoComplete="name" maxLength={100} value={name} onChange={e => setName(e.target.value)} />
            </label>
          )}
          {(signingIn || signingUp || step === 'forgot') && (
            <label>Email address
              <input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />
            </label>
          )}
          {(verifying || resetting) && (
            <label>{verifying ? 'Verification token' : 'Reset token'}
              <input required spellCheck={false} autoCapitalize="none" autoComplete="one-time-code"
                value={code} onChange={e => setCode(e.target.value)} />
            </label>
          )}
          {(signingIn || creatingPassword) && (
            <div>
              <div className="flex items-baseline justify-between">
                <label htmlFor="password">{resetting ? 'New password' : 'Password'}</label>
                {signingIn && <button type="button" onClick={() => go('forgot')}>Forgot password?</button>}
              </div>
              <div className="relative">
                <input id="password" type={visible ? 'text' : 'password'} required className="pr-12"
                  autoComplete={signingIn ? 'current-password' : 'new-password'}
                  aria-describedby={creatingPassword ? 'requirements' : undefined}
                  minLength={creatingPassword ? 8 : undefined} maxLength={creatingPassword ? 128 : undefined}
                  value={password} onChange={e => setPassword(e.target.value)} />
                <button type="button" className="absolute right-0 bottom-0 grid size-11 place-items-center"
                  aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(!visible)}>
                  {visible ? <EyeOff size={17}/> : <Eye size={17}/>}
                </button>
              </div>
              {creatingPassword && <p id="requirements">Use 8–128 characters with uppercase and lowercase letters and a number.</p>}
            </div>
          )}
          {resetting && (
            <label>Confirm password
              <input type="password" autoComplete="new-password" required maxLength={128}
                value={confirm} onChange={e => setConfirm(e.target.value)} />
            </label>
          )}
          <button type="submit">{busy ? 'Please wait…' : steps[step][1]}</button>
          {verifying && (
            <div className="flex flex-wrap justify-between gap-2">
              <button type="button" disabled={seconds > 0} onClick={() => void submit(true)}>
                {seconds ? 'Resend in ' + seconds + 's' : 'Resend email'}
              </button>
              <button type="button" onClick={() => go('signup')}>Change email</button>
            </div>
          )}
          {resetting && <button type="button" onClick={() => go('forgot')}>Request another reset email</button>}
          {signingIn
            ? <button type="button" onClick={() => go('signup')}>Create account</button>
            : <button type="button" onClick={() => go('signin')}>{verifying ? 'Already verified? Sign in' : 'Back to sign in'}</button>}
        </fieldset>
      </form>
      {signingIn && (
        <div className="code-option">
          <a href={AuthService.getWebPortalUrl() + '/login?connect=extension'} target="_blank" rel="noopener noreferrer">
            Connect my web account
          </a>
          <SignInCodeHelp />
        </div>
      )}
    </main>
  );
}
