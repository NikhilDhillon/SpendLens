"use client";

import { Eye, EyeOff } from "lucide-react";
import {
  type ComponentProps,
  type FormEvent,
  useEffect,
  useState,
} from "react";

const copy = {
  "sign-in": {
    title: "Welcome back",
    intro: "Sign in to see your money clearly.",
    submit: "Sign in",
    busy: "Signing in…",
    switchText: "New to SpendLens?",
    switchLabel: "Create an account",
    switchHref: "/sign-up",
    fields: ["email", "password"],
  },
  "sign-up": {
    title: "Create your account",
    intro: "Next, you'll connect your bank.",
    submit: "Create account",
    busy: "Creating account…",
    switchText: "Already have an account?",
    switchLabel: "Sign in",
    switchHref: "/sign-in",
    fields: ["name", "email", "new-password"],
  },
  "forgot-password": {
    title: "Reset your password",
    intro: "We'll email you a link to choose a new one.",
    submit: "Send reset link",
    busy: "Sending…",
    switchText: "Remembered it?",
    switchLabel: "Sign in",
    switchHref: "/sign-in",
    fields: ["email"],
  },
  "reset-password": {
    title: "Choose a new password",
    intro: "You'll be signed out everywhere else.",
    submit: "Save password",
    busy: "Saving…",
    switchText: "Changed your mind?",
    switchLabel: "Go to SpendLens",
    switchHref: "/",
    fields: ["new-password"],
  },
} as const;

export type AuthMode = keyof typeof copy;

export function AuthForm({
  mode,
  problem = null,
}: {
  mode: AuthMode;
  /** Shown before anything is submitted, such as an expired email link. */
  problem?: string | null;
}) {
  const text = copy[mode];
  const fields: readonly string[] = text.fields;
  const [error, setError] = useState(problem);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Match the theme chosen in Settings.
  useEffect(() => {
    try {
      const theme = window.localStorage.getItem("spendlens-theme");
      if (theme === "light" || theme === "dark") {
        document.documentElement.dataset.theme = theme;
      }
    } catch {
      // The system theme is used when storage is unavailable.
    }
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json()) as {
        error?: string;
        message?: string;
        next?: string;
      };
      if (response.ok && payload.next) {
        window.location.replace(payload.next);
        return;
      }
      if (response.ok && payload.message) setMessage(payload.message);
      else setError(payload.error ?? "Something went wrong. Try again.");
    } catch {
      setError("Couldn't reach SpendLens. Try again.");
    }
    setBusy(false);
  }

  return (
    <main className="auth-page">
      <div className="card auth-card">
        <span className="brand-word">
          spendlens<span>.</span>
        </span>
        <h1>{message ? "Check your email" : text.title}</h1>
        <p role={message ? "status" : undefined}>{message ?? text.intro}</p>
        {!message && (
          <form method="post" onSubmit={submit}>
            {fields.includes("name") && (
              <label>
                Name
                <input name="name" autoComplete="name" maxLength={80} required />
              </label>
            )}
            {fields.includes("email") && (
              <label>
                Email
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  maxLength={254}
                  required
                />
              </label>
            )}
            {fields.includes("password") && (
              <PasswordField
                label="Password"
                autoComplete="current-password"
                maxLength={200}
              />
            )}
            {fields.includes("new-password") && (
              <>
                <PasswordField
                  label={mode === "sign-up" ? "Password" : "New password"}
                  autoComplete="new-password"
                  minLength={10}
                  maxLength={72}
                  aria-describedby="password-hint"
                />
                <small id="password-hint">At least 10 characters.</small>
              </>
            )}
            {error && (
              <p className="auth-error" role="alert">
                {error}
              </p>
            )}
            <button
              type="submit"
              className="btn btn-primary btn-lg"
              disabled={busy}
            >
              {busy ? text.busy : text.submit}
            </button>
          </form>
        )}
        <p className="auth-switch">
          {text.switchText} <a href={text.switchHref}>{text.switchLabel}</a>
        </p>
        {mode === "sign-in" && (
          <p className="auth-switch">
            <a href="/forgot-password">Forgot your password?</a>
          </p>
        )}
      </div>
    </main>
  );
}

/** A password that can be shown while typing it. */
function PasswordField({
  label,
  ...input
}: { label: string } & ComponentProps<"input">) {
  const [shown, setShown] = useState(false);
  return (
    <div className="password-field">
      <label htmlFor="password">{label}</label>
      <div>
        <input
          {...input}
          id="password"
          name="password"
          type={shown ? "text" : "password"}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
        />
        <button
          type="button"
          aria-label={shown ? "Hide password" : "Show password"}
          title={shown ? "Hide password" : "Show password"}
          onClick={() => setShown(!shown)}
        >
          {shown ? <EyeOff size={19} /> : <Eye size={19} />}
        </button>
      </div>
    </div>
  );
}
