import { useEffect, useState } from "react";
import { motion, useMotionValue, useSpring } from "framer-motion";

/**
 * Subtle ambient background cursor animation:
 * - Soft teal + navy radial glow gliding smoothly behind the interface.
 * - Faint cursor-illuminated dot pattern for tactile depth.
 * Automatically disabled on touch devices and when prefers-reduced-motion is enabled.
 */
export function CursorBackground() {
  const [enabled, setEnabled] = useState(false);
  const [visible, setVisible] = useState(false);

  const mouseX = useMotionValue(-400);
  const mouseY = useMotionValue(-400);

  // Fast spotlight spring + softer trailing aurora spring
  const fastX = useSpring(mouseX, { stiffness: 320, damping: 32, mass: 0.4 });
  const fastY = useSpring(mouseY, { stiffness: 320, damping: 32, mass: 0.4 });
  const slowX = useSpring(mouseX, { stiffness: 120, damping: 28, mass: 0.9 });
  const slowY = useSpring(mouseY, { stiffness: 120, damping: 28, mass: 0.9 });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    if (reduced || coarse) return;
    setEnabled(true);

    const handleMove = (e) => {
      mouseX.set(e.clientX);
      mouseY.set(e.clientY);
      setVisible(true);
    };
    const handleLeave = () => setVisible(false);

    window.addEventListener("pointermove", handleMove, { passive: true });
    document.addEventListener("mouseleave", handleLeave);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      document.removeEventListener("mouseleave", handleLeave);
    };
  }, [mouseX, mouseY]);

  if (!enabled) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      {/* Subtle static ambient dot texture across background */}
      <div
        className="absolute inset-0 opacity-[0.35]"
        style={{
          backgroundImage:
            "radial-gradient(rgba(15, 41, 74, 0.08) 1px, transparent 1px)",
          backgroundSize: "26px 26px",
        }}
      />

      {/* Slower trailing navy + teal aurora halo */}
      <motion.div
        style={{
          x: slowX,
          y: slowY,
          translateX: "-50%",
          translateY: "-50%",
        }}
        animate={{ opacity: visible ? 1 : 0 }}
        transition={{ duration: 0.35 }}
        className="fixed left-0 top-0 h-[520px] w-[520px] rounded-full blur-3xl"
      >
        <div
          className="h-full w-full rounded-full"
          style={{
            background:
              "radial-gradient(circle, rgba(20, 184, 166, 0.16) 0%, rgba(30, 58, 138, 0.10) 45%, transparent 72%)",
          }}
        />
      </motion.div>

      {/* Faster inner teal cursor glow */}
      <motion.div
        style={{
          x: fastX,
          y: fastY,
          translateX: "-50%",
          translateY: "-50%",
        }}
        animate={{ opacity: visible ? 1 : 0 }}
        transition={{ duration: 0.2 }}
        className="fixed left-0 top-0 h-56 w-56 rounded-full"
      >
        <div
          className="h-full w-full rounded-full"
          style={{
            background:
              "radial-gradient(circle, rgba(45, 212, 191, 0.22) 0%, rgba(13, 148, 136, 0.08) 50%, transparent 75%)",
          }}
        />
      </motion.div>
    </div>
  );
}
