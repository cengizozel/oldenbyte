# Bookmarks Widget

A board of your favourite links, each shown as a site favicon tile (with a coloured letter-tile fallback, or a custom emoji/image override). Renders in one of four views.

## Storage Keys

| Key | Value |
|---|---|
| `bookmarks-config-{id}` | JSON: `{ bookmarks: Bookmark[], view, iconSize? }` |

- `bookmarks` - ordered array of links `{ id, url, name, icon?, hidden? }` and section headers `{ id, kind: "section", name, url: "" }`. The links after a header, up to the next one, belong to that section; links before the first header have no section. Sections live in the same list so that moving a link between sections is a plain drag, and writers that only append links (the browser extension) keep working: their links land in the last section.
  - `url` - the link target; a value without a scheme gets `https://` prepended. The favicon is derived from it: https links keep their origin (including the port, so several services on one host get their own icons), plain http is upgraded to `https://<domain>` so the favicon is never mixed content.
  - `name` - display label (falls back to the domain).
  - `icon` - optional override: an emoji, or a custom image URL (used instead of the favicon).
  - `hidden` - kept in the list but not shown on the widget.
- `view` - `"icon"` (tiles only), `"grid"` (tiles with names), `"row"` (icon + name rows), or `"name"` (compact name-only list).
- `iconSize` - tile size in px for the icon and grid views (28 to 80 in steps of 8, default 44), changed with the header's minus/plus buttons.

## Behaviour

- Favicons load straight from each link's site in the browser; on failure a tinted letter tile is shown. An emoji or image `icon` overrides the favicon.
- With sections, each shows its name over its links, in every view. In the tile views all sections share the same columns (`auto-fill`, centered), so tiles line up from one section to the next; a section whose links are all hidden is left out. Without sections the tiles spread evenly as before (`auto-fit`, `space-evenly`).
- The header holds the view toggle and, in the tile views, the icon size buttons.
- The pencil flips to the settings card, where links are added, edited, removed, hidden or shown, and reordered by dragging (rows shift out of the way while dragging; the move commits on drop). **Add section** puts a new section on top; drag links below it to fill it. Removing a section keeps its links, which then belong to the section above. A section saved without a name is called "Section".
- No server API: links open directly and favicons are fetched client-side.

(component: `components/BookmarksWidget.tsx`)
