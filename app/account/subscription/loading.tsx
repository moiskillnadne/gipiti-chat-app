import { Skeleton } from "@/components/ui/skeleton";

const SKELETON_CLASS = "bg-paper-3 motion-reduce:animate-none";

export default function AccountSubscriptionLoading() {
  return (
    <div aria-hidden className="flex flex-col gap-6">
      <Skeleton className={`h-11 w-full ${SKELETON_CLASS}`} />
      <Skeleton className={`h-20 w-full ${SKELETON_CLASS}`} />
      <Skeleton className={`h-44 w-full rounded-[16px] ${SKELETON_CLASS}`} />
      <Skeleton className={`h-44 w-full rounded-[16px] ${SKELETON_CLASS}`} />
    </div>
  );
}
