-- The model a chat is bound to (GIPITI-270 "one chat = one model").
--
-- Written when the first turn creates the chat. Chats from before this
-- migration keep NULL and are bound at their next turn to the model of their
-- last assistant answer, derived from "Message_v2" (no backfill). A chat whose
-- model has left the registry or is hidden is bound to the model of its next
-- turn.
--
-- Additive: a nullable column without a default, a catalogue-only change.
ALTER TABLE "Chat" ADD COLUMN IF NOT EXISTS "modelId" varchar(128);
