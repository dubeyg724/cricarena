import Link from "next/link";
import { ArrowLeft, AlertTriangle, Trophy } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SignUpForm } from "@/components/auth/auth-forms";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export default function SignUpPage() {
  const connected = isSupabaseConfigured();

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
          <CardTitle className="text-xl font-bold">Create your CricArena account</CardTitle>
          <CardDescription>
            New accounts start as Public Viewer; admins assign tournament roles as needed
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!connected ? (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>Configure Supabase credentials in .env.local to enable registration.</span>
            </div>
          ) : null}

          <SignUpForm disabled={!connected} />
        </CardContent>
      </Card>
    </div>
  );
}
