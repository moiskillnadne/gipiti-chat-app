import type { AnyContractRouter } from "@orpc/contract";
import { OpenAPIGenerator } from "@orpc/openapi";
import { ZodToJsonSchemaConverter } from "@orpc/zod/zod4";

type OpenApiDocumentInput = {
  contract: AnyContractRouter;
  title: string;
  version: string;
  /** The URL prefix the contract is served under, for example `/api/v1`. */
  serverUrl: string;
};

type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

/**
 * One error body schema for every status. `code` is a plain string on
 * purpose: the generator's default writes each declared code as a constant,
 * and generated native clients then fail to decode a code added later. The
 * codes a procedure declares for the status are listed in the description.
 */
const errorBodySchemaOf = (
  definedErrors: readonly (readonly [code: string, ...rest: unknown[]])[]
) => {
  const declaredCodes = definedErrors.map(([code]) => code);
  const codeDescription =
    declaredCodes.length > 0
      ? `Declared for this status: ${declaredCodes.join(", ")}. Other codes may appear.`
      : "An error code. Clients must accept codes they do not know.";

  return {
    type: "object",
    properties: {
      defined: {
        type: "boolean",
        description: "True when the procedure declares this error.",
      },
      code: { type: "string", description: codeDescription },
      status: { type: "integer" },
      message: { type: "string" },
      data: {},
    },
    required: ["defined", "code", "status", "message"],
  } as const;
};

/**
 * How a client that is not a browser page proves who it is: the access token
 * from `POST /auth/login`, `/auth/register` or `/auth/refresh`. Which
 * operations take it is the `security` entry of each operation, set in the
 * contract by `callerAccess`.
 */
const BEARER_SECURITY_SCHEME = {
  type: "http",
  scheme: "bearer",
  bearerFormat: "JWT",
  description:
    "`Authorization: Bearer <accessToken>`. Access tokens live 15 minutes; renew them with `POST /auth/refresh`. An operation that lists this scheme also accepts the session cookie of the website, unless its description says otherwise; a native client sends the token.",
} as const;

type OperationObject = { responses?: Record<string, unknown> };

type PathsDocument = {
  paths?: Record<string, Record<string, OperationObject>>;
  components?: Record<string, unknown>;
};

/** The one operation an outdated app may still call. */
const UNBLOCKABLE_PATHS = new Set(["/config"]);

const CLIENT_TOO_OLD_RESPONSE = {
  description:
    'Only for a request that carries `X-Client-Platform` (`ios` or `android`) and `X-Client-Version` (such as `1.4.0`) below `minSupportedVersion` of that platform in `GET /config`: `code` is `UPGRADE_REQUIRED` and `data` is `{ reason: "client_too_old", minSupportedVersion, updateUrl }` (`updateUrl` may be null). The app must ask the user to update; a retry cannot succeed.',
  content: {
    "application/json": { schema: errorBodySchemaOf([["UPGRADE_REQUIRED"]]) },
  },
} as const;

/**
 * The version check runs before any procedure, so no contract declares its
 * 426: it is written into every operation it applies to here.
 */
const addClientTooOldResponse = (document: PathsDocument): void => {
  for (const [path, operations] of Object.entries(document.paths ?? {})) {
    if (UNBLOCKABLE_PATHS.has(path)) {
      continue;
    }
    for (const operation of Object.values(operations)) {
      operation.responses = {
        ...operation.responses,
        "426": { $ref: "#/components/responses/ClientTooOld" },
      };
    }
  }
  document.components = {
    ...document.components,
    responses: { ClientTooOld: CLIENT_TOO_OLD_RESPONSE },
  };
};

/** The same value with object keys in alphabetical order, at every depth. */
const sortKeysDeep = (value: JsonValue): JsonValue => {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  if (value === null || typeof value !== "object") {
    return value;
  }
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sortKeysDeep(value[key])])
  );
};

/**
 * Generate the OpenAPI document of a contract. Keys are sorted so that the
 * committed snapshot changes only when the API does.
 *
 * The version of the OpenAPI format is fixed by the generator (3.1.1).
 */
export const generateOpenApiDocument = async ({
  contract,
  title,
  version,
  serverUrl,
}: OpenApiDocumentInput): Promise<JsonValue> => {
  const generator = new OpenAPIGenerator({
    schemaConverters: [new ZodToJsonSchemaConverter()],
  });

  const document = await generator.generate(contract, {
    info: { title, version },
    servers: [{ url: serverUrl }],
    components: { securitySchemes: { bearerAuth: BEARER_SECURITY_SCHEME } },
    customErrorResponseBodySchema: (definedErrors) =>
      errorBodySchemaOf(definedErrors),
  });

  addClientTooOldResponse(document as unknown as PathsDocument);

  // Through JSON, so `undefined` members are dropped the way they will be
  // when the document is written to the snapshot file.
  return sortKeysDeep(JSON.parse(JSON.stringify(document)) as JsonValue);
};

/** The exact text of the snapshot file for a document. */
export const serializeOpenApiDocument = (document: JsonValue): string =>
  `${JSON.stringify(document, null, 2)}\n`;
