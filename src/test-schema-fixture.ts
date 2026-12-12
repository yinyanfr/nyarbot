import type { SqliteDatabase } from "./services/database.js";

/** Strip v8 extensions when a test explicitly constructs an older schema fixture. */
export function removeV8Extensions(db: SqliteDatabase): void {
  db.exec(`
    DROP TABLE bot_experience_evidence;
    DROP TABLE bot_experience_updates;
    DROP TABLE bot_experiences;
    DROP TABLE group_concepts;
    DROP TABLE knowledge_legacy_archive;
    DROP INDEX idx_active_setting_key;
    ALTER TABLE bot_rules DROP COLUMN setting_key;
    ALTER TABLE bot_rules DROP COLUMN operation;
    ALTER TABLE bot_rules DROP COLUMN version;
    ALTER TABLE bot_rules DROP COLUMN updated_at;
  `);
}
