"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// The admin page is now the Server category of the settings (docs/settings.md).
export default function AdminPage() {
  const router = useRouter();
  useEffect(() => { router.replace("/settings/server"); }, [router]);
  return null;
}
