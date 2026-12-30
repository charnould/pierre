import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { HIERARCHY_CONVENTION } from './hierarchy'
import { buildSqliteReadme } from './sqlite-readme'

describe('buildSqliteReadme', () => {
  it('returns null on an empty database without documents', () => {
    using db = new Database(':memory:')
    expect(buildSqliteReadme(db)).toBeNull()
  })

  it('derives annotated DDL for Core Data tables, extra landlord tables, PII, hierarchies, json_array, and FTS5 documents', () => {
    using db = new Database(':memory:')
    db.run(`
      CREATE TABLE baux (
        id_bail TEXT,
        id_client TEXT,
        id_lot_principal TEXT,
        emails_titulaires TEXT,
        conge_recu_le TEXT
      );
      INSERT INTO baux VALUES
        ('BAIL-1', 'CLI-1', 'LOT-1', 'alice@example.org', NULL),
        ('BAIL-2', 'CLI-1', 'LOT-2', 'alice@example.org', NULL);

      CREATE TABLE patrimoine (
        id_lot TEXT,
        id_bail_occupant TEXT,
        statut_patrimonial TEXT,
        charges_mensuelles_en_euros REAL,
        gestion_hierarchie TEXT,
        extra_reference_porte TEXT
      );
      INSERT INTO patrimoine VALUES
        ('LOT-1', 'BAIL-1', 'en_exploitation', 80.5, 'agence_nord > secteur_a', 'A-01'),
        ('LOT-2', 'BAIL-1', 'a_vendre', NULL, 'agence_sud > secteur_b', 'B-02'),
        ('LOT-3', NULL, 'en_exploitation', 120.0, 'agence_nord > secteur_a', 'A-03');

      CREATE TABLE suivi_ascenseurs (
        id_controle INTEGER PRIMARY KEY,
        id_lot TEXT REFERENCES patrimoine(id_lot),
        prestataire TEXT,
        controle_le TEXT,
        corps_etat TEXT,
        commentaire TEXT
      );
      INSERT INTO suivi_ascenseurs VALUES
        (1, 'LOT-1', 'Kone', '2026-01-10', '["ascenseur","electricite"]', NULL),
        (2, 'LOT-2', 'Otis', '2026-11-20', '["ascenseur"]', NULL);

      CREATE VIRTUAL TABLE documents USING fts5(content, filename UNINDEXED, url UNINDEXED);
      INSERT INTO documents (content, filename, url) VALUES ('Procédure chauffage', 'guide', 'https://example.org/guide.pdf');
    `)

    const readme = buildSqliteReadme(db, {
      tableDescriptions: new Map([['suivi_ascenseurs', 'Contrôles périodiques des ascenseurs']])
    })

    expect(readme).not.toBeNull()
    expect(readme).toStartWith('```sql\n')
    expect(readme).toContain(HIERARCHY_CONVENTION.exact_segment_filter_sql)

    // Core Data table: PK, FK from contract, real nullability, distincts on id_*, discrete values, range, description
    expect(readme).toContain('-- patrimoine (3 lignes) — 1 lot physique du patrimoine')
    expect(readme).toContain('id_lot TEXT PRIMARY KEY,')
    expect(readme).toContain(
      'id_bail_occupant TEXT REFERENCES baux(id_bail), -- 2/3 · 1 distincts · Bail physiquement en place'
    )
    expect(readme).toContain(
      "statut_patrimonial TEXT NOT NULL, -- ['a_vendre', 'en_exploitation'] · Statut d’exploitation patrimoniale"
    )
    expect(readme).toContain('charges_mensuelles_en_euros REAL, -- 2/3 · 80.5..120 ·')
    expect(readme).toContain(
      "gestion_hierarchie TEXT NOT NULL, -- hiérarchie ' > ' ['agence_nord > secteur_a', 'agence_sud > secteur_b']"
    )
    // Extra column on Core Data: no invented description
    expect(readme).toContain("extra_reference_porte TEXT NOT NULL -- ['A-01', 'A-03', 'B-02']")

    // Empty column marked VIDE, PII never enumerated
    expect(readme).toContain('conge_recu_le TEXT -- VIDE ·')
    expect(readme).not.toContain('alice@example.org')
    expect(readme).toContain('id_client TEXT NOT NULL, -- 1 distincts ·')

    // Extra landlord table: auto-included with PRAGMA PK/FK, Encyclopedia description, date range, json_array, no invented column descriptions
    expect(readme).toContain(
      '-- suivi_ascenseurs (2 lignes) — Contrôles périodiques des ascenseurs'
    )
    expect(readme).toContain('id_controle INTEGER PRIMARY KEY,')
    expect(readme).toContain('id_lot TEXT NOT NULL REFERENCES patrimoine(id_lot),')
    expect(readme).toContain("prestataire TEXT NOT NULL, -- ['Kone', 'Otis']")
    expect(readme).toContain('controle_le TEXT NOT NULL, -- 2026-01-10..2026-11-20')
    expect(readme).toContain("corps_etat TEXT NOT NULL, -- json_array ['ascenseur', 'electricite']")
    expect(readme).toContain('commentaire TEXT -- VIDE')

    // FTS5 documents block
    expect(readme).toContain('-- documents (1 document, FTS5)')
    expect(readme).toContain('--   - guide')
    expect(readme).toContain('CREATE VIRTUAL TABLE documents USING fts5(content, filename, url);')
  })

  it('lists document descriptions in TOC when 0 < docCount <= 50 and omits TOC when > 50', () => {
    using db = new Database(':memory:')
    db.run('CREATE VIRTUAL TABLE documents USING fts5(content, filename UNINDEXED, url UNINDEXED)')
    db.run('INSERT INTO documents (content, filename, url) VALUES (?, ?, NULL)', [
      'A',
      'guide_loyer'
    ])
    db.run('INSERT INTO documents (content, filename, url) VALUES (?, ?, NULL)', ['B', 'reglement'])

    const small = buildSqliteReadme(db, {
      documentDescriptions: new Map([['guide_loyer', 'Procédure loyer']])
    })
    expect(small).toContain('--   - guide_loyer — Procédure loyer')
    expect(small).toContain('--   - reglement\n')

    for (let i = 0; i < 50; i++) {
      db.run('INSERT INTO documents (content, filename, url) VALUES (?, ?, NULL)', [
        `Doc ${i}`,
        `doc_${String(i).padStart(2, '0')}`
      ])
    }
    const large = buildSqliteReadme(db, {
      documentDescriptions: new Map([['guide_loyer', 'Procédure loyer']])
    })
    expect(large).toContain('-- documents (52 documents, FTS5)')
    expect(large).not.toContain('--   - guide_loyer')
  })

  it('works cleanly when no documents table exists', () => {
    using db = new Database(':memory:')
    db.run(`
      CREATE TABLE stats (code TEXT, valeur INTEGER);
      INSERT INTO stats VALUES ('A', 10), ('B', 25);
    `)

    const readme = buildSqliteReadme(db)
    expect(readme).toContain('-- stats (2 lignes)')
    expect(readme).toContain("code TEXT NOT NULL, -- ['A', 'B']")
    expect(readme).toContain('valeur INTEGER NOT NULL -- 10..25')
    expect(readme).not.toContain('documents')
    expect(readme).not.toContain('Hiérarchies')
  })
})
