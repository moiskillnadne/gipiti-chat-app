import { notFound, redirect } from "next/navigation";

import { MemoryScreen } from "@/components/memory/memory-screen";
import { readMemorySelection } from "@/components/memory/model/scope";
import { isValidUUID } from "@/lib/utils";
import { auth } from "@/server/modules/auth/next-auth";

import { checkMemoryFlag } from "./_lib/check-memory-flag";
import { loadMemoryPageData } from "./_lib/load-memory-page-data";

export default async function MemoryPage({
  searchParams,
}: {
  searchParams: Promise<{
    project?: string | string[];
    scope?: string | string[];
  }>;
}) {
  const session = await auth();

  if (!session?.user?.id) {
    redirect("/login");
  }
  if (!(await checkMemoryFlag())) {
    notFound();
  }

  const selection = readMemorySelection(await searchParams);
  if (
    !selection ||
    (selection.projectId !== null && !isValidUUID(selection.projectId))
  ) {
    notFound();
  }
  const data = await loadMemoryPageData(selection.projectId);

  return (
    <MemoryScreen
      initial={data}
      now={new Date().toISOString()}
      selection={selection}
    />
  );
}
