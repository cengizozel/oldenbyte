import SettingsPage from "@/components/settings/SettingsPage";
import { CATEGORIES } from "@/components/settings/registry";

// /settings and one page per category (/settings/<id>), known ahead so the
// app bundle can carry them as files.
export const dynamicParams = false;
export function generateStaticParams() {
  return [{ section: [] }, ...CATEGORIES.map(c => ({ section: [c.id] }))];
}

export const metadata = { title: "Settings · oldenbyte" };

export default async function Page({ params }: { params: Promise<{ section?: string[] }> }) {
  const { section } = await params;
  return <SettingsPage section={section?.[0]} />;
}
