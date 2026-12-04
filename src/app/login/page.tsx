"use client";

import { useRouter } from "next/navigation";
import { Auth } from "./auth";

export default function LoginPage() {
  const router = useRouter();
  return <Auth onEnter={() => router.replace("/home")} />;
}
