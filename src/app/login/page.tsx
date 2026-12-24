import Link from "next/link";
import { ArrowLeft, AlertTriangle, Trophy } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SignInForm } from "@/components/auth/auth-forms";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const connected = isSupabaseConfigured();
  const params = await searchParams;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#0a1628] p-4">
      <Link
        href="/"
        className="mb-6 inline-flex items-center gap-2 text-xs font-medium text-slate-300 hover:text-emerald-400"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Home
      </Link>

      <Card className="w-full max-w-md border-white/10 bg-white shadow-xl">
        <CardHeader className="items-center text-center">
          <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500 text-[#060e1a]">
            <Trophy className="h-6 w-6" />
          </div>
          <CardTitle className="text-xl font-bold">Sign in to CricArena</CardTitle>
          <CardDescription>
            Role-scoped access for Super Admins, Tournament Admins, Captains, Players &amp; Scorers
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!connected ? (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                <p className="font-semibold">Supabase Auth not configured yet</p>
                <p className="mt-0.5">
                  Copy <code className="font-mono">.env.example</code> to{" "}
                  <code className="font-mono">.env.local</code> and add your Supabase keys to
                  activate live sign-in.
                </p>
              </div>
            </div>
          ) : null}

          {params.error === "auth_callback_failed" ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              Authentication link expired or could not be verified. Please sign in again.
            </div>
          ) : null}

          {params.error === "pending_approval" ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              Your account is awaiting Super Admin approval. You will be able to sign in once approved.
            </div>
          ) : null}

          {params.error === "account_not_active" ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              Your account is not active. Please contact a Super Admin.
            </div>
          ) : null}

          <SignInForm nextPath={params.next} disabled={!connected} />
        </CardContent>
      </Card>
    </div>
  );
}
