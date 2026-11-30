"use client";

// The settings page (docs/settings.md). On a wide screen: the categories in a
// sidebar and the chosen one beside them, as in a computer's system settings.
// On a narrow one: a list of categories, each opening a screen of its own with
// a way back, as phone settings do. Every category has its own address
// (/settings/<id>), and search finds a setting by name in any of them.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, LayoutGrid, Search } from "lucide-react";
import { FOCUS_RING, SettingsLook, settingId } from "@/components/ui/Field";
import PhoneTabBar from "@/components/PhoneTabBar";
import { usePhone } from "@/lib/usePhone";
import { useShell } from "@/lib/useShell";
import { shellNow, tellShell } from "@/lib/shell";
import { KeyboardSettings } from "@/components/KeyboardLayer";
import { PhoneSettings } from "@/components/MobileNav";
import { CustomWidgetsSettings } from "@/components/CustomWidgetsSettings";
import { DevicesSettings } from "@/components/DevicesSettings";
import { DataSettings } from "@/components/DataSettings";
import { AccountSection } from "./parts";
import { ServerSettings } from "./ServerSettings";
import { AppearanceSettings, DashboardsSettings, GeneralSettings } from "./sections";
import { CATEGORIES, SEARCH, visibleCategories } from "./registry";
import { useAppearance, useMe } from "./state";

const CONTENT: Record<string, () => ReactNode> = {
  general: () => <GeneralSettings />,
  appearance: () => <AppearanceSettings />,
  dashboards: () => <DashboardsSettings />,
  keyboard: () => <KeyboardSettings />,
  phone: () => <PhoneSettings />,
  widgets: () => <CustomWidgetsSettings />,
  devices: () => <DevicesSettings />,
  data: () => <DataSettings />,
  account: () => <AccountSection open />,
  server: () => <ServerSettings />,
};

// Layout editing lives on the dashboard: inside the phone app the app takes
// the user there, on the web the dashboard opens with it on.
export function editLayout() {
  if (shellNow()) tellShell({ type: "oldenbyte:edit-layout" });
  else window.location.href = "/#edit";
}

// Below this width the page is a list that opens screens (the phone layout).
function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return narrow;
}

const row = `flex items-center gap-3 w-full min-h-12 px-3.5 py-2 text-left ${FOCUS_RING}`;
const card = "rounded-2xl border border-[var(--surface-border)] bg-[var(--surface)] divide-y divide-[var(--surface-border)] overflow-hidden";

function Credit() {
  return (
    <p className="text-sm text-[var(--text-muted)] px-1">
      oldenbyte © 2026{" "}
      <a href="https://github.com/cengizozel/oldenbyte" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[var(--text-secondary)]">Cengiz Ozel</a>
    </p>
  );
}

export default function SettingsPage({ section }: { section?: string }) {
  useAppearance(); // the page carries the saved theme like every other page
  useShell();
  const router = useRouter();
  const me = useMe();
  const narrow = useNarrow();
  const phone = usePhone();
  const [query, setQuery] = useState("");
  const cats = visibleCategories(me ?? null);
  const current = CATEGORIES.find(c => c.id === section) ?? null;
  // A wide screen always shows a category; with none in the address, the first.
  const shown = current ?? (narrow ? null : cats[0]);

  const q = query.trim().toLowerCase();
  const results = useMemo(() => {
    if (!q) return [];
    const ids = new Set(cats.map(c => c.id));
    return SEARCH.filter(s => ids.has(s.cat) && `${s.label} ${s.words ?? ""}`.toLowerCase().includes(q));
  }, [q, cats]);

  // Arriving at a setting from search: bring it into view and mark it a moment.
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (!hash) return;
    const t = setTimeout(() => {
      const el = document.getElementById(hash);
      if (!el) return;
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      el.classList.add("ob-setting-found");
      setTimeout(() => el.classList.remove("ob-setting-found"), 1600);
    }, 250);
    return () => clearTimeout(t);
  }, [section, me]);

  const go = (cat: string, label?: string) => {
    setQuery("");
    router.push(`/settings/${cat}${label ? `#${settingId(label)}` : ""}`);
  };

  const searchBox = (
    <label className="flex items-center gap-2 h-10 px-3 rounded-xl border border-[var(--surface-border)] bg-[var(--surface)] text-[var(--text-muted)] focus-within:border-[var(--surface-border-focus)]">
      <Search size={16} className="shrink-0" />
      <input
        type="search"
        value={query}
        onChange={e => setQuery(e.target.value)}
        onKeyDown={e => { if (e.key === "Enter" && results[0]) go(results[0].cat, results[0].label); if (e.key === "Escape") setQuery(""); }}
        placeholder="Search settings"
        aria-label="Search settings"
        className="flex-1 min-w-0 bg-transparent outline-none text-base sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-placeholder)]"
      />
    </label>
  );

  const resultList = q && (
    results.length ? (
      <div className={card} role="list" aria-label="Search results">
        {results.map(r => (
          <button key={`${r.cat}-${r.label}`} type="button" role="listitem" onClick={() => go(r.cat, r.label)} className={`${row} hover:bg-black/5 dark:hover:bg-white/5`}>
            <span className="flex-1 min-w-0 flex flex-col">
              <span className="text-sm text-[var(--text-primary)]">{r.label}</span>
              <span className="text-sm text-[var(--text-muted)]">{CATEGORIES.find(c => c.id === r.cat)?.label}</span>
            </span>
            <ChevronRight size={16} className="shrink-0 text-[var(--text-muted)]" />
          </button>
        ))}
      </div>
    ) : (
      <p className="text-sm text-[var(--text-muted)] px-1">Nothing matches.</p>
    )
  );

  const content = shown && me !== undefined && (
    <SettingsLook value={{ cards: true, category: shown.label }}>
      {shown.id === "dashboards" && (
        <section className="flex flex-col">
          <div className={`${card} mt-6`}>
            <button type="button" onClick={editLayout} className={`${row} hover:bg-black/5 dark:hover:bg-white/5`}>
              <span className="flex-1 min-w-0 flex flex-col">
                <span className="text-sm text-[var(--text-primary)]">Edit the layout</span>
                <span className="text-sm text-[var(--text-muted)]">Add, remove, arrange and resize the widgets of the dashboard shown now.</span>
              </span>
              <ChevronRight size={16} className="shrink-0 text-[var(--text-muted)]" />
            </button>
          </div>
        </section>
      )}
      {CONTENT[shown.id]()}
    </SettingsLook>
  );

  // ── Narrow: a list, and a screen per category ─────────────────────────────
  if (narrow) {
    return (
      <div className="min-h-screen bg-[var(--page-bg)] text-[var(--text-primary)] pb-[calc(var(--ob-bar)+24px+env(safe-area-inset-bottom,0px))]">
        {phone && <PhoneTabBar active="settings" />}
        <div className="max-w-xl mx-auto px-4 pt-3 flex flex-col gap-4">
          {!current ? (
            <>
              <h1 className="ob-own-title text-2xl font-semibold">Settings</h1>
              {searchBox}
              {resultList || (
                <>
                  <div className={card}>
                    <button type="button" onClick={editLayout} className={`${row} active:bg-black/5 dark:active:bg-white/5`}>
                      <LayoutGrid size={18} className="shrink-0 text-[var(--text-secondary)]" />
                      <span className="flex-1 min-w-0 flex flex-col">
                        <span className="text-base text-[var(--text-primary)]">Edit the layout</span>
                        <span className="text-sm text-[var(--text-muted)]">Of the dashboard shown now</span>
                      </span>
                      <ChevronRight size={16} className="shrink-0 text-[var(--text-muted)]" />
                    </button>
                  </div>
                  <nav aria-label="Settings" className={card}>
                    {cats.map(c => (
                      <Link key={c.id} href={`/settings/${c.id}`} className={`${row} active:bg-black/5 dark:active:bg-white/5`}>
                        <c.icon size={18} className="shrink-0 text-[var(--text-secondary)]" />
                        <span className="flex-1 min-w-0 flex flex-col">
                          <span className="text-base text-[var(--text-primary)]">{c.label}</span>
                          <span className="text-sm text-[var(--text-muted)] truncate">{c.hint}</span>
                        </span>
                        <ChevronRight size={16} className="shrink-0 text-[var(--text-muted)]" />
                      </Link>
                    ))}
                  </nav>
                  <Credit />
                </>
              )}
            </>
          ) : (
            <>
              <Link href="/settings" className={`self-start -ml-1 flex items-center gap-0.5 h-10 pr-2 text-base text-[var(--text-secondary)] ${FOCUS_RING}`}>
                <ChevronLeft size={20} /> Settings
              </Link>
              <h1 className="text-2xl font-semibold -mt-2">{current.label}</h1>
              <div className="-mt-2">{content}</div>
            </>
          )}
        </div>
      </div>
    );
  }

  // ── Wide: sidebar and pane ────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-[var(--page-bg)] text-[var(--text-primary)]">
      <div className="max-w-5xl mx-auto px-6 py-8 flex gap-10">
        <aside className="w-60 shrink-0 sticky top-8 self-start flex flex-col gap-4">
          <Link href="/" className={`self-start -ml-1 flex items-center gap-1 h-8 pr-2 rounded-lg text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] ${FOCUS_RING}`}>
            <ChevronLeft size={16} /> Dashboard
          </Link>
          <h1 className="text-2xl font-semibold px-1">Settings</h1>
          {searchBox}
          {resultList || (
            <nav aria-label="Settings" className="flex flex-col gap-0.5">
              {cats.map(c => {
                const on = shown?.id === c.id;
                return (
                  <Link
                    key={c.id}
                    href={`/settings/${c.id}`}
                    aria-current={on ? "page" : undefined}
                    className={`flex items-center gap-2.5 h-9 px-2.5 rounded-lg text-sm transition-colors ${FOCUS_RING} ${
                      on ? "bg-black/5 dark:bg-white/10 text-[var(--text-primary)] font-medium" : "text-[var(--text-secondary)] hover:bg-black/5 dark:hover:bg-white/5 hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <c.icon size={16} className="shrink-0" />
                    {c.label}
                  </Link>
                );
              })}
            </nav>
          )}
          <div className="pt-2"><Credit /></div>
        </aside>
        <main className="flex-1 min-w-0 max-w-2xl pb-16">
          {shown && <h2 className="text-2xl font-semibold pt-[4.5rem] -mb-1">{shown.label}</h2>}
          {content}
        </main>
      </div>
    </div>
  );
}
