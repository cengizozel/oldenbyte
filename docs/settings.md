# Settings

The settings live in two places: a quick panel for what is flipped and seen at once, and a settings page for everything.

## The quick panel

The gear in the top bar opens it (`QuickPanel` in `components/TopBar.tsx`). It holds the theme and the glow, "Edit the layout" and demo mode, and at its foot "All settings", which opens the page. It is kept short enough that it never scrolls. On a phone there is no quick panel: the bar at the bottom goes straight to the page.

## The settings page

`/settings`, with one address per category: `/settings/<id>` (`app/settings/[[...section]]/page.tsx`, drawn by `components/settings/SettingsPage.tsx`).

| Category | Id | Holds |
|---|---|---|
| General | `general` | Language (once there is a second one), timezone |
| Appearance | `appearance` | Theme, glow |
| Dashboards | `dashboards` | Edit the layout, the dashboards (rename, reorder, delete, add), preload, demo mode |
| Keyboard | `keyboard` | Shortcuts, their timing, the keys |
| Phone | `phone` | The jump button |
| Widgets | `widgets` | Custom widgets and what elevated ones may do |
| Devices | `devices` | Phones and computers signed in to the account. Not on a device or in the desktop app. |
| Your data | `data` | What is stored, export and import, leftovers, caches |
| Account | `account` | Name, password, signing out |
| Server | `server` | Users, registration, and settings for everyone (feed cache, storage per user, Twitch). For admins only. `/admin` leads here. |

- **Wide screens** (768px and up): the categories in a sidebar, the chosen one beside them, as in a computer's system settings. With no category in the address, the first is shown.
- **Narrow screens**: a list of categories, each opening a screen of its own with a way back to the list, as phone settings do. The bar at the bottom stays.
- **Search** (`SEARCH` in `components/settings/registry.ts`) finds a setting by its name or a few other words for it, in any category. Choosing a result opens its category and marks the setting a moment. Every row has an address on the page made from its name (`settingId` in `components/ui/Field.tsx`), so a new setting is found by adding one line to `SEARCH`.
- **Edit the layout** on the page goes to the dashboard with `/#edit`, which opens editing; inside the phone app the app switches to the Dashboard tab.

## Where the pieces are

- The groups of settings: `components/settings/sections.tsx` (general, appearance, dashboards), and the existing `KeyboardSettings`, `PhoneSettings`, `CustomWidgetsSettings`, `DevicesSettings`, `DataSettings`. Each renders its own sections, so the panel and the page show the same controls.
- The account section and the timezone picker: `components/settings/parts.tsx`. The server's settings: `components/settings/ServerSettings.tsx`.
- The state both places share (theme and glow, preload, timezone, demo, who is signed in): `components/settings/state.ts`. A change made in one place shows in the other at once.
- On the page every section is a card of rows (`SettingsLook` in `components/ui/Field.tsx`); a section with the same title as its category leaves its title out.

## Old addresses

`/#settings`, `/?view=settings` (the phone app's Settings tab before the page) and `/admin` all lead to the page.
