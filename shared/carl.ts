export type CarlRegister = 'reclamation' | 'travaux'

export const CARL_COMMON_FIELDS = [
  'metiers',
  'ouvrages',
  'lieux',
  'espaces',
  'imputations',
  'signaux'
] as const

const CARL_RECLAMATION_SCALAR_FIELDS = ['domaine', 'motif', 'integrite', 'ton'] as const

export const CARL_RECLAMATION_FIELDS = [
  ...CARL_RECLAMATION_SCALAR_FIELDS,
  ...CARL_COMMON_FIELDS
] as const

export const CARL_TRAVAUX_FIELDS = ['actes', ...CARL_COMMON_FIELDS] as const

export type CarlField =
  (typeof CARL_RECLAMATION_FIELDS)[number] | (typeof CARL_TRAVAUX_FIELDS)[number]

const CARL_ARRAY_FIELDS: ReadonlySet<string> = new Set<string>(['actes', ...CARL_COMMON_FIELDS])

export type CarlReclamationResult = {
  domaine: string | null
  motif: string | null
  integrite: string | null
  ton: string | null
  metiers: string[]
  ouvrages: string[]
  lieux: string[]
  espaces: string[]
  imputations: string[]
  signaux: string[]
}

export type CarlTravauxResult = {
  actes: string[]
  metiers: string[]
  ouvrages: string[]
  lieux: string[]
  espaces: string[]
  imputations: string[]
  signaux: string[]
}

export type CarlResult = CarlReclamationResult | CarlTravauxResult

export function isCarlRegister(value: unknown): value is CarlRegister {
  return value === 'reclamation' || value === 'travaux'
}

export function isCarlArrayField(column: string): boolean {
  return CARL_ARRAY_FIELDS.has(column.trim().toLowerCase())
}

const CARL_VALUE_LABELS: Record<string, string> = {
  // domaines (4)
  technique: 'Technique',
  administratif: 'Administratif',
  tranquillite: 'Tranquillité',
  assistance: 'Assistance',
  // integrite (3)
  intacte: 'Intacte',
  menacee: 'Menacée',
  atteinte: 'Atteinte',
  // ton (3)
  neutre: 'Neutre',
  insatisfait: 'Insatisfait',
  agressif: 'Agressif',
  // metiers (20)
  peinture: 'Peinture',
  sol: 'Sol',
  faience: 'Faïence',
  platrerie: 'Plâtrerie',
  plomberie: 'Plomberie',
  assainissement: 'Assainissement',
  electricite: 'Électricité',
  chauffage: 'Chauffage',
  gaz: 'Gaz',
  ventilation: 'Ventilation',
  menuiserie: 'Menuiserie',
  serrurerie: 'Serrurerie',
  proprete: 'Propreté',
  nuisibles: 'Nuisibles',
  securite_incendie: 'Sécurité incendie',
  exterieurs: 'Extérieurs',
  ascenseur: 'Ascenseur',
  enveloppe: 'Enveloppe',
  structure: 'Structure',
  acces: 'Accès',
  // ouvrages (22)
  wc: 'WC',
  robinetterie: 'Robinetterie',
  sanitaire: 'Sanitaire',
  canalisation: 'Canalisation',
  ecs: 'ECS',
  chaudiere: 'Chaudière',
  radiateur: 'Radiateur',
  tableau: 'Tableau',
  appareillage: 'Appareillage',
  courants_faibles: 'Courants faibles',
  fenetre: 'Fenêtre',
  volet: 'Volet',
  porte_interieure: 'Porte intérieure',
  porte_entree: 'Porte d’entrée',
  interphonie: 'Interphonie',
  portail_porte: 'Portail / porte',
  boite_lettres: 'Boîte aux lettres',
  daaf: 'DAAF',
  securite_collective: 'Sécurité collective',
  espaces_verts: 'Espaces verts',
  cloture: 'Clôture',
  voirie: 'Voirie',
  // lieux (7)
  logement: 'Logement',
  annexe: 'Annexe',
  parties_communes: 'Parties communes',
  toit_facade: 'Toit / façade',
  abords: 'Abords',
  chez_voisin: 'Chez un voisin',
  plusieurs_logements: 'Plusieurs logements',
  // espaces (19)
  cuisine: 'Cuisine',
  salle_de_bain: 'Salle de bain',
  sejour: 'Séjour',
  chambre: 'Chambre',
  entree_couloir: 'Entrée / couloir',
  rangement_buanderie: 'Rangement / buanderie',
  balcon_terrasse: 'Balcon / terrasse',
  logement_entier: 'Logement entier',
  cave_dependance: 'Cave / dépendance',
  garage_box: 'Garage / box',
  circulations_communes: 'Circulations communes',
  locaux_communs: 'Locaux communs',
  locaux_techniques: 'Locaux techniques',
  toiture: 'Toiture',
  facade: 'Façade',
  jardin_privatif: 'Jardin privatif',
  voirie_espaces_verts: 'Voirie / espaces verts',
  parking: 'Parking',
  // actes (7)
  entretien: 'Entretien',
  remplacement: 'Remplacement',
  diagnostic: 'Diagnostic',
  fourniture: 'Fourniture',
  securisation: 'Sécurisation',
  desamiantage: 'Désamiantage',
  frais: 'Frais',
  // imputations (3)
  bailleur: 'Bailleur',
  locataire: 'Locataire',
  recuperable: 'Récupérable',
  // signaux (8)
  sinistre: 'Sinistre',
  surete: 'Sûreté',
  degradation: 'Dégradation',
  pmr: 'PMR',
  energie: 'Énergie',
  inexploitable: 'Inexploitable',
  amiante: 'Amiante',
  hors_perimetre: 'Hors périmètre'
}

export function formatCarlValue(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const mapped = CARL_VALUE_LABELS[trimmed.toLowerCase()]
  if (mapped) return mapped
  const spaced = trimmed.replaceAll('_', ' ')
  return spaced.charAt(0).toLocaleUpperCase('fr-FR') + spaced.slice(1)
}
