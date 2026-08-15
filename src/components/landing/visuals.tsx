import { useRef } from "react";
import { motion, useInView } from "framer-motion";
import { AnimatedCounter } from "./effects";

const EASE = [0.22, 1, 0.36, 1] as const;

/** Deterministic pseudo-random from an integer seed (stable across renders). */
function rnd(seed: number): number {
  const s = Math.sin(seed * 999) * 10000;
  return s - Math.floor(s);
}

type Pt = { x: number; y: number };

const DOT_COLORS = ["#ffd400", "#fff3c4", "#ffe94d", "#ffffff"];

/** A stylised face built from landmark dots — used by the AI geometry feature. */
export function LandmarkVisual({ className = "" }: { className?: string }) {
  const points: Pt[] = [];

  for (let i = 0; i < 52; i += 1) {
    const a = (i / 52) * Math.PI * 2;
    points.push({ x: 180 + 120 * Math.cos(a), y: 155 + 150 * Math.sin(a) });
  }
  // brow + eye arcs
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < 7; i += 1) {
      const t = i / 6;
      const cx = 180 + side * 58;
      const ex = cx - 34 + t * 68;
      points.push({ x: ex, y: 112 - 8 * Math.sin(t * Math.PI) });
      points.push({ x: ex, y: 140 - 9 * Math.sin(t * Math.PI) });
    }
  }
  // nose
  for (let i = 0; i < 6; i += 1) {
    points.push({ x: 180 + (rnd(i) - 0.5) * 16, y: 118 + i * 10 });
  }
  // lips
  for (let i = 0; i < 12; i += 1) {
    const t = i / 11;
    const lx = 180 - 46 + t * 92;
    points.push({ x: lx, y: 196 - 14 * Math.sin(t * Math.PI) });
  }

  // The pulse only animates while the visual is on screen.
  const rootRef = useRef<HTMLDivElement>(null);
  const inView = useInView(rootRef, { margin: "-80px" });

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <motion.svg
        viewBox="0 0 360 340"
        className="w-full"
        initial={{ opacity: 0 }}
        whileInView={{ opacity: 1 }}
        viewport={{ once: true, margin: "-80px" }}
        transition={{ duration: 1.2, ease: EASE }}
      >
        <defs>
          <radialGradient id="faceGlow" cx="50%" cy="42%" r="70%">
            <stop offset="0%" stopColor="#8a6400" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#8a6400" stopOpacity="0" />
          </radialGradient>
        </defs>
        <ellipse
          cx="180"
          cy="155"
          rx="138"
          ry="168"
          fill="url(#faceGlow)"
          stroke="rgba(255,243,196,0.25)"
          strokeWidth="1"
        />
        {points.map((p, i) => (
          <motion.circle
            key={i}
            cx={p.x + (rnd(i + 1) - 0.5) * 4}
            cy={p.y + (rnd(i + 7) - 0.5) * 4}
            r={2 + rnd(i)}
            fill={DOT_COLORS[i % DOT_COLORS.length]}
            initial={{ opacity: 0, scale: 0 }}
            whileInView={{ opacity: 0.85, scale: 1 }}
            viewport={{ once: true, margin: "-80px" }}
            transition={{ duration: 0.4, delay: 0.5 + i * 0.018, ease: EASE }}
          />
        ))}
        <motion.circle
          cx="180"
          cy="168"
          r="3"
          fill="#ffd400"
          initial={{ opacity: 0 }}
          animate={inView ? { opacity: [0, 1, 0.4, 1] } : { opacity: 0.4 }}
          transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
        />
      </motion.svg>
    </div>
  );
}

/** Pulsing render-meter rings with a live frame counter — Real-Time Rendering. */
export function RingMeter({ className = "" }: { className?: string }) {
  // All infinite loops are suspended while the meter is off screen.
  const rootRef = useRef<HTMLDivElement>(null);
  const inView = useInView(rootRef, { margin: "-80px" });

  return (
    <div
      ref={rootRef}
      className={`relative mx-auto flex aspect-square w-full max-w-sm items-center justify-center ${className}`}
    >
      {[0, 1, 2, 3].map((i) => (
        <motion.span
          key={i}
          className="absolute inset-0 rounded-full border border-electric/25"
          initial={{ scale: 0.4, opacity: 0 }}
          animate={
            inView
              ? { scale: [0.4, 1.15], opacity: [0.9, 0] }
              : { scale: 0.4, opacity: 0 }
          }
          transition={{
            duration: 3,
            repeat: Infinity,
            delay: i * 0.75,
            ease: "easeOut",
          }}
        />
      ))}
      <motion.span
        className="absolute inset-[22%] rounded-full border border-gold/20"
        animate={inView ? { rotate: 360 } : { rotate: 0 }}
        transition={{ duration: 22, repeat: Infinity, ease: "linear" }}
        style={{
          background:
            "conic-gradient(from 0deg, transparent 0deg, rgba(255,212,0,0.06) 60deg, transparent 120deg, transparent 240deg, rgba(138,100,0,0.08) 330deg)",
        }}
      />
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-6xl font-extralight tracking-tight text-white sm:text-7xl">
          <AnimatedCounter value={60} suffix="" />
        </span>
        <span className="eyebrow mt-2 text-gold">FPS · Real-time</span>
      </div>
    </div>
  );
}
