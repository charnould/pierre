export const CORE_DATA_CONTRACT = [
  {
    table: 'patrimoine',
    filename: 'core.patrimoine.csv',
    label: 'Patrimoine physique en gestion et pointeur occupant'
  },
  {
    table: 'baux',
    filename: 'core.baux.csv',
    label: 'Baux et dossiers locataires'
  },
  {
    table: 'comptes',
    filename: 'core.comptes.csv',
    label: 'Écritures comptables des comptes locataires'
  },
  {
    table: 'reclamations',
    filename: 'core.reclamations.csv',
    label: 'Réclamations, demandes et relation client'
  },
  {
    table: 'candidatures',
    filename: 'core.candidatures.csv',
    label: 'Candidatures et propositions de logement'
  },
  {
    table: 'travaux',
    filename: 'core.travaux.csv',
    label: 'Bons de commande de travaux et diagnostics'
  }
] as const

export type DatastoreTable = (typeof CORE_DATA_CONTRACT)[number]['table']
export type CoreDataContract = (typeof CORE_DATA_CONTRACT)[number]

export const DATASTORE_TABLES = CORE_DATA_CONTRACT.map(({ table }) => table) as DatastoreTable[]

export const coreDataContractForFilename = (filename: string): CoreDataContract | null =>
  CORE_DATA_CONTRACT.find((contract) => contract.filename === filename) ?? null

export const resemblesCoreDataFilename = (filename: string): boolean =>
  filename.toLocaleLowerCase('en').startsWith('core.')
