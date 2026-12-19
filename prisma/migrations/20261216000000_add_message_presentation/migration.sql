-- Add optional backend-authored presentation blocks for assistant messages.
-- Existing rows remain text-only with a null presentation.
ALTER TABLE "ConversationMessage" ADD COLUMN "presentation" JSONB;
