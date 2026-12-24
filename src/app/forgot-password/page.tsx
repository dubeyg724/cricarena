import Link from "next/link";
import { ArrowLeft, Trophy } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ForgotPasswordForm } from "@/components/auth/auth-forms";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export default function ForgotPasswordPage() {
  const connected = isSupabaseConfigured();

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#0a1628] p-4">
      <Link
        href="/login"
        className="mb-6 inline-flex items-center gap-2 text-xs font-medium text-slate-300 hover:text-emerald-400"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Sign In
      </Link>

      <Card className="w-full max-w-md border-white/10 bg-white shadow-xl">
        <CardHeader className="items-center text-center">
          <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500 text-[#060e1a]">
            <Trophy className="h-6 w-6" />
          </div>
          <CardTitle className="text-xl font-bold">Reset password</CardTitle>
          <CardDescription>
            For accounts with an email address, receive a secure Supabase reset link
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ForgotPasswordForm disabled={!connected} />
        </CardContent>
      </Card>
    </div>
  );
}
