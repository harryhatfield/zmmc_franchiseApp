"use client";

import { useEffect, useRef } from "react";

/** Background video, paused for people who ask for reduced motion. */
export function HeroVideo() {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => {
      if (query.matches) video.pause();
      else void video.play().catch(() => {});
    };
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);
  return (
    <video ref={ref} className="hvid" muted loop playsInline preload="metadata" poster="/discovery/hero-poster.jpg" aria-hidden="true">
      <source src="/discovery/hero.mp4" type="video/mp4" />
    </video>
  );
}
