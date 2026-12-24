import Link from "next/link";
import { cn } from "@/lib/utils";

interface BrandLogoProps {
  href?: string;
  size?: "sm" | "md";
  className?: string;
}

export function BrandLogo({ href = "/", size = "md", className }: BrandLogoProps) {
  const content = (
    <span className={cn("group inline-flex items-center gap-2.5", className)}>
      <span
        className={cn(
          "relative flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#22C55E] to-[#16A34A] text-[#06120B] shadow-[0_0_20px_rgba(34,197,94,0.28)] transition-transform duration-200 group-hover:scale-105",
          size === "sm" ? "h-8 w-8" : "h-9 w-9"
        )}
      >
        <svg
          viewBox="0 0 24 24"
          className={size === "sm" ? "h-4.5 w-4.5" : "h-5 w-5"}
          fill="none"
          aria-hidden="true"
        >
          {/* Minimal cricket stumps + rising ball arc */}
          <path
            d="M8.5 7v11M12 6v12M15.5 7v11"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path
            d="M7.5 7h9"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="18.2" cy="6.2" r="2.1" fill="#06120B" />
        </svg>
      </span>
      <span className="flex flex-col leading-none">
        <span
          className={cn(
            "font-bold tracking-tight text-white",
            size === "sm" ? "text-[15px]" : "text-[17px]"
          )}
        >
          Cric<span className="text-[#22C55E]">Arena</span>
        </span>
      </span>
    </span>
  );

  if (!href) return content;
  return (
    <Link
      href={href}
      aria-label="CricArena Home"
      className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E]/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1220]"
    >
      {content}
    </Link>
  );
}
