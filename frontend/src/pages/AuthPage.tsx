/* DevAtlas auth page — RAG Web-style split (login rebuild, 2026-12-01).
 *
 * Layout model: the RAG Web login (split-screen — left story panel
 * on lg+, right 400px form column), re-skinned into the dashboard's
 * own language (slate #020617/#0F172A + indigo, Inter). The story
 * panel carries a STATIC dashboard preview built from invented
 * numbers — the login page is public, so it never calls the API
 * and never shows real data.
 *
 * The diagonal curtain from the emerald-gold design is KEPT
 * (Khalid's instruction): the two skewed planes now sweep across
 * the 400px card on the Sign in ↔ Register switch with the same
 * 0.95s spring timing and stagger delays, re-coloured indigo/slate.
 * Sub-flow switches (TOTP / forgot / verify) keep the 0.3s
 * auth-panel-in entrance, as before.
 *
 * All auth logic (handlers, state, sub-flows) is unchanged from the
 * previous AuthPage — only markup/styling changed. FloatField keeps
 * its export and props (ResetPassword imports it); it now renders a
 * label-above bordered input with an optional password toggle.
 */
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ApiError, authApi } from "../lib/client.ts";
import { useAuth } from "../lib/auth.tsx";
import "./Auth.css";

/* ---- Inline icons (lucide-style paths, stroke currentColor) ---- */

function EyeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" />
      <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" />
      <path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" />
      <path d="m2 2 20 20" />
    </svg>
  );
}

function AlertIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  );
}

/* ---- Field: label above a bordered input (review spec). Exported
 * as FloatField for ResetPassword compatibility; the float is gone,
 * the props are not. ---- */
export function FloatField({
  id,
  label,
  type = "text",
  value,
  onChange,
  autoComplete,
  inputMode,
  required,
  minLength,
  maxLength,
  hint,
  autoFocus,
  placeholder,
  labelAction,
}: {
  id: string;
  label: string;
  type?: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete?: string;
  inputMode?: "text" | "email" | "numeric";
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  hint?: string;
  autoFocus?: boolean;
  placeholder?: string;
  labelAction?: ReactNode;
}) {
  const [showPassword, setShowPassword] = useState(false);
  const isPassword = type === "password";
  return (
    <div className="auth-field">
      <div className="auth-field-head">
        <label className="auth-label" htmlFor={id}>
          {label}
        </label>
        {labelAction}
      </div>
      <div className="auth-input-wrap">
        <input
          id={id}
          className={`auth-input${isPassword ? " has-toggle" : ""}`}
          type={isPassword && showPassword ? "text" : type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          inputMode={inputMode}
          placeholder={placeholder}
          required={required}
          minLength={minLength}
          maxLength={maxLength}
          autoFocus={autoFocus}
        />
        {isPassword ? (
          <button
            type="button"
            className="auth-eye"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
          >
            {showPassword ? <EyeOffIcon /> : <EyeIcon />}
          </button>
        ) : null}
      </div>
      {hint ? <span className="auth-hint">{hint}</span> : null}
    </div>
  );
}

function FormError({ message }: { message: string }) {
  return (
    <div className="auth-error" role="alert">
      <AlertIcon />
      <span>{message}</span>
    </div>
  );
}

function FormNote({ message }: { message: string }) {
  return (
    <div className="auth-note" role="status">
      <CheckIcon />
      <span>{message}</span>
    </div>
  );
}

function SubmitButton({
  busy,
  busyLabel,
  children,
}: {
  busy: boolean;
  busyLabel: string;
  children: ReactNode;
}) {
  return (
    <button type="submit" disabled={busy} className="btn-submit">
      {busy ? (
        <>
          <span className="auth-spinner" aria-hidden="true" />
          {busyLabel}
        </>
      ) : (
        children
      )}
    </button>
  );
}

function Brand() {
  return (
    <div className="auth-brand">
      <img src="/logo.svg" alt="" className="auth-brand-logo" />
      <span className="auth-brand-name">DevAtlas</span>
    </div>
  );
}

/* ---- Story panel (lg+): headline + static dashboard preview.
 * The preview is a visual mock with invented numbers — no API
 * calls, no real data on a public page. aria-hidden on the mock
 * so assistive tech never reads fake figures as real. ---- */
function StoryPanel() {
  const bars = [
    { name: "blog", ms: "96 ms", pct: 5, hot: false },
    { name: "api-gateway", ms: "118 ms", pct: 7, hot: false },
    { name: "docs-site", ms: "204 ms", pct: 11, hot: false },
    { name: "shop-frontend", ms: "342 ms", pct: 19, hot: false },
    { name: "media-worker", ms: "1.8 s", pct: 100, hot: true },
  ];
  return (
    <aside className="auth-story">
      <div className="auth-story-inner">
        <Brand />
        <div className="auth-story-main">
          <p className="auth-kicker">
            <span className="auth-kicker-dot" aria-hidden="true" />
            Project monitoring
          </p>
          <h2 className="auth-headline">
            Every project.
            <br />
            <span className="auth-headline-accent">One atlas.</span>
          </h2>
          <p className="auth-story-copy">
            Live status, response times and uptime for everything you
            ship — watched around the clock, in one view.
          </p>

          <div className="auth-preview" aria-hidden="true">
            <div className="pv-head">
              <span className="pv-title">Overview</span>
              <span className="pv-pill">90D</span>
            </div>
            <div className="pv-kpis">
              <div className="pv-kpi">
                <span className="pv-kpi-num pv-ok">6</span>
                <span className="pv-kpi-label">
                  <span className="pv-dot pv-dot-ok" /> Live
                </span>
              </div>
              <div className="pv-kpi">
                <span className="pv-kpi-num pv-warn">1</span>
                <span className="pv-kpi-label">
                  <span className="pv-dot pv-dot-warn" /> Slow
                </span>
              </div>
              <div className="pv-kpi">
                <span className="pv-kpi-num pv-down">0</span>
                <span className="pv-kpi-label">
                  <span className="pv-dot pv-dot-down" /> Down
                </span>
              </div>
              <div className="pv-kpi">
                <span className="pv-kpi-num">99.4%</span>
                <span className="pv-kpi-label">Uptime</span>
              </div>
            </div>
            <p className="pv-section">Response time</p>
            <div className="pv-bars">
              {bars.map((b) => (
                <div className="pv-bar-row" key={b.name}>
                  <span className="pv-bar-name">{b.name}</span>
                  <span className="pv-bar-track">
                    <span
                      className={`pv-bar-fill${b.hot ? " hot" : ""}`}
                      style={{ width: `${b.pct}%` }}
                    />
                  </span>
                  <span className={`pv-bar-val${b.hot ? " hot" : ""}`}>
                    {b.ms}
                  </span>
                </div>
              ))}
            </div>
            <p className="pv-section">Status mix</p>
            <div className="pv-mix">
              <span className="pv-mix-seg pv-mix-ok" style={{ width: "60%" }} />
              <span className="pv-mix-seg pv-mix-warn" style={{ width: "10%" }} />
              <span className="pv-mix-seg pv-mix-idle" style={{ width: "30%" }} />
            </div>
            <div className="pv-legend">
              <span>
                <span className="pv-dot pv-dot-ok" /> Live 6
              </span>
              <span>
                <span className="pv-dot pv-dot-warn" /> Slow 1
              </span>
              <span>
                <span className="pv-dot pv-dot-idle" /> No live URL 3
              </span>
            </div>
          </div>
          <p className="pv-caption">Sample preview — invented numbers.</p>
        </div>
        <div className="auth-story-foot">
          <span>Built for builders.</span>
          <span className="auth-story-foot-mono">STATUS · UPTIME · RESPONSE</span>
        </div>
      </div>
    </aside>
  );
}

export default function AuthPage() {
  const { pathname } = useLocation();
  const mode = pathname === "/auth/register" ? "register" : "login";
  const { login, verifyTotp, register, verifyEmail } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [loginSub, setLoginSub] = useState<"signin" | "totp" | "forgot">(
    "signin",
  );
  const [regStep, setRegStep] = useState<"form" | "verify">("form");
  const [preToken, setPreToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [forgotMsg, setForgotMsg] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Switching modes resets the sub-flows (TOTP / forgot / verify) but
  // keeps the typed email/password, like the old separate pages did not
  // — carrying the email across is the friendlier behaviour. Focus
  // follows the switch to the incoming panel's email field.
  useEffect(() => {
    setLoginSub("signin");
    setRegStep("form");
    setPreToken(null);
    setError(null);
    setForgotMsg(null);
    setMessage(null);
    setCode("");
    document
      .getElementById(mode === "register" ? "register-email" : "login-email")
      ?.focus({ preventScroll: true });
  }, [mode]);

  const submitLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await login(email, password);
      if (res.totp_required) {
        setPreToken(res.pre_token ?? null);
        setLoginSub("totp");
      } else {
        navigate("/");
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  };

  const submitTotp = async (e: FormEvent) => {
    e.preventDefault();
    if (!preToken) return;
    setError(null);
    setBusy(true);
    try {
      await verifyTotp(preToken, code);
      navigate("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Wrong code");
    } finally {
      setBusy(false);
    }
  };

  const submitForgot = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setForgotMsg(null);
    setBusy(true);
    try {
      const res = await authApi.forgotPassword(email);
      setForgotMsg(res.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Request failed");
    } finally {
      setBusy(false);
    }
  };

  const submitRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const msg = await register(email, password);
      setMessage(msg);
      setRegStep("verify");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Registration failed");
    } finally {
      setBusy(false);
    }
  };

  const submitCode = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await verifyEmail(email, code);
      navigate("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Wrong code");
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError(null);
    try {
      const res = await authApi.resendCode(email);
      setMessage(res.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not resend");
    }
  };

  const backToSignin = () => {
    setLoginSub("signin");
    setPreToken(null);
    setCode("");
    setError(null);
    setForgotMsg(null);
  };

  return (
    <main className="auth-page">
      <StoryPanel />
      <section className="auth-side">
        <div className="auth-side-top">
          <Brand />
        </div>
        <div className="auth-card-wrap">
          <div className={`auth-card${mode === "register" ? " active" : ""}`}>
            {/* Diagonal curtain planes — sweep across the card on the
                mode switch (0.95s spring, original stagger delays). */}
            <div className="auth-curtain auth-curtain-1" aria-hidden="true" />
            <div className="auth-curtain auth-curtain-2" aria-hidden="true" />

            {/* ---- Sign-in panel ---- */}
            <div
              className="form-box login"
              inert={mode !== "login"}
              aria-hidden={mode !== "login"}
            >
              {loginSub === "totp" ? (
                <div key="totp" className="auth-panel">
                  <h1 className="form-title">Two-factor authentication</h1>
                  <p className="auth-lead">
                    Enter the 6-digit code from your authenticator app, or a
                    backup code.
                  </p>
                  {error ? <FormError message={error} /> : null}
                  <form onSubmit={submitTotp} className="auth-form" aria-busy={busy}>
                    <FloatField
                      id="totp-code"
                      label="Authenticator code"
                      value={code}
                      onChange={setCode}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="123456"
                      required
                    />
                    <SubmitButton busy={busy} busyLabel="Verifying…">
                      Verify and sign in
                    </SubmitButton>
                    <div className="switch-row">
                      <button
                        type="button"
                        className="switch-link"
                        onClick={backToSignin}
                      >
                        Back to sign-in
                      </button>
                    </div>
                  </form>
                </div>
              ) : loginSub === "forgot" ? (
                <div key="forgot" className="auth-panel">
                  <h1 className="form-title">Reset your password</h1>
                  <p className="auth-lead">
                    Enter the email you signed up with. If an account exists, a
                    reset link will be sent.
                  </p>
                  {error ? <FormError message={error} /> : null}
                  {forgotMsg ? <FormNote message={forgotMsg} /> : null}
                  <form onSubmit={submitForgot} className="auth-form" aria-busy={busy}>
                    <FloatField
                      id="forgot-email"
                      label="Email"
                      type="email"
                      value={email}
                      onChange={setEmail}
                      autoComplete="email"
                      placeholder="you@example.com"
                      required
                    />
                    <SubmitButton busy={busy} busyLabel="Sending…">
                      Send reset link
                    </SubmitButton>
                    <div className="switch-row">
                      <button
                        type="button"
                        className="switch-link"
                        onClick={backToSignin}
                      >
                        Back to sign-in
                      </button>
                    </div>
                  </form>
                </div>
              ) : (
                <div key="signin" className="auth-panel">
                  <h1 className="form-title">Sign in</h1>
                  <p className="auth-tagline">
                    Mission control for all your projects
                  </p>
                  {error ? <FormError message={error} /> : null}
                  <form onSubmit={submitLogin} className="auth-form" aria-busy={busy}>
                    <FloatField
                      id="login-email"
                      label="Email"
                      type="email"
                      value={email}
                      onChange={setEmail}
                      autoComplete="email"
                      placeholder="you@example.com"
                      autoFocus
                      required
                    />
                    <FloatField
                      id="login-password"
                      label="Password"
                      type="password"
                      value={password}
                      onChange={setPassword}
                      autoComplete="current-password"
                      placeholder="Your password"
                      required
                      labelAction={
                        <button
                          type="button"
                          className="auth-forgot-link"
                          onClick={() => {
                            setError(null);
                            setLoginSub("forgot");
                          }}
                        >
                          Forgot password?
                        </button>
                      }
                    />
                    <SubmitButton busy={busy} busyLabel="Signing in…">
                      Sign in
                    </SubmitButton>
                    <div className="switch-row">
                      <span className="switch-text">
                        Don&rsquo;t have an account?{" "}
                        <Link to="/auth/register" className="switch-link">
                          Sign Up
                        </Link>
                      </span>
                    </div>
                  </form>
                </div>
              )}
            </div>

            {/* ---- Register panel ---- */}
            <div
              className="form-box register"
              inert={mode !== "register"}
              aria-hidden={mode !== "register"}
            >
              {regStep === "verify" ? (
                <div key="verify" className="auth-panel">
                  <h1 className="form-title">Verify your email</h1>
                  {message ? <FormNote message={message} /> : null}
                  <p className="auth-lead">
                    A 6-digit code was sent to{" "}
                    <strong>{email}</strong>. Enter it below to finish creating
                    your account.
                  </p>
                  {error ? <FormError message={error} /> : null}
                  <form onSubmit={submitCode} className="auth-form" aria-busy={busy}>
                    <FloatField
                      id="verify-code"
                      label="Verification code"
                      value={code}
                      onChange={setCode}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="123456"
                      maxLength={6}
                      required
                    />
                    <SubmitButton busy={busy} busyLabel="Verifying…">
                      Verify and continue
                    </SubmitButton>
                    <div className="switch-row">
                      <button
                        type="button"
                        className="switch-link"
                        onClick={resend}
                      >
                        Send a new code
                      </button>
                    </div>
                  </form>
                </div>
              ) : (
                <div key="register" className="auth-panel">
                  <h1 className="form-title">Create your account</h1>
                  <p className="auth-tagline">Start monitoring in seconds.</p>
                  {error ? <FormError message={error} /> : null}
                  <form onSubmit={submitRegister} className="auth-form" aria-busy={busy}>
                    <FloatField
                      id="register-email"
                      label="Email"
                      type="email"
                      value={email}
                      onChange={setEmail}
                      autoComplete="email"
                      placeholder="you@example.com"
                      required
                    />
                    <FloatField
                      id="register-password"
                      label="Password"
                      type="password"
                      value={password}
                      onChange={setPassword}
                      autoComplete="new-password"
                      placeholder="Choose a password"
                      minLength={8}
                      hint="At least 8 characters."
                      required
                    />
                    <SubmitButton busy={busy} busyLabel="Creating…">
                      Register
                    </SubmitButton>
                    <div className="switch-row">
                      <span className="switch-text">
                        Already have an account?{" "}
                        <Link to="/auth/login" className="switch-link">
                          Sign In
                        </Link>
                      </span>
                    </div>
                  </form>
                </div>
              )}
            </div>
          </div>
        </div>
        <p className="auth-footline">
          <LockIcon />
          DevAtlas v1 — monitoring only
        </p>
      </section>
    </main>
  );
}
