import { createBrowserClient } from "@supabase/ssr";

const configured = process.env.NEXT_PUBLIC_SUPABASE_URL!;

/**
 * The local Supabase URL says 127.0.0.1, which on a phone opening the app over the network is the phone itself.
 * When the page was loaded from another host (e.g. the PC's LAN address), talk to Supabase on that same host.
 */
function apiUrl(): string {
  if (typeof window === "undefined") return configured;
  const url = new URL(configured);
  if (["127.0.0.1", "localhost"].includes(url.hostname)) url.hostname = window.location.hostname;
  return url.toString().replace(/\/$/, "");
}

export const supabase = createBrowserClient(apiUrl(), process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
