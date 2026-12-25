"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

interface TeamAvatarProps {
  name: string;
  code: string;
  logoUrl?: string | null;
  color?: string | null;
  size?: "sm" | "md" | "lg";
  className?: string;
}

export function TeamAvatar({
  name,
  code,
  logoUrl,
  color,
  size = "md",
  className,
}: TeamAvatarProps) {
  const sizeClass =
    size === "sm"
      ? "h-8 w-8 text-[10px]"
      : size === "lg"
        ? "h-12 w-12 text-xs sm:h-14 sm:w-14 sm:text-sm"
        : "h-10 w-10 text-xs";

  if (logoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={logoUrl}
        alt={name}
        className={cn(
          "shrink-0 rounded-full bg-white object-cover ring-1 ring-slate-200",
          sizeClass,
          className
        )}
      />
    );
  }

  const bg = color && /^#[0-9a-fA-F]{6}$/.test(color) ? color : "#0a1628";

  return (
    <span
      aria-label={name}
      style={{ backgroundColor: bg }}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-extrabold uppercase tracking-tight text-white shadow-sm ring-2 ring-white/20",
        sizeClass,
        className
      )}
    >
      {code.slice(0, 3)}
    </span>
  );
}
