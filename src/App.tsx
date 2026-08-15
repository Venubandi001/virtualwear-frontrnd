import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useScroll, useTransform } from "framer-motion";
import {
  Camera,
  Gem,
  Glasses,
  Lock,
  Shirt,
  Sparkles,
  WandSparkles,
} from "lucide-react";
import {
  MeshBackground,
  NoiseOverlay,
  Reveal,
} from "./components/landing/effects";
import { MagneticButton } from "./components/landing/MagneticButton";
import { RingMeter } from "./components/landing/visuals";
import { SeenThroughTheirEyes } from "./components/landing/SeenThroughTheirEyes";

const EASE = [0.22, 1, 0.36, 1] as const;

const NAV_LINKS = [
  { label: "Features", href: "#features" },
  { label: "Gallery", href: "#gallery" },
  { label: "Try Live", href: "#try-live" },
  { label: "About", href: "#about" },
];

/* ------------------------------------------------------------------ */
/* Navigation                                                          */
/* ------------------------------------------------------------------ */

function Navbar() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 48);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <motion.header
      initial={{ y: -80, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 1, delay: 0.4, ease: EASE }}
      className={`fixed inset-x-0 top-0 z-40 transition-all duration-500 ${
        scrolled ? "glass-deep border-b border-white/10 shadow-[0_20px_60px_-30px_rgba(0,0,0,0.8)]" : ""
      }`}
    >
      <div className="mx-auto flex max-w-[1400px] items-center justify-between px-6 py-4 lg:px-10">
        <Link to="/" className="group flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-gold via-[#c9a25c] to-royal text-sm font-semibold tracking-wide text-[#0c0a14] shadow-[0_10px_30px_-10px_rgba(255,212,0,0.7)]">
            VF
          </div>
          <div className="leading-tight">
            <p className="text-[0.8rem] font-semibold tracking-[0.18em] text-white">VISIONFIT</p>
            <p className="text-[0.6rem] font-light tracking-[0.3em] text-white/45">AI</p>
          </div>
        </Link>

        <nav className="hidden items-center gap-10 text-sm font-light text-white/60 md:flex">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="transition hover:text-gold"
            >
              {link.label}
            </a>
          ))}
          <Link
            to="/clothing"
            className="relative flex items-center gap-2 text-sm font-light text-white/60 transition hover:text-gold"
          >
            <Shirt className="h-4 w-4" />
            Clothing
          </Link>
        </nav>

        <Link
          to="/try-on"
          className="glass-gold inline-flex h-11 items-center gap-2 rounded-full px-6 text-sm font-medium text-gold-bright transition-all duration-300 hover:scale-[1.03] hover:shadow-[0_16px_50px_-16px_rgba(255,212,0,0.7)]"
        >
          Start Try-On
        </Link>
      </div>
    </motion.header>
  );
}

/* ------------------------------------------------------------------ */
/* Hero — the video *is* the hero; it morphs into a device on scroll   */
/* ------------------------------------------------------------------ */

function HeadlineLine({
  text,
  delay,
  className = "",
}: {
  text: string;
  delay: number;
  className?: string;
}) {
  return (
    <span className={`block ${className}`}>
      {text.split("").map((char, i) => (
        <motion.span
          key={i}
          className="inline-block"
          initial={{ opacity: 0, y: 80, rotateX: -90 }}
          animate={{ opacity: 1, y: 0, rotateX: 0 }}
          transition={{ duration: 0.9, delay: delay + i * 0.04, ease: EASE }}
        >
          {char === " " ? "\u00A0" : char}
        </motion.span>
      ))}
    </span>
  );
}

function Hero() {
  const sectionRef = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start start", "end start"],
  });

  const videoScale = useTransform(scrollYProgress, [0, 0.6], [1.18, 0.78]);
  const videoRadius = useTransform(scrollYProgress, [0, 0.5], [0, 30]);
  const frameOpacity = useTransform(scrollYProgress, [0.32, 0.58], [0, 1]);
  const contentOpacity = useTransform(scrollYProgress, [0, 0.16, 0.3], [1, 1, 0]);
  const contentY = useTransform(scrollYProgress, [0, 0.25], [0, -80]);
  const scrollCueOpacity = useTransform(scrollYProgress, [0, 0.08], [1, 0]);

  return (
    <section ref={sectionRef} id="experience" className="relative h-[260vh]">
      <div className="sticky top-0 h-screen overflow-hidden">
        <motion.div
          style={{ scale: videoScale, borderRadius: videoRadius }}
          className="absolute inset-0 overflow-hidden"
        >
          <video
            src="/videos/hero.mp4"
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
            className="h-full w-full object-cover"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                "radial-gradient(90% 70% at 50% 10%, transparent 30%, rgba(5,5,5,0.55) 72%)," +
                "linear-gradient(to bottom, rgba(5,5,5,0.55) 0%, rgba(5,5,5,0.15) 30%, rgba(5,5,5,0.25) 60%, rgba(5,5,5,0.85) 100%)",
            }}
          />
        </motion.div>

        {/* Device frame that fades in as the video shrinks */}
        <motion.div
          style={{ opacity: frameOpacity }}
          className="pointer-events-none absolute inset-[7%] rounded-[30px] shadow-[0_80px_200px_-40px_rgba(0,0,0,0.95)]"
        >
          <div className="absolute -inset-px rounded-[30px] bg-gradient-to-b from-white/25 via-white/5 to-gold/20 opacity-60" />
          <div className="absolute inset-0 rounded-[30px] bg-royal/10 blur-2xl" />
        </motion.div>

        <motion.div
          style={{ opacity: contentOpacity, y: contentY, top: "5.5rem" }}
          className="absolute inset-x-0 bottom-0 z-10 flex flex-col items-center justify-center px-6 pb-6 text-center"
        >
          <motion.p
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1, delay: 0.6, ease: EASE }}
            className="glass mb-8 inline-flex items-center gap-2 rounded-full px-5 py-2 text-xs font-medium tracking-[0.3em] text-white/75"
          >
            <Sparkles className="h-3.5 w-3.5 text-gold" />
            THE NEXT GENERATION AI VIRTUAL TRY-ON
          </motion.p>

          <h1 className="text-[clamp(3.5rem,12vw,10rem)] font-extralight leading-[0.95] tracking-[-0.03em]">
            <HeadlineLine text="Experience" delay={0.85} />
            <HeadlineLine
              text="Luxury"
              delay={1.15}
              className="font-serif italic text-gradient-gold"
            />
            <HeadlineLine text="Virtually." delay={1.45} />
          </h1>

          <motion.p
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1.1, delay: 2, ease: EASE }}
            className="mt-10 max-w-xl text-base font-extralight leading-8 text-white/60 sm:text-lg"
          >
            The next generation AI virtual try-on powered by computer vision.
          </motion.p>

        </motion.div>

        <motion.div
          style={{ opacity: scrollCueOpacity }}
          initial={{ opacity: 1 }}
          className="absolute bottom-8 left-1/2 z-10 flex -translate-x-1/2 flex-col items-center gap-3"
        >
          <div className="flex h-10 w-6 items-start justify-center rounded-full border border-white/25 p-1.5">
            <span className="h-2 w-1 rounded-full bg-gold" style={{ animation: "scroll-dot 1.8s ease-in-out infinite" }} />
          </div>
          <span className="text-[0.6rem] font-light uppercase tracking-[0.4em] text-white/40">
            Scroll
          </span>
        </motion.div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Features — full-width storytelling                                  */
/* ------------------------------------------------------------------ */

function FeatureStory({
  index,
  eyebrow,
  title,
  description,
  visual,
  reverse = false,
}: {
  index: string;
  eyebrow: string;
  title: React.ReactNode;
  description: string;
  visual: React.ReactNode;
  reverse?: boolean;
}) {
  return (
    <section className="cv-auto relative mx-auto max-w-7xl px-6 py-20 sm:py-32 lg:px-10">
      <div className={`grid items-center gap-14 lg:grid-cols-2 lg:gap-10`}>
        <Reveal className={reverse ? "lg:order-2" : ""}>
          <p className="eyebrow text-gold">
            {index} — {eyebrow}
          </p>
          <h3 className="mt-6 text-4xl font-extralight leading-[1.05] tracking-[-0.02em] sm:text-5xl lg:text-6xl">
            {title}
          </h3>
          <p className="mt-8 max-w-md text-base font-extralight leading-8 text-white/55 sm:text-lg">
            {description}
          </p>
          <Link
            to="/try-on"
            className="group mt-10 inline-flex items-center gap-3 text-sm font-medium tracking-wide text-gold"
          >
            Explore in the studio
            <span className="inline-block transition-transform duration-300 group-hover:translate-x-2">→</span>
          </Link>
        </Reveal>
        <Reveal delay={0.15} className={reverse ? "lg:order-1" : ""}>
          {visual}
        </Reveal>
      </div>
    </section>
  );
}

type GalleryEntry = {
  file?: string;
  icon?: typeof Glasses;
  name: string;
  tag: string;
  isNew?: boolean;
};

const GALLERY_ITEMS: GalleryEntry[] = [
  { file: "/assets/glasses/rayban-wayfarer-noir-vert.png", name: "Glasses", tag: "Try-on", isNew: true },
  { file: "/assets/lipstick/lipstick.png", name: "Lipstick", tag: "Try-on", isNew: true },
  { file: "/assets/ring/chandbali.png", name: "Ring", tag: "Try-on" },
  { file: "/assets/watch/watch.png", name: "Watch", tag: "Try-on" },
  { file: "/assets/necklace/necklace.png", name: "Necklace", tag: "Try-on" },
  { file: "/assets/earrings/pearl_pendant.png", name: "Earrings", tag: "Try-on" },
];

/* ------------------------------------------------------------------ */
/* Gallery — horizontal scroll with rotation                           */
/* ------------------------------------------------------------------ */

function GalleryItem({ file, icon: Icon, name, tag, isNew, index }: GalleryEntry & { index: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start end", "end start"],
  });
  const rotate = useTransform(
    scrollYProgress,
    [0, 1],
    [index % 2 ? 4 : -4, index % 2 ? -7 : 7],
  );
  const lift = useTransform(scrollYProgress, [0, 1], [50, -50]);

  return (
    <div ref={ref} className="group relative w-[70vw] max-w-lg shrink-0 sm:w-[48vw] lg:w-[34vw]">
      <motion.div style={{ rotate, y: lift }} className="relative">
        <div
          className={`relative overflow-hidden rounded-[2rem] border p-6 backdrop-blur sm:p-10 ${
            isNew ? "border-white/10" : "border-white/5 grayscale"
          }`}
          style={{
            background: isNew
              ? "radial-gradient(120% 100% at 50% 0%, rgba(109,61,245,0.16), transparent 55%)," +
                "radial-gradient(80% 60% at 50% 100%, rgba(229,202,141,0.1), transparent 60%)"
              : "radial-gradient(120% 100% at 50% 0%, rgba(255,255,255,0.04), transparent 55%)",
          }}
        >
          {isNew && (
            <div className="absolute left-4 top-4 z-10 sm:left-6 sm:top-6">
              <span className="inline-flex items-center rounded-full bg-gold px-4 py-1.5 text-xs font-bold uppercase tracking-[0.18em] text-black shadow-[0_4px_16px_-4px_rgba(255,212,0,0.7)]">
                New
              </span>
            </div>
          )}

          {file ? (
            <img
              src={file}
              alt={name}
              loading="lazy"
              decoding="async"
              className={`mx-auto h-[38vh] object-contain drop-shadow-[0_40px_70px_rgba(0,0,0,0.65)] transition-all duration-300 ${
                isNew ? "group-hover:scale-105 group-hover:blur-[2px]" : "opacity-50"
              }`}
            />
          ) : (
            Icon && (
              <div className="flex h-[38vh] items-center justify-center">
                <Icon
                  className={`h-24 w-24 drop-shadow-[0_20px_40px_rgba(255,212,0,0.35)] ${
                    isNew ? "text-gold" : "text-white/30"
                  }`}
                  strokeWidth={1.25}
                />
              </div>
            )
          )}

          {!isNew && (
            <div
              aria-hidden
              className="absolute inset-0 z-[5]"
              style={{
                background: "linear-gradient(180deg, transparent 40%, rgba(5,5,5,0.55) 100%)",
              }}
            />
          )}

          {isNew ? (
            <Link
              to="/try-on"
              aria-label={`Try ${name} now`}
              className="absolute inset-0 z-10 flex items-center justify-center opacity-0 transition-opacity duration-300 group-hover:opacity-100"
            >
              <span className="glass-gold inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-semibold text-gold-bright shadow-[0_20px_50px_-15px_rgba(255,212,0,0.7)]">
                <Camera className="h-4 w-4" />
                Try Now
              </span>
            </Link>
          ) : (
            <div className="absolute inset-0 z-10 flex items-center justify-center">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/50 px-6 py-2.5 text-sm font-medium uppercase tracking-[0.2em] text-white/50 backdrop-blur">
                <Lock className="h-3.5 w-3.5" />
                Coming soon
              </span>
            </div>
          )}
        </div>
        <div className="mt-10 flex items-end justify-between px-2">
          <div>
            <p className={`eyebrow ${isNew ? "text-gold" : "text-white/35"}`}>{tag}</p>
            <p
              className={`mt-2 text-3xl font-extralight tracking-tight ${
                isNew ? "" : "text-white/50"
              }`}
            >
              {name}
            </p>
          </div>
          <span className="text-sm font-light tabular-nums text-white/30">
            0{index + 1}
          </span>
        </div>
      </motion.div>
    </div>
  );
}

function Gallery() {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start start", "end end"],
  });
  const x = useTransform(scrollYProgress, [0, 1], ["3%", "-72%"]);

  return (
    <section ref={ref} id="gallery" className="relative h-[380vh]">
      <div className="sticky top-0 flex h-screen flex-col justify-center overflow-hidden">
        <div className="mx-auto w-full max-w-7xl px-6 lg:px-10">
          <Reveal>
            <p className="eyebrow text-gold">The Gallery</p>
            <h2 className="mt-6 max-w-3xl text-4xl font-extralight leading-[1.05] tracking-[-0.02em] sm:text-5xl lg:text-6xl">
              A closer look.{" "}
              <span className="font-serif italic text-gradient-platinum">
                Turned, tilted, tried.
              </span>
            </h2>
          </Reveal>
        </div>

        <motion.div style={{ x }} className="mt-16 flex w-max items-start gap-14 px-6 lg:px-10">
          {GALLERY_ITEMS.map((item, i) => (
            <GalleryItem key={item.name} {...item} index={i} />
          ))}
        </motion.div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Final CTA + footer                                                  */
/* ------------------------------------------------------------------ */

function FinalCta() {
  return (
    <section id="try-live" className="cv-auto relative overflow-hidden py-36 sm:py-52">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(60% 60% at 50% 45%, rgba(138,100,0,0.22), transparent 65%)," +
            "radial-gradient(45% 45% at 50% 50%, rgba(255,212,0,0.1), transparent 60%)",
        }}
      />
      <div className="relative mx-auto max-w-4xl px-6 text-center">
        <Reveal>
          <p className="eyebrow text-gold">Your atelier awaits</p>
        </Reveal>
        <Reveal delay={0.1}>
          <h2 className="mt-8 text-[clamp(3rem,9vw,8rem)] font-extralight leading-[0.95] tracking-[-0.04em]">
            Enter the{" "}
            <span className="font-serif italic text-gradient-gold">Studio</span>
          </h2>
        </Reveal>
        <Reveal delay={0.2}>
          <p className="mx-auto mt-8 max-w-xl text-base font-extralight leading-8 text-white/55 sm:text-lg">
            One face scan. Every shade, every frame, every piece — rendered
            onto you, live, instantly.
          </p>
        </Reveal>
        <Reveal delay={0.3}>
          <div className="mt-12 flex flex-col items-center justify-center gap-4 sm:flex-row">
            <MagneticButton to="/try-on" variant="primary">
              <Camera className="h-4 w-4" />
              Start Live Try-On
            </MagneticButton>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer id="about" className="cv-auto relative px-4 pb-8 pt-4 sm:px-6 lg:px-8">
      <div className="glass-deep mx-auto max-w-[1400px] overflow-hidden rounded-[2rem] px-6 py-16 sm:px-10 lg:px-14">
        <div className="grid gap-12 md:grid-cols-3">
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-gold via-[#c9a25c] to-royal text-sm font-semibold text-[#0c0a14]">
                VF
              </div>
              <div className="leading-tight">
                <p className="text-[0.8rem] font-semibold tracking-[0.18em] text-white">VISIONFIT</p>
                <p className="text-[0.6rem] font-light tracking-[0.3em] text-white/45">AI</p>
              </div>
            </div>
            <p className="mt-5 max-w-xs text-sm font-extralight leading-7 text-white/45">
              A virtual beauty atelier — computer vision, rendered as jewelry.
              Precise, private, real-time.
            </p>
          </div>
          <div>
            <p className="eyebrow text-white/40">Explore</p>
            <ul className="mt-5 space-y-3 text-sm font-light text-white/55">
              {NAV_LINKS.map((link) => (
                <li key={link.href}>
                  <a href={link.href} className="transition hover:text-gold">
                    {link.label}
                  </a>
                </li>
              ))}
              <li>
                <Link to="/clothing" className="flex items-center gap-2 transition hover:text-gold">
                  <Shirt className="h-4 w-4" />
                  Clothing
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <p className="eyebrow text-white/40">The Studio</p>
            <ul className="mt-5 space-y-3 text-sm font-light text-white/55">
              <li className="flex items-center gap-2">
                <WandSparkles className="h-4 w-4 text-gold" /> Lipstick
              </li>
              <li className="flex items-center gap-2">
                <Glasses className="h-4 w-4 text-gold" /> Glasses
              </li>
              <li className="flex items-center gap-2">
                <Gem className="h-4 w-4 text-gold" /> Earrings
              </li>
            </ul>
          </div>
        </div>
        <div className="mt-16 flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-8 sm:flex-row">
          <p className="text-xs font-light text-white/35">
            © 2026 VisionFit AI. Beauty, reimagined by computer vision.
          </p>
          <p className="text-xs font-light text-white/35">
            Rendered on-device · nothing uploaded
          </p>
        </div>
      </div>
    </footer>
  );
}

/* ------------------------------------------------------------------ */

export default function App() {
  return (
    <div className="relative min-h-screen overflow-x-clip bg-midnight text-[#f4f2ee]">
      <MeshBackground />
      <NoiseOverlay />
      <Navbar />

      <main className="relative z-10">
        <Hero />

        <div className="relative border-t border-white/5 pt-8">
          <section id="features" className="relative">
            <FeatureStory
              index="01"
              eyebrow="Real-Time Rendering"
              title={
                <>
                  Rendered at the{" "}
                  <span className="font-serif italic text-gradient-gold">edge of light.</span>
                </>
              }
              description="A single fluid pipeline — detect, smooth, derive, paint — holds sixty frames a second on-device, with adaptive exposure and diffused color that flatter the way light really behaves."
              visual={<RingMeter />}
              reverse
            />
          </section>
        </div>

        <Gallery />
        <SeenThroughTheirEyes />
        <FinalCta />
      </main>

      <Footer />
    </div>
  );
}