"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { DropZone, FileChip } from "@/components/project/create-project-file-slots";
import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import SearchInput from "@/components/ui/SearchInput";
import Skeleton from "@/components/ui/Skeleton";
import FilterSelect from "@/components/ui/FilterSelect";
import { listOrgTemplates, listOrgTemplatesPage } from "@/lib/api/org-library";
import { useDebounce } from "@/lib/hooks/use-debounce";
import { useInfiniteList } from "@/lib/hooks/use-infinite-list";
import { versionFacts } from "@/lib/org-template-version";
import type { OrgTemplateSummary } from "@/types/org-library";
import type { PreviousTemplate, StartMigrationInput, TemplateCurrent } from "@/types/template-migration";
import type { MigrationTargetQuery } from "./href";

/** Một thẻ trắng nổi nhẹ trên nền trang (không viền): mẫu tổ chức là phần chính, mẫu chuẩn + tải file là dòng "Hoặc" ở đáy. */
const CARD = "rounded-card bg-surface-container-lowest p-5 shadow-[0_1px_2px_rgba(25,24,23,0.04),0_8px_24px_rgba(25,24,23,0.05)]";

/** Lối phụ đang mở ngay dưới dòng "Hoặc". */
type Alt = "standard" | "file";

interface TargetPickerProps {
  /** Org của dự án (không phải org đang chọn ở thanh trên). `undefined` = chưa biết (dự án đang tải) ⇒ hiện đang tải, chưa gọi BE. */
  orgId: string | null | undefined;
  /** Lead có thêm "đăng lên thư viện" khi tải file; Analyst chỉ tạo bản riêng của dự án. */
  canPublish: boolean;
  busy: boolean;
  /** Đích điền sẵn từ thông báo bản mới. */
  preselect: MigrationTargetQuery | null;
  /** Mẫu dự án đang theo trước lần đổi gần nhất — lối tắt "quay về". */
  previous: PreviousTemplate | null;
  /** Mẫu trước của lần đổi gần nhất là mẫu chuẩn FlintFlow ⇒ "Quay về mẫu trước" bắt đầu bằng đích `standard`. */
  previousStandard?: boolean;
  /** Mẫu + bản dự án đang theo — không cho chọn lại đúng bản đó (BE trả `409 TEMPLATE_MIGRATION_SAME_TEMPLATE`). */
  current?: Pick<TemplateCurrent, "template_id" | "version"> | null;
  onStart: (input: StartMigrationInput) => void;
}

const publishedVersions = (tpl: OrgTemplateSummary): number[] => tpl.versions.filter((v) => v.status === "published").map((v) => v.version);

/** So khớp không phân biệt dấu / hoa thường (gõ "ngan hang" ra "Ngân hàng"). */
export const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();

const SEARCH_DEBOUNCE_MS = 250;

const usableTemplate = (tpl: OrgTemplateSummary) => publishedVersions(tpl).length > 0;

/**
 * Danh sách đầy đủ của một org - chỉ tải khi cần (mẫu có bản mới từ thông báo phải tìm theo id; ô "Đăng vào" khi Lead đăng file).
 * Gắn theo `orgId` để đổi org không hiện danh sách của org cũ.
 */
interface Loaded {
  orgId: string;
  list: OrgTemplateSummary[];
  failed: boolean;
}

/**
 * Bước 1 — chọn mẫu đích: mẫu của tổ chức (bản bất kỳ, kể cả cũ hơn bản đang theo) hoặc file .docx tải lên.
 * Tổ chức có thể có hàng trăm mẫu ⇒ tải từng trang (cuộn tới cuối thì tải tiếp), tìm ở BE, danh sách cuộn riêng, chọn **một** mẫu (một nút chính ở dưới, không phải mỗi dòng
 * một nút). Tải danh sách lỗi hoặc tổ chức chưa có mẫu ⇒ vẫn còn đường tải file.
 */
export default function TargetPicker({ orgId, canPublish, busy, preselect, previous, previousStandard = false, current = null, onStart }: TargetPickerProps) {
  const t = useTranslations("mode1.templateMigration.picker");
  const nameId = useId();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [query, setQuery] = useState("");
  const search = useDebounce(query.trim(), SEARCH_DEBOUNCE_MS);
  // Vùng cuộn lấy bằng callback ref + state (hook cần phần tử thật để tính `rootMargin`)
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  /** Mẫu đang chọn (giữ cả object để đổi từ khoá tìm không mất lựa chọn); `null` ⇒ theo mẫu có bản mới nếu có. */
  const [picked, setPicked] = useState<OrgTemplateSummary | null>(null);
  const [chosen, setChosen] = useState<Record<string, number>>({});
  /** Lối phụ đang mở (`null` = chỉ danh sách mẫu tổ chức); bấm lại nút đang mở thì đóng. */
  const [alt, setAlt] = useState<Alt | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [publish, setPublish] = useState(false);
  const [name, setName] = useState("");
  /** Đăng thành bản mới của họ mẫu có sẵn (`""` = họ mẫu mới, cần tên). */
  const [familyId, setFamilyId] = useState("");
  /** Ngôn ngữ của mẫu chuẩn FlintFlow; `""` = giữ ngôn ngữ tài liệu hiện tại. */
  const [standardLanguage, setStandardLanguage] = useState<"" | "vi" | "en">("");

  const needFull = !!orgId && (!!preselect || (canPublish && publish));
  useEffect(() => {
    if (!orgId || !needFull) return;
    let cancelled = false;
    listOrgTemplates(orgId)
      .then((list) => !cancelled && setLoaded({ orgId, list, failed: false }))
      .catch(() => !cancelled && setLoaded({ orgId, list: [], failed: true }));
    return () => {
      cancelled = true;
    };
  }, [orgId, needFull]);

  const { items: pageItems, total, loading, loadingMore, error, loadMoreError, retry, sentinelRef } = useInfiniteList<OrgTemplateSummary>({
    fetchPage: (p) => listOrgTemplatesPage(orgId ?? "", { page: p, q: search || undefined, sort: "uses" }),
    key: `${orgId}|${search}`,
    enabled: !!orgId,
    root: scrollEl,
  });

  // `undefined` (dự án đang tải) ⇒ đang tải; `null` (dự án không thuộc org) ⇒ không có mẫu, vẫn tải file được
  const ready = orgId === null || (orgId !== undefined && !loading);
  const loadFailed = ready && orgId !== null && !!error;
  /** Cả danh sách (khi đã tải vì cần) - nguồn của mẫu có bản mới và ô "Đăng vào". */
  const usable = useMemo(() => (orgId && loaded?.orgId === orgId ? loaded.list : []).filter(usableTemplate), [loaded, orgId]);
  /** Mẫu có bản mới (từ thông báo) có thể nằm ngoài trang đầu ⇒ lấy từ danh sách đầy đủ rồi ghim lên đầu. */
  const pinned = preselect ? (usable.find((tpl) => tpl.id === preselect.templateId) ?? null) : null;
  const visible = useMemo(() => {
    const hits = pageItems.filter(usableTemplate);
    return pinned && !search ? [pinned, ...hits.filter((tpl) => tpl.id !== pinned.id)] : hits;
  }, [pageItems, pinned, search]);
  /** Tổ chức không có mẫu dùng được (chưa tìm gì mà vẫn trống). */
  const orgEmpty = ready && !search && visible.length === 0;

  const versionOf = (tpl: OrgTemplateSummary): number => chosen[tpl.id] ?? (preselect?.templateId === tpl.id ? preselect.version : tpl.latest_version);
  const selected = picked ?? pinned;
  const selectedVersion = selected ? versionOf(selected) : null;
  const selectedIsCurrent = !!selected && current?.template_id === selected.id && current.version === selectedVersion;
  const publishNeedsName = canPublish && publish && !familyId && !name.trim();
  const toggleAlt = (next: Alt) => setAlt((cur) => (cur === next ? null : next));

  return (
    <div className="flex flex-col gap-4">
      <p className="text-body text-on-surface-variant leading-relaxed">{t("intro")}</p>

      {previousStandard && !previous && (
        <div className="rounded-card bg-primary-soft p-4 flex flex-wrap items-center gap-3">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-container-lowest text-primary">
            <Icon name="history" size={18} />
          </span>
          <p className="flex-1 min-w-[200px] text-body text-on-surface leading-relaxed">{t("previousStandard")}</p>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => onStart({ kind: "standard" })}>
            {t("usePrevious")}
          </Button>
        </div>
      )}

      {previous && (
        <div className="rounded-card bg-primary-soft p-4 flex flex-wrap items-center gap-3">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-container-lowest text-primary">
            <Icon name="history" size={18} />
          </span>
          <p className="flex-1 min-w-[200px] text-body text-on-surface leading-relaxed">
            {t(previous.visibility === "project" ? "previousPrivate" : "previousNamed", { name: previous.name, version: previous.version })}
          </p>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => onStart({ kind: "template", template_id: previous.template_id, version: previous.version })}>
            {t("usePrevious")}
          </Button>
        </div>
      )}

      <section className={`${CARD} flex flex-col gap-4`} aria-label={t("orgTitle")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <h4 className="text-heading font-extrabold text-on-surface">
              {t("orgTitle")}
              {ready && !orgEmpty && !search && <span className="ml-2 rounded-full bg-surface-container-high px-2 py-0.5 text-caption font-bold text-on-surface-variant tabular-nums">{total}</span>}
            </h4>
          </div>
          {orgId && (search || !orgEmpty) && (
            <SearchInput value={query} onChange={setQuery} label={t("searchLabel")} placeholder={t("searchPlaceholder")} className="w-full sm:w-[320px]" />
          )}
        </div>

        {!ready ? (
          <ul aria-label={t("loading")} className="flex flex-col gap-1.5">
            {Array.from({ length: 5 }, (_, i) => (
              <li key={i}>
                <Skeleton className="h-[60px] w-full" />
              </li>
            ))}
          </ul>
        ) : orgEmpty || loadFailed ? (
          <div className="flex flex-col items-center gap-3 rounded-card bg-surface-container-low px-6 py-8 text-center">
            <span aria-hidden className="grid size-11 place-items-center rounded-full bg-surface-container-lowest text-on-surface-muted">
              <Icon name={loadFailed ? "warning" : "building"} size={20} />
            </span>
            <p className="text-body text-on-surface-variant">{loadFailed ? t("loadFailed") : t("orgEmpty")}</p>
          </div>
        ) : visible.length === 0 ? (
          <p className="rounded-card bg-surface-container-low px-4 py-5 text-body text-on-surface-muted">{t("noMatch", { query: query.trim() })}</p>
        ) : (
          // Vùng cuộn riêng: hàng trăm mẫu không đẩy phần tải file và nút chính xuống tận đáy
          <div ref={setScrollEl} role="radiogroup" aria-label={t("orgTitle")} className="max-h-[min(46vh,440px)] overflow-y-auto ff-scroll -mr-3 flex flex-col gap-1.5">
            {visible.map((tpl) => {
              const isSelected = tpl.id === selected?.id;
              const version = versionOf(tpl);
              const isCurrentFamily = current?.template_id === tpl.id;
              const hasNew = preselect?.templateId === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  disabled={busy}
                  onClick={() => setPicked(tpl)}
                  className={`w-full text-left flex items-center gap-3 rounded-control px-3.5 py-3 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed ${
                    isSelected ? "bg-primary-soft" : "bg-surface-container-low hover:bg-surface-container"
                  }`}
                >
                  <span
                    aria-hidden
                    className={`shrink-0 w-4 h-4 rounded-full flex items-center justify-center ${isSelected ? "bg-primary" : "bg-surface-container-lowest ring-1 ring-inset ring-on-surface-muted/40"}`}
                  >
                    {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-on-primary" />}
                  </span>
                  <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-body font-semibold text-on-surface line-clamp-2 break-words" title={tpl.name}>
                        {tpl.name}
                      </span>
                      {isCurrentFamily && <span className="px-2 py-0.5 rounded-full bg-surface-container-high text-caption font-bold text-on-surface-variant">{t("badgeCurrent")}</span>}
                      {hasNew && <span className="px-2 py-0.5 rounded-full bg-primary text-caption font-bold text-on-primary">{t("badgeNew")}</span>}
                    </span>
                    <span className="text-caption text-on-surface-muted truncate">
                      {t("meta", versionFacts(tpl, version))} · {version === tpl.latest_version ? t("versionLatest", { version }) : t("versionOption", { version })}
                    </span>
                  </span>
                </button>
              );
            })}
            {/* Chạm đáy vùng cuộn ⇒ tải trang sau */}
            <div ref={sentinelRef} aria-hidden className="h-px shrink-0" />
            {loadingMore && (
              <span className="flex justify-center py-2 text-on-surface-muted">
                <Icon name="spinner" size={16} className="animate-spin" />
              </span>
            )}
            {loadMoreError != null && (
              <p className="flex items-center justify-center gap-2 py-2 text-caption text-on-surface-muted">
                {t("loadMoreFailed")}
                <button type="button" onClick={retry} className="font-bold text-primary hover:underline cursor-pointer">
                  {t("retry")}
                </button>
              </p>
            )}
          </div>
        )}

        {/* Một nút chính cho mẫu đang chọn; nhiều bản thì chọn bản ngay cạnh */}
        {ready && !orgEmpty && !loadFailed && (
          <div className="flex flex-wrap items-center gap-3 rounded-card bg-surface-container-lowest pt-1">
            <p className="flex-1 min-w-[200px] text-caption text-on-surface-variant" aria-live="polite">
              {selected ? (selectedIsCurrent ? t("isCurrent") : t("selectedLabel", { name: selected.name })) : t("pickHint")}
            </p>
            {selected && publishedVersions(selected).length > 1 && (
              <span className="flex items-center gap-2 text-caption font-bold text-on-surface-medium">
                {t("versionPick")}
                <FilterSelect
                  label={t("versionLabel", { name: selected.name })}
                  labelMode="value"
                  portal
                  disabled={busy}
                  value={String(selectedVersion ?? "")}
                  options={publishedVersions(selected).map((v) => ({ value: String(v), label: v === selected.latest_version ? t("versionLatest", { version: v }) : t("versionOption", { version: v }) }))}
                  onChange={(v) => setChosen((prev) => ({ ...prev, [selected.id]: Number(v) }))}
                />
              </span>
            )}
            <Button
              size="sm"
              iconRight="arrow-right"
              disabled={!selected || selectedIsCurrent}
              loading={busy}
              onClick={() => selected && selectedVersion && onStart({ kind: "template", template_id: selected.id, version: selectedVersion })}
              aria-label={selected && selectedVersion ? t("useAria", { name: selected.name, version: selectedVersion }) : undefined}
            >
              {t("use")}
            </Button>
          </div>
        )}
        {/* Lối phụ: mẫu chuẩn FlintFlow (luôn có) và tải file .docx; bấm thì mở ngay tại chỗ, bấm lại thì đóng */}
        <div className="flex flex-wrap items-center gap-2 border-t border-surface-container pt-4">
          <span className="mr-1 text-caption font-bold text-on-surface-muted">{t("or")}</span>
          {(
            [
              { key: "standard", icon: "file-template", label: t("standardTitle") },
              { key: "file", icon: "upload", label: t("fileTitle") },
            ] as const
          ).map((o) => (
            <button
              key={o.key}
              type="button"
              aria-expanded={alt === o.key}
              onClick={() => toggleAlt(o.key)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-control px-3.5 text-body font-semibold cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                alt === o.key ? "bg-primary-fixed text-primary" : "bg-surface-container-low text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
              }`}
            >
              <Icon name={o.icon} size={16} />
              {o.label}
              <Icon name="chevron-down" size={14} className={`transition-transform duration-200 ${alt === o.key ? "rotate-180" : ""}`} />
            </button>
          ))}
        </div>

        {/* Mẫu chuẩn: một hàng gọn - mô tả, ngôn ngữ, nút chọn */}
        {alt === "standard" && (
          <div className="flex flex-wrap items-center gap-3 rounded-card bg-surface-container-low p-4">
            <p className="flex-1 min-w-[240px] text-body text-on-surface-variant leading-relaxed">{t("standardHelp")}</p>
            {/* Nhãn đứng riêng, ô chỉ hiện giá trị (như ô chọn bản của mẫu tổ chức) */}
            <span className="flex items-center gap-2 text-caption font-bold text-on-surface-medium">
              {t("standardLanguage")}
              <FilterSelect
                label={t("standardLanguage")}
                labelMode="value"
                portal
                disabled={busy}
                value={standardLanguage}
                options={[
                  { value: "", label: t("standardLanguageKeep") },
                  { value: "vi", label: t("standardLanguageVi") },
                  { value: "en", label: t("standardLanguageEn") },
                ]}
                onChange={setStandardLanguage}
              />
            </span>
            <Button size="sm" iconRight="arrow-right" loading={busy} disabled={busy} onClick={() => onStart(standardLanguage ? { kind: "standard", language: standardLanguage } : { kind: "standard" })}>
              {t("useStandard")}
            </Button>
          </div>
        )}

        {alt === "file" && (
          <div className="flex flex-col gap-4 rounded-card bg-surface-container-low p-4">
            <p className="text-body text-on-surface-variant leading-relaxed">{canPublish ? t("fileHelpLead") : t("fileHelpAnalyst")}</p>
          {/* Xếp dọc theo thứ tự làm: chọn file → (Lead) đăng thư viện + tên → nút dùng file ở cuối, canh phải */}
          {/* Cùng ô thả file với màn tạo dự án: nền tím nhạt, ô trắng kéo thả hoặc bấm chọn; có file thì thành dòng tên + cỡ + bỏ */}
          <div className="flex flex-col rounded-card bg-primary-soft p-3">
            {file ? (
              <ul>
                <FileChip file={file} icon="file" disabled={busy} onRemove={() => setFile(null)} removeLabel={t("removeFile", { name: file.name })} />
              </ul>
            ) : (
              <DropZone
                label={t("fileLabel")}
                hint={t("fileDropHint")}
                accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                icon="upload"
                disabled={busy}
                onFiles={(files) => setFile(files[0] ?? null)}
              />
            )}
          </div>
          {canPublish && (
            <label className="inline-flex items-center gap-2 self-start text-body font-semibold text-on-surface-variant cursor-pointer">
              <input type="checkbox" checked={publish} disabled={busy} onChange={(e) => setPublish(e.target.checked)} className="cursor-pointer" />
              {t("publish")}
            </label>
          )}
          {canPublish && publish && (
            <div className={`grid gap-3 ${usable.length > 0 && !familyId ? "sm:grid-cols-2" : ""}`}>
              {/* Hai cột chỉ khi có đủ ô "Đăng vào" và ô tên; còn một ô thì rộng hết khung */}
              {usable.length > 0 && (
                <div className="flex flex-col gap-1.5 text-caption font-bold text-on-surface-medium">
                  {t("familyLabel")}
                  <FilterSelect
                    label={t("familyLabel")}
                    labelMode="value"
                    fullWidth
                    align="start"
                    portal
                    disabled={busy}
                    value={familyId}
                    options={[{ value: "", label: t("familyNew") }, ...usable.map((tpl) => ({ value: tpl.id, label: t("familyNext", { name: tpl.name }) }))]}
                    onChange={setFamilyId}
                  />
                </div>
              )}
              {!familyId && (
                <label htmlFor={nameId} className="flex flex-col gap-1.5 text-caption font-bold text-on-surface-medium">
                  {t("nameLabel")}
                  <input
                    id={nameId}
                    value={name}
                    maxLength={120}
                    disabled={busy}
                    onChange={(e) => setName(e.target.value)}
                    className="h-9 w-full rounded-control bg-surface-container-low px-3 text-body font-normal text-on-surface outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </label>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-end gap-3">
            {publishNeedsName && (
              <p className="mr-auto text-caption text-on-surface-muted flex items-center gap-1">
                <Icon name="info" size={14} />
                {t("nameRequired")}
              </p>
            )}
            <Button
              size="sm"
              iconRight="arrow-right"
              disabled={!file || publishNeedsName}
              loading={busy}
              onClick={() => file && onStart({ kind: "file", file, ...(canPublish && publish ? { publish_to_org: true, ...(familyId ? { template_id: familyId } : { name: name.trim() }) } : {}) })}
            >
              {/* Bấm chỉ đọc file + lưu mẫu (đăng thư viện ngay nếu có tích) rồi sang bước xem lại; tài liệu chưa đổi */}
              {canPublish && publish ? t("useFilePublish") : t("useFile")}
            </Button>
          </div>
          </div>
        )}
      </section>
    </div>
  );
}
