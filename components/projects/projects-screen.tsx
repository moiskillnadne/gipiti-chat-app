"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import type { ProjectDto } from "@/client/shared/api/types";
import { useTranslations } from "@/lib/i18n/translate";

import { focusProject } from "./hooks/focus-project";
import { useProjectActions } from "./hooks/use-project-actions";
import { useProjectDialogs } from "./hooks/use-project-dialogs";
import {
  useActiveProjects,
  useArchivedProjects,
} from "./hooks/use-projects-data";
import { useSortOrder } from "./hooks/use-sort-order";
import { ArchiveView } from "./list/archive-view";
import { EmptyState } from "./list/empty-state";
import { ListView } from "./list/list-view";
import { ListSkeleton, LoadError } from "./list/load-states";
import { PageChrome } from "./list/page-chrome";
import type { RowHandlers } from "./list/row-actions";
import { CreateProjectDialog } from "./sheets/create-project-dialog";
import { DeleteProjectDialog } from "./sheets/delete-project-dialog";
import { EditProjectDialog } from "./sheets/edit-project-dialog";

/** The redesigned projects section: the list, its archive and their dialogs. */
export function ProjectsScreen() {
  const t = useTranslations("projects.redesign");
  const tErrors = useTranslations("errors");
  const searchParams = useSearchParams();
  const isArchiveView = searchParams.get("view") === "archive";
  const isCreateRequested = searchParams.get("create") === "1";
  const active = useActiveProjects();
  const archived = useArchivedProjects();
  const actions = useProjectActions();
  const [sortOrder, setSortOrder] = useSortOrder();
  const { dialog, returnFocusRef, openDialog, closeDialog } =
    useProjectDialogs();

  const [announcement, setAnnouncement] = useState("");

  // The composer's picker links here; the query goes, so Back does not reopen.
  useEffect(() => {
    if (isCreateRequested) {
      openDialog({ kind: "create", template: "empty" }, null);
      window.history.replaceState(null, "", "/projects");
    }
  }, [isCreateRequested, openDialog]);

  const handlers: RowHandlers = {
    onTogglePin: (project) => {
      const announced = t(project.pinned ? "unpinned" : "pinned", {
        name: project.name,
      });
      actions.togglePin(project);
      setAnnouncement(announced);
      focusProject(project.id);
    },
    onArchive: (project) => {
      actions.archive(project);
      focusProject(project.id);
    },
    onRestore: (project) => {
      actions.restore(project);
      focusProject(project.id);
    },
    onRename: (project, returnFocusTo) =>
      openDialog({ kind: "edit", project }, returnFocusTo),
    onDelete: (project, returnFocusTo) =>
      openDialog({ kind: "delete", project }, returnFocusTo),
  };
  const deleteProject = async (project: ProjectDto): Promise<void> => {
    if (await actions.remove(project)) {
      focusProject(project.id);
    }
  };

  const renderView = () => {
    if (isArchiveView) {
      return (
        <ArchiveView
          handlers={handlers}
          hasError={Boolean(archived.error)}
          onRetry={() => archived.mutate()}
          projects={archived.data}
        />
      );
    }
    if (!active.data) {
      return (
        <PageChrome title={t("title")}>
          {active.error ? (
            <LoadError
              message={tErrors("api.projectsLoadFailed")}
              onRetry={() => active.mutate()}
            />
          ) : (
            <ListSkeleton />
          )}
        </PageChrome>
      );
    }
    if (active.data.length === 0) {
      return (
        <EmptyState
          archivedCount={archived.data?.length ?? 0}
          onCreate={(returnFocusTo, template) =>
            openDialog(
              { kind: "create", template: template ?? "empty" },
              returnFocusTo
            )
          }
        />
      );
    }

    return (
      <ListView
        archivedProjects={archived.data ?? []}
        handlers={handlers}
        onCreate={(returnFocusTo) =>
          openDialog({ kind: "create", template: "empty" }, returnFocusTo)
        }
        onSortOrderChange={setSortOrder}
        projects={active.data}
        sortOrder={sortOrder}
      />
    );
  };

  return (
    <>
      {renderView()}
      <output aria-live="polite" className="sr-only">
        {announcement}
      </output>
      {dialog?.kind === "create" ? (
        <CreateProjectDialog
          initialTemplate={dialog.template}
          onClose={closeDialog}
          returnFocusRef={returnFocusRef}
        />
      ) : null}
      {dialog?.kind === "edit" ? (
        <EditProjectDialog
          onClose={closeDialog}
          onSave={actions.saveDetails}
          project={dialog.project}
          returnFocusRef={returnFocusRef}
        />
      ) : null}
      {dialog?.kind === "delete" ? (
        <DeleteProjectDialog
          onClose={closeDialog}
          onConfirm={deleteProject}
          project={dialog.project}
          returnFocusRef={returnFocusRef}
        />
      ) : null}
    </>
  );
}
