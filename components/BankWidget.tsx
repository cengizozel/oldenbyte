"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Puzzle, RefreshCw } from "lucide-react";
import { colorMap, type Widget } from "@/lib/widgets";
import * as storage from "@/lib/storage";
import { fillPlaceholders,
  effectiveLayout, resolveText, resolveValue, secretKeys,
  type BankPrimitive, type BankWidgetDef,
} from "@/lib/widgetBank";
import { tagColor } from "@/lib/colors";
import { useScrollFade } from "@/lib/useScrollFade";
import FlipCard from "./ui/FlipCard";
import { SettingsInput, SettingsSelect } from "./ui/Field";
import { WidgetHeader, ScrollFades, LoadingState, EmptyState, SmallButton, SettingsFace, SettingsField, SettingsNote, SettingsError } from "./ui/WidgetChrome";

type BankConfig = Record<string, string | number>;

function defaultsFor(def: BankWidgetDef): BankConfig {
  const out: BankConfig = {};
  for (const f of def.config ?? []) if (f.type !== "secret") out[f.key] = f.default ?? (f.type === "number" ? 0 : "");
  return out;
}

// Caption under an image primitive: clamped to two lines, click to expand
// (xkcd alt text is the joke; it should never be lost to the clamp). Only
// behaves like a button when the text is actually truncated.
function ExpandableCaption({ text, className }: { text: string; className: string }) {
  const [open, setOpen] = useState(false);
  const [clamped, setClamped] = useState(false);
  const ref = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setClamped(el.scrollHeight > el.clientHeight + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, open]);
  const expandable = clamped || open;
  return (
    <figcaption
      ref={ref as React.RefObject<HTMLElement>}
      onClick={expandable ? () => setOpen(o => !o) : undefined}
      title={expandable ? (open ? "Collapse" : "Show full text") : undefined}
      className={`${className} ${expandable ? "cursor-pointer" : ""} ${open ? "" : "line-clamp-2"}`}
    >
      {text}
    </figcaption>
  );
}

export default function BankWidget({
  widget,
  def,
  className = "",
}: {
  widget: Widget;
  def?: BankWidgetDef;
  className?: string;
}) {
  const c = colorMap[widget.color] ?? colorMap["neutral"];
  const storageKey = `bank-widget-${widget.id}`;
  const cacheKey = `bank-widget-${widget.id}-cache`;

  const [config, setConfig] = useState<BankConfig>({});
  const [draft, setDraft] = useState<BankConfig>({});
  const [data, setData] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Secret settings (API keys) are kept by the server and never come back:
  // the widget only knows which are set. `secretDraft` holds what is being
  // typed: a string replaces, null clears.
  const [secretsSet, setSecretsSet] = useState<string[]>([]);
  const [secretDraft, setSecretDraft] = useState<Record<string, string | null>>({});
  const [needsSetup, setNeedsSetup] = useState(false);
  // The settings face says what is missing only after a try to save it; on
  // opening it is a form to fill, not a list of what was done wrong.
  const [tried, setTried] = useState(false);
  // An error from something done while the face is open (a save, a refresh).
  const [faceError, setFaceError] = useState("");
  const { ref, onScroll, topFade, bottomFade } = useScrollFade<HTMLDivElement>([data]);

  const fetchData = useCallback(async (cfg: BankConfig, force = false) => {
    if (!def) return;
    setError("");
    const ttl = Math.max(1, def.fetch.cacheMinutes ?? 60) * 60_000;
    if (!force) {
      try {
        const cached = await storage.getItem(cacheKey);
        if (cached) {
          const parsed = JSON.parse(cached) as { at: number; data: unknown };
          if (Date.now() - parsed.at < ttl) { setData(parsed.data); return; }
          setData(parsed.data); // show stale immediately, refresh below
        }
      } catch {}
    }
    setLoading(true);
    try {
      const now = new Date();
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      const res = await fetch("/api/widget-bank/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bankId: def.id, instance: widget.id, config: cfg, today }),
      });
      const body = await res.json().catch(() => ({}));
      setNeedsSetup(body.setup === true);
      if (!res.ok) throw new Error(typeof body.error === "string" ? body.error : `fetch failed (${res.status})`);
      setData(body.data);
      await storage.setItem(cacheKey, JSON.stringify({ at: Date.now(), data: body.data }));
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e));
    } finally {
      setLoading(false);
    }
  }, [def, cacheKey, widget.id]);

  useEffect(() => {
    if (!def) return;
    storage.getItem(storageKey).then(saved => {
      let cfg = defaultsFor(def);
      if (saved) {
        try { cfg = { ...cfg, ...JSON.parse(saved) }; } catch {}
      }
      setConfig(cfg);
      setDraft(cfg);
      fetchData(cfg);
    });
    if (secretKeys(def).length) {
      fetch(`/api/widget-bank/secrets?instance=${encodeURIComponent(widget.id)}&bankId=${encodeURIComponent(def.id)}`)
        .then(r => (r.ok ? r.json() : { set: [] }))
        .then((d: { set?: string[] }) => setSecretsSet(Array.isArray(d.set) ? d.set : []))
        .catch(() => {});
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widget.id, def?.id]);

  if (!def) {
    return (
      <div className={`rounded-2xl border h-full p-5 ${c.bg} ${c.border} ${c.glow} ${className}`}>
        <p className={`text-sm opacity-70 ${c.text}`}>
          This community widget&apos;s definition is no longer in the bank.
        </p>
      </div>
    );
  }

  function renderPrimitive(p: BankPrimitive, i: number): React.ReactNode {
    switch (p.component) {
      case "label": {
        const text = resolveText(p.value, data);
        if (!text) return null;
        const size = p.size === "lg" ? "text-lg font-medium" : p.size === "xs" ? "text-xs" : "text-sm";
        return <p key={i} className={`${size} ${p.muted ? `opacity-70 ${c.label}` : c.text}`}>{text}</p>;
      }
      case "list": {
        const arr = resolveValue(p.path, data);
        const limit = Math.min(Math.max(p.limit ?? 8, 1), 25);
        // Rows with no title are left out (a Jellyfin session with nothing playing).
        const rows = (Array.isArray(arr) ? arr : []).filter(item => resolveText(p.title, item)).slice(0, limit);
        // An empty list says so, instead of leaving only its heading.
        if (!rows.length) return <p key={i} className={`text-sm opacity-70 ${c.text}`}>{p.empty ?? "Nothing right now."}</p>;
        return (
          <ul key={i} className="flex flex-col">
            {rows.map((item, j) => {
              const title = resolveText(p.title, item);
              if (!title) return null;
              const link = p.link ? resolveText(p.link, item) : "";
              const subtitle = p.subtitle ? resolveText(p.subtitle, item) : "";
              const meta = p.meta ? resolveText(p.meta, item) : "";
              const head = link ? (
                <a href={link} target="_blank" rel="noopener noreferrer" className={`text-sm font-medium leading-snug ${c.text} hover:opacity-80 transition-opacity`}>{title}</a>
              ) : (
                <span className={`text-sm font-medium leading-snug ${c.text}`}>{title}</span>
              );
              return (
                <li key={j} className={`py-2 ${j > 0 ? `border-t ${c.border}` : ""}`}>
                  <div className="flex items-baseline gap-2">
                    <div className="flex-1 min-w-0">{head}</div>
                    {meta && <span className={`shrink-0 text-sm tabular-nums opacity-70 ${c.label}`}>{meta}</span>}
                  </div>
                  {subtitle && <p className={`mt-0.5 text-sm leading-snug opacity-70 line-clamp-2 ${c.text}`}>{subtitle}</p>}
                </li>
              );
            })}
          </ul>
        );
      }
      case "stat-row": {
        const items = p.items.map(s => ({ label: s.label, value: resolveText(s.value, data) })).filter(s => s.value);
        if (!items.length) return null;
        return (
          <div key={i} className="flex flex-col gap-1">
            {items.map((s, j) => (
              <div key={j} className="flex items-baseline justify-between gap-2">
                <span className={`text-sm opacity-70 ${c.label}`}>{s.label}</span>
                <span className={`text-sm tabular-nums ${c.text}`}>{s.value}</span>
              </div>
            ))}
          </div>
        );
      }
      case "progress-bar": {
        const value = Number(resolveValue(p.value, data)) || 0;
        const max = Number(typeof p.max === "number" ? p.max : resolveValue(p.max, data)) || 1;
        const pct = Math.max(0, Math.min(100, (value / max) * 100));
        return (
          <div key={i} className="h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
            <div className={`h-full rounded-full bg-current ${c.label}`} style={{ width: `${pct}%` }} />
          </div>
        );
      }
      case "badge-list": {
        const arr = resolveValue(p.path, data);
        if (!Array.isArray(arr) || !arr.length) return null;
        const limit = Math.min(Math.max(p.limit ?? 12, 1), 30);
        return (
          <div key={i} className="flex flex-wrap gap-1">
            {arr.slice(0, limit).map((item, j) => {
              const text = resolveText(p.label, item);
              if (!text) return null;
              const tc = tagColor(text.toLowerCase());
              return (
                <span key={j} className={`px-1.5 py-0.5 rounded-full text-sm font-medium ${tc.bg} ${tc.label}`}>
                  {text}
                </span>
              );
            })}
          </div>
        );
      }
      case "image": {
        const src = resolveText(p.src, data);
        if (!src || !/^https:\/\//.test(src)) return null;
        const caption = p.caption ? resolveText(p.caption, data) : "";
        return (
          // Fill the card's remaining height and contain the image inside it,
          // so a tall comic scales down instead of forcing the card to scroll.
          <figure key={i} className="flex-1 min-h-0 flex flex-col items-center gap-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={caption || resolveText(p.src, data)} className="w-full flex-1 min-h-0 object-contain rounded-xl" />
            {caption && <ExpandableCaption text={caption} className={`shrink-0 text-sm text-center opacity-70 ${c.text}`} />}
          </figure>
        );
      }
      case "divider":
        return <div key={i} className="border-t border-black/10 dark:border-white/10" />;
      case "sparkline": {
        const arr = resolveValue(p.values, data);
        if (!Array.isArray(arr) || arr.length < 2) return null;
        const nums = arr.map(Number).filter(n => !isNaN(n));
        if (nums.length < 2) return null;
        const max = Math.max(...nums), min = Math.min(...nums);
        const span = max - min || 1;
        const points = nums.map((n, j) => `${(j / (nums.length - 1)) * 100},${28 - ((n - min) / span) * 24}`).join(" ");
        return (
          <svg key={i} viewBox="0 0 100 32" className={`w-full h-8 ${c.label}`} preserveAspectRatio="none">
            <polyline fill="none" stroke="currentColor" strokeWidth={1.5} points={points} />
          </svg>
        );
      }
      default:
        return null; // unknown components are skipped gracefully
    }
  }

  // The settings the widget cannot work without: the address and keys.
  const missing = (cfg: BankConfig, typing: Record<string, string | null> = {}) =>
    (def.config ?? []).filter(f => {
      if (f.type === "url") return !String(cfg[f.key] ?? "").trim();
      if (f.type === "secret") return typing[f.key] === null || (!secretsSet.includes(f.key) && !String(typing[f.key] ?? "").trim());
      return false;
    }).map(f => f.key);
  const missingNow = missing(draft, secretDraft);
  const layout = effectiveLayout(def);
  const hasContent = data != null;

  const front = (
    <>
      <WidgetHeader
        onSettings={() => { setDraft(config); setSecretDraft({}); setTried(false); setFaceError(""); setSettingsOpen(true); }}
        c={c}
        icon={Puzzle}
        title={widget.title}
      />
      <div className="flex-1 min-h-0 relative">
        <div ref={ref} onScroll={onScroll} className="absolute inset-0 overflow-y-auto pr-3 flex flex-col gap-3">
          {loading && !hasContent ? (
            <LoadingState c={c} />
          ) : needsSetup || (!hasContent && missing(config).length > 0) ? (
            <EmptyState c={c}>connect it in the settings</EmptyState>
          ) : error && !hasContent ? (
            <p className="text-red-400 text-sm">{error}</p>
          ) : hasContent ? (
            layout.map((p, i) => renderPrimitive(p, i))
          ) : (
            <EmptyState c={c}>nothing loaded yet</EmptyState>
          )}
        </div>
        <ScrollFades c={c} top={topFade} bottom={bottomFade} />
      </div>
    </>
  );

  const back = (
    <SettingsFace
      c={c}
      onReset={() => setDraft({})}
      onSave={async () => {
        setTried(true);
        setFaceError("");
        if (missingNow.length) return; // each missing field says so under itself
        setConfig(draft);
        await storage.setItem(storageKey, JSON.stringify(draft));
        if (Object.keys(secretDraft).length) {
          try {
            const res = await fetch("/api/widget-bank/secrets", {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ instance: widget.id, bankId: def.id, values: secretDraft }),
            });
            const body = await res.json().catch(() => ({}));
            if (res.ok && Array.isArray(body.set)) setSecretsSet(body.set);
            else { setFaceError("Could not save the key."); return; }
          } catch { setFaceError("Could not save the key."); return; }
          setSecretDraft({});
        }
        setSettingsOpen(false);
        fetchData(draft, true);
      }}
      onCancel={() => { setDraft(config); setSecretDraft({}); setSettingsOpen(false); }}
    >
      {(def.config ?? []).map(f => (
        <SettingsField key={f.key} c={c} label={f.label} hint={tried && missingNow.includes(f.key) ? <span className="text-red-600 dark:text-red-400 opacity-100">Needed to connect.</span> : f.hint}>
          {f.type === "select" ? (
            <SettingsSelect
              value={String(draft[f.key] ?? "")}
              onChange={e => setDraft(d => ({ ...d, [f.key]: e.target.value }))}
            >
              {(f.options ?? []).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </SettingsSelect>
          ) : f.type === "secret" ? (
            <div className="flex items-center gap-2">
              <SettingsInput
                type="password"
                autoComplete="off"
                value={secretDraft[f.key] ?? ""}
                placeholder={secretDraft[f.key] === null ? "will be removed" : secretsSet.includes(f.key) ? "saved; type to replace" : f.placeholder}
                onChange={e => setSecretDraft(d => ({ ...d, [f.key]: e.target.value }))}
                className="flex-1 min-w-0"
              />
              {secretsSet.includes(f.key) && secretDraft[f.key] !== null && (
                <SmallButton c={c} onClick={() => setSecretDraft(d => ({ ...d, [f.key]: null }))} title="Remove the saved key">Remove</SmallButton>
              )}
            </div>
          ) : (
            <SettingsInput
              type={f.type === "url" ? "url" : "text"}
              inputMode={f.type === "number" ? "decimal" : undefined}
              value={String(draft[f.key] ?? "")}
              placeholder={f.placeholder ?? (f.type === "url" ? "http://service.lan:8080" : undefined)}
              onChange={e => setDraft(d => ({ ...d, [f.key]: f.type === "number" ? Number(e.target.value) : e.target.value }))}
            />
          )}
        </SettingsField>
      ))}
      {(def.config ?? []).length === 0 && <SettingsNote c={c}>This widget has no settings of its own.</SettingsNote>}
      <SettingsNote c={c}>
        {def.description}
        {/* Where it reads from, once that is known: a placeholder means nothing to the reader. */}
        {(() => {
          const filled = Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, String(v ?? "").trim().replace(/\/+$/, "")]));
          const shown = fillPlaceholders(def.fetch.url.split("?")[0], filled, "", false);
          return /^https?:\/\/[^/]+/.test(shown) ? <span className="block mt-1 break-all">Reads from {shown}</span> : null;
        })()}
        {secretKeys(def).length > 0 && <span className="block mt-1">Keys are kept on the server and sent only to that address. They are not part of a backup.</span>}
      </SettingsNote>
      <SmallButton c={c} onClick={() => fetchData(config, true)} disabled={loading || missing(config).length > 0} className="self-start">
        <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
        Refresh now
      </SmallButton>
      {/* Only what went wrong while the face was open: a refresh or a save. */}
      {faceError ? <SettingsError>{faceError}</SettingsError> : tried && error && !missingNow.length ? <SettingsError>{error}</SettingsError> : null}
    </SettingsFace>
  );

  return <FlipCard c={c} flipped={settingsOpen} className={className} front={front} back={back} />;
}
