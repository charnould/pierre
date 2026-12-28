const MARIO_VALUE_LABELS: Record<string, string> = {
  // corps_etat (20)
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
  // acte (5)
  intervention: 'Intervention',
  diagnostic: 'Diagnostic',
  fourniture: 'Fourniture',
  mise_en_securite: 'Mise en sécurité',
  desamiantage: 'Désamiantage',
  // lieu (5)
  logement: 'Logement',
  annexe: 'Annexe',
  parties_communes: 'Parties communes',
  toit_facade: 'Toit / façade',
  abords: 'Abords',
  // espaces (17)
  cuisine: 'Cuisine',
  salle_de_bain: 'Salle de bain',
  wc: 'WC',
  sejour: 'Séjour',
  chambre: 'Chambre',
  entree_couloir: 'Entrée / couloir',
  cellier_buanderie: 'Cellier / buanderie',
  balcon_terrasse: 'Balcon / terrasse',
  logement_entier: 'Logement entier',
  cave_cellier_ext: 'Cave / cellier ext.',
  garage_box: 'Garage / box',
  jardin_privatif: 'Jardin privatif',
  circulations_communes: 'Circulations communes',
  locaux_communs: 'Locaux communs',
  locaux_techniques: 'Locaux techniques',
  parking: 'Parking',
  voirie_espaces_verts: 'Voirie / espaces verts',
  // signaux (5)
  inexploitable: 'Inexploitable',
  risque_amiante_invasif: 'Risque amiante',
  adaptation_pmr: 'Adaptation PMR',
  sinistre: 'Sinistre',
  surete: 'Sûreté'
}

export function formatMarioValue(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const mapped = MARIO_VALUE_LABELS[trimmed.toLowerCase()]
  if (mapped) return mapped
  const spaced = trimmed.replaceAll('_', ' ')
  return spaced.charAt(0).toLocaleUpperCase('fr-FR') + spaced.slice(1)
}
