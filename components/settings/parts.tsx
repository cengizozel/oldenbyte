"use client";

// Pieces of the settings that more than one place shows: the timezone
// picker and the account section (docs/settings.md).
import { useState, useEffect, useRef } from "react";
import { Check, Loader, ChevronDown, ChevronRight, Search, LogOut, Settings } from "lucide-react";
import Link from "next/link";
import { timezoneOptions, TZ_AUTO } from "@/lib/timezone";
import { FOCUS_RING, SettingsRow, SettingsSection } from "@/components/ui/Field";

// ── TimezoneSelect ───────────────────────────────────────────────────────────

// A searchable timezone picker: type to filter, scroll a height-capped list.
// Replaces the native 400-option <select>. The zone list is built on the client
// only (Node and the browser ship different ICU databases, which would mismatch
// during hydration).
export function TimezoneSelect({ value, onChange }: { value: string; onChange: (tz: string) => void }) {
  const [zones, setZones] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => { setZones(timezoneOptions()); }, []);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const q = query.trim().toLowerCase();
  const filtered = q ? zones.filter(z => z.toLowerCase().includes(q)) : zones;
  const autoMatches = !q || "automatic".includes(q);

  function pick(tz: string) { onChange(tz); setOpen(false); setQuery(""); }

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => { setOpen(o => !o); setQuery(""); }}
        className="flex items-center gap-1 max-w-[11rem] text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
        title="Change timezone"
      >
        <span className="truncate">{value || "Automatic"}</span>
        <ChevronDown size={12} className="shrink-0" />
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 z-50 w-52 bg-[var(--surface)] border border-[var(--surface-border)] rounded-xl shadow-lg p-1">
          <div className="flex items-center gap-1.5 px-2 py-1 mb-1 border-b border-[var(--surface-border)]">
            <Search size={12} className="text-[var(--text-muted)] shrink-0" />
            <input
              autoFocus
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === "Escape") { setOpen(false); return; }
                if (e.key === "Enter") {
                  if (filtered.length) pick(filtered[0]);
                  else if (autoMatches) pick(TZ_AUTO);
                }
              }}
              placeholder="Search zones"
              className="w-full bg-transparent text-sm outline-none text-[var(--text-primary)] placeholder:text-[var(--text-placeholder)]"
            />
          </div>
          {/* Plain block flow, not flex: a capped flex column would shrink the
              rows (flex-shrink) and `truncate`'s overflow:hidden would then clip
              the squished text into thin slices. */}
          <div className="max-h-56 overflow-y-auto">
            {autoMatches && (
              <button
                onClick={() => pick(TZ_AUTO)}
                className={`block w-full text-left text-sm leading-normal px-2 py-2 rounded-lg text-[var(--text-primary)] hover:bg-black/5 dark:hover:bg-white/10 ${value === "" ? "bg-black/5 dark:bg-white/10 font-medium" : ""}`}
              >
                Automatic
              </button>
            )}
            {filtered.map(z => (
              <button
                key={z}
                onClick={() => pick(z)}
                className={`block w-full text-left text-sm leading-normal px-2 py-2 rounded-lg truncate text-[var(--text-primary)] hover:bg-black/5 dark:hover:bg-white/10 ${z === value ? "bg-black/5 dark:bg-white/10 font-medium" : ""}`}
              >
                {z}
              </button>
            ))}
            {!autoMatches && filtered.length === 0 && (
              <p className="text-sm text-[var(--text-muted)] px-2 py-2">no matches</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ── AccountSection ─────────────────────────────────────────────────────────

type Me = { id: string; username: string; role: string; mustChangePassword: boolean; local?: boolean; device?: boolean };

// Lives inside the settings drawer. Fetches the current session user when the
// drawer opens and offers logout + an inline password-change disclosure.
export function AccountSection({ open }: { open: boolean }) {
  const [me, setMe] = useState<Me | null>(null);
  const [pwOpen, setPwOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  // Refetch each time the drawer opens so the panel reflects the live session.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    fetch("/api/me")
      .then(res => (res.ok ? res.json() : null))
      .then(data => { if (alive) setMe(data); })
      .catch(() => {});
    return () => { alive = false; };
  }, [open]);

  async function logout() {
    await fetch("/api/auth", { method: "DELETE" });
    window.location.href = "/login";
  }

  async function changePassword() {
    setError("");
    setDone(false);
    if (!current || !next) { setError("Both fields are required."); return; }
    setSaving(true);
    try {
      const res = await fetch("/api/account/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError(body?.error || "Could not change password.");
        return;
      }
      setDone(true);
      setCurrent("");
      setNext("");
      setMe(m => (m ? { ...m, mustChangePassword: false } : m));
    } catch {
      setError("Could not change password.");
    } finally {
      setSaving(false);
    }
  }

  if (!me) return null;

  // Inside the phone app the dashboard is shown in the app's own web view.
  // Signing out belongs to the app there (it holds the sign-in and would only
  // sign this view back in), so the row opens the app's settings instead.
  const phoneApp = typeof window !== "undefined" ? (window as unknown as { ReactNativeWebView?: { postMessage: (m: string) => void } }).ReactNativeWebView : undefined;

  // The phone app with its data on the phone: nobody to sign in, and no
  // server behind it. The app's own settings hold what there is to change
  // (how the app is used, the user's other devices).
  if (me.device) {
    return (
      <SettingsSection title="This device">
        <SettingsRow label="Kept on this device" hint="Your dashboards and what is in them stay here, with no account and no server.">
          {phoneApp && (
            <button
              onClick={() => phoneApp.postMessage(JSON.stringify({ type: "oldenbyte:app-settings" }))}
              title="How you use oldenbyte, your other devices and more, in the app"
              className={`flex items-center gap-1.5 min-h-7 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors ${FOCUS_RING}`}
            >
              <Settings size={14} />
              App settings
            </button>
          )}
        </SettingsRow>
      </SettingsSection>
    );
  }

  // The desktop app: no account to sign out of and no password to know.
  if (me.local) {
    return (
      <SettingsSection title="This computer">
        <SettingsRow label="Kept on this computer" hint="The desktop app runs this dashboard here and signs you in by itself." />
        <Link
          href="/settings/server"
          className={`flex items-center justify-between gap-3 min-h-10 py-1.5 text-sm text-[var(--text-primary)] hover:text-[var(--text-secondary)] transition-colors ${FOCUS_RING}`}
        >
          <span>Server settings</span>
          <ChevronRight size={14} className="text-[var(--text-muted)]" />
        </Link>
      </SettingsSection>
    );
  }

  return (
    <SettingsSection title="Account">
      <SettingsRow label={<span title={me.username}>{me.username}</span>} hint={me.role === "admin" ? "Administrator" : "Member"}>
        {phoneApp ? (
          <button
            onClick={() => phoneApp.postMessage(JSON.stringify({ type: "oldenbyte:app-settings" }))}
            title="Sign out, change server and more, in the app"
            className={`flex items-center gap-1.5 min-h-7 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors ${FOCUS_RING}`}
          >
            <Settings size={14} />
            App settings
          </button>
        ) : (
          <button
            onClick={logout}
            title="Log out"
            className={`flex items-center gap-1.5 min-h-7 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors ${FOCUS_RING}`}
          >
            <LogOut size={14} />
            Log out
          </button>
        )}
      </SettingsRow>

      {me.role === "admin" && (
        <Link
          href="/settings/server"
          className={`flex items-center justify-between gap-3 min-h-10 py-1.5 text-sm text-[var(--text-primary)] hover:text-[var(--text-secondary)] transition-colors ${FOCUS_RING}`}
        >
          <span>Server settings</span>
          <ChevronRight size={14} className="text-[var(--text-muted)]" />
        </Link>
      )}

      {me.mustChangePassword && (
        <p className="text-sm text-amber-600 dark:text-amber-400 bg-amber-500/10 rounded-lg px-2.5 py-2 my-2 leading-relaxed">
          You are using a temporary password. Please change it below.
        </p>
      )}

      <div className="flex flex-col py-1.5">
        <button
          onClick={() => { setPwOpen(o => !o); setError(""); setDone(false); }}
          aria-expanded={pwOpen}
          className={`flex items-center justify-between gap-3 min-h-7 text-sm text-[var(--text-primary)] ${FOCUS_RING}`}
        >
          <span>Change password</span>
          <ChevronDown size={14} className={`text-[var(--text-muted)] transition-transform ${pwOpen ? "rotate-180" : ""}`} />
        </button>

        {pwOpen && (
          <div className="flex flex-col gap-2">
            <input
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={e => setCurrent(e.target.value)}
              placeholder="Current password"
              className="w-full text-sm border border-[var(--surface-border)] rounded-xl px-3 py-2 outline-none focus:border-[var(--surface-border-focus)] text-[var(--text-primary)] placeholder:text-[var(--text-placeholder)] bg-[var(--surface)]"
            />
            <input
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={e => setNext(e.target.value)}
              onKeyDown={e => e.key === "Enter" && changePassword()}
              placeholder="New password"
              className="w-full text-sm border border-[var(--surface-border)] rounded-xl px-3 py-2 outline-none focus:border-[var(--surface-border-focus)] text-[var(--text-primary)] placeholder:text-[var(--text-placeholder)] bg-[var(--surface)]"
            />

            {error && <p className="text-red-400 text-sm">{error}</p>}
            {done && <p className="text-sm text-[var(--text-secondary)]">Password changed.</p>}

            <button
              onClick={changePassword}
              disabled={saving}
              className="self-end flex items-center gap-1 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 transition-colors"
            >
              {saving ? <Loader size={14} className="animate-spin" /> : <Check size={14} />}
              Save
            </button>
          </div>
        )}
      </div>
    </SettingsSection>
  );
}

