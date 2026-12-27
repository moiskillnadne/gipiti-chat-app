import { checkMemoryFlag } from "@/app/account/memory/_lib/check-memory-flag";
import { MemoryFlagMarker } from "@/components/memory/memory-flag-marker";

// Lives in `app/` rather than `components/` because it value-imports server
// code, which client-side folders may not do.
export async function MemoryFlagLoader() {
  return (await checkMemoryFlag()) ? <MemoryFlagMarker /> : null;
}
