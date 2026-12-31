import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UserPlus, Mail, Lock, Loader2, QrCode } from "lucide-react";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import AuthLayout from "@/components/AuthLayout";
import GoogleIcon from "@/components/GoogleIcon";
import GoogleSignInButton from "@/components/GoogleSignInButton";
import { googleButtonAvailable } from "@/lib/googleButton";
import AppleIcon from "@/components/AppleIcon";
import { toast } from "@/components/ui/use-toast";
import { safeReturnTo } from "@/lib/authReturnTo";
import { phoneSignInAvailable, openPhoneSignIn } from "@/lib/phoneSignIn";
import { emailProblem, passwordProblem, PASSWORD_HINT } from "@/lib/passwordRules";
import { useSignInOptions } from "@/lib/signInOptions";
import { hasPendingInvite, hasPendingJoinCode } from "@/lib/companyJoin";
import HowToVideo from "@/components/HowToVideo";
import HelpContact from "@/components/HelpContact";

export default function Register() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  // The message sits above the form; on a small phone the button is below it, so bring it into view.
  const errorRef = useRef(null);
  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [error]);
  const [loading, setLoading] = useState(false);
  const [showOtp, setShowOtp] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [role, setRole] = useState("staff");
  const [inBrowser, setInBrowser] = useState(false);
  // Only the "Continue with ..." buttons that are turned on.
  const signInWith = useSignInOptions();
  // Came from a company's join QR or setup link: they join once signed up.
  const [joining] = useState(() => (hasPendingInvite() ? "invite" : hasPendingJoinCode() ? "code" : ""));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    const problem = emailProblem(email) || passwordProblem(password);
    if (problem) {
      setError(problem);
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }
    setLoading(true);
    try {
      await base44.auth.register({ email, password });
      setShowOtp(true);
    } catch (err) {
      setError(err.message || "Registration failed");
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async () => {
    setError("");
    setLoading(true);
    try {
      const result = await base44.auth.verifyOtp({ email, otpCode });
      if (result?.access_token) {
        base44.auth.setToken(result.access_token);
        if (role) {
          try {
            await base44.functions.invoke("applyUserRole", { role });
          } catch (e) {
            // Role stays default; an admin can set it later.
          }
        }
      }
      window.location.href = safeReturnTo();
    } catch (err) {
      setError(err.message || "Invalid verification code");
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setError("");
    try {
      await base44.auth.resendOtp(email);
      toast({
        title: "Code sent",
        description: "Check your email for the new code.",
      });
    } catch (err) {
      setError(err.message || "Failed to resend code");
    }
  };

  // In the phone app, Google and Apple sign in through the phone's browser
  // (Google blocks sign-in inside apps); the app signs in when it hands back.
  const signInInBrowser = async (provider) => {
    setError("");
    try {
      await openPhoneSignIn(provider, safeReturnTo());
      setInBrowser(true);
    } catch {
      setError("Couldn't open the browser to sign in. Try again, or use your email and a password.");
    }
  };

  const handleGoogle = () => {
    if (phoneSignInAvailable()) return signInInBrowser("google");
    base44.auth.loginWithProvider("google", safeReturnTo());
  };

  // Apple requires this alongside Google sign-in (App Store guideline 4.8).
  const handleApple = () => {
    if (phoneSignInAvailable()) return signInInBrowser("apple");
    base44.auth.loginWithProvider("apple", safeReturnTo());
  };

  if (showOtp) {
    return (
      <AuthLayout
        icon={Mail}
        title="Verify your email"
        subtitle={`We sent a code to ${email}`}
      >
        {error && (
          <div role="alert" ref={errorRef} className="mb-4 p-3 rounded-lg bg-destructive/10 text-destructive text-sm">
            {error}
          </div>
        )}
        <div className="flex justify-center mb-6">
          <InputOTP
            maxLength={6}
            value={otpCode}
            onChange={setOtpCode}
            autoFocus
            autoComplete="one-time-code"
          >
            <InputOTPGroup>
              <InputOTPSlot index={0} />
              <InputOTPSlot index={1} />
              <InputOTPSlot index={2} />
              <InputOTPSlot index={3} />
              <InputOTPSlot index={4} />
              <InputOTPSlot index={5} />
            </InputOTPGroup>
          </InputOTP>
        </div>
        <Button
          className="w-full h-12 font-medium"
          onClick={handleVerify}
          disabled={loading || otpCode.length < 6}
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              Verifying...
            </>
          ) : (
            "Verify"
          )}
        </Button>
        <p className="text-center text-sm text-muted-foreground mt-4">
          Didn't receive the code?{" "}
          <button onClick={handleResend} className="text-primary font-medium hover:underline">
            Resend
          </button>
        </p>
        <p className="text-center text-sm">
          <button
            type="button"
            onClick={() => { setShowOtp(false); setOtpCode(""); setError(""); }}
            className="text-primary font-medium hover:underline"
          >
            Edit email address
          </button>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      icon={UserPlus}
      title="Create your account"
      subtitle={joining ? "Make your account, and we'll add you to your bus company." : "Sign up to get started"}
      footer={
        <>
          <span className="mb-3 flex justify-center"><HowToVideo video="passenger-signup" label="Watch the sign-up video" /></span>
          Already have an account?{" "}
          <Link
            to={"/login" + (safeReturnTo() !== "/" ? "?returnTo=" + encodeURIComponent(safeReturnTo()) : "")}
            className="tt-tap-link text-primary font-medium hover:underline"
          >
            Log in
          </Link>
          <HelpContact className="tt-auth-help mt-3" />
        </>
      }
    >
      {joining && (
        <div className="mb-5 flex items-center gap-3 rounded-xl bg-secondary p-3 text-body-sm" role="status">
          <QrCode className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          {joining === "invite" ? "Setup link received. You won't need a company code. Use the email address this link was sent to." : "Company code received. You won't need to type it."}
        </div>
      )}
      {(signInWith.google || signInWith.apple) && (<>
      <div className="mb-6 grid gap-3">
        {signInWith.google && (googleButtonAvailable() ? (
          <GoogleSignInButton then={safeReturnTo()} onFallback={handleGoogle} />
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

      <div className="relative mb-6">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-border" />
        </div>
        <div className="relative flex justify-center text-xs">
          <span className="bg-card px-3 text-muted-foreground">or</span>
        </div>
      </div>
      </>)}

      {error && (
        <div role="alert" ref={errorRef} className="mb-4 p-3 rounded-lg bg-destructive/10 text-destructive text-sm">
          {error}
        </div>
      )}
      {inBrowser && !error && (
        <div role="status" className="mb-4 p-3 rounded-lg bg-secondary text-sm">
          Finish signing in in the browser window. The app signs in by itself when you tap Open McSween Transport app there.
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <Input
              id="email"
              type="email"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="you@example.com"
              aria-label="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="pl-10 h-12"
              required
            />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              placeholder="Choose a password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="pl-10 h-12"
              aria-describedby="password-hint"
              required
            />
          </div>
          <p id="password-hint" className="text-xs text-muted-foreground">{PASSWORD_HINT}</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirm">Confirm Password</Label>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <Input
              id="confirm"
              type="password"
              autoComplete="new-password"
              placeholder="Type it again"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="pl-10 h-12"
              required
            />
          </div>
        </div>
        <div className="space-y-2">
          <Label id="role-label">How will you use the app?</Label>
          <div className="grid grid-cols-2 gap-2" role="group" aria-labelledby="role-label" aria-describedby="role-hint">
            {[
              // "staff" is the rider role: hotel and resort workers on the staff bus.
              { value: "staff", label: "I ride a staff bus" },
              { value: "driver", label: "I drive a bus" },
            ].map((r) => (
              <button
                key={r.value}
                type="button"
                aria-pressed={role === r.value}
                onClick={() => setRole(r.value)}
                className={`min-h-12 rounded-lg border px-2 py-1 text-sm leading-tight transition-colors ${
                  role === r.value ? "bg-primary text-primary-foreground border-primary" : "bg-card"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
          <p id="role-hint" className="text-xs text-muted-foreground">
            {role === "driver"
              ? "Most drivers don't need to sign up: they sign in with the username the office gives them."
              : "For hotel and resort workers. Sign up here, then scan your company's QR code (ask your supervisor) to be put on its bus. Or ask the office to add you."}
          </p>
        </div>
        <Button type="submit" className="w-full h-12 font-medium" disabled={loading}>
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              Creating account...
            </>
          ) : (
            "Create account"
          )}
        </Button>
      </form>
    </AuthLayout>
  );
}