"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  forgotPasswordAction,
  signInAction,
  signUpAction,
} from "@/app/actions/auth.actions";

const INPUT_CLASS =
  "flex h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-60";

export function SignInForm({
  nextPath,
  disabled,
}: {
  nextPath?: string;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [identifier, setIdentifier] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setPending(true);
    const res = await signInAction({ identifier, password, next: nextPath });
    setPending(false);
    if (!res.success) {
      setError(res.error ?? "Unable to sign in.");
      return;
    }
    router.push(res.data?.redirectTo ?? "/dashboard");
    router.refresh();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error ? (
        <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label htmlFor="identifier" className="text-xs font-semibold text-slate-700">
          Player ID, mobile number, or email
        </label>
        <input
          id="identifier"
          type="text"
          required
          autoComplete="username"
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          disabled={disabled || pending}
          placeholder="CRIC-01024, 9876543210, or you@cricarena.in"
          className={INPUT_CLASS}
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label htmlFor="password" className="text-xs font-semibold text-slate-700">
            Password
          </label>
          <Link
            href="/forgot-password"
            className="text-xs font-medium text-emerald-700 hover:underline"
          >
            Forgot password?
          </Link>
        </div>
        <div className="relative">
          <input
            id="password"
            type={showPassword ? "text" : "password"}
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={disabled || pending}
            placeholder="••••••••"
            className={`${INPUT_CLASS} pr-10`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600"
            aria-label={showPassword ? "Hide password" : "Show password"}
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </div>

      <Button type="submit" className="w-full" size="lg" disabled={disabled || pending}>
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        Sign In
      </Button>

      <p className="text-center text-xs text-slate-500">
        New player?{" "}
        <Link href="/signup" className="font-semibold text-emerald-700 hover:underline">
          Request an account
        </Link>
      </p>
    </form>
  );
}

export function SignUpForm({ disabled }: { disabled?: boolean }) {
  const [fullName, setFullName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [avatarFile, setAvatarFile] = React.useState<File | null>(null);
  const [showPassword, setShowPassword] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [submittedMsg, setSubmittedMsg] = React.useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmittedMsg(null);
    setPending(true);

    const formData = new FormData();
    formData.set("fullName", fullName);
    formData.set("phone", phone);
    formData.set("email", email);
    formData.set("password", password);
    if (avatarFile) {
      formData.set("avatarFile", avatarFile);
    }

    const res = await signUpAction(formData);
    setPending(false);

    if (!res.success) {
      setError(res.error ?? "Unable to submit signup request.");
      return;
    }

    setSubmittedMsg(
      "Your Player account request has been sent to the Super Admin for approval. You will be able to sign in once approved."
    );
    setFullName("");
    setPhone("");
    setEmail("");
    setPassword("");
    setAvatarFile(null);
  };

  if (submittedMsg) {
    return (
      <div className="space-y-4">
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div className="space-y-1">
            <p className="font-semibold">Pending Super Admin Approval</p>
            <p>{submittedMsg}</p>
          </div>
        </div>
        <Link
          href="/login"
          className="inline-flex h-10 w-full items-center justify-center rounded-lg bg-[#0a1628] text-sm font-semibold text-white transition-colors hover:bg-[#13233d]"
        >
          Go to Sign In
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] font-medium text-emerald-900">
        Public registration creates a <strong>Player</strong> account request subject to Super
        Admin approval.
      </div>

      {error ? (
        <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label htmlFor="fullName" className="text-xs font-semibold text-slate-700">
          Full name
        </label>
        <input
          id="fullName"
          required
          autoComplete="name"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          disabled={disabled || pending}
          placeholder="Arjun Mehta"
          className={INPUT_CLASS}
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="phone" className="text-xs font-semibold text-slate-700">
          Mobile number
        </label>
        <input
          id="phone"
          type="tel"
          required
          autoComplete="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          disabled={disabled || pending}
          placeholder="9876543210 or +919876543210"
          className={INPUT_CLASS}
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="signup-email" className="text-xs font-semibold text-slate-700">
          Email address <span className="font-normal text-slate-400">(optional)</span>
        </label>
        <input
          id="signup-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={disabled || pending}
          placeholder="player@cricarena.in"
          className={INPUT_CLASS}
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="signup-password" className="text-xs font-semibold text-slate-700">
          Password
        </label>
        <div className="relative">
          <input
            id="signup-password"
            type={showPassword ? "text" : "password"}
            required
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={disabled || pending}
            placeholder="Minimum 8 characters"
            className={`${INPUT_CLASS} pr-10`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600"
            aria-label={showPassword ? "Hide password" : "Show password"}
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="signup-avatar" className="text-xs font-semibold text-slate-700">
          Profile photograph{" "}
          <span className="font-normal text-slate-400">(optional, JPEG/PNG/WebP, max 100 KB)</span>
        </label>
        <input
          id="signup-avatar"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={disabled || pending}
          onChange={(e) => {
            const file = e.target.files?.[0] ?? null;
            if (!file) {
              setAvatarFile(null);
              return;
            }
            if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
              setError("Profile photograph must be JPEG, PNG, or WebP.");
              e.target.value = "";
              setAvatarFile(null);
              return;
            }
            if (file.size > 100 * 1024) {
              setError("Profile photograph must be 100 KB or smaller.");
              e.target.value = "";
              setAvatarFile(null);
              return;
            }
            setError(null);
            setAvatarFile(file);
          }}
          className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-slate-800 hover:file:bg-slate-200 disabled:opacity-60"
        />
      </div>

      <Button type="submit" className="w-full" size="lg" disabled={disabled || pending}>
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        Request Player Account
      </Button>

      <p className="text-center text-xs text-slate-500">
        Already approved?{" "}
        <Link href="/login" className="font-semibold text-emerald-700 hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}

export function ForgotPasswordForm({ disabled }: { disabled?: boolean }) {
  const [email, setEmail] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [sent, setSent] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setPending(true);
    const res = await forgotPasswordAction({ email });
    setPending(false);
    if (!res.success) {
      setError(res.error ?? "Unable to send reset link.");
      return;
    }
    setSent(true);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error ? (
        <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {sent ? (
        <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          <span>If an account exists for {email}, a password reset link has been sent.</span>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label htmlFor="reset-email" className="text-xs font-semibold text-slate-700">
          Account email
        </label>
        <input
          id="reset-email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={disabled || pending}
          placeholder="you@cricarena.in"
          className={INPUT_CLASS}
        />
      </div>

      <Button type="submit" className="w-full" disabled={disabled || pending}>
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        Send Reset Link
      </Button>

      <p className="text-center text-xs text-slate-500">
        <Link href="/login" className="font-semibold text-emerald-700 hover:underline">
          Back to sign in
        </Link>
      </p>
    </form>
  );
}
