"use client";

// The state behind the settings that both the quick panel and the settings
// page show (docs/settings.md). Each hook reads the saved value once, follows
// changes made anywhere else on the page, and writes through the same code
// the rest of oldenbyte uses.
import { useEffect, useState } from "react";
import * as storage from "@/lib/storage";
import { applyGlow, applyTheme, currentTheme, readGlow, readTheme, setGlowClass, setThemeClasses, DEFAULT_GLOW, GLOW_EVENT, THEME_EVENT, type GlowPrefs, type Theme } from "@/lib/theme";
import { PRELOAD_EVENT, PRELOAD_KEY } from "@/lib/dashboards";
import { isDemoMode } from "@/lib/demo";
import { setActiveTimezone, setTimezone } from "@/lib/timezone";

export function useAppearance() {
  const [theme, setThemeState] = useState<Theme>("light");
  const [glow, setGlowState] = useState<GlowPrefs>(DEFAULT_GLOW);
  useEffect(() => {
    let alive = true;
    Promise.all([storage.getItem("theme"), storage.getItem("glow")]).then(([saved, glowRaw]) => {
      if (!alive) return;
      const start = saved ? readTheme(saved) : currentTheme();
      const prefs = readGlow(glowRaw);
      setThemeState(start);
      setGlowState(prefs);
      setGlowClass(prefs);
      setThemeClasses(start);
      if (!isDemoMode()) {
        try { localStorage.setItem("theme", start); localStorage.setItem("glow", JSON.stringify(prefs)); } catch {}
      }
    });
    const onTheme = (e: Event) => setThemeState(readTheme((e as CustomEvent).detail));
    const onGlow = (e: Event) => setGlowState(readGlow((e as CustomEvent).detail));
    window.addEventListener(THEME_EVENT, onTheme);
    window.addEventListener(GLOW_EVENT, onGlow);
    return () => { alive = false; window.removeEventListener(THEME_EVENT, onTheme); window.removeEventListener(GLOW_EVENT, onGlow); };
  }, []);
  return { theme, glow, setTheme: applyTheme, setGlow: applyGlow };
}

export function usePreload(): [boolean, () => void] {
  const [preload, setPreload] = useState(false);
  useEffect(() => {
    storage.getItem(PRELOAD_KEY).then(v => setPreload(v === "1"));
    const on = (e: Event) => setPreload(!!(e as CustomEvent).detail);
    window.addEventListener(PRELOAD_EVENT, on);
    return () => window.removeEventListener(PRELOAD_EVENT, on);
  }, []);
  const toggle = () => {
    const next = !preload;
    setPreload(next);
    storage.setItem(PRELOAD_KEY, next ? "1" : "0");
    window.dispatchEvent(new CustomEvent(PRELOAD_EVENT, { detail: next }));
  };
  return [preload, toggle];
}

export function useTimezoneSetting(): [string, (tz: string) => void] {
  const [tz, setTz] = useState("");
  useEffect(() => {
    storage.getItem("timezone").then(v => { setActiveTimezone(v ?? ""); setTz(v ?? ""); });
  }, []);
  return [tz, next => { setTz(next); setTimezone(next); }];
}

export function useDemo(): boolean {
  const [demo, setDemo] = useState(false);
  useEffect(() => { setDemo(isDemoMode()); }, []);
  return demo;
}

// Who is signed in, and where this oldenbyte runs.
export type Me = { id: string; username: string; role: string; mustChangePassword: boolean; local?: boolean; device?: boolean };
let asked: Promise<Me | null> | null = null;
export function useMe(): Me | null | undefined {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  useEffect(() => {
    asked ??= fetch("/api/me").then(r => (r.ok ? r.json() : null)).catch(() => null);
    let alive = true;
    asked.then(v => { if (alive) setMe(v); });
    return () => { alive = false; };
  }, []);
  return me;
}
