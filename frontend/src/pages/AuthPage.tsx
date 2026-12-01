/* DevAtlas auth page — emerald & gold (login redesign, 2026-12-01).
 *
 * One card, two modes. The mode comes from the route (/auth/login vs
 * /auth/register); both routes render this same component, so React
 * keeps it mounted across the switch and the curtain animation plays.
 * All auth calls are the same ones the old Login/Register pages used —
 * only the markup/styling changed, no backend or auth-logic change.
 *
 * Dark re-skin (2026-12-01): same layout/copy/structure, palette
 * remapped onto the dashboard's dark slate + indigo; the corner
 * wordmark + footnote fill the empty desktop sides. Animations
 * (curtain 0.95s, panel transitions, floating labels, button
 * hover) are UNCHANGED.
 */
import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ApiError, authApi } from "../lib/client.ts";
import { useAuth } from "../lib/auth.tsx";
import "./Auth.css";

/* Underline-only floating-label input (spec). The " " placeholder
 * keeps :placeholder-shown working for the float. */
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
}) {
  return (
    <div className="input-box">
      <input
        id={id}
        className="auth-input"
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        inputMode={inputMode}
        placeholder=" "
        required={required}
        minLength={minLength}
        maxLength={maxLength}
      />
      <label className="floating-label" htmlFor={id}>
        {label}
      </label>
      {hint ? <span className="auth-hint">{hint}</span> : null}
    </div>
  );
}

function Brand() {
  return (
    <div className="auth-brand">
      <img src="/logo.svg" alt="DevAtlas logo" className="auth-brand-logo" />
      <span className="auth-brand-name">DevAtlas</span>
    </div>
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
  // — carrying the email across is the friendlier behaviour.
  useEffect(() => {
    setLoginSub("signin");
    setRegStep("form");
    setPreToken(null);
    setError(null);
    setForgotMsg(null);
    setMessage(null);
    setCode("");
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
    <div className="auth-page">
      <div className="auth-corner" aria-hidden="true">
        <img src="/logo.svg" alt="" className="auth-corner-logo" />
        <span className="auth-corner-name">DevAtlas</span>
      </div>
      <div className="border-shell">
        <div className={`auth-card${mode === "register" ? " active" : ""}`}>
          <div className="curved-shape" aria-hidden="true" />
          <div className="curved-shape2" aria-hidden="true" />

          {/* ---- Sign-in side ---- */}
          <div
            className="form-box login"
            inert={mode !== "login"}
            aria-hidden={mode !== "login"}
          >
            <Brand />
            {loginSub === "totp" ? (
              <div key="totp" className="auth-panel">
                <h2 className="form-title">Two-factor authentication</h2>
                <p className="auth-lead">
                  Enter the 6-digit code from your authenticator app, or a
                  backup code.
                </p>
                {error ? (
                  <p className="auth-error" role="alert">
                    {error}
                  </p>
                ) : null}
                <form onSubmit={submitTotp} className="auth-form">
                  <FloatField
                    id="totp-code"
                    label="Authenticator code"
                    value={code}
                    onChange={setCode}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="btn-submit"
                  >
                    {busy ? "Verifying…" : "Verify and sign in"}
                  </button>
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
                <h2 className="form-title">Reset your password</h2>
                <p className="auth-lead">
                  Enter the email you signed up with. If an account exists, a
                  reset link will be sent.
                </p>
                {error ? (
                  <p className="auth-error" role="alert">
                    {error}
                  </p>
                ) : null}
                {forgotMsg ? (
                  <p className="auth-note" role="status">
                    {forgotMsg}
                  </p>
                ) : null}
                <form onSubmit={submitForgot} className="auth-form">
                  <FloatField
                    id="forgot-email"
                    label="Email"
                    type="email"
                    value={email}
                    onChange={setEmail}
                    autoComplete="email"
                    required
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="btn-submit"
                  >
                    {busy ? "Sending…" : "Send reset link"}
                  </button>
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
                <h2 className="form-title">Sign In</h2>
                {error ? (
                  <p className="auth-error" role="alert">
                    {error}
                  </p>
                ) : null}
                <form onSubmit={submitLogin} className="auth-form">
                  <FloatField
                    id="login-email"
                    label="Email"
                    type="email"
                    value={email}
                    onChange={setEmail}
                    autoComplete="email"
                    required
                  />
                  <FloatField
                    id="login-password"
                    label="Password"
                    type="password"
                    value={password}
                    onChange={setPassword}
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="btn-submit"
                  >
                    {busy ? "Signing in…" : "Sign in"}
                  </button>
                  <div className="switch-row">
                    <button
                      type="button"
                      className="switch-link"
                      onClick={() => {
                        setError(null);
                        setLoginSub("forgot");
                      }}
                    >
                      Forgot password?
                    </button>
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

          {/* ---- Register side ---- */}
          <div
            className="form-box register"
            inert={mode !== "register"}
            aria-hidden={mode !== "register"}
          >
            <Brand />
            {regStep === "verify" ? (
              <div key="verify" className="auth-panel">
                <h2 className="form-title">Verify your email</h2>
                {message ? (
                  <p className="auth-note" role="status">
                    {message}
                  </p>
                ) : null}
                <p className="auth-lead">
                  A 6-digit code was sent to{" "}
                  <strong>{email}</strong>. Enter it below to finish creating
                  your account.
                </p>
                {error ? (
                  <p className="auth-error" role="alert">
                    {error}
                  </p>
                ) : null}
                <form onSubmit={submitCode} className="auth-form">
                  <FloatField
                    id="verify-code"
                    label="Verification code"
                    value={code}
                    onChange={setCode}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    required
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="btn-submit"
                  >
                    {busy ? "Verifying…" : "Verify and continue"}
                  </button>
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
                <h2 className="form-title">Register</h2>
                {error ? (
                  <p className="auth-error" role="alert">
                    {error}
                  </p>
                ) : null}
                <form onSubmit={submitRegister} className="auth-form">
                  <FloatField
                    id="register-email"
                    label="Email"
                    type="email"
                    value={email}
                    onChange={setEmail}
                    autoComplete="email"
                    required
                  />
                  <FloatField
                    id="register-password"
                    label="Password"
                    type="password"
                    value={password}
                    onChange={setPassword}
                    autoComplete="new-password"
                    minLength={8}
                    hint="At least 8 characters."
                    required
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="btn-submit"
                  >
                    {busy ? "Creating…" : "Register"}
                  </button>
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

          {/* ---- Info panels (original copy structure, DevAtlas-flavoured text) ---- */}
          <div
            className="info-content login"
            aria-hidden={mode !== "login"}
          >
            <span className="gold-badge">DevAtlas</span>
            <h3 className="gold-heading">
              Welcome
              <br />
              <em>Back!</em>
            </h3>
            <p className="info-copy">
              Sign in to see all your projects in one view.
            </p>
          </div>
          <div
            className="info-content register"
            aria-hidden={mode !== "register"}
          >
            <span className="gold-badge">DevAtlas</span>
            <h3 className="gold-heading">
              <em>Welcome!</em>
            </h3>
            <p className="info-copy">
              Create your account in seconds and start monitoring.
            </p>
          </div>
        </div>
      </div>
      <p className="auth-footnote">Mission control for all your projects</p>
    </div>
  );
}
