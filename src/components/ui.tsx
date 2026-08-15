import type { HTMLAttributes, ReactNode } from "react";

/**
 * Shared atelier primitives — every panel, badge, and button in the
 * interface is built from these so the luxury design language stays
 * consistent across the landing, onboarding, and live workspace.
 */

export function GlassPanel({
  className = "",
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`glass rounded-[1.75rem] shadow-[0_24px_80px_-40px_rgba(0,0,0,0.85)] ${className}`}
      {...props}
    />
  );
}

export function Eyebrow({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <p className={`eyebrow ${className}`}>{children}</p>;
}

export function IconBadge({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 ${className}`}
    >
      {children}
    </div>
  );
}

export function SectionHeader({
  icon,
  title,
  subtitle,
  iconClassName = "",
}: {
  icon: ReactNode;
  title: string;
  subtitle?: string;
  iconClassName?: string;
}) {
  return (
    <div className="flex items-center gap-4">
      <IconBadge className={iconClassName}>{icon}</IconBadge>
      <div>
        <p className="text-sm font-semibold tracking-tight text-white">
          {title}
        </p>
        {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
      </div>
    </div>
  );
}

export const primaryButtonClass =
  "glass-sheen inline-flex h-12 items-center justify-center gap-2.5 rounded-full bg-gradient-to-r from-gold-bright via-gold to-[#c9a000] px-8 text-sm font-semibold tracking-wide text-black shadow-[0_20px_60px_-20px_rgba(255,212,0,0.5)] transition-all duration-300 hover:shadow-[0_24px_70px_-20px_rgba(255,212,0,0.65)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40";

export const ghostButtonClass =
  "glass inline-flex h-12 items-center justify-center gap-2.5 rounded-full px-8 text-sm font-semibold tracking-wide text-white transition-all duration-300 hover:border-white/25 hover:bg-white/10 active:scale-[0.98]";
