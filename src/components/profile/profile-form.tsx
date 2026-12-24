"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { updateProfileAction } from "@/app/actions/auth.actions";

const INPUT_CLASS =
  "flex h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-60";

interface ProfileFormProps {
  initial: {
    fullName: string;
    displayName: string;
    phone: string;
    city: string;
    state: string;
    country: string;
    bio: string;
  };
}

export function ProfileForm({ initial }: ProfileFormProps) {
  const [form, setForm] = React.useState(initial);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaved(false);
    setPending(true);
    const res = await updateProfileAction(form);
    setPending(false);
    if (!res.success) {
      setError(res.error ?? "Failed to update profile.");
      return;
    }
    setSaved(true);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {error ? (
        <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {saved ? (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
          <CheckCircle2 className="h-4 w-4 text-emerald-700" />
          <span>Profile changes saved to PostgreSQL.</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="p-fullName" className="text-xs font-semibold text-slate-700">
            Full name
          </label>
          <input
            id="p-fullName"
            required
            value={form.fullName}
            onChange={(e) => setForm({ ...form, fullName: e.target.value })}
            className={INPUT_CLASS}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="p-displayName" className="text-xs font-semibold text-slate-700">
            Display name
          </label>
          <input
            id="p-displayName"
            value={form.displayName}
            onChange={(e) => setForm({ ...form, displayName: e.target.value })}
            placeholder="Shown in navigation & logs"
            className={INPUT_CLASS}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="p-phone" className="text-xs font-semibold text-slate-700">
            Phone
          </label>
          <input
            id="p-phone"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            placeholder="+919820000000"
            className={INPUT_CLASS}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="p-city" className="text-xs font-semibold text-slate-700">
            City
          </label>
          <input
            id="p-city"
            value={form.city}
            onChange={(e) => setForm({ ...form, city: e.target.value })}
            placeholder="Mumbai"
            className={INPUT_CLASS}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="p-state" className="text-xs font-semibold text-slate-700">
            State
          </label>
          <input
            id="p-state"
            value={form.state}
            onChange={(e) => setForm({ ...form, state: e.target.value })}
            placeholder="Maharashtra"
            className={INPUT_CLASS}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="p-country" className="text-xs font-semibold text-slate-700">
            Country
          </label>
          <input
            id="p-country"
            required
            value={form.country}
            onChange={(e) => setForm({ ...form, country: e.target.value })}
            className={INPUT_CLASS}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="p-bio" className="text-xs font-semibold text-slate-700">
          Short bio
        </label>
        <textarea
          id="p-bio"
          rows={3}
          maxLength={400}
          value={form.bio}
          onChange={(e) => setForm({ ...form, bio: e.target.value })}
          placeholder="Your role, club history, or cricket background..."
          className="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
        />
      </div>

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save Profile
        </Button>
      </div>
    </form>
  );
}
