import { GrammyError } from "grammy";

/** Only a confirmed Telegram rejection is safe to resend as plain text. */
export function isTelegramHtmlParseError(error: unknown): boolean {
  return (
    error instanceof GrammyError &&
    error.error_code === 400 &&
    error.description.includes("parse entities")
  );
}
