import { relayErrorReport } from "@/server/modules/app-errors/relay-error-report";

export const maxDuration = 30;

/**
 * The mobile app's error reports. Its Sentry DSN is
 * `https://<key>@gipiti.ru/api/v1/app-errors/<project>`, so the SDK posts here,
 * with a trailing slash (`lib/http/trailing-slash-redirect.ts`). Not part of the
 * oRPC contract: the body is Sentry's envelope.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ projectId: string }> }
): Promise<Response> {
  const { projectId } = await params;

  return relayErrorReport(request, projectId);
}
