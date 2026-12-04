"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { fetchCrDiagramImage, type DiagramImageVariant } from "@/lib/api/change-requests";
import type { CrLocation } from "@/types/change-request";
import type { OriginalDiagramKind } from "@/types/spine";
import type { CrChat } from "../../hooks/mode1/useCrChat";
import { diagramLocationTitle, replacedDiagrams, type ReplacedDiagram } from "./OriginalDiagramChange";

const btn = "px-3 py-1 rounded-control text-body font-bold disabled:opacity-50 cursor-pointer";

export type ImageState = { status: "loading" } | { status: "ready"; urls: string[] } | { status: "error" };

/**
 * Ảnh của một vị trí sơ đồ gốc (#23a): `original` = ảnh gốc của file, `after` = sơ đồ FlintFlow vẽ từ dữ liệu sau CR (use case
 * tách theo feature ⇒ nhiều phần, lấy đủ). Object URL được thu hồi khi đổi / gỡ.
 */
export function useDiagramImage(
  projectId: string,
  crId: string,
  locationId: string,
  kind: OriginalDiagramKind,
  owner: string | null,
  variant: DiagramImageVariant,
  version: string,
  slot: string | null,
  skip = false
): ImageState {
  const [state, setState] = useState<{ key: string; value: ImageState }>({ key: "", value: { status: "loading" } });
  const key = [projectId, crId, locationId, kind, owner, variant, version, slot ?? ""].join("|");
  useEffect(() => {
    // Chỗ hình mới do CR thêm chưa có ảnh gốc ⇒ không tải
    if (skip) return;
    let cancelled = false;
    const urls: string[] = [];
    const load = async () => {
      try {
        const first = await fetchCrDiagramImage(projectId, crId, locationId, { kind, owner, variant, part: 0, slot });
        urls.push(first.url);
        for (let part = 1; part < first.parts && !cancelled; part++) {
          urls.push((await fetchCrDiagramImage(projectId, crId, locationId, { kind, owner, variant, part, slot })).url);
        }
        if (!cancelled) setState({ key, value: { status: "ready", urls: [...urls] } });
      } catch {
        if (!cancelled) setState({ key, value: { status: "error" } });
      }
    };
    void load();
    return () => {
      cancelled = true;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [key, projectId, crId, locationId, kind, owner, variant, slot, skip]);
  return state.key === key ? state.value : { status: "loading" };
}

export function DiagramImage({ label, state, alt }: { label: ReactNode; state: ImageState; alt: string }) {
  const t = useTranslations("mode1.originalDiagram.group");
  return (
    <figure className="flex flex-col gap-1 min-w-0">
      <figcaption className="text-caption font-bold text-on-surface-muted">{label}</figcaption>
      <div className="rounded-inner bg-surface-container-lowest p-1.5 min-h-[120px] flex flex-col items-center justify-center gap-1.5">
        {state.status === "loading" && <span className="text-caption text-on-surface-muted">{t("loading")}</span>}
        {state.status === "error" && <span className="text-caption text-on-surface-muted text-center px-2">{t("imageFailed")}</span>}
        {state.status === "ready" &&
          state.urls.map((url, i) => (
            // eslint-disable-next-line @next/next/no-img-element -- object URL của ảnh tải bằng token, next/image không tối ưu được
            <img key={url} src={url} alt={state.urls.length > 1 ? `${alt} (${i + 1}/${state.urls.length})` : alt} className="max-h-[260px] w-full object-contain" />
          ))}
      </div>
    </figure>
  );
}

/** Một hình gốc sẽ bị thay: ảnh gốc ↔ sơ đồ FlintFlow sau CR, cạnh nhau. */
function DiagramCompare({ projectId, crId, loc, kind, ownerId, caption, slot = null, added = false }: { projectId: string; crId: string; loc: CrLocation; kind: OriginalDiagramKind; ownerId: string | null; caption: string; slot?: string | null; added?: boolean }) {
  const t = useTranslations("mode1.originalDiagram");
  const tg = useTranslations("mode1.originalDiagram.group");
  // Đề xuất đổi (vd sau "Xét lại") ⇒ vẽ lại hình sau CR
  const version = loc.proposal?.new_text ?? "";
  const original = useDiagramImage(projectId, crId, loc.location_id, kind, ownerId, "original", "", slot, added);
  const after = useDiagramImage(projectId, crId, loc.location_id, kind, ownerId, "after", version, slot);
  const name = t(`kinds.${kind}`);
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-body text-on-surface">
        {name}
        {caption ? <span className="text-on-surface-muted">{t("caption", { caption })}</span> : null}
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {added ? null : <DiagramImage label={tg("before")} state={original} alt={tg("beforeAlt", { name })} />}
        <DiagramImage label={tg("after")} state={after} alt={tg("afterAlt", { name })} />
      </div>
    </div>
  );
}

/**
 * Khối import cũ (chưa có `slot`) có thể giữ nhiều hình gốc cùng loại và cùng chủ, mà BE chỉ trả ảnh của khối đầu tiên khớp
 * (loại, chủ) ⇒ gộp thành một thẻ, nối chú thích. Hình đã có `slot` (mỗi hình một chỗ) giữ nguyên, mỗi chỗ một thẻ.
 */
const uniqueDiagrams = (diagrams: ReplacedDiagram[]): ReplacedDiagram[] => {
  const merged = new Map<string, ReplacedDiagram>();
  const out: ReplacedDiagram[] = [];
  for (const d of diagrams) {
    if (d.slot) {
      out.push(d);
      continue;
    }
    const key = `${d.kind}@${d.ownerId ?? ""}`;
    const seen = merged.get(key);
    if (!seen) {
      merged.set(key, d);
      out.push(d);
    } else if (d.caption && !seen.caption.split(", ").includes(d.caption)) {
      const joined = { ...seen, caption: seen.caption ? `${seen.caption}, ${d.caption}` : d.caption };
      merged.set(key, joined);
      out[out.indexOf(seen)] = joined;
    }
  }
  return out;
};

/**
 * Các hình gốc mà change request làm lệch, gộp một khối thay cho mỗi hình một thẻ chỉ có chữ: mỗi hình có ảnh gốc và sơ đồ
 * FlintFlow vẽ từ dữ liệu sau CR để so, nút Thay / Giữ từng chỗ và "Thay tất cả / Giữ tất cả". Giữ hình gốc ⇒ BE ghi nhận lúc
 * ghi CR, không bị hỏi lại tới khi dữ liệu đổi tiếp.
 */
export default function OriginalDiagramGroup({ projectId, locations, chat }: { projectId: string; locations: CrLocation[]; chat: CrChat }) {
  const t = useTranslations("mode1.originalDiagram.group");
  const tDiagram = useTranslations("mode1.originalDiagram");
  const crId = chat.detail?.change_request.cr_id;
  if (!crId || !locations.length) return null;
  const busy = chat.busy !== null;
  const pending = locations.filter((l) => !chat.isAccepted(l));
  return (
    <section aria-label={t("aria")} className="rounded-control bg-primary-soft p-3 flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <p className="font-bold text-primary-hover">{t("title", { count: locations.length })}</p>
        <p className="text-caption text-on-surface-variant">{t("hint")}</p>
      </div>
      {locations.map((loc) => {
        const accepted = chat.isAccepted(loc);
        return (
          <article key={loc.location_id} id={`cr-loc-${loc.location_id}`} className="scroll-mt-4 flex flex-col gap-2" aria-label={diagramLocationTitle(loc, tDiagram)}>
            {uniqueDiagrams(replacedDiagrams(loc)).map((d) => (
              <DiagramCompare key={d.slot ?? `${d.kind}@${d.ownerId ?? ""}`} projectId={projectId} crId={crId} loc={loc} kind={d.kind} ownerId={d.ownerId} caption={d.caption} slot={d.slot} added={d.added} />
            ))}
            {accepted ? (
              <span className="self-start px-2 py-0.5 rounded-full bg-success text-on-primary text-caption font-bold">{t("replaced")}</span>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                <button type="button" disabled={busy} onClick={() => chat.accept(loc)} className={`${btn} bg-success text-on-primary`}>
                  {t("replace")}
                </button>
                <button type="button" disabled={busy} onClick={() => chat.reject(loc)} className={`${btn} bg-surface-container-lowest text-on-surface`}>
                  {t("keep")}
                </button>
              </div>
            )}
          </article>
        );
      })}
      {pending.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" disabled={busy} onClick={() => chat.acceptMany(pending)} className={`${btn} bg-success text-on-primary`}>
            {t("replaceAll", { count: pending.length })}
          </button>
          <button type="button" disabled={busy} onClick={() => chat.rejectMany(pending)} className={`${btn} bg-surface-container-lowest text-on-surface`}>
            {t("keepAll")}
          </button>
        </div>
      )}
    </section>
  );
}
