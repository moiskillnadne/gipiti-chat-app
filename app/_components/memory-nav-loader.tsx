import { checkMemoryFlag } from "@/app/(chat)/memory/_lib/check-memory-flag";
import { MemoryNavItem } from "@/components/memory/memory-nav-item";

// Lives in `app/` rather than `components/` because it value-imports server
// code, which client-side folders may not do.
export async function MemoryNavLoader() {
  return (await checkMemoryFlag()) ? <MemoryNavItem /> : null;
}
