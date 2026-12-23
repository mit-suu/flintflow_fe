"use client";

import { useTranslations } from "next-intl";
import { AiWaitLine } from "@/components/ui/ai-activity";
import { shortenFileName } from "@/lib/file-name";
import type { ReferenceReading } from "../hooks/useReferenceReading";

/** Dòng chờ khi AI đọc tài liệu tham khảo: một tệp ⇒ tên tệp; nhiều tệp ⇒ số đã xong; không rõ ⇒ nói chung. */
export default function ReferenceReadingLine({ reading }: { reading: ReferenceReading }) {
  const t = useTranslations("workspace.referenceReading");
  const label = reading.fileName
    ? t("one", { name: shortenFileName(reading.fileName) })
    : reading.total
      ? t("many", { total: reading.total, done: reading.done })
      : t("generic");
  return <AiWaitLine label={label} title={reading.fileName ?? undefined} kind="reference" />;
}
