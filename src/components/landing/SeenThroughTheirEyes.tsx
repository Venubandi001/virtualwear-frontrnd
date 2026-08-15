import { useEffect, useRef, useState } from "react";
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useMotionValueEvent,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
} from "framer-motion";
import { ChevronDown } from "lucide-react";
import { LEADS, type LeadEntry } from "../../data/leadsCatalog";
import { ParticleField } from "./effects";
import { MagneticButton } from "./MagneticButton";

const EASE: (v: number) => number = (v) =>
  v < 0.5
    ? 4 * v * v * v
    : 1 - Math.pow(-2 * v + 2, 3) / 2;

/*
 * Scroll timeline.
 *
 * Every scene lives absolutely inside a single sticky viewport. As the reel
 * scrolls, each scene's window advances through the viewport and crossfades
 * with the next (LEADER_OVERLAP ≈ 25% of a window), so the stage is never
 * empty and no vertical scroll gap exists between reveals. The pinned reel
 * length == totalVh, and ~70%+ of that distance carries visible content.
 */
const INTRO_VH = 130;
const LEADER_WINDOW = 120;
const LEADER_OVERLAP = 40; // shared crossfade, ~1/3 of LEADER_WINDOW
const LEADER_STEP = LEADER_WINDOW - LEADER_OVERLAP; // 80vh advance per leader
const OUTRO_VH = 185;

interface SlideWindow {
  start: number;
  end: number;
}

function buildWindows(count: number): {
  intro: SlideWindow;
  leaders: SlideWindow[];
  outro: SlideWindow;
  totalVh: number;
} {
  const intro = { start: 0, end: INTRO_VH };
  const leaders: SlideWindow[] = [];
  for (let i = 0; i < count; i += 1) {
    const start = INTRO_VH - LEADER_OVERLAP + i * LEADER_STEP;
    leaders.push({ start, end: start + LEADER_WINDOW });
  }
  const outroStart = count > 0 ? leaders[count - 1].end - LEADER_OVERLAP : INTRO_VH;
  const outro = { start: outroStart, end: outroStart + OUTRO_VH };
  return { intro, leaders, outro, totalVh: outro.end };
}

/* ------------------------------------------------------------------ */
/* Soft radial spotlight that follows the cursor (very subtle).        */
/* ------------------------------------------------------------------ */

function CursorSpotlight() {
  const x = useMotionValue(50);
  const y = useMotionValue(50);
  const sx = useSpring(x, { stiffness: 60, damping: 22, mass: 0.6 });
  const sy = useSpring(y, { stiffness: 60, damping: 22, mass: 0.6 });

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      x.set((event.clientX / window.innerWidth) * 100);
      y.set((event.clientY / window.innerHeight) * 100);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, [x, y]);

  const background = useMotionTemplate`radial-gradient(48rem at ${sx}% ${sy}%, rgba(212,175,55,0.07), transparent 62%)`;

  return (
    <motion.div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-[5] mix-blend-screen"
      style={{ background }}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Shared portrait card                                                */
/* ------------------------------------------------------------------ */

function Portrait({
  entry,
  mounted,
  entered,
}: {
  entry: LeadEntry;
  mounted: boolean;
  entered: boolean;
}) {
  return (
    <motion.div
      className="group relative w-full overflow-hidden rounded-[2rem] border border-luxe/20 bg-[#0b0b0b] shadow-[0_80px_160px_-60px_rgba(0,0,0,0.95)] transition-colors duration-1000"
      initial={false}
      animate={entered ? { opacity: 1, y: 0 } : { opacity: 0, y: 90 }}
      transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="relative aspect-[3/4] w-full">
        <div className="glass-sheen relative h-full w-full overflow-hidden rounded-[2rem]">
          <div className="absolute inset-0 transition-transform duration-[1400ms] ease-in-out group-hover:scale-[1.06]">
            {mounted && (
              <img
                src={entry.image}
                alt={entry.name}
                loading="lazy"
                decoding="async"
                className="absolute inset-0 h-full w-full object-cover object-top"
              />
            )}
          </div>
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "linear-gradient(180deg, rgba(5,5,5,0.18) 0%, transparent 35%, transparent 60%, rgba(5,5,5,0.5) 100%)",
            }}
          />
          {/* Gold light sweep on hover */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 -translate-x-[130%] skew-x-[-14deg] opacity-0 transition-[transform,opacity] duration-[1400ms] ease-in-out group-hover:translate-x-[130%] group-hover:opacity-100"
            style={{
              background:
                "linear-gradient(115deg, transparent 30%, rgba(212,175,55,0.35) 50%, transparent 70%)",
            }}
          />
          {/* Tiny gold highlight */}
          <div
            aria-hidden
            className="pointer-events-none absolute right-4 top-4 h-6 w-6 rounded-full border border-luxe/60 opacity-80"
          />
        </div>
      </div>
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/* One leader scene — crossfades in and out within its scroll window.  */
/* ------------------------------------------------------------------ */

function LeaderScene({
  entry,
  index,
  count,
  active,
  progress,
  segment,
  totalVh,
}: {
  entry: LeadEntry;
  index: number;
  count: number;
  active: boolean;
  progress: MotionValue<number>;
  segment: SlideWindow;
  totalVh: number;
}) {
  const [mounted, setMounted] = useState(index === 0);
  const [entered, setEntered] = useState(false);

  const start = segment.start / totalVh;
  const end = segment.end / totalVh;
  const p = useTransform(progress, [start, end], [0, 1], { clamp: true });

  // Entrance is time-based, but it may only begin once this leader's window
  // is actually reached on the scroll timeline.
  useMotionValueEvent(p, "change", (value) => {
    if (value > 0.02 && !entered) {
      setEntered(true);
      setMounted(true);
    }
  });

  /* Exit choreography — only runs once the user scrolls past this moment. */
  const shellExit = useTransform(p, [0.72, 0.95], [0, 1], { clamp: true });
  const exitY = useTransform(p, [0.72, 0.95], [0, -90], {
    clamp: true,
    ease: EASE,
  });
  const exitO = useTransform(p, [0.72, 0.95], [1, 0], {
    clamp: true,
    ease: EASE,
  });

  /* Crossfade between consecutive leaders (scroll driven overlap). */
  const shellO = useTransform(
    p,
    [0, LEADER_OVERLAP / LEADER_WINDOW, 1 - LEADER_OVERLAP / LEADER_WINDOW, 1],
    [0, 1, 1, 0],
    { clamp: true },
  );

  const hintO = useTransform(p, [0.5, 0.62, 0.85, 0.95], [0, 1, 1, 0], {
    clamp: true,
  });

  const isLast = index === count - 1;
  const imageLeft = index % 2 === 0;

  return (
    <motion.div
      aria-hidden={!active}
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={{
        opacity: shellO,
        y: shellExit,
        willChange: "transform, opacity",
      }}
    >
      <motion.div style={{ opacity: exitO, y: exitY }} className="flex min-h-screen items-center">
        <motion.div
          initial={false}
          animate={entered ? { opacity: 1, y: 0 } : { opacity: 0, y: 60 }}
          transition={{ duration: 0.7, delay: entered ? 1.05 : 0, ease: [0.22, 1, 0.36, 1] }}
          className="relative z-10 mx-auto w-full max-w-7xl px-6 will-change-transform md:px-10"
        >
          <div className="grid items-center gap-10 md:grid-cols-12 md:gap-14 lg:gap-20">
            {/* ---- Portrait ---- */}
            <div
              className={`w-full md:col-span-6 ${
                imageLeft ? "md:order-1" : "md:order-2"
              }`}
            >
              <Portrait entry={entry} mounted={mounted} entered={entered} />
            </div>

            {/* ---- Text ---- */}
            <motion.div
              className={`md:col-span-6 ${
                imageLeft ? "md:order-2" : "md:order-1"
              }`}
              initial={false}
              animate={entered ? { opacity: 1, y: 0 } : { opacity: 0, y: 80 }}
              transition={{ duration: 0.7, delay: entered ? 1.25 : 0, ease: [0.22, 1, 0.36, 1] }}
            >
              <h3 className="font-display text-[clamp(3.2rem,7vw,6.5rem)] font-extralight leading-[0.95] tracking-[-0.02em] text-white">
                {entry.name}
              </h3>
              <motion.div
                className="mt-6"
                initial={false}
                animate={entered ? { opacity: 1, y: 0 } : { opacity: 0, y: 24 }}
                transition={{ duration: 0.7, delay: entered ? 1.45 : 0, ease: [0.22, 1, 0.36, 1] }}
              >
                <p className="font-sans text-xs font-medium uppercase tracking-[0.5em] text-luxe md:text-sm">
                  {entry.role}
                </p>
                <motion.div
                  aria-hidden
                  className="mt-5 h-[2px] w-24 origin-left rounded-full bg-gradient-to-r from-luxe via-luxe/70 to-transparent"
                  initial={false}
                  animate={entered ? { scaleX: 1 } : { scaleX: 0 }}
                  transition={{ duration: 0.6, delay: entered ? 1.6 : 0, ease: [0.22, 1, 0.36, 1] }}
                />
              </motion.div>
            </motion.div>
          </div>
        </motion.div>

        {/* Next Visionary hint */}
        {!isLast && (
          <motion.div
            style={{ opacity: hintO }}
            className="pointer-events-none absolute inset-x-0 bottom-8 z-20 flex flex-col items-center gap-3"
          >
            <span className="eyebrow text-luxe/90">Next Visionary</span>
            <motion.span
              animate={{ y: [0, 10, 0] }}
              transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
              className="text-luxe"
            >
              <ChevronDown className="h-5 w-5" strokeWidth={1.5} />
            </motion.span>
          </motion.div>
        )}
      </motion.div>
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/* Intro title — holds at reel start, then hands off to the first      */
/* leader via a crossfade.                                             */
/* ------------------------------------------------------------------ */

function StoryIntro({
  progress,
  segment,
  totalVh,
}: {
  progress: MotionValue<number>;
  segment: SlideWindow;
  totalVh: number;
}) {
  const start = segment.start / totalVh;
  const end = segment.end / totalVh;
  const p = useTransform(progress, [start, end], [0, 1], { clamp: true });

  const shellO = useTransform(
    p,
    [0, 1 - LEADER_OVERLAP / INTRO_VH, 1],
    [1, 1, 0],
    { clamp: true },
  );
  const y = useTransform(p, [0, 1], [0, -30], { clamp: true, ease: EASE });

  return (
    <motion.div
      aria-hidden
      className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
      style={{ opacity: shellO }}
    >
      <motion.div style={{ y }} className="px-6 text-center will-change-transform">
        <p className="eyebrow text-royal">Real people real try-ons</p>
        <h2 className="mt-8 font-display text-[clamp(3.5rem,10vw,9rem)] font-extralight leading-[0.92] tracking-[-0.02em] text-white">
          <span className="block">Seen Through</span>
          <span className="mt-2 block italic text-gradient-gold">Their Eyes</span>
        </h2>
      </motion.div>
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/* Final CTA — full-screen premium ending.                             */
/* ------------------------------------------------------------------ */

function StoryOutro({
  progress,
  segment,
  totalVh,
}: {
  progress: MotionValue<number>;
  segment: SlideWindow;
  totalVh: number;
}) {
  const start = segment.start / totalVh;
  const end = segment.end / totalVh;
  const p = useTransform(progress, [start, end], [0, 1], { clamp: true });

  const shellO = useTransform(
    p,
    [0, LEADER_OVERLAP / OUTRO_VH, 1],
    [0, 1, 1],
    { clamp: true },
  );

  const l1O = useTransform(p, [0.05, 0.22], [0, 1], {
    clamp: true,
    ease: EASE,
  });
  const l1Y = useTransform(p, [0.05, 0.22], [70, 0], {
    clamp: true,
    ease: EASE,
  });
  const l2O = useTransform(p, [0.18, 0.34], [0, 1], {
    clamp: true,
    ease: EASE,
  });
  const l2Y = useTransform(p, [0.18, 0.34], [70, 0], {
    clamp: true,
    ease: EASE,
  });
  const l3O = useTransform(p, [0.3, 0.46], [0, 1], {
    clamp: true,
    ease: EASE,
  });
  const l3Y = useTransform(p, [0.3, 0.46], [70, 0], {
    clamp: true,
    ease: EASE,
  });
  const btnO = useTransform(p, [0.5, 0.68], [0, 1], {
    clamp: true,
    ease: EASE,
  });
  const btnY = useTransform(p, [0.5, 0.68], [30, 0], {
    clamp: true,
    ease: EASE,
  });
  const glow = useTransform(p, [0.28, 0.56], [0, 0.7], {
    clamp: true,
  });

  return (
    <motion.div
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={{ opacity: shellO }}
    >
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden px-6 text-center">
        <motion.div
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-1/2 -z-0 h-[60vmin] w-[60vmin] -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{
            opacity: glow,
            background:
              "radial-gradient(circle, rgba(212,175,55,0.35) 0%, rgba(212,175,55,0) 70%)",
          }}
        />
        <div className="relative z-10 flex flex-col items-center gap-4">
          <motion.p
            style={{ opacity: l1O, y: l1Y }}
            className="font-display text-[clamp(3rem,7vw,6rem)] font-extralight leading-[0.95] tracking-[-0.02em] text-white"
          >
            Ready to become
          </motion.p>
          <motion.p
            style={{ opacity: l2O, y: l2Y }}
            className="font-display text-[clamp(3rem,7vw,6rem)] font-extralight leading-[0.95] tracking-[-0.02em] text-white"
          >
            our next
          </motion.p>
          <motion.p
            style={{ opacity: l3O, y: l3Y }}
            className="font-display bg-gradient-to-r from-gold-bright via-luxe to-royal bg-clip-text text-[clamp(3.5rem,8vw,7rem)] font-light italic leading-[0.95] tracking-[-0.02em] text-transparent"
          >
            success story?
          </motion.p>
          <motion.div
            style={{ opacity: btnO, y: btnY }}
            className="pointer-events-auto mt-10 flex justify-center"
          >
            <MagneticButton to="/try-on" variant="primary" className="px-12 text-sm">
              <span className="font-sans text-xs font-semibold uppercase tracking-[0.28em]">
                Try It Yourself
              </span>
            </MagneticButton>
          </motion.div>
        </div>
      </div>
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/* The reel — one pinned viewport, absolute scenes crossfade in.       */
/* ------------------------------------------------------------------ */

export function SeenThroughTheirEyes() {
  const count = LEADS.length;
  const reelRef = useRef<HTMLElement>(null);
  const [active, setActive] = useState(0);

  const { intro, leaders, outro, totalVh } = buildWindows(count);

  const { scrollYProgress } = useScroll({
    target: reelRef,
    offset: ["start start", "end end"],
  });

  useMotionValueEvent(scrollYProgress, "change", (value) => {
    const reachedVh = value * totalVh - (INTRO_VH - LEADER_OVERLAP);
    const next = Math.max(
      0,
      Math.min(count - 1, Math.floor(reachedVh / LEADER_STEP)),
    );
    setActive((current) => (current === next ? current : next));
  });

  useEffect(() => {
    const reel = reelRef.current;
    if (!reel) {
      return;
    }

    // Normalize mouse-wheel scrolling so a single (often very large) Windows
    // delta can never snap most of a pinned reveal. We take over the wheel
    // while the reel is on screen, clamp each step, and ease the scroll in
    // software (GPU-only, no layout reads in the hot path).
    let raf = 0;
    let current = window.scrollY;
    let target = window.scrollY;

    const previousSmooth = document.documentElement.style.scrollBehavior;
    document.documentElement.style.scrollBehavior = "auto";

    const maxY = () => document.documentElement.scrollHeight - window.innerHeight;

    const ride = () => {
      current += (target - current) * 0.16;
      if (Math.abs(target - current) < 0.4) {
        current = target;
      }
      window.scrollTo(0, Math.max(0, Math.min(maxY(), current)));
      if (Math.abs(target - current) > 0.4) {
        raf = requestAnimationFrame(ride);
      } else {
        raf = 0;
      }
    };

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey) {
        return; // pinch-zoom / horizontal scroll — leave native behaviour.
      }
      if (!(event.target instanceof Node) || !reel.contains(event.target)) {
        return;
      }
      const rect = reel.getBoundingClientRect();
      if (rect.top > window.innerHeight || rect.bottom < 0) {
        return;
      }
      event.preventDefault();

      let dy = event.deltaY;
      if (event.deltaMode === 1) {
        dy *= 40; // line mode → pixels
      } else if (event.deltaMode === 2) {
        dy *= window.innerHeight; // page mode → pixels
      }

      // Clamp each wheel event to a bounded, controllable step.
      const step = Math.sign(dy) * Math.min(Math.abs(dy), 140);
      target = Math.max(0, Math.min(maxY(), window.scrollY + step));
      current = window.scrollY;
      if (!raf) {
        raf = requestAnimationFrame(ride);
      }
    };

    window.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.removeEventListener("wheel", onWheel);
      document.documentElement.style.scrollBehavior = previousSmooth;
      if (raf) {
        cancelAnimationFrame(raf);
      }
    };
  }, []);

  if (count === 0) {
    return null;
  }

  return (
    <section id="stories" ref={reelRef} className="relative bg-midnight">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(120% 90% at 50% -10%, rgba(138,100,0,0.14), transparent 55%)," +
            "radial-gradient(90% 70% at 88% 22%, rgba(255,184,0,0.07), transparent 55%)," +
            "radial-gradient(80% 70% at 8% 88%, rgba(74,54,0,0.18), transparent 55%)," +
            "#050505",
        }}
      />
      <div aria-hidden style={{ height: `${totalVh}vh` }} className="relative">
        <div className="sticky top-0 h-screen overflow-hidden">
          <CursorSpotlight />
          <ParticleField
            className="pointer-events-none absolute inset-0 h-full w-full opacity-30"
            quantity={22}
            colors={["#d4af37", "#ffd400", "#8a6400", "#ffffff"]}
          />
          <StoryIntro progress={scrollYProgress} segment={intro} totalVh={totalVh} />
          {LEADS.map((entry, i) => (
            <LeaderScene
              key={entry.id}
              entry={entry}
              index={i}
              count={count}
              active={active >= i}
              progress={scrollYProgress}
              segment={leaders[i]}
              totalVh={totalVh}
            />
          ))}
          <StoryOutro
            progress={scrollYProgress}
            segment={outro}
            totalVh={totalVh}
          />
        </div>
      </div>
    </section>
  );
}

export default SeenThroughTheirEyes;