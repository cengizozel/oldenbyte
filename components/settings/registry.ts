// The categories of the settings page and what search finds in each
// (docs/settings.md). A category's id is its address: /settings/<id>.
import { Database, Keyboard, LayoutGrid, MonitorSmartphone, Palette, Puzzle, Server, Settings2, Smartphone, UserRound, type LucideIcon } from "lucide-react";
import type { Me } from "./state";

export type Category = {
  id: string;
  label: string;
  hint: string; // one line under it in the phone list
  icon: LucideIcon;
  show?: (me: Me | null) => boolean;
};

export const CATEGORIES: Category[] = [
  { id: "general", label: "General", hint: "Language and timezone", icon: Settings2 },
  { id: "appearance", label: "Appearance", hint: "Theme and glow", icon: Palette },
  { id: "dashboards", label: "Dashboards", hint: "Rename, reorder, add, preload", icon: LayoutGrid },
  { id: "keyboard", label: "Keyboard", hint: "Shortcuts and their timing", icon: Keyboard },
  { id: "phone", label: "Phone", hint: "The jump button", icon: Smartphone },
  { id: "widgets", label: "Widgets", hint: "Custom widgets and what they may do", icon: Puzzle },
  // Phones and computers signed in to this account: a server's alone.
  { id: "devices", label: "Devices", hint: "Signed-in phones and computers", icon: MonitorSmartphone, show: me => !me?.local && !me?.device },
  { id: "data", label: "Your data", hint: "Storage, export and import", icon: Database },
  { id: "account", label: "Account", hint: "Name, password, signing out", icon: UserRound },
  // Users and registration: for a server's admins, and the desktop app's own server.
  { id: "server", label: "Server", hint: "Users, registration, limits", icon: Server, show: me => me?.role === "admin" && !me?.device },
];

export const visibleCategories = (me: Me | null) => CATEGORIES.filter(c => !c.show || c.show(me));

// What search finds: each setting's name as it reads on the page (which is
// also its address there), with a few other words people use for it.
export const SEARCH: { cat: string; label: string; words?: string }[] = [
  { cat: "general", label: "Language" },
  { cat: "general", label: "Timezone", words: "time zone clock date" },
  { cat: "appearance", label: "Theme", words: "dark light grey mode color" },
  { cat: "appearance", label: "Glow", words: "halo shadow" },
  { cat: "dashboards", label: "Your dashboards", words: "rename reorder delete add new order" },
  { cat: "dashboards", label: "Preload dashboards", words: "speed fast switching" },
  { cat: "dashboards", label: "Demo mode", words: "sample preview" },
  { cat: "keyboard", label: "Shortcuts", words: "keys leader hotkeys" },
  { cat: "keyboard", label: "Time to answer", words: "timeout seconds" },
  { cat: "keyboard", label: "Widget numbers", words: "badges" },
  { cat: "keyboard", label: "Target mark", words: "ring focus" },
  { cat: "keyboard", label: "Mark stays for" },
  { cat: "keyboard", label: "Target logo" },
  { cat: "keyboard", label: "Tabs" },
  { cat: "keyboard", label: "Hold to keep going" },
  { cat: "keyboard", label: "Repeat keys" },
  { cat: "keyboard", label: "Repeat window" },
  { cat: "phone", label: "Jump button", words: "floating overview mobile" },
  { cat: "widgets", label: "Custom widgets", words: "upload install community elevated" },
  { cat: "devices", label: "Devices", words: "phone app sign out tokens" },
  { cat: "data", label: "Your data", words: "storage export import backup download caches leftovers" },
  { cat: "account", label: "Account", words: "password log out sign out username" },
  { cat: "server", label: "Users", words: "accounts members admin temporary password delete" },
  { cat: "server", label: "Registration", words: "sign-ups invite code" },
  { cat: "server", label: "For everyone", words: "feed cache storage limit quota twitch server" },
];
