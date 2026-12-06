// Server-side, on-demand widget readers for the chat's read_widget and
// search_dashboard tools. Each call fetches the widget's CURRENT content,
// so nothing is pre-gathered or shipped with the request: the model makes an
// explicit call per widget (visible in the chat's research trail) and gets a
// self-contained snapshot back.
//
// Reads go straight to the database (through lib/migrations.readSetting, so
// an old value shape is brought up to date first) and to the external sources
// the widgets use; /api/* routes can't be called from here (the auth
// middleware would bounce a cookie-less server-side fetch).

import { prisma } from "@/lib/prisma";
import { readSetting } from "@/lib/migrations";
import { fetchFeed } from "@/lib/rss";
import { listEvents, type CalDAVCalendar } from "@/lib/caldav";
import { summarizeForecast } from "@/lib/weather";
import { userFetch } from "@/lib/requestUser";
import { todayIn } from "@/lib/timezone";
import { decodeEntities } from "@/lib/text";
import { DAY, HOUR, formatSpan, normalizeItem, perfectSince, sampleScores, scoreAt, stateAt, summarize, type UpkeepItem, type UpkeepLog } from "@/lib/upkeep";
import { Chess } from "chess.js";
import { formatScore, puzzleStreak, resultFor, uciToSan, type Saved } from "@/lib/chess";
import { isValidConfig, project, type DeficitConfig, type DeficitDays } from "@/lib/deficit";

async function read(userId: string, key: string): Promise<string | null> {
  return (await readSetting(userId, key)).value;
}

async function readJSON<T>(userId: string, key: string): Promise<T | null> {
  const raw = await read(userId, key);
  if (!raw) return null;
  try { return JSON.parse(raw) as T; } catch { return null; }
}

// The user's day: what the chat client relayed, else their zone's date. The
// server's own clock (UTC in the container) would be yesterday until 03:00
// in Istanbul.
function userToday(opts?: ReadOpts): string {
  if (opts?.today && /^\d{4}-\d{2}-\d{2}$/.test(opts.today)) return opts.today;
  return todayIn(opts?.timezone || "UTC");
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function truncate(s: string, max: number): string {
  return s.length > max ? s.slice(0, max).trimEnd() + "…" : s;
}

function formatItems(items: { title: string; meta?: string; body?: string; link?: string }[]): string {
  return items
    .map(it => {
      let line = `- ${it.title}`;
      if (it.meta) line += ` (${it.meta})`;
      if (it.link) line += ` ${it.link}`;
      if (it.body) line += `\n  ${truncate(it.body, 400)}`;
      return line;
    })
    .join("\n");
}

// ── Per-type readers ─────────────────────────────────────────────────────────

// Notes are stored one key per day (`notebook-<id>-day-<date>`, listed in
// `notebook-<id>-days`). Reading the index first lets lib/migrations split a
// notepad still stored in the old single-blob shape.
async function readNotebook(userId: string, id: string, title: string): Promise<string> {
  const prefix = `notebook-${id}-day-`;
  await read(userId, `notebook-${id}-days`);
  const [dayRows, name] = await Promise.all([
    prisma.setting.findMany({ where: { userId, key: { startsWith: prefix } }, select: { key: true, value: true } }),
    read(userId, `notebook-${id}-name`),
  ]);
  const byDate: Record<string, string> = {};
  for (const r of dayRows) byDate[r.key.slice(prefix.length)] = r.value;
  const entries = Object.entries(byDate)
    .map(([date, html]) => ({ date, text: stripTags(html) }))
    .filter(e => e.text)
    .sort((a, b) => b.date.localeCompare(a.date));
  if (!entries.length) return "This notepad has no entries.";
  const label = name?.trim() || title;
  return `## ${label} (Notes, ${entries.length} entries)\n` +
    entries.map(e => `### ${e.date}\n${truncate(e.text, 1500)}`).join("\n\n");
}

async function readText(userId: string, id: string, title: string): Promise<string> {
  const config = await readJSON<{ source: { type: string; value: string } }>(userId, `text-widget-${id}`);
  if (!config?.source?.value) return "This text widget is empty.";
  if (config.source.type === "text") return `## ${title} (Text)\n${config.source.value}`;
  try {
    const res = await userFetch(config.source.value, { headers: { "User-Agent": "curl/8" }, signal: AbortSignal.timeout(8000) });
    const text = res.ok ? (await res.text()).trim() : "";
    return text ? `## ${title} (Text, live from URL)\n${truncate(text, 500)}` : "The text widget's URL returned nothing.";
  } catch {
    return "The text widget's URL could not be fetched.";
  }
}

async function readTodo(userId: string, id: string, title: string): Promise<string> {
  const cfg = await readJSON<{ tasks?: { text: string; done: boolean }[] }>(userId, `todo-widget-${id}`);
  const tasks = cfg?.tasks ?? [];
  if (!tasks.length) return "This to-do list is empty.";
  const open = tasks.filter(t => !t.done), done = tasks.filter(t => t.done);
  const lines = [`## ${title} (To-do list)`, `${open.length} open, ${done.length} done.`];
  if (open.length) lines.push("Open:", ...open.slice(0, 60).map(t => `- ${truncate(t.text, 200)}`));
  if (done.length) lines.push("Done:", ...done.slice(0, 30).map(t => `- ${truncate(t.text, 200)}`));
  return lines.join("\n");
}

async function readWeather(userId: string, id: string, title: string): Promise<string> {
  const cfg = await readJSON<{ name: string; lat: number; lon: number; unit?: "c" | "f" }>(userId, `weather-widget-${id}`);
  if (!cfg || !isFinite(cfg.lat) || !isFinite(cfg.lon)) return "The weather widget has no location configured.";
  const params = new URLSearchParams({
    latitude: String(cfg.lat), longitude: String(cfg.lon),
    current: "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    timezone: "auto", forecast_days: "6",
    temperature_unit: cfg.unit === "f" ? "fahrenheit" : "celsius",
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, { next: { revalidate: 1800 } });
  if (!res.ok) return "Weather service unavailable right now.";
  const data = await res.json();
  const shaped = {
    current: {
      temp: data.current?.temperature_2m, feelsLike: data.current?.apparent_temperature,
      humidity: data.current?.relative_humidity_2m, windKmh: data.current?.wind_speed_10m,
      code: data.current?.weather_code,
    },
    daily: (data.daily?.time ?? []).map((date: string, i: number) => ({
      date, code: data.daily.weather_code?.[i], max: data.daily.temperature_2m_max?.[i],
      min: data.daily.temperature_2m_min?.[i], rainPct: data.daily.precipitation_probability_max?.[i],
    })),
  };
  return `## ${title} (Weather)\n${summarizeForecast(cfg.name, cfg.unit ?? "c", shaped).join("\n")}`;
}

async function readCalendar(userId: string, id: string, title: string, opts?: ReadOpts): Promise<string> {
  const cfg = await readJSON<{
    baseUrl: string; username: string; password: string;
    calendars: CalDAVCalendar[]; days?: number; links?: { name: string; url: string }[];
  }>(userId, `calendar-widget-${id}`);
  const hasAccount = !!(cfg?.baseUrl && cfg.username && cfg.calendars?.length);
  // Plain .ics links are read like subscriptions: a calendar whose events come from its source.
  const linked: CalDAVCalendar[] = (cfg?.links ?? []).map(l => ({ name: l.name, url: l.url, readOnly: true, source: l.url }));
  if (!cfg || (!hasAccount && !linked.length)) return "The calendar widget is not connected.";
  const days = cfg.days ?? 7;
  // Anchor "today" and the window to the USER's day (relayed by the chat
  // client), not the server's UTC date — at 9pm in a UTC-5 zone those differ.
  const start = userToday(opts);
  const end = new Date(Date.parse(start) + days * 86400000).toISOString().slice(0, 10);
  const account = { baseUrl: cfg.baseUrl, username: cfg.username, password: cfg.password };
  const all = [...(hasAccount ? cfg.calendars : []), ...linked].slice(0, 20);
  const settled = await Promise.allSettled(all.map(c => listEvents(account, c, start, end, undefined, opts?.timezone)));
  const events = settled.flatMap(r => (r.status === "fulfilled" ? r.value : []));
  events.sort((a, b) => a.start.localeCompare(b.start));
  if (!events.length) return `## ${title} (Calendar)\nToday is ${start}. No events in the next ${days} days.`;
  return `## ${title} (Calendar, next ${days} days; today is ${start})\n` + events
    .map(e => `- ${e.allDay ? `${e.start} (all day)` : e.start.replace("T", " ")}: ${e.title} [${e.calendar}]${e.location ? ` @ ${e.location}` : ""}`)
    .join("\n");
}

async function readSchedule(userId: string, id: string, title: string): Promise<string> {
  type Entry = { title: string; description?: string; day?: number; days?: number[]; start: number; end: number };
  const cfg = await readJSON<{ entries: Entry[]; startHour?: number }>(userId, `schedule-widget-${id}`);
  if (!cfg?.entries?.length) return "The weekly schedule is empty.";
  const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const startHour = cfg.startHour ?? 6;
  const fmt = (mins: number) => {
    const m = ((mins % 1440) + 1440) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  };
  const norm = (m: number) => (m < startHour * 60 ? m + 1440 : m);
  const onDay = (e: Entry, di: number) => (e.days ?? [e.day ?? 0]).includes(di);
  const blocks = DAYS.map((day, di) => {
    const rows = cfg.entries
      .filter(e => onDay(e, di))
      .sort((a, b) => norm(a.start) - norm(b.start))
      .map(e => `- ${fmt(e.start)} to ${fmt(e.end)}: ${e.title}${e.description ? ` (${e.description.replace(/\s+/g, " ").trim()})` : ""}`);
    return rows.length ? `### ${day}\n${rows.join("\n")}` : null;
  }).filter(Boolean);
  return `## ${title} (Weekly schedule — the same fixed routine every week)\n${blocks.join("\n")}`;
}

async function readTracker(userId: string, id: string, title: string): Promise<string> {
  const [config, daysMap] = await Promise.all([
    readJSON<{ items: { id: string; name: string }[] }>(userId, `tracker-config-${id}`),
    readJSON<Record<string, Record<string, number>>>(userId, `tracker-days-${id}`),
  ]);
  if (!config?.items?.length || !daysMap) return "The tracker has no recorded time.";
  const name = Object.fromEntries(config.items.map(i => [i.id, i.name]));
  const fmt = (s: number) => {
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
  };
  const dates = Object.keys(daysMap)
    .filter(d => Object.values(daysMap[d]).some(v => v > 0))
    .sort((a, b) => b.localeCompare(a))
    .slice(0, 7);
  if (!dates.length) return "The tracker has no recorded time.";
  return `## ${title} (Tracker, time spent)\n` + dates.map(d => {
    const rows = Object.entries(daysMap[d])
      .filter(([, secs]) => secs > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([aid, secs]) => `  ${name[aid] ?? "(removed)"}: ${fmt(secs)}`);
    return `### ${d}\n${rows.join("\n")}`;
  }).join("\n");
}

async function readRhythm(userId: string, id: string, title: string, opts?: ReadOpts): Promise<string> {
  type Item = { id: string; name: string; kind?: "moment" | "session"; mode?: "build" | "reduce"; target?: number };
  const [config, logData] = await Promise.all([
    readJSON<{ items: Item[] }>(userId, `rhythm-config-${id}`),
    readJSON<{ events?: Record<string, number[]>; sessions?: Record<string, [number, number][]> }>(userId, `rhythm-log-${id}`),
  ]);
  if (!config?.items?.length) return "The rhythm widget has no items yet.";
  const events = logData?.events ?? {};
  const sessions = logData?.sessions ?? {};
  const DAY = 86400000;
  const windowStart = Date.now() - 30 * DAY;
  const minutesOfDay = (ms: number) => { const d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); };
  const meanTime = (mins: number[]): string | null => {
    if (!mins.length) return null;
    let sx = 0, sy = 0;
    for (const m of mins) { const a = (m / 1440) * 2 * Math.PI; sx += Math.cos(a); sy += Math.sin(a); }
    let mean = Math.atan2(sy / mins.length, sx / mins.length);
    if (mean < 0) mean += 2 * Math.PI;
    const t = Math.round((mean / (2 * Math.PI)) * 1440) % 1440;
    return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
  };
  const since = (ms: number) => {
    const h = Math.floor((Date.now() - ms) / 3600000);
    if (h < 1) return "under an hour ago";
    if (h < 24) return `${h}h ago`;
    return `${Math.floor(h / 24)}d ago`;
  };
  const lines = config.items.map(it => {
    const goal = it.mode === "reduce" ? "reducing" : "building";
    if ((it.kind ?? "moment") === "session") {
      const sess = (sessions[it.id] ?? []).filter(s => s[0] >= windowStart);
      if (!sess.length) return `- ${it.name} (session, ${goal}): nothing logged in 30 days`;
      const avg = sess.reduce((a, s) => a + (s[1] - s[0]), 0) / sess.length / 1000;
      const h = Math.floor(avg / 3600), m = Math.floor((avg % 3600) / 60);
      const bed = meanTime(sess.map(s => minutesOfDay(s[0])));
      const wake = meanTime(sess.map(s => minutesOfDay(s[1])));
      const lastEnd = Math.max(...sess.map(s => s[1]));
      return `- ${it.name} (session, ${goal}): ${sess.length} in 30 days, average ${h}h ${m}m, typically ${bed} to ${wake}, last ended ${since(lastEnd)}`;
    }
    const evs = (events[it.id] ?? []).filter(t => t >= windowStart);
    if (!evs.length) return `- ${it.name} (${goal}): nothing logged in 30 days`;
    const last7 = evs.filter(t => t >= Date.now() - 7 * DAY).length;
    const last = Math.max(...evs);
    const tgt = it.target != null ? `, ${it.mode === "reduce" ? "limit" : "target"} ${it.target}/day` : "";
    return `- ${it.name} (${goal}${tgt}): ${(last7 / 7).toFixed(1)}x/day over the last week, ${evs.length} in 30 days, last ${since(last)}`;
  });
  return `## ${title} (Rhythm, habit logging)\nToday is ${userToday(opts)}. Times are local.\n` + lines.join("\n");
}

async function readUpkeep(userId: string, id: string, title: string): Promise<string> {
  const [config, logMap] = await Promise.all([
    readJSON<{ items: Partial<UpkeepItem>[] }>(userId, `upkeep-config-${id}`),
    readJSON<UpkeepLog>(userId, `upkeep-log-${id}`),
  ]);
  if (!config?.items?.length) return "The upkeep widget has no items yet.";
  const items = config.items.filter((i): i is UpkeepItem => !!i.id && !!i.name).map(normalizeItem);
  const log = logMap ?? {};
  const at = Date.now();
  const { pct } = scoreAt(items, log, at);
  const since = perfectSince(items, log, at);
  const lines = items.map(it => {
    const st = stateAt(it, log, at);
    const state = st.on ? `running, ${formatSpan(st.left)} left`
      : st.since == null ? "never checked"
      : `off since ${formatSpan(at - (st.end ?? st.since))} ago`;
    return `  ${it.name} (${it.weight}pts, lasts ${formatSpan(it.hours * HOUR)}): ${state}`;
  });
  const week = summarize(sampleScores(items, log, at - 7 * DAY, at, HOUR));
  const weekLine = week.avg != null ? `\nLast 7 days: average ${week.avg}/100, at 100 for ${week.perfectShare}% of the time.` : "";
  const sinceLine = since != null ? ` At 100 for ${formatSpan(at - since)}.` : "";
  return `## ${title} (Upkeep, essentials score)\nEach item is a countdown that a check starts; the score is the running items' points out of 100, right now.\nScore ${pct ?? "—"}/100.${sinceLine}\n${lines.join("\n")}${weekLine}`;
}

async function readDeficit(userId: string, id: string, title: string, opts?: ReadOpts): Promise<string> {
  const [config, days] = await Promise.all([
    readJSON<Partial<DeficitConfig>>(userId, `deficit-config-${id}`),
    readJSON<DeficitDays>(userId, `deficit-days-${id}`),
  ]);
  if (!isValidConfig(config)) return "The deficit widget has no profile yet.";
  const p = project(config, days ?? {}, userToday(opts));
  const kcal = (n: number) => Math.round(n).toLocaleString();
  const head = [
    `Estimated weight ${p.estWeight.toFixed(1)} kg (started ${config.startWeightKg} kg on ${config.startDate}, goal ${config.goalWeightKg} kg).`,
    p.reached ? "Goal reached." : `${kcal(Math.abs(p.remainingKcal))} kcal to go.`,
    p.avgDeficit !== null ? `Average ${kcal(Math.abs(p.avgDeficit))} kcal ${p.avgDeficit >= 0 ? "deficit" : "surplus"} a day over ${p.loggedDays} logged days.` : "No days logged yet.",
    p.goalDate ? `At that pace the goal lands around ${p.goalDate}.` : (!p.reached && p.loggedDays ? "Not on track at that pace." : ""),
    `Base burn now about ${kcal(p.burnNow)} kcal a day.`,
  ].filter(Boolean).join(" ");
  const recent = p.points.slice(-7).reverse()
    .map(pt => `  ${pt.date}: ate ${kcal(pt.ate)}, burned ${kcal(pt.burn)}, ${kcal(Math.abs(pt.deficit))} ${pt.deficit >= 0 ? "deficit" : "surplus"}${pt.weight ? `, weighed ${pt.weight} kg` : ""}`);
  return `## ${title} (Deficit, calorie balance)\n${head}${recent.length ? `\n### Recent days\n${recent.join("\n")}` : ""}`;
}

async function readF1(userId: string, title: string, opts?: ReadOpts): Promise<string> {
  // The F1 widget caches hourly; read today's freshest snapshot.
  const rows = await prisma.cache.findMany({
    where: { userId, key: { startsWith: `f1-cache-${userToday(opts)}` }, expiresAt: { gt: new Date() } },
    orderBy: { key: "desc" },
    take: 1,
  });
  if (!rows.length) return "The F1 widget hasn't loaded today; open the dashboard to refresh it.";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let data: any;
  try { data = JSON.parse(rows[0].value); } catch { return "F1 data unreadable."; }
  const lines: string[] = [];
  if (data.race) {
    const { raceName, date, Circuit } = data.race;
    lines.push(`Next race: ${raceName} at ${Circuit?.circuitName}, ${Circuit?.Location?.country} (${date})`);
  }
  if (data.standings?.length) {
    lines.push("Standings:");
    for (const s of data.standings.slice(0, 5)) {
      lines.push(`  ${s.position}. ${s.Driver?.givenName} ${s.Driver?.familyName}: ${s.points} pts (${s.Constructors?.[0]?.name})`);
    }
  }
  return lines.length ? `## ${title} (F1)\n${lines.join("\n")}` : "No F1 data available.";
}

async function readRss(userId: string, id: string, title: string): Promise<string> {
  const config = await readJSON<{ url: string; limit: number; name?: string }>(userId, `rss-widget-${id}`);
  if (!config?.url) return "This feed widget has no URL configured.";
  const items = await fetchFeed(config.url, config.limit || 5);
  if (!items.length) return "The feed returned no items.";
  return `## ${config.name ?? title} (Feed)\n` + formatItems(items.map(it => ({
    title: it.title, link: it.link,
    meta: it.pubDate ? new Date(it.pubDate).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : undefined,
  })));
}

async function readReddit(userId: string, id: string, title: string): Promise<string> {
  const config = await readJSON<{ subreddits: { name: string; limit: number; period: string }[] }>(userId, `reddit-widget-${id}`);
  if (!config?.subreddits?.length) return "The Reddit widget has no subreddits configured.";
  const settled = await Promise.allSettled(config.subreddits.map(async sub => {
    const items = await fetchFeed(`https://www.reddit.com/r/${sub.name}/top.rss?t=${sub.period}&limit=${sub.limit}`, sub.limit);
    return items.map(it => ({ title: it.title, link: it.link, meta: `r/${sub.name}`, body: it.content ? stripTags(it.content) : undefined }));
  }));
  const items = settled.flatMap(r => (r.status === "fulfilled" ? r.value : []));
  return items.length ? `## ${title} (Reddit)\n${formatItems(items)}` : "Reddit returned no posts.";
}

async function readYoutube(userId: string, id: string, title: string): Promise<string> {
  const config = await readJSON<{ channels: { channelId: string; name: string; limit: number }[] }>(userId, `youtube-widget-${id}`);
  if (!config?.channels?.length) return "The YouTube widget has no channels configured.";
  const settled = await Promise.allSettled(config.channels.map(async ch => {
    const items = await fetchFeed(`https://www.youtube.com/feeds/videos.xml?channel_id=${ch.channelId}`, ch.limit || 5);
    return items.map(it => ({ title: it.title, link: it.link, meta: `${decodeEntities(ch.name)}${it.pubDate ? ` · ${it.pubDate.slice(0, 10)}` : ""}` }));
  }));
  const items = settled.flatMap(r => (r.status === "fulfilled" ? r.value : []));
  return items.length ? `## ${title} (YouTube)\n${formatItems(items)}` : "No videos found.";
}

async function readArxiv(userId: string, id: string, title: string): Promise<string> {
  const config = await readJSON<{ category?: string }>(userId, `arxiv-widget-${id}`);
  const category = config?.category ?? "cs.AI";
  const papers = await fetchFeed(`https://rss.arxiv.org/rss/${category}`, 20);
  if (!papers.length) return "arXiv returned no papers.";
  return `## ${title} (arXiv ${category})\n` + formatItems(papers.map(p => {
    const text = stripTags(p.content);
    const abstract = text.match(/Abstract:\s*([\s\S]+)/i)?.[1]?.trim() ?? "";
    return { title: p.title, link: p.link, body: abstract || undefined };
  }));
}

async function readHf(userId: string, id: string, title: string): Promise<string> {
  const config = await readJSON<{ limit?: number }>(userId, `hf-widget-${id}`);
  const limit = config?.limit ?? 25;
  const res = await fetch("https://huggingface.co/api/daily_papers", {
    headers: { "User-Agent": "Mozilla/5.0 (compatible)" },
    cache: "no-store",
  });
  if (!res.ok) return "Hugging Face papers unavailable right now.";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const raw: any[] = await res.json();
  const papers = raw
    .map(p => ({
      title: p.paper?.title ?? "",
      abstract: p.paper?.summary ?? "",
      upvotes: p.paper?.upvotes ?? 0,
      link: `https://huggingface.co/papers/${p.paper?.id ?? ""}`,
    }))
    .filter(p => p.title)
    .sort((a, b) => b.upvotes - a.upvotes)
    .slice(0, limit);
  if (!papers.length) return "No trending papers today.";
  return `## ${title} (HF Daily)\n` + formatItems(papers.map(p => ({
    title: p.title, link: p.link, meta: `▲ ${p.upvotes}`, body: p.abstract || undefined,
  })));
}

async function readBookmarks(userId: string, id: string, title: string): Promise<string> {
  // Section headers are entries with kind "section"; the links after one
  // belong to it (components/BookmarksWidget.tsx).
  type BM = { url: string; name?: string; kind?: string };
  const config = await readJSON<{ bookmarks: BM[] }>(userId, `bookmarks-config-${id}`);
  const domainOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
  let section = "";
  const items: { title: string; link: string; meta?: string }[] = [];
  for (const b of config?.bookmarks ?? []) {
    if (b.kind === "section") { section = (b.name || "").trim(); continue; }
    if (!b.url) continue;
    items.push({ title: (b.name || "").trim() || domainOf(b.url), link: b.url, ...(section ? { meta: section } : {}) });
  }
  if (!items.length) return "The bookmarks widget has no links yet.";
  return `## ${title} (Bookmarks, saved links)\n` + formatItems(items);
}

// The game in progress, with the engine's view of the live position (stored by
// the widget) so the chat talks about the real evaluation instead of guessing.
async function readChess(userId: string, id: string, title: string, opts?: ReadOpts): Promise<string> {
  const s = await readJSON<Saved>(userId, `chess-${id}`);
  const game = new Chess();
  try { if (s?.pgn) game.loadPgn(s.pgn); } catch { /* a fresh board */ }
  const player = s?.playerColor === "b" ? "Black" : "White";
  const hist = game.history({ verbose: true });
  const lines = [`## ${title} (Chess against Stockfish)`];
  lines.push(`The user plays ${player} against the engine at Elo ${s?.elo ?? 1500}.`);
  if (!hist.length) lines.push("No moves played yet.");
  else lines.push(`Moves: ${game.pgn().replace(/\[[^\]]*\]\s*/g, "").trim()}`);
  lines.push(`Position (FEN): ${game.fen()}`);
  const r = resultFor(game, s?.playerColor === "b" ? "b" : "w");
  if (r) lines.push(`Game over: ${r === "w" ? "the user won" : r === "l" ? "the user lost" : "draw"}.`);
  else lines.push(`${game.turn() === "w" ? "White" : "Black"} to move${game.inCheck() ? ", in check" : ""}.`);
  const a = s?.analysis;
  if (a && a.fen === game.fen()) {
    lines.push(`Engine evaluation (full strength, White's view): ${formatScore(a)}${a.best ? `, best move ${uciToSan(a.fen, a.best)}` : ""}. Trust this over your own reading of the position.`);
  }
  if (s?.review && s.review.pgn === game.pgn() && s.review.marks.length) {
    lines.push("Review of the user's moves:");
    for (const m of s.review.marks) {
      const mv = hist[m.ply];
      if (mv) lines.push(`- move ${Math.floor(m.ply / 2) + 1} ${mv.san} was a ${m.kind} (lost ${(m.loss / 100).toFixed(1)}), better was ${m.best}`);
    }
  }
  const rec = s?.record;
  if (rec) {
    const tally = Object.entries(rec.byElo).map(([e, v]) => `Elo ${e}: ${v.w} won, ${v.d} drawn, ${v.l} lost`).join("; ");
    if (tally) lines.push(`Record: ${tally}. Win streak ${rec.streak}, best ${rec.best}.`);
    if (rec.puzzleDays.length) lines.push(`Daily puzzle streak: ${puzzleStreak(rec.puzzleDays, opts?.today ?? todayIn(opts?.timezone ?? "UTC"))} days.`);
  }
  return lines.join("\n");
}

// A custom widget (lib/customWidgets.ts) is read through the summary it
// publishes about itself; its storage is its own business.
async function readCustom(userId: string, id: string, title: string): Promise<string> {
  const summary = (await read(userId, `ext-summary-${id}`))?.trim();
  return summary ? `${title} (a custom widget, in its own words):\n${summary}` : `${title} is a custom widget that has not published a summary.`;
}

// ── Entry point ──────────────────────────────────────────────────────────────

// The user's local day/zone, relayed by the chat client so date-anchored
// widgets (calendar) read the same "today" the user sees.
export type ReadOpts = { today?: string; timezone?: string };

export async function readWidgetData(userId: string, id: string, type: string, title: string, opts?: ReadOpts): Promise<string> {
  try {
    switch (type) {
      case "notebook": return await readNotebook(userId, id, title);
      case "text":     return await readText(userId, id, title);
      case "todo":     return await readTodo(userId, id, title);
      case "weather":  return await readWeather(userId, id, title);
      case "calendar": return await readCalendar(userId, id, title, opts);
      case "schedule": return await readSchedule(userId, id, title);
      case "tracker":  return await readTracker(userId, id, title);
      case "rhythm":   return await readRhythm(userId, id, title, opts);
      case "upkeep":   return await readUpkeep(userId, id, title);
      case "deficit":  return await readDeficit(userId, id, title, opts);
      case "bookmarks": return await readBookmarks(userId, id, title);
      case "chess":    return await readChess(userId, id, title, opts);
      case "f1":       return await readF1(userId, title, opts);
      case "rss":      return await readRss(userId, id, title);
      case "reddit":   return await readReddit(userId, id, title);
      case "youtube":  return await readYoutube(userId, id, title);
      case "arxiv":    return await readArxiv(userId, id, title);
      case "hf":       return await readHf(userId, id, title);
      case "ext":      return await readCustom(userId, id, title);
      default:         return `Widget type "${type}" has no readable data.`;
    }
  } catch (err) {
    return `Could not read this widget: ${String(err instanceof Error ? err.message : err)}`;
  }
}
