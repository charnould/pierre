// Référentiel statique du parc fictif « Pierre Habitat » (Core Data HLM v1.0).
// Codes INSEE réels de Côte-d'Or et Saône-et-Loire limitrophe, tout le reste est fictif.

export type FundingCode = 'plai' | 'plus' | 'pls' | 'pli' | 'libre'
type BuildingRole =
  'standard' | 'foyer' | 'vente' | 'rehab' | 'demolir' | 'livrer' | 'hors_exploitation' | 'sorti'

export type Municipality = {
  inseeCode: string
  name: string
}

export const MUNICIPALITIES = {
  dijon: { inseeCode: '21231', name: 'Dijon' },
  ahuy: { inseeCode: '21003', name: 'Ahuy' },
  auxonne: { inseeCode: '21038', name: 'Auxonne' },
  fontaine: { inseeCode: '21278', name: 'Fontaine-lès-Dijon' },
  marsannay: { inseeCode: '21390', name: 'Marsannay-la-Côte' },
  beaune: { inseeCode: '21054', name: 'Beaune' },
  chagny: { inseeCode: '71073', name: 'Chagny' },
  talant: { inseeCode: '21617', name: 'Talant' },
  chenove: { inseeCode: '21166', name: 'Chenôve' },
  longvic: { inseeCode: '21355', name: 'Longvic' },
  chevigny: { inseeCode: '21171', name: 'Chevigny-Saint-Sauveur' },
  quetigny: { inseeCode: '21515', name: 'Quetigny' },
  saintApo: { inseeCode: '21540', name: 'Saint-Apollinaire' }
} as const satisfies Record<string, Municipality>

type MunicipalityKey = keyof typeof MUNICIPALITIES

export const AGENCIES = {
  dijon: { name: 'agence_dijon_metropole' },
  cote: { name: 'agence_cote_beaune' }
} as const

type AgencyKey = keyof typeof AGENCIES

export const SECTORS = {
  dijonNord: { name: 'secteur_dijon_nord', agency: 'dijon' as AgencyKey },
  dijonSud: { name: 'secteur_dijon_sud', agency: 'dijon' as AgencyKey },
  est: { name: 'secteur_est_dijonnais', agency: 'cote' as AgencyKey },
  beaune: { name: 'secteur_beaune_vignoble', agency: 'cote' as AgencyKey }
} as const

type SectorKey = keyof typeof SECTORS

export type ResidenceDef = {
  id: string
  name: string
  sector: SectorKey
  municipality: MunicipalityKey
  qpv: boolean
}

export const RESIDENCES: readonly ResidenceDef[] = [
  {
    id: 'SIT-01',
    name: 'Résidence Les Grésilles',
    sector: 'dijonNord',
    municipality: 'dijon',
    qpv: true
  },
  {
    id: 'SIT-02',
    name: 'Résidence La Toison',
    sector: 'dijonNord',
    municipality: 'dijon',
    qpv: false
  },
  {
    id: 'SIT-03',
    name: 'Résidence du Lac',
    sector: 'dijonSud',
    municipality: 'dijon',
    qpv: true
  },
  {
    id: 'SIT-04',
    name: 'Résidence Montchapet',
    sector: 'dijonNord',
    municipality: 'dijon',
    qpv: false
  },
  {
    id: 'SIT-05',
    name: 'Résidence Le Mail',
    sector: 'dijonSud',
    municipality: 'chenove',
    qpv: true
  },
  {
    id: 'SIT-06',
    name: 'Résidence Les Violettes',
    sector: 'dijonNord',
    municipality: 'ahuy',
    qpv: false
  },
  {
    id: 'SIT-07',
    name: 'Résidence Le Belvédère',
    sector: 'dijonNord',
    municipality: 'talant',
    qpv: true
  },
  {
    id: 'SIT-08',
    name: 'Résidence Les Coteaux',
    sector: 'dijonNord',
    municipality: 'fontaine',
    qpv: false
  },
  {
    id: 'SIT-09',
    name: 'Résidence Les Biefs',
    sector: 'dijonSud',
    municipality: 'longvic',
    qpv: true
  },
  {
    id: 'SIT-10',
    name: 'Résidence du Parc',
    sector: 'est',
    municipality: 'auxonne',
    qpv: false
  },
  {
    id: 'SIT-11',
    name: 'Résidence Les Érables',
    sector: 'est',
    municipality: 'quetigny',
    qpv: false
  },
  {
    id: 'SIT-12',
    name: 'Résidence Grand Pré',
    sector: 'est',
    municipality: 'chevigny',
    qpv: false
  },
  {
    id: 'SIT-13',
    name: 'Résidence Les Sources',
    sector: 'est',
    municipality: 'saintApo',
    qpv: false
  },
  {
    id: 'SIT-14',
    name: 'Résidence Les Vignes',
    sector: 'beaune',
    municipality: 'marsannay',
    qpv: false
  },
  {
    id: 'SIT-15',
    name: 'Résidence Saint-Jacques',
    sector: 'beaune',
    municipality: 'beaune',
    qpv: true
  },
  {
    id: 'SIT-16',
    name: 'Résidence Les Remparts',
    sector: 'beaune',
    municipality: 'beaune',
    qpv: false
  },
  {
    id: 'SIT-17',
    name: 'Foyer Darcy',
    sector: 'dijonNord',
    municipality: 'dijon',
    qpv: false
  },
  {
    id: 'SIT-18',
    name: 'Résidence Hyacinthe',
    sector: 'est',
    municipality: 'quetigny',
    qpv: false
  },
  {
    id: 'SIT-19',
    name: 'Résidence La Dheune',
    sector: 'beaune',
    municipality: 'chagny',
    qpv: false
  }
] as const

export type BuildingDef = {
  id: string
  residenceId: string
  name: string
  address: string
  year: number
  floors: number
  elevator: boolean
  heating: 'collectif' | 'individuel'
  entries: readonly string[]
  role: BuildingRole
  units: number
  annexes: number
  commerces?: number
  autres?: number
  funding: readonly FundingCode[]
}

export const BUILDINGS: readonly BuildingDef[] = [
  // Bâtiments pré-1949 (plomb PLB + amiante AMI légitimes)
  {
    id: 'BAT-01',
    residenceId: 'SIT-04',
    name: 'Immeuble Montchapet A',
    address: '14 rue de Montchapet',
    year: 1946,
    floors: 3,
    elevator: false,
    heating: 'individuel',
    entries: ['A', 'B'],
    role: 'standard',
    units: 18,
    annexes: 6,
    commerces: 1,
    funding: ['plai', 'plus']
  },
  {
    id: 'BAT-02',
    residenceId: 'SIT-16',
    name: 'Immeuble Remparts Nord',
    address: '8 boulevard Bretonnière',
    year: 1947,
    floors: 2,
    elevator: false,
    heating: 'individuel',
    entries: ['A'],
    role: 'standard',
    units: 14,
    annexes: 4,
    commerces: 1,
    funding: ['plus', 'pls']
  },
  {
    id: 'BAT-03',
    residenceId: 'SIT-01',
    name: 'Tour Grésilles 1',
    address: '12 avenue Champollion',
    year: 1948,
    floors: 5,
    elevator: true,
    heating: 'collectif',
    entries: ['A', 'B'],
    role: 'standard',
    units: 22,
    annexes: 6,
    funding: ['plai', 'plus']
  },

  // Années 1960–1985 (collectif QPV et périurbain, DPE d/e/f/g, AMI légitime)
  {
    id: 'BAT-04',
    residenceId: 'SIT-01',
    name: 'Bâtiment Grésilles 2',
    address: '16 avenue Champollion',
    year: 1964,
    floors: 5,
    elevator: true,
    heating: 'collectif',
    entries: ['A', 'B', 'C'],
    role: 'standard',
    units: 28,
    annexes: 8,
    commerces: 1,
    funding: ['plai', 'plus']
  },
  {
    id: 'BAT-05',
    residenceId: 'SIT-01',
    name: 'Bâtiment Grésilles 3',
    address: '20 avenue Champollion',
    year: 1966,
    floors: 4,
    elevator: true,
    heating: 'collectif',
    entries: ['A', 'B'],
    role: 'demolir',
    units: 8,
    annexes: 2,
    funding: ['plai']
  },
  {
    id: 'BAT-06',
    residenceId: 'SIT-03',
    name: 'Bâtiment Lac A',
    address: '4 avenue du Lac',
    year: 1969,
    floors: 6,
    elevator: true,
    heating: 'collectif',
    entries: ['A', 'B', 'C'],
    role: 'standard',
    units: 30,
    annexes: 8,
    funding: ['plai', 'plus']
  },
  {
    id: 'BAT-07',
    residenceId: 'SIT-03',
    name: 'Bâtiment Lac B',
    address: '8 avenue du Lac',
    year: 1971,
    floors: 5,
    elevator: true,
    heating: 'collectif',
    entries: ['A', 'B'],
    role: 'rehab',
    units: 12,
    annexes: 3,
    funding: ['plai', 'plus']
  },
  {
    id: 'BAT-08',
    residenceId: 'SIT-05',
    name: 'Bâtiment Mail A',
    address: '3 rue Armand Thibaut',
    year: 1973,
    floors: 5,
    elevator: true,
    heating: 'collectif',
    entries: ['A', 'B'],
    role: 'standard',
    units: 24,
    annexes: 6,
    commerces: 1,
    funding: ['plai', 'plus']
  },
  {
    id: 'BAT-09',
    residenceId: 'SIT-05',
    name: 'Bâtiment Mail B',
    address: '7 rue Armand Thibaut',
    year: 1975,
    floors: 4,
    elevator: true,
    heating: 'collectif',
    entries: ['A', 'B'],
    role: 'standard',
    units: 22,
    annexes: 6,
    funding: ['plai', 'plus']
  },
  {
    id: 'BAT-10',
    residenceId: 'SIT-07',
    name: 'Bâtiment Belvédère A',
    address: '18 boulevard de Troyes',
    year: 1976,
    floors: 5,
    elevator: true,
    heating: 'collectif',
    entries: ['A', 'B'],
    role: 'standard',
    units: 22,
    annexes: 6,
    funding: ['plai', 'plus']
  },
  {
    id: 'BAT-11',
    residenceId: 'SIT-09',
    name: 'Bâtiment Biefs A',
    address: '11 rue Jules Guesde',
    year: 1978,
    floors: 4,
    elevator: true,
    heating: 'collectif',
    entries: ['A', 'B'],
    role: 'standard',
    units: 20,
    annexes: 5,
    funding: ['plai', 'plus']
  },
  {
    id: 'BAT-12',
    residenceId: 'SIT-15',
    name: 'Bâtiment Saint-Jacques A',
    address: '22 rue du Faubourg Saint-Jacques',
    year: 1979,
    floors: 4,
    elevator: true,
    heating: 'collectif',
    entries: ['A', 'B'],
    role: 'standard',
    units: 20,
    annexes: 5,
    funding: ['plai', 'plus']
  },
  {
    id: 'BAT-13',
    residenceId: 'SIT-06',
    name: 'Bâtiment Violettes A',
    address: '15 rue des Violettes',
    year: 1982,
    floors: 3,
    elevator: false,
    heating: 'individuel',
    entries: ['A', 'B'],
    role: 'standard',
    units: 16,
    annexes: 4,
    funding: ['plus', 'pls']
  },
  {
    id: 'BAT-14',
    residenceId: 'SIT-10',
    name: 'Bâtiment Parc A',
    address: '6 allée du Parc',
    year: 1984,
    floors: 3,
    elevator: false,
    heating: 'individuel',
    entries: ['A', 'B'],
    role: 'standard',
    units: 16,
    annexes: 4,
    autres: 2,
    funding: ['plus', 'pls']
  },

  // Années 1986–2005 (mixte, lots à vendre HLM, AMI sur <= 1996)
  {
    id: 'BAT-15',
    residenceId: 'SIT-08',
    name: 'Bâtiment Coteaux A',
    address: '9 rue des Coteaux',
    year: 1988,
    floors: 3,
    elevator: false,
    heating: 'individuel',
    entries: ['A', 'B'],
    role: 'vente',
    units: 10,
    annexes: 4,
    funding: ['plus', 'pls']
  },
  {
    id: 'BAT-16',
    residenceId: 'SIT-08',
    name: 'Bâtiment Coteaux B',
    address: '13 rue des Coteaux',
    year: 1991,
    floors: 3,
    elevator: false,
    heating: 'individuel',
    entries: ['A', 'B'],
    role: 'standard',
    units: 16,
    annexes: 5,
    funding: ['plus', 'pls']
  },
  {
    id: 'BAT-17',
    residenceId: 'SIT-11',
    name: 'Bâtiment Érables A',
    address: '5 avenue de Bourgogne',
    year: 1994,
    floors: 4,
    elevator: true,
    heating: 'collectif',
    entries: ['A', 'B'],
    role: 'standard',
    units: 20,
    annexes: 6,
    funding: ['plus', 'pls']
  },
  {
    id: 'BAT-18',
    residenceId: 'SIT-12',
    name: 'Bâtiment Grand Pré A',
    address: '10 rue du Grand Pré',
    year: 1996,
    floors: 3,
    elevator: false,
    heating: 'individuel',
    entries: ['A', 'B'],
    role: 'vente',
    units: 8,
    annexes: 3,
    funding: ['plus', 'pls']
  },
  {
    id: 'BAT-19',
    residenceId: 'SIT-12',
    name: 'Bâtiment Grand Pré B',
    address: '14 rue du Grand Pré',
    year: 1999,
    floors: 3,
    elevator: false,
    heating: 'individuel',
    entries: ['A', 'B'],
    role: 'standard',
    units: 16,
    annexes: 4,
    funding: ['plus', 'pls']
  },
  {
    id: 'BAT-20',
    residenceId: 'SIT-14',
    name: 'Bâtiment Vignes A',
    address: '19 rue de Mazy',
    year: 2001,
    floors: 2,
    elevator: false,
    heating: 'individuel',
    entries: ['A', 'B'],
    role: 'standard',
    units: 14,
    annexes: 4,
    funding: ['plus', 'pls', 'pli']
  },
  {
    id: 'BAT-21',
    residenceId: 'SIT-13',
    name: 'Bâtiment Sources A',
    address: '21 rue de la Redoute',
    year: 2003,
    floors: 3,
    elevator: false,
    heating: 'individuel',
    entries: ['A', 'B'],
    role: 'standard',
    units: 16,
    annexes: 5,
    funding: ['plus', 'pls']
  },
  {
    id: 'BAT-22',
    residenceId: 'SIT-19',
    name: 'Bâtiment Dheune A',
    address: '17 rue du Bourg',
    year: 2005,
    floors: 3,
    elevator: false,
    heating: 'individuel',
    entries: ['A', 'B'],
    role: 'standard',
    units: 14,
    annexes: 4,
    funding: ['plus', 'pls', 'pli']
  },

  // Années 2006–2026 (récents DPE a/b/c, fin. mixte, foyer, neuf à livrer, hors exploitation, sorti)
  {
    id: 'BAT-23',
    residenceId: 'SIT-02',
    name: 'Bâtiment Toison A',
    address: '28 avenue de Langres',
    year: 2009,
    floors: 4,
    elevator: true,
    heating: 'collectif',
    entries: ['A', 'B'],
    role: 'standard',
    units: 20,
    annexes: 6,
    commerces: 1,
    funding: ['plus', 'pls', 'pli']
  },
  {
    id: 'BAT-24',
    residenceId: 'SIT-02',
    name: 'Bâtiment Toison B',
    address: '32 avenue de Langres',
    year: 2012,
    floors: 4,
    elevator: true,
    heating: 'collectif',
    entries: ['A', 'B'],
    role: 'standard',
    units: 18,
    annexes: 5,
    funding: ['plus', 'pls', 'libre']
  },
  {
    id: 'BAT-25',
    residenceId: 'SIT-11',
    name: 'Bâtiment Érables B',
    address: '9 avenue de Bourgogne',
    year: 2015,
    floors: 4,
    elevator: true,
    heating: 'collectif',
    entries: ['A', 'B'],
    role: 'standard',
    units: 18,
    annexes: 5,
    funding: ['plai', 'plus', 'pls']
  },
  {
    id: 'BAT-26',
    residenceId: 'SIT-13',
    name: 'Bâtiment Sources B',
    address: '25 rue de la Redoute',
    year: 2017,
    floors: 3,
    elevator: false,
    heating: 'individuel',
    entries: ['A', 'B'],
    role: 'standard',
    units: 16,
    annexes: 4,
    funding: ['plus', 'pls', 'pli']
  },
  {
    id: 'BAT-27',
    residenceId: 'SIT-04',
    name: 'Bâtiment Montchapet B',
    address: '24 rue de Montchapet',
    year: 2019,
    floors: 4,
    elevator: true,
    heating: 'collectif',
    entries: ['A'],
    role: 'standard',
    units: 14,
    annexes: 4,
    commerces: 1,
    funding: ['pls', 'pli', 'libre']
  },
  {
    id: 'BAT-28',
    residenceId: 'SIT-14',
    name: 'Bâtiment Vignes B',
    address: '23 rue de Mazy',
    year: 2021,
    floors: 2,
    elevator: false,
    heating: 'individuel',
    entries: ['A'],
    role: 'standard',
    units: 12,
    annexes: 3,
    funding: ['plai', 'plus', 'pls']
  },
  {
    id: 'BAT-29',
    residenceId: 'SIT-18',
    name: 'Îlot Hyacinthe A',
    address: '2 allée des Platanes',
    year: 2023,
    floors: 4,
    elevator: true,
    heating: 'collectif',
    entries: ['A', 'B'],
    role: 'standard',
    units: 16,
    annexes: 4,
    funding: ['plai', 'plus', 'pls']
  },
  {
    id: 'BAT-30',
    residenceId: 'SIT-18',
    name: 'Îlot Hyacinthe B',
    address: '6 allée des Platanes',
    year: 2026,
    floors: 4,
    elevator: true,
    heating: 'collectif',
    entries: ['A'],
    role: 'livrer',
    units: 6,
    annexes: 0,
    funding: ['plai', 'plus']
  },
  {
    id: 'BAT-31',
    residenceId: 'SIT-17',
    name: 'Foyer Darcy',
    address: '10 place Darcy',
    year: 2011,
    floors: 4,
    elevator: true,
    heating: 'collectif',
    entries: ['A'],
    role: 'foyer',
    units: 15,
    annexes: 0,
    funding: ['plai']
  },
  {
    id: 'BAT-32',
    residenceId: 'SIT-09',
    name: 'Annexe Technique Biefs',
    address: '15 rue Jules Guesde',
    year: 1974,
    floors: 1,
    elevator: false,
    heating: 'individuel',
    entries: ['A'],
    role: 'hors_exploitation',
    units: 4,
    annexes: 0,
    autres: 2,
    funding: ['plus']
  },
  {
    id: 'BAT-33',
    residenceId: 'SIT-08',
    name: 'Pavillons Coteaux Cédés',
    address: '2 impasse des Coteaux',
    year: 1986,
    floors: 1,
    elevator: false,
    heating: 'individuel',
    entries: ['A'],
    role: 'sorti',
    units: 4,
    annexes: 0,
    funding: ['plus']
  }
] as const

export const FIRST_NAMES = [
  'Camille',
  'Lucas',
  'Chloé',
  'Inès',
  'Hugo',
  'Léa',
  'Adam',
  'Manon',
  'Nathan',
  'Jade',
  'Louis',
  'Emma',
  'Raphaël',
  'Louise',
  'Arthur',
  'Alice',
  'Gabriel',
  'Rose',
  'Paul',
  'Anna',
  'Léo',
  'Sarah',
  'Jules',
  'Zoé',
  'Maël',
  'Lina',
  'Noah',
  'Ambre',
  'Ethan',
  'Juliette',
  'Théo',
  'Clara',
  'Sacha',
  'Eva',
  'Tom',
  'Romane',
  'Mathis',
  'Margaux',
  'Enzo',
  'Agathe',
  'Nolan',
  'Mila',
  'Clément',
  'Lou',
  'Baptiste',
  'Éléna',
  'Maxime',
  'Océane',
  'Romain',
  'Célia',
  'Yanis',
  'Nadia',
  'Karim',
  'Fatima',
  'Mehdi',
  'Samira',
  'Sofiane',
  'Amina',
  'Olivier',
  'Sophie'
] as const

export const LAST_NAMES = [
  'Martin',
  'Bernard',
  'Dubois',
  'Thomas',
  'Robert',
  'Richard',
  'Petit',
  'Durand',
  'Leroy',
  'Moreau',
  'Simon',
  'Laurent',
  'Lefebvre',
  'Michel',
  'Garcia',
  'David',
  'Bertrand',
  'Roux',
  'Vincent',
  'Fournier',
  'Morel',
  'Girard',
  'André',
  'Mercier',
  'Dupont',
  'Lambert',
  'Bonnet',
  'François',
  'Martinez',
  'Legrand',
  'Garnier',
  'Faure',
  'Rousseau',
  'Blanc',
  'Guérin',
  'Muller',
  'Henry',
  'Roussel',
  'Nicolas',
  'Perrin',
  'Morin',
  'Mathieu',
  'Clément',
  'Gauthier',
  'Dumont',
  'Lopez',
  'Fontaine',
  'Chevalier',
  'Robin',
  'Masson',
  'Benali',
  'Haddad',
  'Diallo',
  'Kone',
  'Mansouri',
  'Bouchard',
  'Giraud',
  'Colin',
  'Vidal',
  'Caron'
] as const

export const HOUSING_SPECS = [
  { rooms: 1, baseArea: 30, spread: 5 },
  { rooms: 2, baseArea: 45, spread: 7 },
  { rooms: 3, baseArea: 63, spread: 8 },
  { rooms: 3, baseArea: 69, spread: 6 },
  { rooms: 4, baseArea: 79, spread: 9 },
  { rooms: 5, baseArea: 93, spread: 10 }
] as const

/** Loyer mensuel HC indicatif au m² (en centimes) par financement : plai < plus < pls < pli < libre. */
export const RENT_CENTS_PER_SQM: Record<FundingCode, { min: number; max: number }> = {
  plai: { min: 545, max: 605 },
  plus: { min: 630, max: 720 },
  pls: { min: 805, max: 930 },
  pli: { min: 1040, max: 1180 },
  libre: { min: 1250, max: 1420 }
}

export const PAYMENT_LABELS = [
  'Prélèvement SEPA',
  'Virement bancaire',
  'Chèque',
  'Espèces (Eficash)',
  'Carte bancaire'
] as const

export const CONTINGENTS = [
  'bailleur',
  'prefecture',
  'action_logement',
  'collectivite',
  'fonctionnaires',
  'autre'
] as const

export const CLAIM_CHANNELS = [
  'telephone',
  'email',
  'portail_locataire',
  'courrier',
  'accueil_agence'
] as const

export type ProviderDef = {
  id: string
  name: string
  trades: readonly string[]
}

export const PROVIDERS: readonly ProviderDef[] = [
  { id: '812345678', name: 'Dijon Fluides', trades: ['PLO', 'CHAU'] },
  {
    id: '004567891',
    name: 'Expertam Diagnostics',
    trades: ['AMI', 'PLB', 'DPE', 'DEL', 'DGZ', 'DDT']
  },
  { id: '390112233', name: 'Bourgogne Peinture', trades: ['PEI'] },
  { id: '512000148', name: 'Sols 21', trades: ['SOL'] },
  { id: '082451930', name: 'Élec Côte-d’Or', trades: ['ELE'] },
  { id: '443908712', name: 'Menuiserie du Parc', trades: ['MEN', 'SER'] },
  { id: '751902344', name: 'Bourgogne Hygiène 3D', trades: ['NUI'] },
  { id: '328901145', name: 'Propreté Dijonnaise', trades: ['NET'] },
  { id: '609123450', name: 'Thermic Est', trades: ['CHAU', 'PLO', 'GRO'] },
  {
    id: '019843210',
    name: 'Diagimmo 21',
    trades: ['AMI', 'PLB', 'DPE', 'DEL', 'DGZ', 'DDT']
  }
] as const

export const TRADE_SPECS: Record<
  string,
  { tasks: readonly string[]; minEuros: number; maxEuros: number; tva: number }
> = {
  AMI: {
    tasks: ['Repérage amiante avant travaux', 'Prélèvement colle et faïence'],
    minEuros: 140,
    maxEuros: 260,
    tva: 20
  },
  PLB: {
    tasks: ['Constat de risque d’exposition au plomb (CREP)', 'Contrôle peintures menuiseries'],
    minEuros: 160,
    maxEuros: 290,
    tva: 20
  },
  DPE: {
    tasks: ['Réalisation DPE réglementaire', 'Visite thermique et relevé'],
    minEuros: 120,
    maxEuros: 190,
    tva: 20
  },
  DEL: {
    tasks: ['Contrôle installation électrique intérieure'],
    minEuros: 110,
    maxEuros: 170,
    tva: 20
  },
  DGZ: {
    tasks: ['Contrôle installation intérieure gaz'],
    minEuros: 110,
    maxEuros: 170,
    tva: 20
  },
  DDT: {
    tasks: [
      'Diagnostic amiante\nDiagnostic électricité\nDiagnostic gaz',
      'DPE réglementaire\nDiagnostic électricité\nMesurage loi Boutin'
    ],
    minEuros: 360,
    maxEuros: 540,
    tva: 20
  },
  NUI: {
    tasks: [
      'Traitement punaises de lit par nébulisation',
      'Désinsectisation blattes cuisine et salle d’eau',
      'Dératisation locaux communs'
    ],
    minEuros: 220,
    maxEuros: 680,
    tva: 10
  },
  PLO: {
    tasks: [
      'Dépose mitigeur, joint et flexible\nRemplacement siphon évier',
      'Remplacement mécanisme chasse d’eau\nContrôle étanchéité',
      'Débouchage colonne cuisine\nRemplacement joint douche'
    ],
    minEuros: 180,
    maxEuros: 890,
    tva: 10
  },
  ELE: {
    tasks: [
      'Mise en sécurité tableau électrique\nRemplacement prises séjour',
      'Remplacement convecteur chambre\nContrôle mise à la terre'
    ],
    minEuros: 210,
    maxEuros: 950,
    tva: 10
  },
  PEI: {
    tasks: [
      'Lessivage et peinture plafond séjour\nReprise murs entrée',
      'Remise en peinture complète cuisine et salle de bain'
    ],
    minEuros: 480,
    maxEuros: 1850,
    tva: 10
  },
  SOL: {
    tasks: [
      'Dépose PVC usagé\nRagréage et pose sol PVC séjour',
      'Reprise plinthes et barres de seuil'
    ],
    minEuros: 420,
    maxEuros: 1450,
    tva: 10
  },
  MEN: {
    tasks: [
      'Remplacement treuil volet roulant\nRéglage tablier',
      'Réglage fenêtre chambre\nRemplacement joint'
    ],
    minEuros: 190,
    maxEuros: 720,
    tva: 10
  },
  SER: {
    tasks: [
      'Remplacement cylindre porte palière et 3 clés',
      'Réglage gâche électrique et ferme-porte'
    ],
    minEuros: 140,
    maxEuros: 420,
    tva: 10
  },
  CHAU: {
    tasks: [
      'Purge radiateurs\nRemplacement robinet thermostatique',
      'Dépannage chaudière individuelle\nRemplacement sonde'
    ],
    minEuros: 150,
    maxEuros: 680,
    tva: 10
  },
  GRO: {
    tasks: [
      'Remplacement circulateur chaufferie collective\nÉquilibrage colonnes montantes',
      'Réfection étanchéité toiture-terrasse\nReprise acrotères'
    ],
    minEuros: 3200,
    maxEuros: 12500,
    tva: 5.5
  },
  NET: {
    tasks: [
      'Débarras encombrants\nNettoyage complet avant relocation',
      'Nettoyage haute pression hall et locaux poubelles'
    ],
    minEuros: 240,
    maxEuros: 980,
    tva: 20
  }
}

export type ClaimTemplate = {
  message: string
  commonScope?: 'entree' | 'batiment' | 'residence'
  requiresElevator?: boolean
  requiresCollectiveHeating?: boolean
  workCode?: string
  minCloseDays: number
  maxCloseDays: number
}

export const CLAIM_TEMPLATES: readonly ClaimTemplate[] = [
  // Technique logement
  {
    message:
      'Bonjour, j’ai une fuite importante sous l’évier de la cuisine depuis hier soir, l’eau coule dans le meuble même robinet fermé.',
    workCode: 'PLO',
    minCloseDays: 2,
    maxCloseDays: 7
  },
  {
    message:
      'La chasse d’eau des WC coule en continu depuis une semaine, j’ai peur que ma facture d’eau explose. Pouvez-vous envoyer un plombier ?',
    workCode: 'PLO',
    minCloseDays: 3,
    maxCloseDays: 10
  },
  {
    message:
      'Il n’y a plus de pression d’eau chaude dans la douche, uniquement un mince filet tiède le matin.',
    workCode: 'PLO',
    minCloseDays: 4,
    maxCloseDays: 12
  },
  {
    message:
      'Le volet roulant de la chambre des enfants est bloqué fermé depuis trois jours, la manivelle tourne dans le vide.',
    workCode: 'MEN',
    minCloseDays: 5,
    maxCloseDays: 18
  },
  {
    message:
      'La fenêtre du salon ne ferme plus hermétiquement, on sent un courant d’air froid constant.',
    workCode: 'MEN',
    minCloseDays: 7,
    maxCloseDays: 25
  },
  {
    message:
      'Des taches noires de moisissure apparaissent autour de la bouche de VMC dans la salle de bain malgré l’aération quotidienne.',
    workCode: 'PEI',
    minCloseDays: 10,
    maxCloseDays: 32
  },
  {
    message:
      'Le radiateur du séjour reste complètement froid alors que ceux des chambres chauffent normalement.',
    requiresCollectiveHeating: true,
    workCode: 'CHAU',
    minCloseDays: 2,
    maxCloseDays: 8
  },
  {
    message:
      'Ma chaudière individuelle se met en sécurité erreur F4 deux fois par jour, je n’ai plus de chauffage ni d’eau chaude.',
    workCode: 'CHAU',
    minCloseDays: 1,
    maxCloseDays: 4
  },
  {
    message:
      'La serrure de ma porte d’entrée accroche énormément, j’ai mis dix minutes à rentrer chez moi ce soir.',
    workCode: 'SER',
    minCloseDays: 1,
    maxCloseDays: 5
  },
  {
    message:
      'Les prises de la cuisine ne fonctionnent plus depuis ce matin et le disjoncteur saute dès que je branche la bouilloire.',
    workCode: 'ELE',
    minCloseDays: 2,
    maxCloseDays: 6
  },
  {
    message:
      'Le revêtement de sol PVC se décolle dangereusement devant la porte de la salle de bain, je manque de trébucher.',
    workCode: 'SOL',
    minCloseDays: 8,
    maxCloseDays: 28
  },
  {
    message:
      'J’ai découvert des piqûres et des traces de punaises de lit sur mon matelas. Je ne sais plus quoi faire, aidez-moi vite.',
    workCode: 'NUI',
    minCloseDays: 3,
    maxCloseDays: 14
  },
  {
    message:
      'Nous voyons des cafards sortir derrière l’évier la nuit depuis deux semaines malgré les pièges achetés.',
    workCode: 'NUI',
    minCloseDays: 4,
    maxCloseDays: 15
  },
  {
    message:
      'Infiltration d’eau au plafond de la chambre lors de l’orage d’hier, la peinture cloque.',
    workCode: 'PEI',
    minCloseDays: 6,
    maxCloseDays: 30
  },
  {
    message:
      'L’interphone dans mon appartement ne sonne plus et je ne peux plus ouvrir la porte d’en bas aux livreurs ni aux infirmières.',
    workCode: 'ELE',
    minCloseDays: 5,
    maxCloseDays: 16
  },

  // Urgences sécurité / intégrité physique & obligations réglementaires
  {
    message:
      'URGENT : forte odeur de gaz dans la cuisine près du robinet d’arrêt, j’ai fermé l’arrivée et ouvert les fenêtres !',
    workCode: 'CHAU',
    minCloseDays: 1,
    maxCloseDays: 2
  },
  {
    message:
      'Le tableau électrique sent le brûlé et a fait des étincelles ce soir, j’ai tout coupé par peur d’un incendie avec mes enfants.',
    workCode: 'ELE',
    minCloseDays: 1,
    maxCloseDays: 2
  },
  {
    message:
      'Le garde-corps du balcon bouge fortement quand on s’appuie dessus, c’est extrêmement dangereux pour ma fille de 4 ans.',
    workCode: 'SER',
    minCloseDays: 2,
    maxCloseDays: 7
  },
  {
    message:
      'Le détecteur de fumée bippe toutes les minutes jour et nuit et je n’arrive pas à l’atteindre seul.',
    workCode: 'ELE',
    minCloseDays: 2,
    maxCloseDays: 6
  },
  {
    message:
      'Un morceau de plâtre s’est détaché du plafond de la salle d’eau et a failli tomber sur moi.',
    workCode: 'PEI',
    minCloseDays: 2,
    maxCloseDays: 10
  },
  {
    message:
      'Il fait 14 degrés dans l’appartement depuis 48h, le chauffage collectif est coupé dans tout l’immeuble et ma mère est âgée.',
    commonScope: 'batiment',
    requiresCollectiveHeating: true,
    workCode: 'CHAU',
    minCloseDays: 1,
    maxCloseDays: 3
  },

  // Parties communes (ascenseur uniquement sur immeubles équipés)
  {
    message:
      'L’ascenseur de l’entrée A est encore en panne bloqué au 2e étage, impossible pour les personnes âgées de descendre les courses.',
    commonScope: 'entree',
    requiresElevator: true,
    minCloseDays: 1,
    maxCloseDays: 4
  },
  {
    message: 'La porte de l’ascenseur fait un bruit métallique inquiétant et se referme trop vite.',
    commonScope: 'entree',
    requiresElevator: true,
    minCloseDays: 2,
    maxCloseDays: 7
  },
  {
    message:
      'La porte du hall d’entrée ne ferme plus depuis le week-end dernier, n’importe qui peut entrer dans l’immeuble la nuit.',
    commonScope: 'entree',
    workCode: 'SER',
    minCloseDays: 2,
    maxCloseDays: 8
  },
  {
    message:
      'L’éclairage de la cage d’escalier entre le 1er et le 3e étage est HS, on descend dans le noir complet.',
    commonScope: 'entree',
    workCode: 'ELE',
    minCloseDays: 2,
    maxCloseDays: 6
  },
  {
    message:
      'Le local poubelles déborde et des matelas encombrent l’accès depuis une semaine, ça sent très mauvais.',
    commonScope: 'residence',
    workCode: 'NET',
    minCloseDays: 2,
    maxCloseDays: 7
  },
  {
    message:
      'Des tags ont été faits dans le hall d’entrée et les boîtes aux lettres ont été forcées.',
    commonScope: 'entree',
    workCode: 'NET',
    minCloseDays: 4,
    maxCloseDays: 15
  },
  {
    message:
      'Le portail du parking souterrain reste bloqué ouvert, des véhicules extérieurs se garent sur nos places.',
    commonScope: 'residence',
    workCode: 'SER',
    minCloseDays: 3,
    maxCloseDays: 12
  },
  {
    message: 'Des rats ont été vus autour des conteneurs enterrés près du bâtiment.',
    commonScope: 'residence',
    workCode: 'NUI',
    minCloseDays: 3,
    maxCloseDays: 10
  },
  {
    message:
      'Grosse fuite sur la colonne montante d’eau dans le couloir des caves, l’eau stagne au sol.',
    commonScope: 'batiment',
    workCode: 'PLO',
    minCloseDays: 1,
    maxCloseDays: 4
  },

  // Voisinage & incivilités
  {
    message:
      'Tapage nocturne quasi tous les week-ends jusqu’à 3h du matin au-dessus de chez moi, je n’en peux plus, j’ai appelé la police deux fois.',
    minCloseDays: 10,
    maxCloseDays: 35
  },
  {
    message:
      'Mon voisin laisse ses sacs poubelles sur le palier toute la semaine, l’odeur rentre dans mon logement.',
    minCloseDays: 5,
    maxCloseDays: 18
  },
  {
    message:
      'Le chien de l’appartement voisin aboie sans arrêt toute la journée dès que ses propriétaires partent travailler.',
    minCloseDays: 8,
    maxCloseDays: 28
  },
  {
    message:
      'Des regroupements bruyants dans le hall tous les soirs intimident les résidents, merci de faire le nécessaire.',
    commonScope: 'batiment',
    minCloseDays: 12,
    maxCloseDays: 40
  },
  {
    message:
      'Mon voisin du dessus arrose ses plantes et l’eau sale tombe sur mon linge étendu, malgré mes remarques polies.',
    minCloseDays: 6,
    maxCloseDays: 20
  },

  // Administratif, loyers, APL, assurance, mutation
  {
    message:
      'Bonjour, je n’ai toujours pas reçu ma quittance de loyer du mois dernier dont j’ai besoin pour mon dossier CAF.',
    minCloseDays: 1,
    maxCloseDays: 4
  },
  {
    message:
      'Je ne comprends pas la régularisation de charges de ce mois, le montant est beaucoup plus élevé que l’an dernier. Pouvez-vous me détailler le calcul ?',
    minCloseDays: 4,
    maxCloseDays: 15
  },
  {
    message:
      'Mes APL ont été suspendues par la CAF sans explication et je n’arrive pas à payer le loyer complet ce mois-ci. Pouvez-vous m’aider ?',
    minCloseDays: 3,
    maxCloseDays: 14
  },
  {
    message:
      'Je viens de perdre mon emploi et j’ai du retard sur mon loyer, je voudrais convenir d’un plan d’apurement avant que la dette grossisse.',
    minCloseDays: 3,
    maxCloseDays: 12
  },
  {
    message:
      'Ma famille s’est agrandie avec la naissance de notre deuxième enfant, comment déposer une demande de mutation vers un T4 ?',
    minCloseDays: 2,
    maxCloseDays: 8
  },
  {
    message:
      'Je souhaite savoir si je peux louer un garage ou une place de parking disponible dans ma résidence.',
    minCloseDays: 2,
    maxCloseDays: 9
  },
  {
    message:
      'J’ai reçu un courrier réclamant mon attestation d’assurance habitation alors que je l’ai déjà envoyée à l’agence il y a deux mois.',
    minCloseDays: 1,
    maxCloseDays: 5
  },
  {
    message:
      'Je change de banque le mois prochain, pouvez-vous m’envoyer le mandat SEPA pour mettre à jour mon prélèvement automatique ?',
    minCloseDays: 1,
    maxCloseDays: 4
  },
  {
    message:
      'C’est inadmissible ! Trois fois que j’appelle pour mon problème de chauffage et personne ne me rappelle. Je vais saisir le médiateur.',
    workCode: 'CHAU',
    minCloseDays: 2,
    maxCloseDays: 7
  },
  {
    message:
      'Bonjour, est-ce que mon logement est éligible à l’achat HLM ? J’y habite depuis plus de 10 ans.',
    minCloseDays: 4,
    maxCloseDays: 15
  },
  {
    message:
      'Pouvez-vous me confirmer la date de réception de mon préavis de départ envoyé en recommandé la semaine dernière ?',
    minCloseDays: 1,
    maxCloseDays: 4
  },
  {
    message:
      'Merci pour votre réactivité suite au passage du plombier hier, tout fonctionne parfaitement.',
    minCloseDays: 1,
    maxCloseDays: 2
  }
] as const
