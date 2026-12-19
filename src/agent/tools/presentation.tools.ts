import { tool } from 'ai';
import { z } from 'zod';
import {
  PRESENTATION_MAX_REPLY_CHOICES,
  replyChoiceSchema,
  type ReplyChoice,
} from '../../domain/presentation.js';
import type { Logger } from '../../logging/logger.js';
import type { PresentationService } from '../../services/presentation.service.js';
import { runTool, type ToolResult } from './result.js';

export const offerReplyChoicesParameters = z.strictObject({
  choices: z
    .array(replyChoiceSchema)
    .min(1)
    .max(PRESENTATION_MAX_REPLY_CHOICES)
    .describe(
      'One to four short suggested replies. Each label is shown on a button and each message is the exact customer chat text used when selected.',
    ),
});

export interface PresentationToolOptions {
  readonly presentationService: PresentationService;
  readonly logger?: Logger | undefined;
}

export interface OfferReplyChoicesData {
  readonly choices: readonly ReplyChoice[];
}

/**
 * Thin adapter for optional suggested replies. The application renders the
 * choices, and selecting one only fills the composer: no action or order
 * confirmation happens through this tool.
 */
export function createPresentationTools({
  presentationService,
  logger,
}: PresentationToolOptions) {
  const offerReplyChoices = tool<
    z.infer<typeof offerReplyChoicesParameters>,
    ToolResult<OfferReplyChoicesData>,
    {}
  >({
    strict: true,
    description:
      'Offer one to four concise suggested customer replies when they would help the customer choose a next step. Labels are short button text; each message is the exact chat message the customer would send. Never use this to confirm or cancel an order: the application supplies confirmation choices itself.',
    inputSchema: offerReplyChoicesParameters,
    execute: (input) =>
      runTool('offer_reply_choices', logger, () =>
        presentationService.replyChoices(input.choices),
      ),
  });

  return { offer_reply_choices: offerReplyChoices };
}

export type PresentationToolSet = ReturnType<typeof createPresentationTools>;
