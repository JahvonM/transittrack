import React, { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { BACKEND } from "tt-backend";
import { signInTarget } from "@/lib/driverAccount";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ChevronDown, LogIn, Mail, Lock, Loader2, QrCode, Eye, EyeOff, Shield, User } from "lucide-react";
import AuthLayout from "@/components/AuthLayout";
import JourneyLoading from "@/components/JourneyLoading";
import AccessRecovery from "@/components/system/AccessRecovery";
import GoogleIcon from "@/components/GoogleIcon";
import GoogleSignInButton from "@/components/GoogleSignInButton";
import { googleButtonAvailable } from "@/lib/googleButton";
import AppleIcon from "@/components/AppleIcon";
import KioskCodeSignIn from "@/components/KioskCodeSignIn";
import { useSignInOptions } from "@/lib/signInOptions";
import { safeReturnTo } from "@/lib/authReturnTo";
import { useAuth } from "@/lib/AuthContext";
import { hasPendingInvite, hasPendingJoinCode, rememberJoinCode } from "@/lib/companyJoin";
import { ScanCompanyQrButton, ScanCompanyQrDialog } from "@/components/ScanCompanyQr";
import { phoneSignInAvailable, openPhoneSignIn } from "@/lib/phoneSignIn";
import ConfirmEmailCode from "@/components/ConfirmEmailCode";
import HelpContact from "@/components/HelpContact";

const PHONE_SIGNIN_PROBLEMS = {
  failed: "Sign-in didn't finish, so the app isn't signed in. Tap Continue with Google or Apple again, or use your email and password.",
  expired: "That sign-in took too long. Tap Continue with Google or Apple again.",
};

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  // The message sits above the form; on a small phone the button is below it, so bring it into view.
  const errorRef = useRef(null);
  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [error]);
  const [loading, setLoading] = useState(false);
  // Signed up but never typed the emailed code: offer a new one, then the
  // code screen (codeSentTo) to finish.
  const [unconfirmed, setUnconfirmed] = useState("");
  const [codeSentTo, setCodeSentTo] = useState("");
  const [sendingCode, setSendingCode] = useState(false);
  // Only the "Continue with ..." buttons that are turned on.
  const signInWith = useSignInOptions();
  // Post-login destination (e.g. the MCP OAuth consent page sends users here
  // with returnTo so the grant flow can resume). Same-origin paths only.
  const askedReturn = safeReturnTo();
  // Drivers sign in with the username their administrator gave them, everyone
  // else with their email: the one box takes either. Coming from the driver
  // app (or ?driver=1) it asks for the username.
  const usernames = BACKEND === "supabase";
  const driverLogin = usernames && (new URLSearchParams(window.location.search).get("driver") === "1" || askedReturn.startsWith("/driver-phone"));
  const navigate = useNavigate();
  const { isAuthenticated, isLoadingAuth, isLoadingPublicSettings, authError, checkAppState } = useAuth();
  // Older Windows versions start at /login?returnTo=/ on every launch.
  // Resume only after the server confirms the saved session. The explicit
  // switch-account menu uses /login without returnTo and keeps its form.
  const desktopResume = (window.transittrackDesktop || /Electron\//i.test(navigator.userAgent)) &&
    new URLSearchParams(window.location.search).has("returnTo");
  const providerReturn = new URLSearchParams(window.location.search).get("authReturn") === "1";
  const resumeSignIn = desktopResume || providerReturn;
  // Company QR scanned here: once signed in, /join adds the passenger to that
  // company with no code to type. Scanning never signs anyone in by itself.
  const [scanOpen, setScanOpen] = useState(false);
  const [joinReady, setJoinReady] = useState(() => hasPendingJoinCode());
  const returnTo = joinReady && askedReturn === "/" ? "/join" : askedReturn;
  // Just set a new password with a reset link.
  const justReset = new URLSearchParams(window.location.search).get("reset") === "1";
  useEffect(() => {
    if (resumeSignIn && isAuthenticated && !isLoadingAuth && !isLoadingPublicSettings && !authError) {
      navigate(returnTo.startsWith("/login") ? "/" : returnTo, { replace: true });
    }
  }, [resumeSignIn, isAuthenticated, isLoadingAuth, isLoadingPublicSettings, authError, returnTo, navigate]);
  const onScan = (code) => {
    if (!rememberJoinCode(code)) return;
    setJoinReady(true);
    if (isAuthenticated) navigate("/join");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setUnconfirmed("");
    // Our own messages, at the top of the form, instead of the browser's
    // bubble (it covered "Forgot password?").
    // The empty box gets the cursor, so the message and the box are on screen
    // together even with large text.
    if (!email.trim()) { setError(driverLogin ? "Enter your driver username." : usernames ? "Enter your email address or username." : "Enter your email address."); document.getElementById("email")?.focus(); return; }
    if (!password) { setError("Enter your password."); document.getElementById("password")?.focus(); return; }
    setLoading(true);
    let target = null;
    try {
      target = usernames ? signInTarget(email, { driverMode: driverLogin }) : { email: email.trim(), driver: false };
      if (!target) throw new Error(driverLogin ? "Enter your driver username" : "Enter your email address or username");
      const driverUsername = target.driver;
      await base44.auth.loginViaEmailPassword(target.email, password)
        .catch((err) => {
          // The sign-in address behind a username is never shown to the driver.
          if (driverUsername && /invalid|credentials|password/i.test(err?.message || "")) throw new Error("Wrong username or password");
          throw err;
        });
      if (driverUsername) {
        const result = await base44.functions.invoke("driverAccounts", { action: "status" });
        if (!result.data?.is_driver) {
          await base44.auth.logout();
          throw new Error("This driver account is not active. Contact your administrator.");
        }
        window.location.href = result.data?.must_change_password ? "/driver-password" : "/driver-phone";
      } else {
        window.location.href = returnTo;
      }
    } catch (err) {
      const notConfirmed = err?.data?.code === "email_not_confirmed" && target?.email && !target.driver;
      if (notConfirmed) setUnconfirmed(target.email);
      setError(notConfirmed ? "This email hasn't been confirmed yet. We can send you a new 6-digit code." : err.message || "Invalid email or password");
    } finally {
      setLoading(false);
    }
  };

  const sendNewCode = async () => {
    setSendingCode(true);
    try {
      await base44.auth.resendOtp(unconfirmed);
      setError("");
      setCodeSentTo(unconfirmed);
    } catch (err) {
      setError(err?.message || "Couldn't send a code. Try again in a minute.");
    } finally {
      setSendingCode(false);
    }
  };

  // In the phone app, Google and Apple sign in through the phone's browser
  // (Google blocks sign-in inside apps); the app signs in when it hands back.
  const phoneProblem = PHONE_SIGNIN_PROBLEMS[new URLSearchParams(window.location.search).get("phoneSignIn")] || "";
  const [inBrowser, setInBrowser] = useState(false);
  const signInInBrowser = async (provider) => {
    setError("");
    try {
      await openPhoneSignIn(provider, returnTo);
      setInBrowser(true);
    } catch {
      setError("Couldn't open the browser to sign in. Try again, or use your email and password.");
    }
  };

  const handleGoogle = () => {
    if (phoneSignInAvailable()) return signInInBrowser("google");
    base44.auth.loginWithProvider("google", `/login?authReturn=1&returnTo=${encodeURIComponent(returnTo)}`);
  };

  // Apple requires this alongside Google sign-in (App Store guideline 4.8).
  const handleApple = () => {
    if (phoneSignInAvailable()) return signInInBrowser("apple");
    base44.auth.loginWithProvider("apple", returnTo);
  };

  if (resumeSignIn && (isLoadingAuth || isLoadingPublicSettings || (isAuthenticated && !authError))) {
    return <JourneyLoading label="Restoring your sign-in…" onRetry={checkAppState} />;
  }
  if (resumeSignIn && authError && authError.type !== "auth_required") {
    return <AccessRecovery onRetry={checkAppState} />;
  }
  if (codeSentTo) {
    return (
      <ConfirmEmailCode
        email={codeSentTo}
        onConfirmed={() => { window.location.href = returnTo; }}
        onBack={() => { setCodeSentTo(""); setUnconfirmed(""); }}
      />
    );
  }

  return (
    <AuthLayout
      icon={LogIn}
      title="Your journey starts here"
      subtitle={driverLogin ? "Sign in to your driver phone account." : "Sign in to track your bus and plan your pickup."}
      footer={
        <div className="space-y-3 text-center">
          {!driverLogin && <div>
            New here?{" "}
            <Link
              to={"/register" + (returnTo !== "/" ? "?returnTo=" + encodeURIComponent(returnTo) : "")}
              className="tt-tap-link text-primary font-medium hover:underline"
            >
              Create an account
            </Link>
          </div>}
          {driverLogin ? (BACKEND === "supabase" && <div>
            <Link to="/login" className="tt-tap-link text-primary font-medium hover:underline">Not a driver? Use email or Google</Link>
          </div>) : (
            // Work sign-ins, tucked away so riders aren't asked about tablets.
            <details className="tt-auth-staff rounded-xl border border-border text-sm">
              <summary>Are you a driver? <ChevronDown className="tt-summary-chevron ml-2 h-4 w-4" aria-hidden="true" /></summary>
              <div className="px-3 pb-3">
                {BACKEND === "supabase" && <Link to="/login?driver=1" className="tt-tap-link text-primary font-medium hover:underline">Driver? Sign in with your username</Link>}
                <p className="mt-2 text-muted-foreground">Bus tablets are set up by the office, then the driver unlocks them with their PIN.</p>
                <div className="tt-auth-staff-links">
                  <Link to="/driver" className="tt-tap-link text-primary font-medium hover:underline">Driver tablet</Link>
                  <Link to="/kiosk" className="tt-tap-link text-primary font-medium hover:underline">Boarding screen</Link>
                </div>
              </div>
            </details>
          )}
          <HelpContact className="tt-auth-help" />
          <div className="tt-auth-legal text-xs text-muted-foreground">
            <Link to="/privacy" className="tt-tap-link hover:text-foreground hover:underline">
              <Shield className="mr-1 h-3 w-3" aria-hidden="true" />
              Privacy Policy
            </Link>
            <Link to="/terms" className="tt-tap-link hover:text-foreground hover:underline">
              Terms of Service
            </Link>
          </div>
        </div>
      }
    >
      {providerReturn && !isAuthenticated && !isLoadingAuth && !isLoadingPublicSettings && (
        <div role="alert" className="mb-4 p-3 rounded-lg bg-destructive/10 text-destructive text-sm">
          Sign-in did not complete. McSween Transport could not confirm your account after returning from Google. Try signing in again, or use your email and password.
        </div>
      )}
      {justReset && !error && (
        <div role="status" className="mb-4 p-3 rounded-lg bg-secondary text-sm">
          Password changed. Sign in with your new password.
        </div>
      )}
      {error && (
        <div role="alert" ref={errorRef} className="mb-4 p-3 rounded-lg bg-destructive/10 text-destructive text-sm">
          {error}
          {unconfirmed && (
            <Button type="button" variant="outline" className="mt-3 h-11 w-full bg-card font-medium text-foreground" onClick={sendNewCode} disabled={sendingCode}>
              {sendingCode ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />Sending…</> : "Send a new code"}
            </Button>
          )}
        </div>
      )}
      {phoneProblem && !error && !inBrowser && (
        <div role="alert" className="mb-4 p-3 rounded-lg bg-destructive/10 text-destructive text-sm">
          {phoneProblem}
        </div>
      )}
      {inBrowser && (
        <div role="status" className="mb-4 p-3 rounded-lg bg-secondary text-sm">
          Finish signing in in the browser window. The app signs in by itself when you tap Open McSween Transport app there.
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">{driverLogin ? "Driver username" : usernames ? "Email address or username" : "Email address"}</Label>
          <div className="relative">
            {driverLogin
              ? <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
              : <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />}
            <Input
              id="email"
              type={usernames ? "text" : "email"}
              inputMode={driverLogin ? "text" : "email"}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete={usernames ? "username" : "email"}
              placeholder={driverLogin ? "driver001" : "you@example.com"}
              aria-label={driverLogin ? "Driver username" : usernames ? "Email address or username" : "Email address"}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="pl-10 h-12"
              required
            />
          </div>
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            {!driverLogin && <Link to="/forgot-password" className="tt-tap-link -my-3 -mr-2 px-2 text-xs text-primary hover:underline">
              Forgot password?
            </Link>}
          </div>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <Input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Your password"
              aria-label="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="pl-10 pr-12 h-12"
              required
            />
            <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(v => !v)} className="absolute right-0 top-0 h-12 w-12 grid place-items-center text-muted-foreground rounded-lg focus-visible:ring-2 focus-visible:ring-primary">{showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}</button>
          </div>
        </div>
        <Button type="submit" className="w-full h-12 font-medium" disabled={loading}>
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              Signing in…
            </>
          ) : (
            "Sign in"
          )}
        </Button>
      </form>
      <div className="mt-6">
      {!driverLogin && (signInWith.google || signInWith.apple) && (<>
      <div className="relative mb-6">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-border" />
        </div>
        <div className="relative flex justify-center text-xs">
          <span className="bg-card px-3 text-muted-foreground">or</span>
        </div>
      </div>

      <div className="mb-6 grid gap-3">
        {signInWith.google && (googleButtonAvailable() ? (
          // Google's own button: Google shows this site's address, not Supabase's.
          <GoogleSignInButton then={`/login?authReturn=1&returnTo=${encodeURIComponent(returnTo)}`} onFallback={handleGoogle} />
        ) : (
        <Button
          variant="outline"
          className="w-full h-12 text-sm font-medium"
          onClick={handleGoogle}
        >
          <GoogleIcon className="w-5 h-5 mr-2" />
          Continue with Google
        </Button>
        ))}
        {signInWith.apple && (
        <Button
          variant="outline"
          className="w-full h-12 text-sm font-medium"
          onClick={handleApple}
        >
          <AppleIcon className="w-5 h-5 mr-2" />
          Continue with Apple
        </Button>
        )}
      </div>
      </>)}

      {joinReady ? (
        <div role="status" className="mb-4 flex items-start gap-3 rounded-xl bg-secondary p-3 text-body-sm">
          <QrCode className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
          {hasPendingInvite()
            ? <span><span className="font-semibold">Setup link received.</span> Log in or create an account with the email address it was sent to, and you'll be added to your bus company automatically.</span>
            : <span><span className="font-semibold">Company QR scanned.</span> Log in or create an account and you'll be added to your bus company automatically.</span>}
        </div>
      ) : (
        <ScanCompanyQrButton className="mb-3 w-full h-12 text-sm font-medium" onClick={() => setScanOpen(true)} />
      )}
      <ScanCompanyQrDialog open={scanOpen} onOpenChange={setScanOpen} onCode={onScan} />
      {!driverLogin && <KioskCodeSignIn onSignedIn={() => { window.location.href = returnTo; }} />}
      </div>
    </AuthLayout>
  );
}