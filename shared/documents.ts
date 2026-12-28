export const DOCUMENT_STATUSES = [
  'brouillon',
  'en_attente',
  'a_verifier',
  'valide',
  'rejete',
  'erreur',
  'archive'
] as const

export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number]

/** Colonnes de métadonnées de `documents` (tout sauf `contenu BLOB`). */
export const DOCUMENTS_METADATA_COLUMNS = [
  'id_document',
  'module',
  'type',
  'id_dossier',
  'id_bail',
  'id_lot',
  'id_reclamation',
  'id_client',
  'id_activite',
  'statut',
  'auteur',
  'nom_fichier',
  'type_mime',
  'taille_octets',
  'sha256',
  'metadonnees',
  'date_heure',
  'modifie_le'
] as const
