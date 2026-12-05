"use client";

import { useTranslations } from "next-intl";
import type { CrGroup, CrLocation } from "@/types/change-request";
import Icon from "@/components/ui/Icon";
import { AssumptionsNote } from "./CrMaterials";
import FieldChanges from "./FieldChanges";
import { useMode1Labels } from "./i18n";

interface ChangeGroupPanelProps {
  groups: CrGroup[];
  locations: CrLocation[];
}

function GroupCard({ group, locations }: { group: CrGroup; locations: CrLocation[] }) {
  const { humanizeText, pathLabel, sectionTitle, conclusion } = useMode1Labels();
  const title = humanizeText(group.title);

  return (
    // Phẳng như thẻ vị trí (ProposalCard): nền xám nhạt, không viền
    <article className="bg-surface-container-low rounded-card p-3.5 flex flex-col gap-2" aria-label={title}>
      <h4 className="font-bold text-on-surface text-body">{title}</h4>
      {locations.map((l) => (
        <div key={l.location_id} className="text-body flex flex-col gap-1">
          {/* Hiển thị theo mục của tài liệu; path Spine chỉ để tra (tooltip) */}
          <p className="text-caption text-on-surface-muted" title={l.path}>
            {sectionTitle(l.section_id, l.section_title) || pathLabel(l.path)} · {l.conclusion ? conclusion(l.conclusion) : "-"}
          </p>
          {l.conclusion === "edit" && l.proposal ? (
            <FieldChanges oldText={l.proposal.old_text} newText={l.proposal.new_text} />
          ) : l.proposal?.comment_text ? (
            <p className="flex items-start gap-1.5 text-info">
              <Icon name="info" size={14} className="mt-0.5 shrink-0" />
              <span>{l.proposal.comment_text}</span>
            </p>
          ) : null}
          {l.conclusion !== "not_related" && <AssumptionsNote assumptions={l.proposal?.assumptions} />}
        </div>
      ))}
    </article>
  );
}

/**
 * Danh sách thay đổi đã ghi của một change request, chỉ đọc. Trạng thái CR (đã ghi / đã phát hành / đã từ chối) hiện một lần
 * ở đầu màn; lead không duyệt từng nhóm nên không có nhãn quyết định hay lý do trên từng nhóm.
 */
export default function ChangeGroupPanel({ groups, locations }: ChangeGroupPanelProps) {
  const t = useTranslations("mode1.changeGroups");
  if (groups.length === 0) return null;
  return (
    <section className="flex flex-col gap-2.5">
      <h3 className="font-extrabold text-on-surface text-heading">{t("title", { count: groups.length })}</h3>
      {groups.map((g) => (
        <GroupCard key={g.group_id} group={g} locations={locations.filter((l) => g.location_ids.includes(l.location_id))} />
      ))}
    </section>
  );
}
