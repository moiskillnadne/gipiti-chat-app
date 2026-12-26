import { forgetMemoryFact } from "@/client/shared/api/forget-memory-fact";

import { createForgottenFacts } from "../model/forgotten-facts";
import { createUndoToastStore } from "../model/undo-toast";

// One of each for the tab, so that a fact whose request is on its way stays
// hidden when the screen is left and opened again. Never written on the server.
export const undoToast = createUndoToastStore();
export const forgottenFacts = createForgottenFacts(forgetMemoryFact);
