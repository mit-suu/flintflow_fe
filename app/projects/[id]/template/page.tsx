"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import LocaleSwitcher from "@/components/LocaleSwitcher";
import BackLink from "@/components/ui/BackLink";
import PageSkeleton from "@/components/ui/PageSkeleton";
import { fetchOrganization } from "@/lib/api/orgs";
import { getProject } from "@/lib/api/projects";
import { getActiveOrgId } from "@/lib/api/token-store";
import type { OrgRole } from "@/types/organization";
import type { Project } from "@/types/project";
import type { Migration } from "@/types/template-migration";
import { setAppliedNotice } from "../_components/template-migration/applied-notice";
import { readMigrationTarget } from "../_components/template-migration/href";
import TemplateMigrationScreen from "../_components/template-migration/TemplateMigrationScreen";

/**
 * Trang đổi mẫu (`/projects/:id/template`, `template_id` + `version` điền sẵn đích từ thông báo bản mới): trước là popup trên workspace,
 * chật và cuộn lồng nhau ở bước kéo thả ghép mục. Viewer không đổi mẫu được ⇒ về workspace.
 */
export default function TemplateMigrationPage() {
  const projectId = useParams()?.id as string;
  const params = useSearchParams();
  const router = useRouter();
  const t = useTranslations("mode1.templateMigration.page");
  const tm = useTranslations("mode1.templateMigration");
  const [project, setProject] = useState<Project | null>(null);
  const [role, setRole] = useState<OrgRole | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!projectId) return;
    let stale = false;
    void (async () => {
      const loaded = await getProject(projectId)
        .then((res) => res.data ?? null)
        .catch(() => null);
      const orgId = loaded?.organizationId ?? getActiveOrgId();
      // Lỗi đọc vai trò ⇒ coi như chưa biết (BE vẫn chặn Viewer)
      const nextRole = orgId
        ? await fetchOrganization(orgId)
            .then((org) => org.role)
            .catch(() => null)
        : null;
      if (stale) return;
      if (nextRole === "viewer")
        return router.replace(`/projects/${projectId}`);
      setProject(loaded);
      setRole(nextRole);
      setReady(true);
    })();
    return () => {
      stale = true;
    };
  }, [projectId, router]);

  const refreshProject = () => {
    void getProject(projectId)
      .then((res) => res.data && setProject(res.data))
      .catch(() => undefined);
  };

  // Áp dụng xong ⇒ về workspace: mục thiếu + Hoàn tác ở panel Công cụ, câu báo kết quả hiện ở đó một lần
  const applied = (done: Migration) => {
    const untranslated = done.translation_summary?.untranslated ?? 0;
    const sections = done.translation_summary?.sections.map((x) => x.title).join(", ") ?? "";
    // Mẫu chuẩn FlintFlow không có số bản (BE trả 0) ⇒ câu báo không kèm "(bản 0)"
    const notes = [done.to.standard === true ? tm("appliedNoteStandard", { name: done.to.name }) : tm("appliedNote", { name: done.to.name, version: done.to.version })];
    if (untranslated > 0) notes.push(tm("untranslatedNote", { count: untranslated, sections: sections === "" ? "none" : sections }));
    setAppliedNotice(projectId, notes.join(" "));
    router.push(`/projects/${projectId}`);
  };

  const header = (compact = false) => (
    <div className="flex flex-col gap-3 pb-1">
      <div className="flex items-center gap-3">
        <BackLink href={`/projects/${projectId}`} className="shrink-0">
          <span className="max-sm:sr-only">{t("back")}</span>
        </BackLink>
        <LocaleSwitcher className="ml-auto hidden shrink-0 sm:inline-flex" />
      </div>
      {!compact && (
        <div className="flex flex-col gap-0.5">
          <h1 className="text-title font-extrabold text-on-surface">
            {t("title")}
          </h1>
          {project?.name && (
            <p className="text-body text-on-surface-muted">{project.name}</p>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-dvh bg-surface">
      <div className="mx-auto w-full max-w-[1600px] px-6 pt-5 pb-12 sm:px-7">
        {!ready ? (
          <div className="mx-auto flex w-full max-w-[880px] flex-col gap-5">
            {header()}
            <PageSkeleton rows={3} label={t("loading")} />
          </div>
        ) : (
          <TemplateMigrationScreen
            projectId={projectId}
            orgId={
              project ? (project.organizationId ?? getActiveOrgId()) : undefined
            }
            orgRole={role}
            preselect={readMigrationTarget(
              new URLSearchParams(params?.toString() ?? ""),
            )}
            onChanged={refreshProject}
            onApplied={applied}
            currentTemplate={project?.template_current ?? null}
            header={header}
          />
        )}
      </div>
    </div>
  );
}
