import { AnalyticsIdentity } from "@/components/analytics/analytics-identity";
import { readAnalyticsFlags } from "@/server/analytics-flags";

// Lives in `app/` rather than `components/` because it value-imports server
// code, which client-side folders may not do.
export async function AnalyticsIdentityLoader() {
  const flags = await readAnalyticsFlags();

  return <AnalyticsIdentity flags={flags} />;
}
