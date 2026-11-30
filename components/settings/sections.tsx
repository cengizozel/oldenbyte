"use client";

// The groups of settings (docs/settings.md). Each renders its own sections, so
// the settings page and the quick panel show the same controls.
import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Pencil, Trash2 } from "lucide-react";
import * as storage from "@/lib/storage";
import { LOCALES } from "@/lib/i18n";
import { setLocale, useLocale } from "@/lib/useT";
import { THEMES } from "@/lib/theme";
import { getDashboards, instancesKey, layoutKey, saveDashboards, type DashboardsState } from "@/lib/dashboards";
import { enterDemoMode, exitDemoMode } from "@/lib/demo";
import Toggle from "@/components/ui/Toggle";
import { FOCUS_RING, SettingsInput, SettingsRow, SettingsSection } from "@/components/ui/Field";
import { SaveCancelButtons, SmallButton } from "@/components/ui/WidgetChrome";
import { colorMap } from "@/lib/widgets";
import { TimezoneSelect } from "./parts";
import { useAppearance, useDemo, usePreload, useTimezoneSetting } from "./state";

const n = colorMap.neutral;

export function ThemeRow() {
  const { theme, setTheme } = useAppearance();
  return (
    <SettingsRow label="Theme" hint="Shift+D switches">
      <div role="radiogroup" aria-label="Theme" className="flex rounded-lg bg-black/5 dark:bg-white/10 p-0.5">
        {THEMES.map(t => (
          <button
            key={t.id}
            role="radio"
            aria-checked={theme === t.id}
            onClick={() => setTheme(t.id)}
            className={`h-7 px-2.5 rounded-md text-sm transition-colors ${FOCUS_RING} ${
              theme === t.id ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-sm" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
    </SettingsRow>
  );
}

export function GlowRow() {
  const { theme, glow, setGlow } = useAppearance();
  return (
    <SettingsRow label="Glow" hint={`Halo around the cards in the ${THEMES.find(t => t.id === theme)?.label.toLowerCase() ?? theme} theme`}>
      <Toggle
        checked={glow[theme]}
        onChange={() => setGlow({ ...glow, [theme]: !glow[theme] })}
        label="Glow"
        title={glow[theme] ? "Turn the glow off for this theme" : "Turn the glow on for this theme"}
      />
    </SettingsRow>
  );
}

export function DemoRow() {
  const demo = useDemo();
  return (
    <SettingsRow label="Demo mode" hint="Sample dashboards. Nothing you change is saved.">
      <Toggle checked={demo} onChange={() => (demo ? exitDemoMode() : enterDemoMode())} label="Demo mode" title={demo ? "Exit demo mode" : "Enter demo mode"} />
    </SettingsRow>
  );
}

export function AppearanceSettings() {
  return (
    <SettingsSection title="Appearance">
      <ThemeRow />
      <GlowRow />
    </SettingsSection>
  );
}

export function GeneralSettings() {
  const locale = useLocale();
  const [tz, setTz] = useTimezoneSetting();
  return (
    <>
      {/* Shown once a second language exists (lib/i18n.ts, LOCALES). */}
      {Object.keys(LOCALES).length > 1 && (
        <SettingsSection title="Language">
          <SettingsRow label="Language">
            <select
              aria-label="Language"
              value={locale}
              onChange={e => setLocale(e.target.value)}
              className="h-7 text-sm border rounded-lg px-2 outline-none bg-[var(--surface)] text-[var(--text-primary)] border-[var(--surface-border)]"
            >
              {Object.entries(LOCALES).map(([code, l]) => <option key={code} value={code}>{l.label}</option>)}
            </select>
          </SettingsRow>
        </SettingsSection>
      )}
      <SettingsSection title="Time">
        <SettingsRow label="Timezone" hint="Clocks, the digest's date and the assistant's sense of today.">
          <TimezoneSelect value={tz} onChange={setTz} />
        </SettingsRow>
      </SettingsSection>
    </>
  );
}

// Every dashboard, to rename, reorder, delete, or add one. Deleting asks
// first in its row and takes the dashboard's widgets with it.
function ManageDashboards() {
  const [state, setState] = useState<DashboardsState | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  useEffect(() => { getDashboards().then(setState); }, []);
  useEffect(() => {
    if (!confirm) return;
    const t = setTimeout(() => setConfirm(null), 5000);
    return () => clearTimeout(t);
  }, [confirm]);
  if (!state) return <SettingsRow label="Loading" />;

  const save = (next: DashboardsState) => { setState(next); saveDashboards(next); };
  const move = (i: number, by: number) => {
    const list = [...state.list];
    const [d] = list.splice(i, 1);
    list.splice(i + by, 0, d);
    save({ ...state, list });
  };
  const rename = (id: string) => {
    const name = draft.trim();
    if (name) save({ ...state, list: state.list.map(d => (d.id === id ? { ...d, name } : d)) });
    setRenaming(null);
  };
  const remove = (id: string) => {
    if (state.list.length <= 1) return;
    storage.removeItem(layoutKey(id));
    storage.removeItem(instancesKey(id));
    const list = state.list.filter(d => d.id !== id);
    save({ list, activeId: state.activeId === id ? list[0].id : state.activeId });
    setConfirm(null);
  };
  const add = () => {
    const id = `dash-${Date.now()}`;
    const name = newName.trim() || `Dashboard ${state.list.length + 1}`;
    // An empty layout, so the new dashboard starts blank instead of with the starter widgets.
    storage.setItem(layoutKey(id), "[]");
    storage.setItem(instancesKey(id), "{}");
    save({ ...state, list: [...state.list, { id, name }] });
    setNewName("");
  };
  const icon = `w-9 h-9 flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none ${FOCUS_RING}`;

  return (
    <>
      {state.list.map((d, i) => (
        <div key={d.id} className="flex items-center gap-2 min-h-12 py-1.5">
          {confirm === d.id ? (
            <div className="flex-1 min-w-0 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-[var(--text-primary)] min-w-0">Delete {d.name} and its widgets?</span>
              <span className="flex gap-2">
                <SmallButton c={n} onClick={() => setConfirm(null)}>Keep</SmallButton>
                <button type="button" autoFocus onClick={() => remove(d.id)} className={`h-7 px-2.5 rounded-lg text-sm font-medium bg-black/10 dark:bg-white/15 text-red-600 dark:text-red-400 ${FOCUS_RING}`}>Delete</button>
              </span>
            </div>
          ) : renaming === d.id ? (
            <>
              <SettingsInput
                autoFocus
                value={draft}
                aria-label={`New name for ${d.name}`}
                onChange={e => setDraft(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") rename(d.id); if (e.key === "Escape") setRenaming(null); }}
                className="flex-1 min-w-0"
              />
              <SaveCancelButtons c={n} onSave={() => rename(d.id)} onCancel={() => setRenaming(null)} saveDisabled={!draft.trim()} />
            </>
          ) : (
            <>
              <span className="flex-1 min-w-0 flex flex-col">
                <span className="text-sm text-[var(--text-primary)] truncate">{d.name}</span>
                {d.id === state.activeId && <span className="text-sm text-[var(--text-muted)]">Shown now</span>}
              </span>
              <button type="button" className={icon} onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${d.name} up`} title="Move up"><ChevronUp size={16} /></button>
              <button type="button" className={icon} onClick={() => move(i, 1)} disabled={i === state.list.length - 1} aria-label={`Move ${d.name} down`} title="Move down"><ChevronDown size={16} /></button>
              <button type="button" className={icon} onClick={() => { setRenaming(d.id); setDraft(d.name); }} aria-label={`Rename ${d.name}`} title="Rename"><Pencil size={15} /></button>
              <button type="button" className={icon} onClick={() => setConfirm(d.id)} disabled={state.list.length <= 1} aria-label={`Delete ${d.name}`} title="Delete"><Trash2 size={15} /></button>
            </>
          )}
        </div>
      ))}
      <div className="flex items-center gap-2 min-h-12 py-1.5">
        <SettingsInput
          value={newName}
          aria-label="New dashboard"
          placeholder={`Dashboard ${state.list.length + 1}`}
          onChange={e => setNewName(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") add(); }}
          className="flex-1 min-w-0"
        />
        <SmallButton c={n} onClick={add}>Add dashboard</SmallButton>
      </div>
    </>
  );
}

export function DashboardsSettings() {
  const [preload, togglePreload] = usePreload();
  return (
    <>
      <SettingsSection title="Your dashboards">
        <ManageDashboards />
      </SettingsSection>
      <SettingsSection title="Loading">
        <SettingsRow label="Preload dashboards" hint="Load every dashboard at startup so switching is instant.">
          <Toggle checked={preload} onChange={togglePreload} label="Preload dashboards" title={preload ? "Load dashboards on first visit" : "Load every dashboard at startup"} />
        </SettingsRow>
        <DemoRow />
      </SettingsSection>
    </>
  );
}
