import { apiModelsRouter } from "@/server/api/v1/api-models/router";
import { authRouter } from "@/server/api/v1/auth/router";
import { chatsRouter } from "@/server/api/v1/chats/router";
import { configRouter } from "@/server/api/v1/config/router";
import { v1 } from "@/server/api/v1/implementer";
import { journalRouter } from "@/server/api/v1/journal/router";
import { meRouter } from "@/server/api/v1/me/router";
import { memoryRouter } from "@/server/api/v1/memory/router";
import { modelsRouter } from "@/server/api/v1/models/router";
import { paymentIntentsRouter } from "@/server/api/v1/payment-intents/router";
import { plansRouter } from "@/server/api/v1/plans/router";
import { projectsRouter } from "@/server/api/v1/projects/router";
import { promptsRouter } from "@/server/api/v1/prompts/router";
import { uploadsRouter } from "@/server/api/v1/uploads/router";
import { voiceSessionsRouter } from "@/server/api/v1/voice-sessions/router";

/** The implementation of `v1Contract`; a missing procedure is a type error. */
export const v1Router = v1.router({
  config: configRouter,
  models: modelsRouter,
  apiModels: apiModelsRouter,
  plans: plansRouter,
  prompts: promptsRouter,
  chats: chatsRouter,
  projects: projectsRouter,
  memory: memoryRouter,
  uploads: uploadsRouter,
  voiceSessions: voiceSessionsRouter,
  paymentIntents: paymentIntentsRouter,
  me: meRouter,
  auth: authRouter,
  journal: journalRouter,
});
