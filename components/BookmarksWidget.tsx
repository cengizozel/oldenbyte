"use client";

import { useT } from "@/lib/useT";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Bookmark, Plus, Minus, X, GripVertical, LayoutGrid, Grid2x2, LayoutList, AlignJustify, Eye, EyeOff, FolderPlus } from "lucide-react";
import { colorMap, type Widget, type ColorClasses } from "@/lib/widgets";
import * as storage from "@/lib/storage";
import { tagColor } from "@/lib/colors";
import { useScrollFade } from "@/lib/useScrollFade";
import FlipCard from "./ui/FlipCard";
import { SettingsInput, HIT_AREA, FOCUS_RING } from "./ui/Field";
import { WidgetHeader, EmptyState, ScrollFades, SmallButton, SettingsFace, SettingsListRow, SettingsListField, SettingsNote, LIST_TITLE_INPUT, ROW_ACTION, SettingsAddRow } from "./ui/WidgetChrome";

// A bookmarks board. Each link shows its site favicon (with a tidy colored
// letter tile when the favicon is missing, or a custom emoji/image override),
// and the whole list renders in one of three picks: icon-only tiles, icon plus
// name rows, or a compact name-only list. Favicons load straight from the
// bookmarked site (no third party), matching the project's self-hosted bent.

type View = "icon" | "grid" | "row" | "name";
// A section header is an entry in the same ordered list (`kind: "section"`,
// no url): the links after it, up to the next header, belong to it. Moving a
// link into a section is just dragging it below that header, and readers that
// predate sections (the extension appends links) keep working.
type Bookmark = { id: string; url: string; name: string; icon?: string; hidden?: boolean; kind?: "section" };
const isSection = (b: Bookmark) => b.kind === "section";

type Group = { id: string; name: string; items: Bookmark[] };
// The shown links, grouped under their headers. Links before the first header
// form an untitled group; a section with nothing shown is left out.
function groupShown(list: Bookmark[]): Group[] {
  const groups: Group[] = [{ id: "top", name: "", items: [] }];
  for (const b of list) {
    if (isSection(b)) groups.push({ id: b.id, name: b.name.trim(), items: [] });
    else if (!b.hidden) groups[groups.length - 1].items.push(b);
  }
  return groups.filter(g => g.items.length > 0);
}
type Config = { bookmarks: Bookmark[]; view: View; iconSize?: number };

// Icon-view tile size, adjustable from the header (clamped, stepped).
const ICON_MIN = 28, ICON_MAX = 80, ICON_STEP = 8, ICON_DEFAULT = 44;
const clampIcon = (n: number) => Math.max(ICON_MIN, Math.min(ICON_MAX, n));

function newId() {
  return `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
}

// Accept "github.com", "github.com/foo", or a full URL; always store an
// absolute https URL so links and favicons resolve.
function normalizeUrl(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

// https links keep their port (several services can share one host, e.g.
// tailscale serve); plain http is upgraded to https on the bare host so the
// favicon is never mixed content.
function faviconOrigin(url: string, domain: string): string {
  try {
    const u = new URL(url);
    if (u.protocol === "https:") return u.origin;
  } catch {}
  return `https://${domain}`;
}

function displayName(bm: Bookmark): string {
  return (bm.name || "").trim() || domainOf(bm.url) || bm.url;
}

// Black or white text, whichever reads on a given tile color — the palette
// holds both light tints (amber, lime) and dark ones, so a fixed white fails.
function readableOn(hex: string): string {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? "#1f2937" : "#ffffff";
}

// One square icon: custom emoji/text, custom image, the site favicon, or — when
// none load — a colored letter tile keyed to the domain (stable, palette-based).
function Favicon({ bm, size }: { bm: Bookmark; size: number }) {
  const domain = domainOf(bm.url);
  const custom = bm.icon?.trim();
  const isEmoji = !!custom && !/^https?:\/\//i.test(custom);
  const src = isEmoji ? "" : (custom || (domain ? `${faviconOrigin(bm.url, domain)}/favicon.ico` : ""));
  const radius = Math.round(size * 0.28);

  const [failed, setFailed] = useState(false);
  // Re-attempt the image whenever the source changes (e.g. a URL is corrected
  // in settings), instead of clinging to a stale fallback for the new site.
  useEffect(() => { setFailed(false); }, [src]);

  if (isEmoji) {
    return (
      <span
        style={{ width: size, height: size, borderRadius: radius, fontSize: Math.round(size * 0.56) }}
        className="inline-flex items-center justify-center bg-black/[0.05] dark:bg-white/[0.08] shrink-0 leading-none"
      >
        {custom}
      </span>
    );
  }

  if (src && !failed) {
    const inner = Math.round(size * 0.6);
    return (
      <span
        style={{ width: size, height: size, borderRadius: radius }}
        className="inline-flex items-center justify-center bg-black/[0.04] dark:bg-white/[0.06] overflow-hidden shrink-0"
      >
        <img
          src={src}
          alt=""
          loading="lazy"
          width={inner}
          height={inner}
          style={{ width: inner, height: inner }}
          onError={() => setFailed(true)}
          className="object-contain"
        />
      </span>
    );
  }

  const tint = tagColor(domain || bm.name || bm.url).dot;
  const letter = (displayName(bm).charAt(0) || "?").toUpperCase();
  return (
    <span
      style={{ width: size, height: size, borderRadius: radius, backgroundColor: tint, color: readableOn(tint), fontSize: Math.round(size * 0.48) }}
      className="inline-flex items-center justify-center font-semibold shrink-0 leading-none"
    >
      {letter}
    </span>
  );
}

// A section's name over its links: quiet, at the label level.
function SectionName({ c, name, className = "", style }: { c: ColorClasses; name: string; className?: string; style?: CSSProperties }) {
  return <h3 style={style} className={`text-sm font-medium truncate ${c.label} opacity-70 ${className}`}>{name}</h3>;
}

// Header view-mode picker: three quiet toggles.
function ViewToggle({ c, view, onChange }: { c: ColorClasses; view: View; onChange: (v: View) => void }) {
  const opts: { value: View; icon: typeof LayoutGrid; title: string }[] = [
    { value: "icon", icon: LayoutGrid, title: "Icons only" },
    { value: "grid", icon: Grid2x2, title: "Icons with names" },
    { value: "row", icon: LayoutList, title: "Icon and name rows" },
    { value: "name", icon: AlignJustify, title: "Names only" },
  ];
  return (
    <div className="flex items-center gap-3">
      {opts.map(o => {
        const Icon = o.icon;
        const active = view === o.value;
        return (
          <button
            key={o.value}
            onClick={() => onChange(o.value)}
            title={o.title}
            aria-label={o.title}
            aria-pressed={active}
            className={`${HIT_AREA} ${FOCUS_RING} transition-colors ${active ? `bg-black/10 dark:bg-white/15 ${c.text}` : `${c.icon} opacity-70 hover:opacity-100`}`}
          >
            <Icon size={14} />
          </button>
        );
      })}
    </div>
  );
}

export default function BookmarksWidget({
  widget,
  className = "",
}: {
  widget: Widget;
  className?: string;
}) {
  const c = colorMap[widget.color] ?? colorMap["neutral"];
  const t = useT();
  const configKey = `bookmarks-config-${widget.id}`;

  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [view, setView] = useState<View>("row");
  const [iconSize, setIconSize] = useState(ICON_DEFAULT);
  const [loaded, setLoaded] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draft, setDraft] = useState<Bookmark[]>([]);
  const [urlInput, setUrlInput] = useState("");
  // Drag reorder with live preview: rows shift out of the way while dragging
  // (smartphone app-arranging style); the move commits on drop. The target
  // slot comes from the pointer position against the list's UNTRANSFORMED
  // geometry: reading it off the row under the cursor would jitter, because
  // the rows move away as the preview updates.
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Rows differ in height (a section row is one band, a link row has its
  // fields), so the preview works from each row's own height.
  const ROW_GAP = 6; // gap-1.5
  const rowH = (i: number) => {
    const el = rowRefs.current[i];
    // A section row has extra space above it (mt-2), which moves with it.
    return el ? el.offsetHeight + ROW_GAP + (parseFloat(getComputedStyle(el).marginTop) || 0) : 0;
  };

  function shiftFor(i: number): number {
    if (dragIdx === null || overIdx === null || dragIdx === overIdx) return 0;
    if (i === dragIdx) {
      let d = 0;
      if (overIdx > dragIdx) for (let j = dragIdx + 1; j <= overIdx; j++) d += rowH(j);
      else for (let j = overIdx; j < dragIdx; j++) d -= rowH(j);
      return d;
    }
    if (dragIdx < overIdx && i > dragIdx && i <= overIdx) return -rowH(dragIdx);
    if (dragIdx > overIdx && i >= overIdx && i < dragIdx) return rowH(dragIdx);
    return 0;
  }

  // The slot is how many of the other rows have their middle above the
  // pointer, measured on the untransformed layout (offsetTop ignores the
  // preview's transforms), so the target never jitters as rows move away.
  function slotFromPointer(clientY: number): number | null {
    const list = listRef.current;
    if (!list || dragIdx === null) return null;
    const y = clientY - list.getBoundingClientRect().top;
    let slot = 0;
    for (let j = 0; j < draft.length; j++) {
      if (j === dragIdx) continue;
      const el = rowRefs.current[j];
      if (el && el.offsetTop + el.offsetHeight / 2 < y) slot++;
    }
    return slot;
  }

  const { ref, onScroll, topFade, bottomFade } = useScrollFade<HTMLDivElement>([bookmarks, view]);

  // Hidden bookmarks stay saved and editable but never display.
  const links = bookmarks.filter(b => !isSection(b));
  const groups = groupShown(bookmarks);
  const shown = groups.flatMap(g => g.items);
  // With sections, every section's tiles sit on the same columns (auto-fill
  // keeps the empty tracks, the track set is centered), so they line up from
  // one section to the next and a name lines up with its first tile. Without
  // sections the single list spreads evenly as before.
  const sectioned = groups.some(g => g.name);
  const tileGrid = (w: number): CSSProperties => sectioned
    ? { gridTemplateColumns: `repeat(auto-fill, ${w}px)`, justifyContent: "center" }
    : { gridTemplateColumns: `repeat(auto-fit, ${w}px)`, justifyContent: "space-evenly" };

  useEffect(() => {
    storage.getItem(configKey).then(raw => {
      if (raw) {
        try {
          const cfg = JSON.parse(raw) as Partial<Config>;
          const list = (cfg.bookmarks ?? []).map(b => ({ ...b, id: b.id || newId(), name: b.name ?? "", url: b.url ?? "" }));
          setBookmarks(list);
          setDraft(list);
          if (cfg.view === "icon" || cfg.view === "grid" || cfg.view === "row" || cfg.view === "name") setView(cfg.view);
          if (typeof cfg.iconSize === "number") setIconSize(clampIcon(cfg.iconSize));
        } catch {}
      }
      setLoaded(true);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widget.id]);

  function persist(list: Bookmark[], v: View, size: number) {
    storage.setItem(configKey, JSON.stringify({ bookmarks: list, view: v, iconSize: size }));
  }

  function changeView(v: View) {
    setView(v);
    persist(bookmarks, v, iconSize);
  }

  function changeIconSize(delta: number) {
    const next = clampIcon(iconSize + delta);
    if (next === iconSize) return;
    setIconSize(next);
    persist(bookmarks, view, next);
  }

  // Reorder happens on the draft and commits with the rest of the edits on save.
  function reorder(from: number, to: number) {
    if (from === to) return;
    setDraft(d => {
      const a = [...d];
      const [moved] = a.splice(from, 1);
      a.splice(to, 0, moved);
      return a;
    });
  }

  function addDraft() {
    const url = normalizeUrl(urlInput);
    if (!url) return;
    setDraft(d => [{ id: newId(), url, name: domainOf(url) }, ...d]);
    setUrlInput("");
  }

  // A new section goes on top; links are moved into it by dragging them below it.
  function addSection() {
    setDraft(d => [{ id: newId(), kind: "section", url: "", name: "" }, ...d]);
  }

  function handleSave() {
    const clean = draft
      .map(b => isSection(b)
        ? { id: b.id, kind: "section" as const, url: "", name: b.name.trim() || "Section" }
        : { ...b, url: normalizeUrl(b.url), name: b.name.trim(), icon: b.icon?.trim() || undefined })
      .filter(b => isSection(b) || b.url);
    setBookmarks(clean);
    persist(clean, view, iconSize);
    setSettingsOpen(false);
  }

  // ── Front ──────────────────────────────────────────────────────────────────
  const front = (
    <>
      <WidgetHeader
        onSettings={() => { setDraft(bookmarks); setSettingsOpen(true); }}
        c={c}
        icon={Bookmark}
        title={widget.title}
        right={
          <>
            {(view === "icon" || view === "grid") && links.length > 0 && (
              <div className="flex items-center gap-3">
                <button
                  onClick={() => changeIconSize(-ICON_STEP)}
                  disabled={iconSize <= ICON_MIN}
                  title="Smaller icons"
                  aria-label="Smaller icons"
                  className={`${HIT_AREA} ${FOCUS_RING} ${c.icon} opacity-70 hover:opacity-100 disabled:opacity-15 transition-opacity`}
                >
                  <Minus size={14} />
                </button>
                <button
                  onClick={() => changeIconSize(ICON_STEP)}
                  disabled={iconSize >= ICON_MAX}
                  title="Larger icons"
                  aria-label="Larger icons"
                  className={`${HIT_AREA} ${FOCUS_RING} ${c.icon} opacity-70 hover:opacity-100 disabled:opacity-15 transition-opacity`}
                >
                  <Plus size={14} />
                </button>
              </div>
            )}
            {links.length > 0 && <ViewToggle c={c} view={view} onChange={changeView} />}
          </>
        }
      />

      {!loaded ? null : links.length === 0 ? (
        <EmptyState c={c} action={t("empty.bookmarks")} />
      ) : shown.length === 0 ? (
        <EmptyState c={c}>all bookmarks hidden</EmptyState>
      ) : (
        <div className="flex-1 min-h-0 relative">
          {/* Icon views pad both sides so the grid sits centered; the right
              padding alone (scrollbar clearance) reads as off-center. */}
          <div ref={ref} onScroll={onScroll} className={`absolute inset-0 overflow-y-auto ${view === "icon" || view === "grid" ? "px-3" : "pr-3"}`}>
            {/* One block per section: its name, then its links in the chosen
                view. Without any sections this is the plain list as before. */}
            <div className="flex flex-col gap-3">
            {groups.map(g => (
              <section key={g.id} aria-label={g.name || undefined} className="flex flex-col gap-1">
                {g.name && view !== "icon" && view !== "grid" && <SectionName c={c} name={g.name} className="px-2" />}
              {view === "icon" && (
                <div className={`grid gap-2 ${sectioned ? "" : "-mt-1"}`} style={tileGrid(iconSize + 12)}>
                  {g.name && <SectionName c={c} name={g.name} className="px-1" style={{ gridColumn: "1 / -1" }} />}
                  {g.items.map(bm => (
                    <a
                      key={bm.id}
                      href={bm.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={displayName(bm)}
                      className={`flex items-center justify-center p-1 rounded-lg ${FOCUS_RING}`}
                    >
                      <Favicon bm={bm} size={iconSize} />
                    </a>
                  ))}
                </div>
              )}

              {view === "grid" && (
                // Fixed-width tiles, wide enough for a name: a column is added
                // only when a whole tile fits, and the spare room is spread
                // evenly, the edges included, so columns sit centered and
                // widening the card never narrows a tile or cuts its name.
                // auto-fit drops the empty columns of a single short row, so one
                // bookmark sits centered and two spread evenly.
                <div className={`grid gap-2 ${sectioned ? "" : "-mt-1.5"}`} style={tileGrid(Math.max(iconSize + 24, 88))}>
                  {g.name && <SectionName c={c} name={g.name} className="px-1" style={{ gridColumn: "1 / -1" }} />}
                  {g.items.map(bm => (
                    <a
                      key={bm.id}
                      href={bm.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`${displayName(bm)} · ${bm.url}`}
                      className={`flex flex-col items-center gap-1 px-1 py-1.5 rounded-lg ${FOCUS_RING}`}
                    >
                      <Favicon bm={bm} size={iconSize} />
                      <span className={`w-full text-center truncate text-sm leading-tight ${c.text}`}>{displayName(bm)}</span>
                    </a>
                  ))}
                </div>
              )}

              {view === "row" && (
                <div className="flex flex-col gap-0.5">
                  {g.items.map(bm => (
                    <a
                      key={bm.id}
                      href={bm.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`${displayName(bm)} · ${bm.url}`}
                      className="group/bm flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                    >
                      <Favicon bm={bm} size={22} />
                      <span className={`flex-1 min-w-0 truncate text-sm font-medium ${c.text}`}>{displayName(bm)}</span>
                    </a>
                  ))}
                </div>
              )}

              {view === "name" && (
                <div className="flex flex-col">
                  {g.items.map(bm => (
                    <a
                      key={bm.id}
                      href={bm.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`${displayName(bm)} · ${bm.url}`}
                      className={`flex items-center gap-2 px-2 py-1 rounded-lg text-sm font-medium hover:bg-black/5 dark:hover:bg-white/10 transition-colors ${c.text}`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: tagColor(domainOf(bm.url) || bm.url).dot }} />
                      <span className="truncate">{displayName(bm)}</span>
                    </a>
                  ))}
                </div>
              )}
              </section>
            ))}
            </div>
          </div>
          <ScrollFades c={c} top={topFade} bottom={bottomFade} />
        </div>
      )}
    </>
  );

  // ── Settings (back) ──────────────────────────────────────────────────────
  const back = (
    <SettingsFace c={c} onReset={() => setDraft([])} onSave={handleSave} onCancel={() => { setDraft(bookmarks); setUrlInput(""); setSettingsOpen(false); }}>
      <SettingsAddRow c={c} value={urlInput} onChange={setUrlInput} onAdd={addDraft} placeholder="Paste a link, e.g. github.com" />
      <div>
        <SmallButton c={c} onClick={addSection}><FolderPlus size={14} /> Add section</SmallButton>
      </div>

      {draft.length > 0 && (
        <div
          ref={listRef}
          // relative: the rows' offsetTop is then measured from this list.
          className="relative flex flex-col gap-1.5"
          onDragOver={e => {
            if (dragIdx === null) return;
            e.preventDefault();
            const slot = slotFromPointer(e.clientY);
            if (slot !== null && slot !== overIdx) setOverIdx(slot);
          }}
          onDrop={() => {
            if (dragIdx !== null && overIdx !== null) reorder(dragIdx, overIdx);
            setDragIdx(null);
            setOverIdx(null);
          }}
        >
          {draft.map((bm, i) => isSection(bm) ? (
            <SettingsListRow
              key={bm.id}
              rowRef={el => { rowRefs.current[i] = el; }}
              style={{ transform: shiftFor(i) ? `translateY(${shiftFor(i)}px)` : undefined }}
              className={`transition-[transform,opacity] duration-150 ${dragIdx === i ? "opacity-40" : ""} ${i > 0 ? "mt-2" : ""}`}
              leading={
                <span
                  draggable
                  onDragStart={() => setDragIdx(i)}
                  onDragEnd={() => { setDragIdx(null); setOverIdx(null); }}
                  title="Drag to reorder"
                  className={`shrink-0 cursor-grab active:cursor-grabbing ${c.label} opacity-40 hover:opacity-70`}
                >
                  <GripVertical size={14} />
                </span>
              }
              title={
                <input
                  value={bm.name}
                  onChange={e => setDraft(d => d.map(x => x.id === bm.id ? { ...x, name: e.target.value } : x))}
                  placeholder="Section name"
                  aria-label="Section name"
                  autoFocus={!bm.name}
                  className={`${LIST_TITLE_INPUT} ${c.text}`}
                />
              }
              actions={
                <button
                  onClick={() => setDraft(d => d.filter(x => x.id !== bm.id))}
                  className={`${ROW_ACTION} ${c.label}`}
                  title="Remove the section (its links stay, in the section above)"
                  aria-label="Remove section"
                >
                  <X size={14} />
                </button>
              }
            />
          ) : (
            <SettingsListRow
              key={bm.id}
              rowRef={el => { rowRefs.current[i] = el; }}
              style={{ transform: shiftFor(i) ? `translateY(${shiftFor(i)}px)` : undefined }}
              className={`transition-[transform,opacity] duration-150 ${dragIdx === i ? "opacity-40" : ""}`}
              leading={
                <>
                  <span
                    draggable
                    onDragStart={() => setDragIdx(i)}
                    onDragEnd={() => { setDragIdx(null); setOverIdx(null); }}
                    title="Drag to reorder"
                    className={`shrink-0 cursor-grab active:cursor-grabbing ${c.label} opacity-40 hover:opacity-70`}
                  >
                    <GripVertical size={14} />
                  </span>
                  <Favicon bm={bm} size={22} />
                </>
              }
              title={
                <input
                  value={bm.name}
                  onChange={e => setDraft(d => d.map(x => x.id === bm.id ? { ...x, name: e.target.value } : x))}
                  placeholder={domainOf(bm.url) || "Name"}
                  aria-label="Name"
                  className={`${LIST_TITLE_INPUT} font-medium ${c.text}`}
                />
              }
              actions={
                <>
                  <button
                    onClick={() => setDraft(d => d.map(x => x.id === bm.id ? { ...x, hidden: !x.hidden } : x))}
                    className={`${ROW_ACTION} ${c.label}`}
                    title={bm.hidden ? "Hidden: click to show on the widget" : "Shown: click to hide from the widget"}
                    aria-label={bm.hidden ? "Show on the widget" : "Hide from the widget"}
                  >
                    {bm.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                  <button
                    onClick={() => setDraft(d => d.filter(x => x.id !== bm.id))}
                    className={`${ROW_ACTION} ${c.label}`}
                    title="Remove"
                    aria-label="Remove"
                  >
                    <X size={14} />
                  </button>
                </>
              }
            >
              <SettingsListField>
              <input
                value={bm.url}
                onChange={e => setDraft(d => d.map(x => x.id === bm.id ? { ...x, url: e.target.value } : x))}
                placeholder="https://..."
                aria-label="Address"
                className={`${LIST_TITLE_INPUT} w-full opacity-70 ${c.label}`}
              />
              </SettingsListField>
              <SettingsListField>
              <input
                value={bm.icon ?? ""}
                onChange={e => setDraft(d => d.map(x => x.id === bm.id ? { ...x, icon: e.target.value } : x))}
                placeholder="Icon: emoji or image URL (optional)"
                aria-label="Icon"
                className={`${LIST_TITLE_INPUT} w-full opacity-70 ${c.label}`}
              />
              </SettingsListField>
            </SettingsListRow>
          ))}
        </div>
      )}

      {draft.length > 1 && <SettingsNote c={c}>Drag the handle to reorder. Links below a section&apos;s name belong to it, up to the next section.</SettingsNote>}
      {draft.length === 0 && (
        <SettingsNote c={c}>
          Add the sites you visit most. Each shows its favicon, with a tidy colored tile when one is not available. To override it, set an emoji or an image URL in a bookmark&apos;s icon field.
        </SettingsNote>
      )}
    </SettingsFace>
  );

  return <FlipCard c={c} flipped={settingsOpen} className={className} front={front} back={back} />;
}
