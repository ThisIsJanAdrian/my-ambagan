"use client";

import { useEffect, type ReactNode } from "react";
import { UiProvider } from "@/app/ui";

/** Toast and banner for every page, and the keyboard-only focus ring. */
export function Providers({ children }: { children: ReactNode }) {
  useEffect(() => {
    const root = document.documentElement;
    const key = (e: KeyboardEvent) => e.key === "Tab" && root.setAttribute("data-kbd", "");
    const pointer = () => root.removeAttribute("data-kbd");
    addEventListener("keydown", key);
    addEventListener("pointerdown", pointer);
    return () => {
      removeEventListener("keydown", key);
      removeEventListener("pointerdown", pointer);
    };
  }, []);
  return <UiProvider>{children}</UiProvider>;
}
