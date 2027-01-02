import { z } from "zod";
import { ChatSDKError } from "@/lib/errors";
import { boundedList } from "@/lib/validation/bounded-list";
import { handleRouteError } from "@/server/http/handle-route-error";
import { recordLegacyHit } from "@/server/http/legacy-hit";
import { auth } from "@/server/modules/auth/next-auth";
import { createProject } from "@/server/modules/projects/queries/create-project";
import { deleteProject } from "@/server/modules/projects/queries/delete-project";
import { getProjectsByUserId } from "@/server/modules/projects/queries/get-projects-by-user-id";
import { updateProject } from "@/server/modules/projects/queries/update-project";

const SWATCH_VALUES = ["sw1", "sw2", "sw3", "sw4", "sw5", "sw6"] as const;

const contextEntriesSchema = boundedList(z.string().min(1).max(8000), {
  maxLength: 20,
});

const createSchema = z.object({
  name: z.string().min(1).max(128),
  description: z.string().max(280).nullable().optional(),
  swatch: z.enum(SWATCH_VALUES).nullable().optional(),
  contextEntries: contextEntriesSchema.optional(),
  isDefault: z.boolean().optional(),
});

const updateSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(128).optional(),
  description: z.string().max(280).nullable().optional(),
  swatch: z.enum(SWATCH_VALUES).nullable().optional(),
  contextEntries: contextEntriesSchema.optional(),
  isDefault: z.boolean().optional(),
  pinned: z.boolean().optional(),
});

export async function GET() {
  const session = await auth();

  if (!session?.user?.id) {
    return new ChatSDKError("unauthorized:chat").toResponse();
  }

  recordLegacyHit("GET /api/projects");

  try {
    const projects = await getProjectsByUserId({ userId: session.user.id });
    return Response.json(projects);
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  const session = await auth();

  if (!session?.user?.id) {
    return new ChatSDKError("unauthorized:chat").toResponse();
  }

  recordLegacyHit("POST /api/projects");

  try {
    const json = await request.json();
    const { name, description, swatch, contextEntries, isDefault } =
      createSchema.parse(json);

    const created = await createProject({
      userId: session.user.id,
      name,
      description,
      swatch,
      contextEntries: contextEntries ?? [],
      isDefault,
    });

    return Response.json(created, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return new ChatSDKError(
        "bad_request:api",
        "Invalid project data"
      ).toResponse();
    }
    return handleRouteError(error);
  }
}

export async function PATCH(request: Request) {
  const session = await auth();

  if (!session?.user?.id) {
    return new ChatSDKError("unauthorized:chat").toResponse();
  }

  recordLegacyHit("PATCH /api/projects");

  try {
    const json = await request.json();
    const { id, name, description, swatch, contextEntries, isDefault, pinned } =
      updateSchema.parse(json);

    const updated = await updateProject({
      id,
      userId: session.user.id,
      name,
      description,
      swatch,
      contextEntries,
      isDefault,
      pinned,
    });

    return Response.json(updated);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return new ChatSDKError(
        "bad_request:api",
        "Invalid project data"
      ).toResponse();
    }
    return handleRouteError(error);
  }
}

export async function DELETE(request: Request) {
  const session = await auth();

  if (!session?.user?.id) {
    return new ChatSDKError("unauthorized:chat").toResponse();
  }

  recordLegacyHit("DELETE /api/projects");

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");

  if (!id) {
    return new ChatSDKError(
      "bad_request:api",
      "Parameter id is required"
    ).toResponse();
  }

  try {
    await deleteProject({ id, userId: session.user.id });
    return Response.json({ success: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
