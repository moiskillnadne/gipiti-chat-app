import { Skeleton } from "@/components/ui/skeleton";

const ROWS = [1, 2, 3, 4];

export function DaysSkeleton() {
  return (
    <div aria-busy className="flex flex-col gap-2">
      <Skeleton className="mx-4 h-5 w-20" />
      <div className="rounded-[16px] border border-rule bg-card px-4">
        {ROWS.map((key) => (
          <div
            className="flex min-h-[60px] items-center justify-between gap-4 border-rule border-b last:border-b-0"
            key={key}
          >
            <Skeleton className="h-8 w-1/2" />
            <Skeleton className="h-4 w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}
