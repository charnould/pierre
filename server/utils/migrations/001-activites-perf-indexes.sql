CREATE INDEX IF NOT EXISTS idx_activites_type_rattachement
  ON activites (type, rattachement, date_creation DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_activites_auteur_date
  ON activites (auteur, date_creation DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_activites_thread_rev
  ON activites (thread_id, revision DESC, id DESC)
  WHERE thread_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_activites_bulk_type
  ON activites (bulk_id, type)
  WHERE bulk_id IS NOT NULL;
