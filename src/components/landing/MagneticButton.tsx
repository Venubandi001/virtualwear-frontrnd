import { useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { motion, useMotionValue, useSpring } from "framer-motion";

type MagneticButtonProps = {
  children: ReactNode;
  to?: string;
  href?: string;
  onClick?: () => void;
  variant?: "primary" | "glass" | "ghost";
  className?: string;
};

/**
 * Premium CTA: magnetic pull toward the cursor, soft glow, and a ripple on
 * press. Renders as an anchor (router or plain) when a target is given,
 * otherwise as a button.
 */
export function MagneticButton({
  children,
  to,
  href,
  onClick,
  variant = "primary",
  className = "",
}: MagneticButtonProps) {
  const ref = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const springX = useSpring(x, { stiffness: 260, damping: 18, mass: 0.6 });
  const springY = useSpring(y, { stiffness: 260, damping: 18, mass: 0.6 });
  const [ripples, setRipples] = useState<{ id: number; x: number; y: number }[]>([]);

  const onMouseMove = (event: React.MouseEvent) => {
    const el = ref.current;
    if (!el) {
      return;
    }
    const rect = el.getBoundingClientRect();
    x.set((event.clientX - rect.left - rect.width / 2) * 0.3);
    y.set((event.clientY - rect.top - rect.height / 2) * 0.3);
  };

  const onMouseLeave = () => {
    x.set(0);
    y.set(0);
  };

  const addRipple = (event: React.MouseEvent) => {
    const el = ref.current;
    if (!el) {
      return;
    }
    const rect = el.getBoundingClientRect();
    const id = Date.now();
    setRipples((current) => [...current, { id, x: event.clientX - rect.left, y: event.clientY - rect.top }]);
    window.setTimeout(() => {
      setRipples((current) => current.filter((r) => r.id !== id));
    }, 750);
  };

  const base =
    "relative inline-flex h-14 items-center justify-center overflow-hidden rounded-full px-9 text-sm font-semibold tracking-wide transition-shadow duration-300";
  const variants: Record<NonNullable<MagneticButtonProps["variant"]>, string> = {
    primary:
      "glass-sheen bg-gradient-to-r from-gold-bright via-gold to-[#c9a000] text-[#0c0a14] shadow-[0_20px_70px_-20px_rgba(255,212,0,0.6)] hover:shadow-[0_28px_90px_-20px_rgba(255,212,0,0.75)]",
    glass:
      "glass-sheen glass text-white hover:border-white/25 hover:bg-white/10 hover:shadow-[0_24px_80px_-24px_rgba(138,100,0,0.6)]",
    ghost:
      "border border-white/10 bg-transparent text-white/70 hover:border-white/25 hover:text-white",
  };

  const inner = (
    <>
      <span className="relative z-10 inline-flex items-center justify-center gap-2.5">
        {children}
      </span>
      {ripples.map((r) => (
        <span
          key={r.id}
          className="pointer-events-none absolute h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/30"
          style={{ left: r.x, top: r.y, animation: "ripple 0.75s ease-out forwards" }}
        />
      ))}
    </>
  );

  return (
    <motion.div
      ref={ref}
      style={{ x: springX, y: springY }}
      onMouseMove={onMouseMove}
      onMouseLeave={onMouseLeave}
      onClick={(event) => {
        addRipple(event);
        onClick?.();
      }}
      whileTap={{ scale: 0.96 }}
      className={`${base} ${variants[variant]} ${className}`}
    >
      {to ? (
        <Link to={to} className="absolute inset-0 z-20" aria-label="Continue" />
      ) : href ? (
        <a href={href} className="absolute inset-0 z-20" aria-label="Continue" />
      ) : null}
      {inner}
    </motion.div>
  );
}