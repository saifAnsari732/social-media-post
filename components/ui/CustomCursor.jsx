"use client";

import { useEffect, useState, useRef } from "react";

export default function CustomCursor() {
  const [mounted, setMounted] = useState(false);

  const mousePos = useRef({ x: -200, y: -200 });
  const dotPos = useRef({ x: -200, y: -200 });
  const ringPos = useRef({ x: -200, y: -200 });
  const haloPos = useRef({ x: -200, y: -200 });

  const dotRef = useRef(null);
  const ringRef = useRef(null);
  const haloRef = useRef(null);
  const rippleRef = useRef(null);
  const stateRef = useRef({ visible: false, hovering: false, clicking: false, dark: false });
  const rafId = useRef(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const isFine = window.matchMedia("(pointer: fine)").matches;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!isFine || reduceMotion) return;

    setMounted(true);

    const applyVisualState = () => {
      const { visible, hovering, clicking, dark } = stateRef.current;
      const ring = ringRef.current;
      const dot = dotRef.current;
      const halo = haloRef.current;
      if (!ring || !dot || !halo) return;

      const opacity = visible ? "1" : "0";
      ring.style.opacity = opacity;
      dot.style.opacity = opacity;
      halo.style.opacity = visible ? (dark ? "1" : "0.55") : "0";

      const ringScale = clicking ? 0.78 : hovering ? 1.5 : 1;
      ring.style.setProperty("--cursor-scale", String(ringScale));
      ring.style.borderColor = dark
        ? hovering
          ? "rgba(165, 243, 252, 0.95)"
          : "rgba(34, 211, 238, 0.7)"
        : hovering
        ? "rgba(29, 78, 216, 0.8)"
        : "rgba(14, 165, 233, 0.55)";
      ring.style.backgroundColor = dark
        ? hovering
          ? "rgba(34, 211, 238, 0.2)"
          : "rgba(34, 211, 238, 0.08)"
        : hovering
        ? "rgba(29, 78, 216, 0.1)"
        : "rgba(14, 165, 233, 0.05)";
      ring.style.boxShadow = dark
        ? hovering
          ? "0 0 34px rgba(34, 211, 238, 0.58), inset 0 0 14px rgba(103, 232, 249, 0.28)"
          : "0 0 22px rgba(34, 211, 238, 0.36)"
        : "0 0 18px rgba(14, 165, 233, 0.25)";

      const dotScale = clicking ? 1.5 : hovering ? 0.65 : 1;
      dot.style.setProperty("--cursor-scale", String(dotScale));
      dot.style.backgroundColor = dark ? "#e0f2fe" : "#1d4ed8";
      dot.style.boxShadow = dark
        ? "0 0 16px rgba(34, 211, 238, 1), 0 0 6px rgba(255, 255, 255, 0.95)"
        : "0 0 12px rgba(29, 78, 216, 0.75)";

      halo.style.background = dark
        ? "radial-gradient(circle, rgba(34, 211, 238, 0.22) 0%, rgba(14, 165, 233, 0.1) 36%, transparent 72%)"
        : "radial-gradient(circle, rgba(14, 165, 233, 0.13) 0%, rgba(29, 78, 216, 0.05) 38%, transparent 70%)";
    };

    const onMouseMove = (e) => {
      mousePos.current.x = e.clientX;
      mousePos.current.y = e.clientY;
      stateRef.current.visible = true;

      const target = e.target;
      if (target && target.closest) {
        stateRef.current.hovering = Boolean(
          target.closest(
            'a, button, input, select, textarea, [role="button"], [role="switch"], .cursor-pointer, .pf-magnetic'
          )
        );
        stateRef.current.dark = Boolean(target.closest('[data-surface="dark"]'));
      }
      applyVisualState();
    };

    const onMouseDown = (e) => {
      stateRef.current.clicking = true;
      applyVisualState();

      const ripple = rippleRef.current;
      if (ripple) {
        ripple.style.transition = "none";
        ripple.style.opacity = "0.75";
        ripple.style.borderColor = stateRef.current.dark
          ? "rgba(103, 232, 249, 0.75)"
          : "rgba(29, 78, 216, 0.45)";
        ripple.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0) translate(-50%, -50%) scale(0.35)`;
        // Force reflow so ripple replays cleanly on rapid clicks
        void ripple.offsetWidth;
        ripple.style.transition = "transform 520ms cubic-bezier(0.16, 1, 0.3, 1), opacity 520ms ease-out";
        ripple.style.opacity = "0";
        ripple.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0) translate(-50%, -50%) scale(2.1)`;
      }
    };

    const onMouseUp = () => {
      stateRef.current.clicking = false;
      applyVisualState();
    };

    const onMouseLeave = () => {
      stateRef.current.visible = false;
      applyVisualState();
    };

    window.addEventListener("mousemove", onMouseMove, { passive: true });
    window.addEventListener("mousedown", onMouseDown, { passive: true });
    window.addEventListener("mouseup", onMouseUp, { passive: true });
    document.addEventListener("mouseleave", onMouseLeave);

    const animate = () => {
      dotPos.current.x += (mousePos.current.x - dotPos.current.x) * 0.48;
      dotPos.current.y += (mousePos.current.y - dotPos.current.y) * 0.48;

      ringPos.current.x += (mousePos.current.x - ringPos.current.x) * 0.16;
      ringPos.current.y += (mousePos.current.y - ringPos.current.y) * 0.16;

      haloPos.current.x += (mousePos.current.x - haloPos.current.x) * 0.08;
      haloPos.current.y += (mousePos.current.y - haloPos.current.y) * 0.08;

      if (dotRef.current) {
        const s = dotRef.current.style.getPropertyValue("--cursor-scale") || "1";
        dotRef.current.style.transform = `translate3d(${dotPos.current.x}px, ${dotPos.current.y}px, 0) translate(-50%, -50%) scale(${s})`;
      }
      if (ringRef.current) {
        const s = ringRef.current.style.getPropertyValue("--cursor-scale") || "1";
        ringRef.current.style.transform = `translate3d(${ringPos.current.x}px, ${ringPos.current.y}px, 0) translate(-50%, -50%) scale(${s})`;
      }
      if (haloRef.current) {
        haloRef.current.style.transform = `translate3d(${haloPos.current.x}px, ${haloPos.current.y}px, 0) translate(-50%, -50%)`;
      }

      rafId.current = requestAnimationFrame(animate);
    };

    rafId.current = requestAnimationFrame(animate);

    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("mouseup", onMouseUp);
      document.removeEventListener("mouseleave", onMouseLeave);
      if (rafId.current) cancelAnimationFrame(rafId.current);
    };
  }, []);

  if (!mounted) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-[60] overflow-hidden" aria-hidden="true">
      {/* Soft ambient cursor spotlight */}
      <div
        ref={haloRef}
        style={{ opacity: 0, transition: "opacity 280ms ease-out" }}
        className="fixed top-0 left-0 h-[420px] w-[420px] rounded-full will-change-transform"
      />

      {/* Click ripple ring */}
      <div
        ref={rippleRef}
        style={{ opacity: 0 }}
        className="fixed top-0 left-0 h-11 w-11 rounded-full border will-change-transform"
      />

      {/* Trailing precision ring */}
      <div
        ref={ringRef}
        style={{
          opacity: 0,
          transition:
            "opacity 240ms ease-out, border-color 220ms ease-out, background-color 220ms ease-out, box-shadow 220ms ease-out",
        }}
        className="fixed top-0 left-0 h-11 w-11 rounded-full border-[1.5px] will-change-transform"
      />

      {/* Core glowing dot */}
      <div
        ref={dotRef}
        style={{
          opacity: 0,
          transition: "opacity 200ms ease-out, background-color 200ms ease-out, box-shadow 200ms ease-out",
        }}
        className="fixed top-0 left-0 h-2 w-2 rounded-full will-change-transform"
      />
    </div>
  );
}
