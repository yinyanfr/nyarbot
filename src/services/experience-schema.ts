import type { SqliteDatabase } from "./database.js";

/** v8 keeps the v7 representation as a transactional search/admin projection only. */
export function migrateExperienceSchema(db: SqliteDatabase): void {
  db.exec(`
    CREATE TABLE knowledge_legacy_archive (
      id TEXT PRIMARY KEY,
      version INTEGER NOT NULL,
      document_json TEXT NOT NULL CHECK(json_valid(document_json)),
      revisions_json TEXT NOT NULL CHECK(json_valid(revisions_json)),
      destination TEXT CHECK(destination IN ('experience','user_memory','diary_archive','setting_review','concept')),
      target_id TEXT,
      reason TEXT,
      manifest_sha256 TEXT,
      migrated_at INTEGER
    ) STRICT;
    INSERT INTO knowledge_legacy_archive(id,version,document_json,revisions_json)
      SELECT k.id,k.version,k.document_json,
        coalesce((SELECT json_group_array(json(r.document_json)) FROM knowledge_revisions r WHERE r.record_id=k.id),'[]')
      FROM knowledge_records k WHERE kind='event';
    DELETE FROM knowledge_records WHERE kind='event';

    CREATE TABLE bot_experiences (
      id TEXT PRIMARY KEY REFERENCES knowledge_records(id) ON DELETE CASCADE,
      version INTEGER NOT NULL CHECK(version>0),
      owner TEXT NOT NULL CHECK(owner='bot'),
      domain TEXT NOT NULL CHECK(domain IN ('real_world','shared_story')),
      title TEXT NOT NULL,
      background TEXT NOT NULL,
      summary TEXT NOT NULL CHECK(length(summary)<=600),
      current_state TEXT,
      continuity_notes TEXT,
      participants_json TEXT NOT NULL CHECK(json_valid(participants_json)),
      aliases_json TEXT NOT NULL CHECK(json_valid(aliases_json)),
      keywords_json TEXT NOT NULL CHECK(json_valid(keywords_json)),
      lifecycle TEXT NOT NULL CHECK(lifecycle IN ('ongoing','completed','cancelled')),
      validity TEXT NOT NULL CHECK(validity IN ('valid','disputed','retracted')),
      started_at INTEGER,
      ended_at INTEGER,
      retention_reason TEXT NOT NULL CHECK(length(retention_reason) BETWEEN 10 AND 300),
      pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0,1)),
      merged_into_id TEXT REFERENCES bot_experiences(id),
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX idx_experience_state ON bot_experiences(validity,lifecycle,updated_at);
    CREATE TABLE bot_experience_updates (
      id TEXT PRIMARY KEY,
      experience_id TEXT NOT NULL REFERENCES bot_experiences(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK(type IN ('established','progress','state_change','completed','cancelled','correction')),
      content TEXT NOT NULL CHECK(length(content)<=300),
      resulting_state TEXT,
      occurred_at INTEGER,
      recorded_at INTEGER NOT NULL,
      supersedes_update_id TEXT REFERENCES bot_experience_updates(id)
    ) STRICT;
    CREATE INDEX idx_experience_updates ON bot_experience_updates(experience_id,recorded_at);
    CREATE TABLE bot_experience_evidence (
      id TEXT PRIMARY KEY,
      experience_id TEXT NOT NULL REFERENCES bot_experiences(id) ON DELETE CASCADE,
      update_id TEXT NOT NULL REFERENCES bot_experience_updates(id) ON DELETE CASCADE,
      source_kind TEXT NOT NULL CHECK(source_kind IN ('user_message','delivered_bot_message','admin_action')),
      runtime_event_id TEXT,
      chat_id TEXT NOT NULL,
      message_id INTEGER,
      actor_uid TEXT NOT NULL,
      quote TEXT NOT NULL,
      message_timestamp INTEGER NOT NULL,
      relation TEXT NOT NULL CHECK(relation IN ('establishes','supports','corrects','disputes'))
    ) STRICT;
    CREATE INDEX idx_experience_sources ON bot_experience_evidence(chat_id,message_id);
    CREATE TABLE group_concepts (
      id TEXT PRIMARY KEY REFERENCES knowledge_records(id) ON DELETE CASCADE,
      version INTEGER NOT NULL,
      name TEXT NOT NULL,
      scope TEXT NOT NULL,
      definition TEXT NOT NULL,
      aliases_json TEXT NOT NULL CHECK(json_valid(aliases_json)),
      keywords_json TEXT NOT NULL CHECK(json_valid(keywords_json)),
      status TEXT NOT NULL CHECK(status IN ('active','superseded','retracted')),
      supersedes_id TEXT REFERENCES group_concepts(id),
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX idx_concept_scope ON group_concepts(scope,name);
    INSERT INTO group_concepts
      SELECT id,version,json_extract(document_json,'$.title'),json_extract(document_json,'$.scope'),
        json_extract(document_json,'$.summary'),json_extract(document_json,'$.aliases'),
        json_extract(document_json,'$.keywords'),status,NULL,
        json_extract(document_json,'$.createdAt'),updated_at
      FROM knowledge_records WHERE kind='concept';

    ALTER TABLE bot_rules ADD COLUMN setting_key TEXT;
    ALTER TABLE bot_rules ADD COLUMN operation TEXT NOT NULL DEFAULT 'supplement'
      CHECK(operation IN ('override','supplement'));
    ALTER TABLE bot_rules ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE bot_rules ADD COLUMN updated_at INTEGER;
    CREATE UNIQUE INDEX idx_active_setting_key ON bot_rules(setting_key)
      WHERE status='active' AND setting_key IS NOT NULL;
    UPDATE bot_rules SET updated_at=created_at;
    INSERT INTO schema_metadata(key,value) VALUES ('schema_version','8')
      ON CONFLICT(key) DO UPDATE SET value=excluded.value;
  `);
}
