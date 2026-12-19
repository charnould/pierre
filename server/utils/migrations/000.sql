-- Auth & users (Better Auth tables remain non-STRICT for DATE columns)

CREATE TABLE user_profiles (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE,
  module_ids TEXT NOT NULL DEFAULT '[]',
  chatbot_ids TEXT NOT NULL DEFAULT '[]'
) STRICT;

CREATE TABLE users (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  emailVerified INTEGER NOT NULL,
  image TEXT,
  createdAt DATE NOT NULL,
  updatedAt DATE NOT NULL,
  role TEXT,
  banned INTEGER,
  banReason TEXT,
  banExpires DATE,
  module_ids TEXT NOT NULL DEFAULT '[]',
  chatbot_ids TEXT NOT NULL DEFAULT '[]',
  profile_id TEXT REFERENCES user_profiles(id),
  preferences TEXT NOT NULL DEFAULT '{}',
  avatar BLOB,
  avatar_version INTEGER NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX idx_users_login
  ON users (lower(substr(email, 1, instr(email, '@') - 1)))
  WHERE instr(email, '@') > 1;

CREATE TABLE session (
  id TEXT PRIMARY KEY NOT NULL,
  expiresAt DATE NOT NULL,
  token TEXT UNIQUE NOT NULL,
  createdAt DATE NOT NULL,
  updatedAt DATE NOT NULL,
  ipAddress TEXT,
  userAgent TEXT,
  userId TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  impersonatedBy TEXT
);

CREATE TABLE account (
  id TEXT PRIMARY KEY NOT NULL,
  accountId TEXT NOT NULL,
  providerId TEXT NOT NULL,
  userId TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  accessToken TEXT,
  refreshToken TEXT,
  idToken TEXT,
  accessTokenExpiresAt DATE,
  refreshTokenExpiresAt DATE,
  scope TEXT,
  password TEXT,
  createdAt DATE NOT NULL,
  updatedAt DATE NOT NULL
);

CREATE TABLE verification (
  id TEXT PRIMARY KEY NOT NULL,
  identifier TEXT NOT NULL,
  value TEXT NOT NULL,
  expiresAt DATE NOT NULL,
  createdAt DATE NOT NULL,
  updatedAt DATE NOT NULL
);

-- Conversations, LLM runs & telemetry

CREATE TABLE conversations (
  id TEXT PRIMARY KEY NOT NULL,
  config_id TEXT NOT NULL,
  user_email TEXT,
  started_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  messages TEXT NOT NULL CHECK (json_valid(messages) AND json_type(messages) = 'array'),
  review TEXT CHECK (review IS NULL OR (json_valid(review) AND json_type(review) = 'object'))
) STRICT;

CREATE INDEX idx_conversations_updated_at ON conversations (updated_at DESC);

CREATE TABLE llm_runs (
  id TEXT PRIMARY KEY NOT NULL,
  started_at TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('chat', 'workflow', 'automation', 'mention')),
  status TEXT NOT NULL CHECK (status IN ('success', 'error', 'aborted', 'timeout')),
  duration_ms INTEGER NOT NULL,
  tokens_total INTEGER,
  payload TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object')
) STRICT;

CREATE INDEX idx_llm_runs_started_at ON llm_runs (started_at DESC, operation, tokens_total);

CREATE TABLE telemetry_events (
  id INTEGER PRIMARY KEY,
  created_at TEXT NOT NULL,
  host TEXT NOT NULL,
  event TEXT NOT NULL
) STRICT;

-- Knowledge & intakes

CREATE TABLE knowledge_records (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object'),
  content TEXT
) STRICT;

CREATE UNIQUE INDEX idx_knowledge_records_source_sheet
  ON knowledge_records (
    lower(json_extract(payload, '$.original_name')),
    lower(coalesce(json_extract(payload, '$.sheet_name'), ''))
  )
  WHERE kind = 'source';

CREATE UNIQUE INDEX idx_knowledge_records_active_build
  ON knowledge_records ((1))
  WHERE kind = 'build'
    AND json_extract(payload, '$.status') IN ('queued', 'running');

CREATE TABLE intakes (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  table_name TEXT NOT NULL UNIQUE,
  is_published INTEGER NOT NULL DEFAULT 0 CHECK (is_published IN (0, 1)),
  created_by TEXT NOT NULL,
  token TEXT UNIQUE,
  created_at TEXT NOT NULL,
  published_at TEXT,
  closed_at TEXT,
  last_notified_at TEXT,
  next_notify_at TEXT,
  logo_version TEXT,
  mentions TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(mentions) AND json_type(mentions) = 'array'),
  column_types TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(column_types) AND json_type(column_types) = 'object'),
  payload TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object'),
  logo BLOB
) STRICT;

-- Activités (1 table unique, 17 colonnes métier 0 PII + 3 colonnes internes, 8 index, 0 json_extract)

CREATE TABLE activites (
  -- 17 colonnes métier (0 PII par construction, exposées telles quelles dans smolVM et /timeline)
  id_activite INTEGER PRIMARY KEY,
  id_fil INTEGER REFERENCES activites(id_activite) ON DELETE SET NULL,
  module TEXT NOT NULL CHECK (length(trim(module)) > 0),
  type TEXT NOT NULL CHECK (length(trim(type)) > 0),
  id_dossier TEXT NOT NULL CHECK (length(trim(id_dossier)) > 0),
  id_bail TEXT,
  id_lot TEXT,
  id_reclamation TEXT,
  id_client TEXT,
  date_heure TEXT NOT NULL CHECK (
    length(date_heure) = 20
    AND date_heure GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]T[0-2][0-9]:[0-5][0-9]:[0-5][0-9]Z'
  ),
  echeance_le TEXT CHECK (
    echeance_le IS NULL OR (
      length(echeance_le) = 10
      AND echeance_le GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'
    )
  ),
  auteur TEXT NOT NULL CHECK (length(trim(auteur)) > 0 AND instr(auteur, ':') = 0),
  canal TEXT,
  statut TEXT,
  objet TEXT,
  contenu TEXT,
  details TEXT CHECK (details IS NULL OR (json_valid(details) AND json_type(details) = 'object')),
  -- 3 colonnes internes (datastore.sqlite uniquement, listées dans shared/pii.ts)
  cle_idempotence TEXT,
  reference_fournisseur TEXT,
  technique TEXT CHECK (technique IS NULL OR (json_valid(technique) AND json_type(technique) = 'object'))
) STRICT;

CREATE INDEX idx_activites_dossier
  ON activites (module, id_dossier, date_heure DESC, id_activite DESC);

CREATE INDEX idx_activites_changements
  ON activites (module, objet, id_dossier, date_heure DESC, id_activite DESC)
  WHERE type = 'changement';

CREATE INDEX idx_activites_bail
  ON activites (id_bail, date_heure DESC, id_activite DESC)
  WHERE id_bail IS NOT NULL;

CREATE INDEX idx_activites_lot
  ON activites (id_lot, date_heure DESC, id_activite DESC)
  WHERE id_lot IS NOT NULL;

CREATE INDEX idx_activites_ouvertes
  ON activites (type, statut, echeance_le, id_activite)
  WHERE statut IS NOT NULL;

CREATE UNIQUE INDEX idx_activites_dossier_impayes_actif
  ON activites (id_bail)
  WHERE type = 'dossier_impayes'
    AND statut IN ('brouillon', 'finalise');

CREATE INDEX idx_activites_fournisseur
  ON activites (reference_fournisseur)
  WHERE reference_fournisseur IS NOT NULL;

CREATE UNIQUE INDEX idx_activites_idempotence
  ON activites (cle_idempotence)
  WHERE cle_idempotence IS NOT NULL;

-- Automations & bulk operations

CREATE TABLE automations (
  id TEXT PRIMARY KEY NOT NULL,
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  created_by TEXT NOT NULL,
  next_run_at TEXT,
  last_run_at TEXT,
  last_run_status TEXT,
  run_token TEXT,
  lease_expires_at TEXT,
  mentions TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(mentions) AND json_type(mentions) = 'array'),
  schedule TEXT NOT NULL CHECK (json_valid(schedule) AND json_type(schedule) = 'object'),
  payload TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object')
) STRICT;

CREATE TABLE bulk_operations (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  reports_to_keep INTEGER NOT NULL DEFAULT 10,
  edits TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(edits) AND json_type(edits) = 'array'),
  payload TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object')
) STRICT;

CREATE TABLE bulk_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  bulk_operation_id TEXT NOT NULL,
  execution_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  source TEXT NOT NULL,
  mode TEXT NOT NULL,
  report_status TEXT NOT NULL,
  outcome TEXT,
  activity_id INTEGER REFERENCES activites(id_activite) ON DELETE SET NULL,
  completed_at TEXT,
  run_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  payload TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object'),
  UNIQUE (execution_id, item_id)
) STRICT;

CREATE INDEX idx_bulk_jobs_due
  ON bulk_jobs (run_at, id)
  WHERE report_status = 'in_progress' AND run_at IS NOT NULL;

-- Derived balances, contacts, settings & CARL cache

CREATE TABLE lease_balances (
  id_bail TEXT PRIMARY KEY,
  balance_cents INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

CREATE INDEX idx_lease_balances_debt
  ON lease_balances (balance_cents DESC, id_bail)
  WHERE balance_cents > 0;

CREATE TABLE contacts (
  address TEXT PRIMARY KEY NOT NULL,
  status TEXT NOT NULL CHECK (
    status IN ('invalid', 'sms_compatible', 'rcs_compatible', 'ok', 'soft_bounce', 'hard_bounce')
  ),
  checked_at TEXT NOT NULL
) STRICT, WITHOUT ROWID;

CREATE TABLE settings (
  key TEXT PRIMARY KEY NOT NULL,
  value BLOB NOT NULL
) STRICT;

CREATE TABLE carl_qualifications (
  id_reclamation TEXT PRIMARY KEY NOT NULL,
  domaine TEXT NOT NULL,
  sous_domaine TEXT NOT NULL,
  motif TEXT NOT NULL,
  integrite_physique TEXT NOT NULL,
  lieu TEXT NOT NULL,
  obligation_reglementaire TEXT NOT NULL,
  ton TEXT NOT NULL
) STRICT, WITHOUT ROWID;
