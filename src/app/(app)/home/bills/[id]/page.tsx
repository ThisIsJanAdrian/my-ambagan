"use client";

import { useParams, useRouter } from "next/navigation";
import { useShell } from "@/app/(app)/shell";
import { BillDetail } from "@/app/(app)/home/bill-detail";
import { HOME } from "@/app/(app)/home/copy";
import { useUi } from "@/app/ui";

export default function BillPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { toast } = useUi();
  const { ctx } = useShell();
  if (!ctx) return null;
  // Back to wherever the Bill was opened from; a Bill opened straight from a link has nothing behind it, so go to Home.
  const close = () => (window.history.length > 1 ? router.back() : router.replace("/home"));
  return (
    <BillDetail
      billId={Number(id)}
      ctx={ctx}
      onClose={close}
      onVoided={() => {
        close();
        toast(HOME.billVoided);
        ctx.refresh();
      }}
    />
  );
}
