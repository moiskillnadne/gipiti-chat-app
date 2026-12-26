import { Skeleton } from "@/components/ui/skeleton";

const SKELETON_CLASS = "bg-paper-3 motion-reduce:animate-none";

export function ColumnSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-5">
      <div className="flex flex-col gap-4 px-1">
        <Skeleton className={`h-4 w-24 ${SKELETON_CLASS}`} />
        <Skeleton className={`h-16 w-56 ${SKELETON_CLASS}`} />
        <Skeleton className={`h-2 w-full ${SKELETON_CLASS}`} />
        <Skeleton className={`h-12 w-full ${SKELETON_CLASS}`} />
      </div>
      <Skeleton className={`h-28 w-full rounded-[16px] ${SKELETON_CLASS}`} />
      <Skeleton className={`h-28 w-full rounded-[16px] ${SKELETON_CLASS}`} />
    </div>
  );
}
