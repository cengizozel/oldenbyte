# Reddit Widget

Displays top posts from one or more subreddits with per-subreddit time period and post limit controls. Clicking a post title opens an inline detail view with the post body; its image, like the title, links to the post on Reddit.

## Storage Keys

| Key | Value |
|---|---|
| `reddit-widget-{id}` | JSON: `{ subreddits: SubEntry[]; images?: boolean }` |
| `reddit-widget-{id}-v3-{YYYY-MM-DD}-{sub:period:limit,...}` | Daily cache of the combined post list |
| `reddit-redlib` | Address of a Redlib server to read Reddit through, one per account, shared by every Reddit widget (optional) |
| `reddit-api` | JSON `{ clientId, clientSecret }` of a Reddit script app (optional, no longer offered in the settings card; still honored when set) |

`SubEntry` is `{ name: string; limit: number; period: "day" | "week" | "month" | "year" | "all" }`. New subreddits default to 5 posts per `week`. `images` turns on list thumbnails.

The cache key encodes the date and the full configuration, so any change to subreddits, limits, or periods produces a cache miss. On load the widget paints the day cache (if any) and then always refetches. Only a complete result is written to the day cache: a partial one (some subreddits failed) is shown but not cached, and the missing feeds are retried quietly after a minute (up to 3 times).

## Feed Fetching

Posts come from `GET /api/reddit?subreddit=…&period=…&limit=…`. The server has these ways to Reddit, best first:

1. **A Redlib server**, when the account has saved its address in the settings card (Source, setting `reddit-redlib`). [Redlib](https://github.com/redlib-org/redlib) is a self-hosted Reddit front end that keeps its own sign-in to Reddit, with a far larger allowance than anonymous clients get. It must run with `REDLIB_ENABLE_RSS=on`. The server reads `{redlib}/r/{name}/top.rss?t={period}&limit={limit}` (the `.rss?sort=top` form ignores the sort) through its own short queue, and maps Redlib's own addresses back to Reddit's (`/r/...` to reddit.com, `/img/...` to i.redd.it, `/preview/pre/...` to preview.redd.it), so links and images work wherever the dashboard is opened. If Redlib fails, the server falls back to the ways below. The **Test** button (`POST /api/reddit` with `{ redlib }`) reads one post from r/popular. Upstream Redlib images stopped working against Reddit in October 2026 (redlib-org/redlib issue 609); a maintained fork such as `ghcr.io/nachtalb/redlib` works.
2. **The official API**, when the account has saved a Reddit app's client ID and secret in the settings card (setting `reddit-api`, shared by every Reddit widget). Create a "script" app at reddit.com/prefs/apps; the dashboard uses app-only OAuth (`client_credentials`, no Reddit login) against `https://oauth.reddit.com/r/{name}/top.json?t={period}&limit={limit}&raw_json=1`, which allows 100 requests a minute and includes vote counts. Tokens last a day and are cached per client ID. The **Test** button (`POST /api/reddit`) fetches a token with the typed credentials and reports whether Reddit accepted them.
3. **The public RSS feed** otherwise, and as the fallback when an API call fails for any reason other than a rate limit:

```
https://www.reddit.com/r/{name}/top.rss?t={period}&limit={limit}
```

Reddit rate-limits logged-out clients hard (about one request a minute per IP as of October 2026), so the server sends every upstream fetch through one queue that waits for Reddit's own budget headers, keeps a rate-limited subreddit queued for up to 30 minutes, and caches results for the admin feed cache TTL, in memory and in `data/cache/reddit.json` so restarts keep them. The widget retries missing subreddits every minute for up to 30 minutes; the counter shows them as "waiting" rather than failed. See [api.md](../api.md#reddit).

The widget fires one request per subreddit at once, feeds with nothing shown yet going first. Each subreddit paints as it arrives instead of the whole widget waiting for the slowest one. The combined list is sorted newest first by publish date. While loading, or when a feed failed, a counter in the header shows how many subreddits have loaded; tap it for the per-feed breakdown. The refresh button refetches with `refresh=1`.

RSS carries no vote counts, so scores are only shown when the API is configured; Redlib's feeds carry none either.

## Post Detail View

The list and detail views sit side-by-side in a clipped container and slide in/out with a CSS `translate-x` transition. Clicking a post title slides in the detail panel; a back button slides back to the list.

## HTML Sanitization

Reddit RSS includes the post body as entity-encoded HTML inside `<content>`; the server decodes one level and the widget decodes the rest. `sanitizeRedditHtml()`:

1. Decodes HTML entities with `decodeEntities()` from `lib/text.ts`
2. Parses the result with `DOMParser`
3. Finds the `.md` div (Reddit's Markdown-rendered container)
4. Walks the DOM tree, allowing only a safe set of tags: `p`, `em`, `strong`, `b`, `i`, `ol`, `ul`, `li`, `hr`, `a`, `blockquote`, `code`, `pre`, `br`
5. For `<a>` tags, preserves `href` and adds `target="_blank" rel="noopener noreferrer"`
6. Text nodes have `<`, `>`, and `&` escaped before being re-inserted

If the post has no text body (link posts), the sanitizer returns an empty string and a placeholder is shown instead.

## Subreddit Badge and Images

Each post shows a colored `r/{name}` badge and its relative publish time. Badge colors come from `tagColor()` in `lib/colors.ts`, a hash of the subreddit name, so a subreddit keeps its color however the list is ordered.

With **Show post images** on, image posts show a thumbnail next to the title (the feed thumbnail, or the full image when there is none). The detail view always shows the post image when there is one, falling back to the thumbnail if the full image fails.

## Config Migration

On load, the saved config is migrated from two older formats:

- `subreddits` was previously `string[]`: migrated to `SubEntry[]` (5 posts each) using a top-level `period` field as the default (`day` if absent)
- `SubEntry` previously had no `period`: migrated from the top-level `period` field

## Scroll Fades

Both the list panel and the detail panel have independent top/bottom fade overlays tracked via `ResizeObserver` and scroll event listeners.

## Order and filtering

Posts are listed by when they first showed up in the widget ("newest in feed", the default), not by post date: each subreddit's feed is its top posts of the period, so a post that climbs into that list days after it was posted lands on top the day it appears. Its time label still shows its real age. Posts that arrived since your previous visit carry a "new" badge. First-seen times are stored per widget in `reddit-<id>-seen` (the newest 1500) and the previous visit in `reddit-<id>-visit` (`lib/useFirstSeen.ts`); on the very first load each post's own date is used, so the list starts in date order. Settings can switch the order back to post date (`order: "date"`).

Clicking a subreddit name shows only that subreddit; clicking it again, the chip's x in the header, or Escape shows everything again (`lib/useFeedFilter.ts`).
