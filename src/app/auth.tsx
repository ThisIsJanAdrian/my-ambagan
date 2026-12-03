"use client";

import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import { failure, Skeleton } from "./ui";

type Step = "login" | "signup" | "code" | "username" | "reset-request" | "reset-code" | "reset-password";
type FieldName = "email" | "password" | "code" | "username" | "confirm";

const TITLE: Record<Step, string> = {
  login: "Log in",
  signup: "Create your account",
  code: "Check your email",
  username: "Choose a Username",
  "reset-request": "Reset your password",
  "reset-code": "Enter your reset code",
  "reset-password": "Choose a new password",
};

const SUBMIT: Record<Step, string> = {
  login: "Log in",
  signup: "Sign up",
  code: "Verify",
  username: "Continue",
  "reset-request": "Send reset code",
  "reset-code": "Verify code",
  "reset-password": "Set new password",
};

/** Where Back goes. Not offered on login. From Username it signs out: the Account is verified but has no Username yet, and logging in resumes here. */
const BACK: Partial<Record<Step, Step>> = { signup: "login", code: "signup", "reset-request": "login", "reset-code": "reset-request", username: "login" };

const SIGNUP_STEPS: Step[] = ["signup", "code", "username"];

/** What set_username accepts: 3 to 30 of lowercase letters, numbers, dot, hyphen, underscore. "Available" only means not taken. */
const USERNAME_OK = /^[a-z0-9._-]{3,30}$/;

/** The flat brand band: the wordmark and tagline, centered. */
function Band() {
  return (
    <div className="auth-top">
      <div className="wordmark">MyAmbagan</div>
      <p className="tagline">Split the bill. Settle the ambagan.</p>
    </div>
  );
}

/** Login, the three sign-up steps and password reset, on one card. Calls `onEnter` with the Username once signed in. */
export function Auth({ onEnter }: { onEnter: (username: string) => void }) {
  const [step, setStep] = useState<Step>("login");
  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [username, setUsername] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<{ field: FieldName; message: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [available, setAvailable] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  /** After a successful sign-in: straight in if the Account has a Username, otherwise choose one first. */
  async function enter(userId: string) {
    const { data, error } = await supabase.from("accounts").select("username").eq("id", userId).maybeSingle();
    if (error) return setError({ field: "password", message: failure(error).message });
    if (data?.username) onEnter(data.username);
    else setStep("username");
  }

  // Someone already signed in on this device goes straight in.
  useEffect(() => {
    let cancelled = false;
    void supabase.auth.getSession()
      .then(async ({ data }) => {
        if (!cancelled && data.session) await enter(data.session.user.id);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live Username availability while typing.
  useEffect(() => {
    if (step !== "username" || !username || !USERNAME_OK.test(username)) {
      setAvailable(null);
      return;
    }
    setAvailable(null);
    let cancelled = false;
    const t = setTimeout(() => {
      void supabase.rpc("username_available", { p_username: username }).then(({ data }) => {
        if (!cancelled && typeof data === "boolean") setAvailable(data);
      });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [step, username]);

  function go(next: Step) {
    // Abandoning a half-finished reset: drop the session its code created.
    if (step === "reset-password" || step === "username") void supabase.auth.signOut();
    setError(null);
    setNotice("");
    setPassword("");
    setConfirm("");
    setCode("");
    setStep(next);
  }

  /** Our own messages instead of the browser's default bubbles (the form is noValidate). */
  function validate(): { field: FieldName; message: string } | null {
    const needsEmail = step === "login" || step === "signup" || step === "reset-request";
    if (needsEmail && !email.trim()) return { field: "email", message: "Enter your email address." };
    if (needsEmail && !/^\S+@\S+\.\S+$/.test(email.trim())) return { field: "email", message: "That does not look like an email address." };
    if (step === "login" && !password) return { field: "password", message: "Enter your password." };
    if ((step === "signup" || step === "reset-password") && password.length < 8) return { field: "password", message: "Use at least 8 characters for your password." };
    if (step === "reset-password" && !confirm) return { field: "confirm", message: "Type your new password again to confirm it." };
    if ((step === "code" || step === "reset-code") && !/^\d{6}$/.test(code)) return { field: "code", message: "Enter the 6-digit code from your email." };
    if (step === "username" && !USERNAME_OK.test(username)) return { field: "username", message: "Choose a Username: 3 to 30 characters, lowercase letters, numbers, dot, hyphen or underscore." };
    return null;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setNotice("");
    const invalid = validate();
    setError(invalid);
    if (invalid) return;
    setBusy(true);
    try {
      await run();
    } finally {
      setBusy(false);
    }
  }

  async function run() {
    if (step === "signup") {
      const { error } = await supabase.auth.signUp({ email, password });
      if (error) return setError({ field: "password", message: error.message });
      setStep("code");
    } else if (step === "code") {
      const { error } = await supabase.auth.verifyOtp({ email, token: code, type: "signup" });
      if (error) return setError({ field: "code", message: "That code is wrong or has expired." });
      setStep("username");
    } else if (step === "username") {
      const { error } = await supabase.rpc("set_username", { p_username: username });
      if (error) return setError({ field: "username", message: failure(error).message });
      onEnter(username);
    } else if (step === "login") {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error || !data.user) {
        // Deliberately the same for a wrong password, an unknown email or an unverified sign-up.
        return setError({ field: "password", message: "Email or password is incorrect, or the email has not been verified yet." });
      }
      await enter(data.user.id);
    } else if (step === "reset-request") {
      await supabase.auth.resetPasswordForEmail(email);
      // Same answer whether or not the email is registered.
      setStep("reset-code");
      setNotice(`If ${email} is registered, we emailed it a 6-digit code.`);
    } else if (step === "reset-code") {
      // Accepting the code uses it up and starts a session; the password is set on the next screen.
      const { error } = await supabase.auth.verifyOtp({ email, token: code, type: "recovery" });
      if (error) return setError({ field: "code", message: "That code is wrong or has expired. Your old password still works." });
      setCode("");
      setStep("reset-password");
    } else if (step === "reset-password") {
      if (password !== confirm) return setError({ field: "confirm", message: "The two passwords do not match." });
      const { error } = await supabase.auth.updateUser({ password });
      if (error) return setError({ field: "password", message: error.message });
      const { data } = await supabase.auth.getUser();
      if (data.user) await enter(data.user.id);
    }
  }

  if (checking) {
    return (
      <div className="auth">
        <Band />
        <div className="auth-sheet"><Skeleton rows={2} /></div>
      </div>
    );
  }

  const err = (field: FieldName) => (error?.field === field ? error.message : null);
  const errId = (field: FieldName) => `${field}-error`;
  const invalid = (field: FieldName) => (error?.field === field ? { "aria-invalid": true, "aria-describedby": errId(field) } : {});
  const showError = (field: FieldName) => err(field) && <p className="field-error" id={errId(field)} role="alert">{err(field)}</p>;

  const emailField = (
    <div className="field">
      <label htmlFor="email">Email</label>
      <input id="email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required {...invalid("email")} />
      {showError("email")}
    </div>
  );

  const passwordField = (id: FieldName, label: string, value: string, set: (v: string) => void, autoComplete: string) => (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="input-wrap">
        <input id={id} className="input" type={showPassword ? "text" : "password"} autoComplete={autoComplete} minLength={8} value={value} onChange={(e) => set(e.target.value)} required {...invalid(id)} />
        <button type="button" className="btn text small" aria-pressed={showPassword} aria-label={`${showPassword ? "Hide" : "Show"} ${label.toLowerCase()}`} onClick={() => setShowPassword((s) => !s)}>
          {showPassword ? "Hide" : "Show"}
        </button>
      </div>
      {showError(id)}
    </div>
  );

  const codeField = (
    <div className="field">
      <label htmlFor="code">6-digit code</label>
      <input id="code" className="input mono" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} required {...invalid("code")} />
      {showError("code")}
    </div>
  );

  const signupIndex = SIGNUP_STEPS.indexOf(step);

  return (
    <div className="auth">
      <Band />
      <div className="auth-sheet">
        <form className="auth-form" onSubmit={submit} noValidate>
          {BACK[step] && <button type="button" className="btn text small" style={{ alignSelf: "flex-start" }} onClick={() => go(BACK[step]!)} aria-label="Back">←</button>}
          {signupIndex >= 0 && <p className="steps">Step {signupIndex + 1} of 3</p>}
          <h1>{TITLE[step]}</h1>

          {(step === "login" || step === "signup") && (
            <>
              {emailField}
              {passwordField("password", "Password", password, setPassword, step === "login" ? "current-password" : "new-password")}
            </>
          )}
          {step === "reset-request" && (
            <>
              <p className="muted">Enter your email and we will send you a code to reset your password.</p>
              {emailField}
            </>
          )}
          {step === "code" && (
            <>
              <p className="muted">We emailed a 6-digit code to {email}.</p>
              {codeField}
            </>
          )}
          {step === "reset-code" && codeField}
          {step === "reset-password" && (
            <>
              <p className="muted">Code accepted. Choose your new password.</p>
              {passwordField("password", "New password", password, setPassword, "new-password")}
              {passwordField("confirm", "Confirm new password", confirm, setConfirm, "new-password")}
            </>
          )}
          {step === "username" && (
            <div className="field">
              <p className="muted">It is how everyone in a Room sees you, and it is permanent.</p>
              <label htmlFor="username">Username</label>
              <input id="username" className="input mono" autoCapitalize="none" autoComplete="username" spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} required {...invalid("username")} />
              {showError("username")}
              {!error && username !== "" && !USERNAME_OK.test(username) && <p className="muted small" role="status">3 to 30 characters: lowercase letters, numbers, dot, hyphen or underscore.</p>}
              {!error && available === true && <p className="field-ok" role="status">“{username}” is available.</p>}
              {!error && available === false && <p className="field-error" role="status">“{username}” is already taken.</p>}
            </div>
          )}

          {notice && <p role="status" className="muted">{notice}</p>}
          <button className="btn block" type="submit" disabled={busy}>{SUBMIT[step]}</button>

          <div className="btn-row justify-center">
            {step === "signup" && <button type="button" className="btn text" onClick={() => go("login")}>Already have an account? Log in</button>}
            {step === "login" && (
              <>
                <button type="button" className="btn text" onClick={() => go("signup")}>Create an account</button>
                <button type="button" className="btn text" onClick={() => go("reset-request")}>Forgot password?</button>
              </>
            )}
            {(step === "reset-request" || step === "reset-code" || step === "reset-password") && (
              <button type="button" className="btn text" onClick={() => go("login")}>Back to log in</button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
