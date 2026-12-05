"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { hasSession } from "@/lib/api/token-store";
import { ButtonLink } from "./ui";

const subscribe = () => () => {};

/**
 * CTA của một gói. Gói trả phí: đã đăng nhập ⇒ `/home/billing` (nơi Lead nâng gói), chưa ⇒ `/register`.
 * Dấu hiệu "có phiên" đọc ở client (`hasSession`); lúc SSR / hydrate coi là chưa đăng nhập để HTML khớp.
 */
export default function PlanCta({ paid, variant, children }: { paid: boolean; variant: "primary" | "inverse"; children: ReactNode }) {
  const signedIn = useSyncExternalStore(subscribe, hasSession, () => false);
  return (
    <ButtonLink href={paid && signedIn ? "/home/billing" : "/register"} variant={variant} className="mt-8 w-full">
      {children}
    </ButtonLink>
  );
}
