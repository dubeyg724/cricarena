"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, Save, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { updateProfileAction } from "@/app/actions/auth.actions";

const INPUT_CLASS =
  "flex h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-60";

const MAX_AVATAR_BYTES = 100 * 1024; // 100 KB
const ALLOWED_AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"];

interface ProfileFormProps {
  initial: {
    fullName: string;
    displayName: string;
    phone: string;
    city: string;
    state: string;
    country: string;
    bio: string;
    avatarUrl?: string | null;
  };
}

export function ProfileForm({ initial }: ProfileFormProps) {
  const router = useRouter();
  const [form, setForm] = React.useState(initial);
  const [avatarUrl, setAvatarUrl] = React.useState<string | null>(initial.avatarUrl ?? null);
  const [avatarFile, setAvatarFile] = React.useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState(false);

  React.useEffect(() => {
    if (!avatarFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(avatarFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [avatarFile]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    setSaved(false);
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setAvatarFile(null);
      return;
    }
    if (!ALLOWED_AVATAR_TYPES.includes(file.type)) {
      setError("Profile photograph must be JPEG, PNG, or WebP.");
      e.target.value = "";
      setAvatarFile(null);
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setError(
        `Photo is ${(file.size / 1024).toFixed(1)} KB. Please select a photo that is 100 KB or smaller.`
      );
      e.target.value = "";
      setAvatarFile(null);
      return;
    }
    setAvatarFile(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaved(false);
    setPending(true);

    const formData = new FormData();
    formData.set("fullName", form.fullName);
    formData.set("displayName", form.displayName);
    formData.set("phone", form.phone);
    formData.set("city", form.city);
    formData.set("state", form.state);
    formData.set("country", form.country);
    formData.set("bio", form.bio);
    if (avatarFile) {
      formData.set("avatarFile", avatarFile);
    }

    const res = await updateProfileAction(formData);
    setPending(false);
    if (!res.success) {
      setError(res.error ?? "Failed to update profile.");
      return;
    }
    if (res.data?.avatarUrl) {
      setAvatarUrl(res.data.avatarUrl);
    }
    setAvatarFile(null);
    setSaved(true);
    router.refresh();
  };

  const shownPhoto = previewUrl ?? avatarUrl;
  const initials = form.fullName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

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
          <span>Profile changes saved.</span>
        </div>
      ) : null}

      {/* Profile Photograph Upload (max 100 KB) */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:flex-row sm:items-center">
        {shownPhoto ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={shownPhoto}
            alt={form.fullName}
            className="h-16 w-16 shrink-0 rounded-full border border-slate-200 object-cover"
          />
        ) : (
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-[#0a1628] text-base font-bold text-emerald-400">
            {initials || "PL"}
          </div>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <label htmlFor="p-avatar" className="block text-xs font-semibold text-slate-700">
            Profile photograph
          </label>
          <p className="text-[11px] text-slate-500">
            JPEG, PNG, or WebP — maximum file size <strong>100 KB</strong>.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <label
              htmlFor="p-avatar"
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100"
            >
              <Upload className="h-3.5 w-3.5" />
              {avatarFile ? "Change Photo" : "Upload Photo"}
            </label>
            <input
              id="p-avatar"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              disabled={pending}
              className="sr-only"
            />
            {avatarFile ? (
              <span className="truncate text-[11px] text-emerald-700">
                Selected: {avatarFile.name} ({(avatarFile.size / 1024).toFixed(1)} KB)
              </span>
            ) : null}
          </div>
        </div>
      </div>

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
            placeholder="Shown in navigation"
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
