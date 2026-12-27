import "./private.css";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { expireRemembered, forget, remember, REMEMBER_DAYS, supabase } from "./client";
import { clearCompanyCache } from "./companyCache";
import PrivateScreener from "./PrivateScreener";
import RowsButton from "../../RowsButton";
import ThemeButton from "../../ThemeButton";
import StorageNote from "./StorageNote";

type Auth =
  | { step: "checking" }
  | { step: "signed-out" }
  | { step: "challenge"; factorId: string }
  | { step: "enroll" }
  | { step: "enrolling"; factorId: string; qr: string; secret: string }
  | { step: "ready" };

const CODE = /^\d{6}$/;

/** Signs the owner in with a password and TOTP; prices load only after aal2. */
export default function PrivateApp() {
  const [auth, setAuth] = useState<Auth>({ step: "checking" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (await expireRemembered()) return setAuth({ step: "signed-out" });
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return setAuth({ step: "signed-out" });
    const { data: level, error: levelError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (levelError) throw levelError;
    if (level.currentLevel === "aal2") return setAuth({ step: "ready" });
    const { data: factors, error: factorError } = await supabase.auth.mfa.listFactors();
    if (factorError) throw factorError;
    const verified = factors.totp.find((factor) => factor.status === "verified");
    setAuth(verified ? { step: "challenge", factorId: verified.id } : { step: "enroll" });
  }, []);

  useEffect(() => {
    const check = () => refresh().catch(() => {
      setError("Sign-in service is unavailable right now. Please try again.");
      setAuth({ step: "signed-out" });
    });
    check();
    // A page left open past the remembered days signs out too.
    const expiry = setInterval(() => {
      void expireRemembered().then((expired) => expired && setAuth({ step: "signed-out" }));
    }, 60_000);
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      // Supabase asks callers not to await its own calls inside this callback.
      if (event === "SIGNED_OUT") {
        clearCompanyCache();
        setAuth({ step: "signed-out" });
      } else if (event === "SIGNED_IN" || event === "MFA_CHALLENGE_VERIFIED") setTimeout(check, 0);
    });
    return () => {
      clearInterval(expiry);
      subscription.unsubscribe();
    };
  }, [refresh]);

  async function run(action: () => Promise<string | undefined>) {
    setBusy(true);
    setError("");
    try {
      const message = await action();
      if (message) setError(message);
    } catch {
      setError("Sign-in service is unavailable right now. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      forget();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: String(form.get("email")), password: String(form.get("password")),
      });
      if (signInError) return "Sign-in failed. Check your email and password.";
      await refresh();
    });
  }

  function verify(event: FormEvent<HTMLFormElement>, factorId: string) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const code = String(form.get("code")).trim();
    const keep = form.has("remember");
    if (!CODE.test(code)) return setError("Enter the 6-digit code from your authenticator app.");
    void run(async () => {
      const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
      if (verifyError) return "That code didn't work. Wait for a new code and try again.";
      if (keep) remember();
      // Drops the setup key from memory as soon as the factor is verified.
      setAuth({ step: "ready" });
    });
  }

  function startEnrollment() {
    void run(async () => {
      const { data: factors, error: factorError } = await supabase.auth.mfa.listFactors();
      if (factorError) throw factorError;
      // A setup left unfinished earlier would block a new one with the same name.
      for (const factor of factors.all) {
        if (factor.factor_type === "totp" && factor.status === "unverified") {
          const { error: removeError } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
          if (removeError) throw removeError;
        }
      }
      const { data, error: enrollError } = await supabase.auth.mfa.enroll({
        factorType: "totp", friendlyName: "Stock Vision", issuer: "Stock Vision",
      });
      if (enrollError) throw enrollError;
      setAuth({ step: "enrolling", factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    });
  }

  function signOut() {
    void run(async () => {
      clearCompanyCache();
      // A failed request can leave the session stored; a remembered one must not outlive sign-out.
      await supabase.auth.signOut().finally(forget);
      setAuth({ step: "signed-out" });
    });
  }

  const errorMessage = error && <p role="alert">{error}</p>;
  const signOutButton = (
    <button type="button" disabled={busy} onClick={signOut}>Sign out</button>
  );

  // The signed-in screen has its own header, with the prices' status in it.
  if (auth.step === "ready") {
    return <><PrivateScreener title={<h1>Stock Vision (private)</h1>} signOut={signOutButton} /><StorageNote /></>;
  }

  function step() {
  if (auth.step === "ready") return null;
  switch (auth.step) {
    case "checking":
      return <p role="status">Checking sign-in…</p>;
    case "signed-out":
      return (
        <section aria-labelledby="sign-in-heading">
          <h2 id="sign-in-heading">Sign in</h2>
          <p>Private prices are for the owner only.</p>
          {errorMessage}
          <form className="auth-form" onSubmit={signIn}>
            <label htmlFor="sign-in-email">Email</label>
            <input id="sign-in-email" name="email" type="email" autoComplete="username" required />
            <label htmlFor="sign-in-password">Password</label>
            <input id="sign-in-password" name="password" type="password" autoComplete="current-password" required />
            <button type="submit" disabled={busy}>Sign in</button>
          </form>
        </section>
      );
    case "challenge":
      return (
        <section aria-labelledby="code-heading">
          <h2 id="code-heading">Enter your sign-in code</h2>
          {errorMessage}
          <form className="auth-form" onSubmit={(event) => verify(event, auth.factorId)}>
            <label htmlFor="totp-code">6-digit code from your authenticator app</label>
            <input id="totp-code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />
            <label className="remember">
              <input name="remember" type="checkbox" aria-describedby="remember-note" />
              Keep me signed in on this device for {REMEMBER_DAYS} days
            </label>
            <p id="remember-note">Anyone who can use this browser then sees your prices without a code.</p>
            <button type="submit" disabled={busy}>Verify</button>
          </form>
          {signOutButton}
        </section>
      );
    case "enroll":
      return (
        <section aria-labelledby="enroll-heading">
          <h2 id="enroll-heading">Set up two-step sign-in</h2>
          <p>Private prices need a code from an authenticator app each time you sign in.</p>
          {errorMessage}
          <button type="button" disabled={busy} onClick={startEnrollment}>Set up authenticator app</button>
          {signOutButton}
        </section>
      );
    case "enrolling":
      return (
        <section aria-labelledby="enroll-heading">
          <h2 id="enroll-heading">Set up two-step sign-in</h2>
          <p>Scan this QR code with your authenticator app, then enter the code it shows.</p>
          <img className="totp-qr" src={auth.qr} alt="QR code for your authenticator app" width={200} height={200} />
          <p>Can't scan it? Enter this setup key instead: <code>{auth.secret}</code></p>
          {errorMessage}
          <form className="auth-form" onSubmit={(event) => verify(event, auth.factorId)}>
            <label htmlFor="totp-code">6-digit code from your authenticator app</label>
            <input id="totp-code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />
            <button type="submit" disabled={busy}>Verify</button>
          </form>
          {signOutButton}
        </section>
      );
  }
  }

  return <>
    <header className="masthead">
      <div>
        <h1>Stock Vision (private)</h1>
        <p>Search, filter, and sort stocks.</p>
        <ThemeButton />
        <RowsButton />
      </div>
    </header>
    {step()}
  </>;
}
