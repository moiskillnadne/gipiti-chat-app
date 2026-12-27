import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { readMemorySelection } from "@/components/memory/model/scope";
import { getTranslations } from "@/lib/i18n/translate";
import { isValidUUID } from "@/lib/utils";

import { requireAccountAccess } from "../_lib/require-account-access";
import { MemoryView } from "./_components/memory-view";
import { ProjectListView } from "./_components/project-list-view";
import { checkMemoryFlag } from "./_lib/check-memory-flag";
import { loadMemoryPageData } from "./_lib/load-memory-page-data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("memory");

  return { title: t("title") };
}

type AccountMemoryPageProps = {
  searchParams: Promise<{
    project?: string | string[];
    view?: string | string[];
  }>;
};

export default async function AccountMemoryPage({
  searchParams,
}: AccountMemoryPageProps) {
  await requireAccountAccess();
  if (!(await checkMemoryFlag())) {
    notFound();
  }

  const selection = readMemorySelection(await searchParams);
  if (
    !selection ||
    (selection.view === "project" && !isValidUUID(selection.projectId))
  ) {
    notFound();
  }
  const data = await loadMemoryPageData(selection.projectId);

  if (selection.view === "projects") {
    return <ProjectListView initial={data} />;
  }

  return (
    <MemoryView
      initial={data}
      // Another memory is another screen: its drafts and toast do not follow.
      key={selection.projectId ?? "account"}
      now={new Date().toISOString()}
      projectId={selection.projectId}
    />
  );
}
