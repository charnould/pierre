import { describe, expect, it } from 'bun:test'

import {
  DEFAULT_RELOCATION_CONFIG,
  DEFAULT_RELOCATION_UI_SETTINGS,
  type RelocationRotation
} from '@pierre/shared/relocation'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { UiSettingsProvider } from '@/contexts/ui-settings-context'
import { Drawer, DrawerContent } from '@/shared/components/ui/drawer'

import { RelocationComposeBlock } from './relocation-compose-block'
import { RelocationLotDrawer } from './relocation-lot-drawer'
import { RelocationSnapshotCard } from './relocation-snapshot-card'

const rotation: RelocationRotation = {
  id_dossier: 'LOT-42::BAIL-42',
  id_lot: 'LOT-42',
  id_bail_occupant: null,
  statut_patrimonial: 'en_exploitation',
  statut: 'vacant',
  etape: null,
  derniere_activite: null,
  referents: [],
  etiquettes: ['Prioritaire'],
  code_commune_insee: '21231',
  nom_commune: 'Dijon',
  batiment: 'Bat B',
  residence: 'Les Roses',
  entree: 'B',
  numero_etage: 1,
  adresse_voie: '12 rue des Roses',
  gestion_hierarchie: 'Agence Sud',
  nature_du_lot: 'logement',
  nombre_de_pieces: 2,
  surface_en_m2: 45,
  mode_financement: 'PLAI',
  loyer_mensuel_hors_charges_en_euros: 380,
  charges_mensuelles_en_euros: 70,
  classe_dpe: 'b',
  dpe_realise_le: '2024-01-10',
  annee_construction: 2010,
  est_en_qpv: false,
  est_avec_ascenseur: true,
  accessibilite: 'adapte',
  id_rpls: 'RPLS-42',
  id_bail: 'BAIL-42',
  locataire_sortant: 'Martin Sophie',
  locataire_entrant: null,
  debut_bail_le: null,
  bail_sortant: {
    id_bail: 'BAIL-42',
    id_client: 'CLI-42',
    noms_titulaires: 'Martin Sophie',
    emails_titulaires: 'sophie@example.org',
    telephones_titulaires: '+33612345678',
    fin_juridique_bail_le: '2026-05-20',
    liberation_physique_le: '2026-05-20'
  },
  bail_entrant: null,
  jours_de_vacance: 26,
  perte_vacance_en_euros: 390,
  montant_travaux_ht_en_euros: 900,
  montant_travaux_ht_par_m2: 20,
  duree_travaux_en_jours: 30,
  disponibilite_calculee_le: '2026-06-19',
  disponibilite_manuelle_le: null,
  disponibilite_du_logement_le: '2026-06-19',
  jours_conflit_entree: null,
  candidatures: [],
  travaux: [
    {
      id_commande: 'BT-42',
      nom_prestataire: 'Peinture 21',
      prestations: ['Peinture séjour'],
      metiers: ['peinture', 'sol'],
      montant_engage_ht_en_euros: 900,
      montant_facture_ht_en_euros: null,
      commande_emise_le: '2026-05-22',
      debut_travaux_prevu_le: null,
      fin_travaux_prevue_le: '2026-06-19',
      debut_travaux_reel_le: '2026-05-25',
      fin_travaux_reelle_le: null,
      facturation_soldee_le: null
    }
  ],
  jalons: {
    VCO: { etat: 'realise', date: '2026-05-05' },
    ELS: { etat: 'realise', date: '2026-05-20' },
    INS: { etat: 'absent', date: null },
    CAL: { etat: 'absent', date: null },
    SIG: { etat: 'absent', date: null }
  },
  facettes: {
    commercialisation: [
      'Aucune active',
      'Inscription CALEOL à faire',
      'CALEOL en attente',
      'Signature bail à faire'
    ],
    travaux: ['Sans travaux'],
    disponibilite_du_logement_le: []
  }
}

describe('RelocationLotDrawer', () => {
  it('renders embedded snapshot card, verb stack, and timeline filter bar with Cette rotation', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    act(() => {
      root.render(
        <UiSettingsProvider>
          <Drawer open onOpenChange={() => {}}>
            <DrawerContent variant="inspector">
              <RelocationLotDrawer
                url={undefined}
                userLogin="alice"
                today="2026-06-15"
                open
                embedded
                onOpenChange={() => {}}
                sheetOpenToken={1}
                rotation={rotation}
              />
            </DrawerContent>
          </Drawer>
        </UiSettingsProvider>
      )
    })

    const text = document.body.textContent ?? ''
    expect(text).toContain('LOT-42')
    expect(text).toContain('Martin Sophie')
    expect(text).toContain('Dijon')
    expect(text).toContain('En cours')
    expect(text).toContain('Prioritaire')
    expect(text).toContain('Peinture · Sol')
    expect(text).not.toContain('Peinture séjour')
    expect(text).toContain('Cette rotation')
    expect(text).toContain('Modifier la disponibilité')
    expect(text).not.toContain('Changer de panier')
    expect(text).not.toContain('Écarter le lot')

    act(() => {
      root.unmount()
    })
    container.remove()
  })

  it('shows resolved default bucket En cours and Changer de panier verb when additional buckets are configured', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const buckets = ['Travaux lourds', 'Écartés']

    act(() => {
      root.render(
        <UiSettingsProvider>
          <RelocationSnapshotCard
            rotation={rotation}
            today="2026-06-15"
            uiSettings={DEFAULT_RELOCATION_UI_SETTINGS}
            buckets={buckets}
          />
          <RelocationComposeBlock
            rotation={rotation}
            config={{ ...DEFAULT_RELOCATION_CONFIG, buckets }}
            userLogin="alice"
            todayIso="2026-06-15"
            url={undefined}
            composeMode={null}
            submitting={false}
            draftComment=""
            onDraftCommentChange={() => {}}
            draftTags={[]}
            onDraftTagsChange={() => {}}
            onStartMode={() => {}}
            onCancelCompose={() => {}}
            onSubmitNote={() => {}}
            onSubmitAction={() => {}}
            onSubmitDate={() => {}}
            onSubmitTags={() => {}}
            onAssignReferent={() => {}}
            onSubmitBucket={() => {}}
            onImportEml={() => {}}
          />
        </UiSettingsProvider>
      )
    })

    const text = container.textContent ?? ''
    expect(text).toContain('En cours')
    expect(text).toContain('Vacant')
    expect(text).toContain('Changer de panier')

    act(() => {
      root.unmount()
    })
    container.remove()
  })
})
