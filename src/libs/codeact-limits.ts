// Shared wire limits; keep independent of bot configuration so the broker needs no secrets.
export const CODEACT_MAX_CALLS = 16;
export const CODEACT_SESSION_TTL_MS = 15 * 60_000;
export const CODEACT_COMMAND_TIMEOUT_MS = 120_000;
export const CODEACT_REQUEST_TIMEOUT_MS = 135_000;
export const TELEGRAM_FILE_MAX_BYTES = 20 * 1024 * 1024;
export const TELEGRAM_FILES_MAX_BYTES = 40 * 1024 * 1024;
export const TELEGRAM_FILES_MAX_COUNT = 3;
