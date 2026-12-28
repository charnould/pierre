import { describe, expect, it } from 'bun:test'

import { CORE_DATA_CONTRACT } from '@pierre/shared/core-data'
import { DEFAULT_RELOCATION_UI_SETTINGS, type RelocationRotation } from '@pierre/shared/relocation'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import {
  collectRelocationFacetValues,
  filterRelocationRows,
  RELOCATION_DEFAULT_COLUMNS,
  RELOCATION_OPTIONAL_COLUMNS
} from '../hooks/use-relocation-table-preferences'
import {
  formatVacancyDaysParts,
  formatVacancyLossParts,
  vacancySeverity
} from '../lib/relocation-format'
import {
  buildRelocationColumns,
  CommercialisationCell,
  relocationHeaderLabel,
  WorkOrdersCell
} from './relocation-columns'
import {
  applicationStatusSlot,
  ItemStatusStrip,
  VacancyMetricPill,
  workOrderStatusSlot
} from './relocation-pills'

const sampleRotation: RelocationRotation = {
  id_dossier: 'LOT-1::BAIL-1',
  id_lot: 'LOT-1',
  id_bail_occupant: null,
  statut_patrimonial: 'en_exploitation',
  statut: 'vacant',
  etape: null,
  derniere_activite: null,
  referents: [],
  etiquettes: ['Prioritaire'],
  code_commune_insee: '21231',
  nom_commune: 'Dijon',
  batiment: 'Bat A',
  residence: 'Les Lilas',
  entree: 'A',
  numero_etage: 2,
  adresse_voie: '10 rue Verte',
  gestion_hierarchie: 'Agence Nord',
  nature_du_lot: 'logement',
  nombre_de_pieces: 3,
  surface_en_m2: 65,
  mode_financement: 'PLUS',
  loyer_mensuel_hors_charges_en_euros: 450,
  charges_mensuelles_en_euros: 90,
  classe_dpe: 'c',
  dpe_realise_le: '2024-04-01',
  annee_construction: 1998,
  est_en_qpv: true,
  est_avec_ascenseur: true,
  accessibilite: 'accessible',
  id_rpls: 'RPLS-1',
  id_bail: 'BAIL-1',
  locataire_sortant: 'Dupont Jean',
  locataire_entrant: null,
  debut_bail_le: null,
  bail_sortant: {
    id_bail: 'BAIL-1',
    id_client: 'CLI-1',
    noms_titulaires: 'Dupont Jean',
    emails_titulaires: 'dupont@example.org',
    telephones_titulaires: '+33600000001',
    fin_juridique_bail_le: '2026-05-15',
    liberation_physique_le: '2026-05-15'
  },
  bail_entrant: null,
  jours_de_vacance: 31,
  perte_vacance_en_euros: 558,
  montant_travaux_ht_en_euros: 1300,
  montant_travaux_ht_par_m2: 20,
  duree_travaux_en_jours: 35,
  disponibilite_calculee_le: '2026-06-20',
  disponibilite_manuelle_le: null,
  disponibilite_du_logement_le: '2026-06-20',
  jours_conflit_entree: null,
  candidatures: [],
  travaux: [],
  jalons: {
    VCO: { etat: 'realise', date: '2026-05-01' },
    ELS: { etat: 'realise', date: '2026-05-15' },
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

describe('relocation-columns & preferences', () => {
  it('uses exact snake_case columnIds, lowercase vac/j & vac/e headers, signed formatting and 3 severity tiers', () => {
    expect(relocationHeaderLabel('jours_de_vacance')).toBe('vac/j')
    expect(relocationHeaderLabel('perte_vacance_en_euros')).toBe('vac/e')
    expect(relocationHeaderLabel('nom_commune')).toBe('nom_commune')
    expect(relocationHeaderLabel('disponibilite_du_logement_le')).toBe(
      'disponibilite_du_logement_le'
    )

    expect(formatVacancyDaysParts(-12)).toEqual({ number: '−12', unit: 'j' })
    expect(formatVacancyDaysParts(0)).toEqual({ number: '0', unit: 'j' })
    expect(formatVacancyDaysParts(31)).toEqual({ number: '+31', unit: 'j' })
    expect(formatVacancyLossParts(540)).toEqual({ number: '540', unit: '€' })

    expect(vacancySeverity(-5, { warning: 15, critical: 30 })).toBe('normal')
    expect(vacancySeverity(15, { warning: 15, critical: 30 })).toBe('warning')
    expect(vacancySeverity(30, { warning: 15, critical: 30 })).toBe('critical')

    const normalHtml = renderToStaticMarkup(
      createElement(VacancyMetricPill, {
        value: -12,
        parts: formatVacancyDaysParts(-12),
        thresholds: { warning: 15, critical: 30 }
      })
    )
    expect(normalHtml).toContain('data-slot="badge"')
    expect(normalHtml).toContain('data-variant="outline"')
    expect(normalHtml).not.toContain('data-cell-badge')
    expect(normalHtml).toContain('text-muted-foreground')
    expect(normalHtml).toContain('tabular-nums')
    expect(normalHtml).toContain('−12')

    const criticalHtml = renderToStaticMarkup(
      createElement(VacancyMetricPill, {
        value: 31,
        parts: formatVacancyDaysParts(31),
        thresholds: { warning: 15, critical: 30 }
      })
    )
    expect(criticalHtml).toContain('data-cell-badge=""')
    expect(criticalHtml).toContain('tabular-nums')
    expect(criticalHtml).toContain('+31')
    expect(criticalHtml).not.toContain('<svg')
    expect(criticalHtml).not.toContain('data-icon=')

    const cols = buildRelocationColumns({
      allRows: [sampleRotation],
      allDataColumnIds: RELOCATION_DEFAULT_COLUMNS,
      visibleRowIds: [sampleRotation.id_dossier],
      today: '2026-06-15',
      uiSettings: DEFAULT_RELOCATION_UI_SETTINGS,
      unreadCaseIds: new Set(),
      columnFilters: {},
      onColumnFiltersChange: () => {}
    })
    expect(cols.map((c) => c.id)).toEqual(['selection', ...RELOCATION_DEFAULT_COLUMNS])

    const patrimoineContract = CORE_DATA_CONTRACT.find((table) => table.table === 'patrimoine')
    expect(patrimoineContract).toBeDefined()
    const allExposedColumns = new Set<string>([
      ...RELOCATION_DEFAULT_COLUMNS,
      ...RELOCATION_OPTIONAL_COLUMNS
    ])
    for (const column of patrimoineContract!.columns) {
      expect(allExposedColumns.has(column.name)).toBe(true)
    }
  })

  it('filters rows using server-computed facettes and scalar columns', () => {
    const garage: RelocationRotation = {
      ...sampleRotation,
      id_dossier: 'LOT-2::initial',
      id_lot: 'LOT-2',
      nature_du_lot: 'garage',
      facettes: {
        commercialisation: ['En cours'],
        travaux: ['Visite-conseil à faire', 'En retard'],
        disponibilite_du_logement_le: ['Sans date']
      }
    }

    expect(
      filterRelocationRows([sampleRotation, garage], {
        nature_du_lot: ['logement']
      })
    ).toEqual([sampleRotation])
    expect(filterRelocationRows([sampleRotation, garage], { statut: ['Vacant'] })).toEqual([
      sampleRotation,
      garage
    ])
    expect(collectRelocationFacetValues([sampleRotation, garage], 'statut')).toEqual(['Vacant'])
    expect(
      filterRelocationRows([sampleRotation, garage], {
        travaux: ['En retard']
      })
    ).toEqual([garage])
    expect(collectRelocationFacetValues([sampleRotation, garage], 'commercialisation')).toContain(
      'CALEOL en attente'
    )
    expect(collectRelocationFacetValues([sampleRotation, garage], 'travaux')).toContain(
      'Visite-conseil à faire'
    )
  })

  it('maps candidatures and travaux to the unified 4-state OKLCH circular status strip', () => {
    const today = '2026-06-15'
    const appSlots = [
      applicationStatusSlot(
        {
          id_candidature: 'C1',
          noms_candidats: 'A',
          emails_candidats: null,
          telephones_candidats: null,
          contingent_reservataire: null,
          proposition_emise_le: '2026-05-01',
          proposition_expire_le: null,
          visite_logement_prevue_le: null,
          visite_logement_realisee_le: '2026-05-05',
          acceptation_candidat_le: null,
          refus_candidat_le: null,
          inscription_caleol_le: null,
          seance_caleol_prevue_le: null,
          seance_caleol_tenue_le: null,
          decision_caleol: 'attribue',
          rang_caleol: 1
        },
        today,
        null
      ),
      applicationStatusSlot(
        {
          id_candidature: 'C2',
          noms_candidats: 'B',
          emails_candidats: null,
          telephones_candidats: null,
          contingent_reservataire: null,
          proposition_emise_le: '2026-05-10',
          proposition_expire_le: null,
          visite_logement_prevue_le: null,
          visite_logement_realisee_le: '2026-05-12',
          acceptation_candidat_le: null,
          refus_candidat_le: null,
          inscription_caleol_le: null,
          seance_caleol_prevue_le: null,
          seance_caleol_tenue_le: null,
          decision_caleol: null,
          rang_caleol: null
        },
        today,
        null
      ),
      applicationStatusSlot(
        {
          id_candidature: 'C3',
          noms_candidats: 'C',
          emails_candidats: null,
          telephones_candidats: null,
          contingent_reservataire: null,
          proposition_emise_le: '2026-06-01',
          proposition_expire_le: null,
          visite_logement_prevue_le: null,
          visite_logement_realisee_le: null,
          acceptation_candidat_le: null,
          refus_candidat_le: null,
          inscription_caleol_le: null,
          seance_caleol_prevue_le: null,
          seance_caleol_tenue_le: null,
          decision_caleol: null,
          rang_caleol: null
        },
        today,
        null
      ),
      applicationStatusSlot(
        {
          id_candidature: 'C4',
          noms_candidats: 'D',
          emails_candidats: null,
          telephones_candidats: null,
          contingent_reservataire: null,
          proposition_emise_le: '2026-05-01',
          proposition_expire_le: null,
          visite_logement_prevue_le: null,
          visite_logement_realisee_le: null,
          acceptation_candidat_le: null,
          refus_candidat_le: '2026-05-08',
          inscription_caleol_le: null,
          seance_caleol_prevue_le: null,
          seance_caleol_tenue_le: null,
          decision_caleol: null,
          rang_caleol: null
        },
        today,
        null
      )
    ]
    expect(appSlots.map((s) => s.tone)).toEqual(['emerald', 'cobalt', undefined, 'stone'])

    const workSlots = [
      workOrderStatusSlot(
        {
          id_commande: 'W1',
          nom_prestataire: null,
          prestations: ['Peinture'],
          montant_engage_ht_en_euros: 500,
          montant_facture_ht_en_euros: 500,
          commande_emise_le: '2026-05-01',
          debut_travaux_prevu_le: null,
          fin_travaux_prevue_le: '2026-05-15',
          debut_travaux_reel_le: '2026-05-02',
          fin_travaux_reelle_le: '2026-05-14',
          facturation_soldee_le: null
        },
        today
      ),
      workOrderStatusSlot(
        {
          id_commande: 'W2',
          nom_prestataire: null,
          prestations: ['Plomberie'],
          montant_engage_ht_en_euros: 300,
          montant_facture_ht_en_euros: null,
          commande_emise_le: '2026-05-10',
          debut_travaux_prevu_le: null,
          fin_travaux_prevue_le: '2026-06-25',
          debut_travaux_reel_le: '2026-06-01',
          fin_travaux_reelle_le: null,
          facturation_soldee_le: null
        },
        today
      ),
      workOrderStatusSlot(
        {
          id_commande: 'W3',
          nom_prestataire: null,
          prestations: ['Sols'],
          montant_engage_ht_en_euros: 400,
          montant_facture_ht_en_euros: null,
          commande_emise_le: '2026-06-01',
          debut_travaux_prevu_le: null,
          fin_travaux_prevue_le: '2026-06-30',
          debut_travaux_reel_le: null,
          fin_travaux_reelle_le: null,
          facturation_soldee_le: null
        },
        today
      ),
      workOrderStatusSlot(
        {
          id_commande: 'W4',
          nom_prestataire: null,
          prestations: ['Électricité'],
          montant_engage_ht_en_euros: 200,
          montant_facture_ht_en_euros: null,
          commande_emise_le: '2026-05-01',
          debut_travaux_prevu_le: null,
          fin_travaux_prevue_le: '2026-06-01',
          debut_travaux_reel_le: '2026-05-05',
          fin_travaux_reelle_le: null,
          facturation_soldee_le: null
        },
        today
      )
    ]
    expect(workSlots.map((s) => s.tone)).toEqual(['emerald', 'cobalt', undefined, 'crimson'])

    const stripHtml = renderToStaticMarkup(
      createElement(ItemStatusStrip, {
        slots: workSlots,
        ariaLabel: '4 bons de commande travaux'
      })
    )
    expect(stripHtml).toContain('data-pill-tone="emerald"')
    expect(stripHtml).toContain('data-pill-tone="cobalt"')
    expect(stripHtml).toContain('data-pill-tone="crimson"')
    expect(stripHtml.match(/<svg/g)?.length).toBe(4)

    const plannedRotation: RelocationRotation = {
      ...sampleRotation,
      candidatures: [
        {
          id_candidature: 'C2',
          noms_candidats: 'B',
          emails_candidats: null,
          telephones_candidats: null,
          contingent_reservataire: null,
          proposition_emise_le: '2026-05-10',
          proposition_expire_le: null,
          visite_logement_prevue_le: null,
          visite_logement_realisee_le: '2026-05-12',
          acceptation_candidat_le: null,
          refus_candidat_le: null,
          inscription_caleol_le: '2026-05-20',
          seance_caleol_prevue_le: '2026-06-22',
          seance_caleol_tenue_le: null,
          decision_caleol: null,
          rang_caleol: null
        }
      ],
      jalons: {
        ...sampleRotation.jalons,
        ELS: { etat: 'planifie', date: '2026-06-20' },
        INS: { etat: 'realise', date: '2026-05-20' },
        CAL: { etat: 'planifie', date: '2026-06-22' }
      }
    }
    const appsHtml = renderToStaticMarkup(
      createElement(CommercialisationCell, {
        rotation: plannedRotation,
        today,
        timelineDateFormat: 'dd/mm'
      })
    )
    expect(appsHtml).toContain('data-pill-tone="cobalt"')
    expect(appsHtml).toContain('data-step-pill=""')
    expect(appsHtml).toContain('data-step-pill-date=""')
    expect(appsHtml).toContain('data-milestone-code="CAL"')
    expect(appsHtml).toContain('CAL')
    expect(appsHtml).toContain('22/06')

    const appsNoDateHtml = renderToStaticMarkup(
      createElement(CommercialisationCell, {
        rotation: plannedRotation,
        today,
        timelineDateFormat: 'none'
      })
    )
    expect(appsNoDateHtml).toContain('>CAL<')
    expect(appsNoDateHtml).not.toContain('data-step-pill-date')

    const appsYearDateHtml = renderToStaticMarkup(
      createElement(CommercialisationCell, {
        rotation: plannedRotation,
        today,
        timelineDateFormat: 'dd/mm/yy'
      })
    )
    expect(appsYearDateHtml).toContain('22/06/26')

    const signedLeaseHtml = renderToStaticMarkup(
      createElement(CommercialisationCell, {
        rotation: {
          ...plannedRotation,
          statut: 'bail_signe',
          bail_entrant: {
            id_bail: 'B-IN-9',
            id_client: 'CLI-9',
            id_candidature: 'C2',
            noms_titulaires: 'Nouveau Luc',
            emails_titulaires: null,
            telephones_titulaires: null,
            debut_bail_le: '2026-07-01'
          },
          jalons: {
            ...plannedRotation.jalons,
            SIG: { etat: 'realise', date: '2026-06-12' }
          }
        },
        today,
        timelineDateFormat: 'dd/mm'
      })
    )
    expect(signedLeaseHtml).toContain('data-signed-lease=""')
    expect(signedLeaseHtml).toContain('data-pill-tone="emerald"')
    expect(signedLeaseHtml).toContain('data-timeline-arrow=""')
    expect(signedLeaseHtml).toContain('BAIL')
    expect(signedLeaseHtml).toContain('01/07')

    const workHtml = renderToStaticMarkup(
      createElement(WorkOrdersCell, {
        rotation: plannedRotation,
        today,
        hiddenMilestones: [],
        timelineDateFormat: 'dd/mm'
      })
    )
    expect(workHtml).toContain('data-pill-tone="emerald"')
    expect(workHtml).toContain('data-milestone-code="VCO"')
    expect(workHtml).toContain('data-pill-tone="cobalt"')
    expect(workHtml).toContain('data-milestone-code="ELS"')
    expect(workHtml).toContain('data-timeline-arrow=""')
    expect(workHtml).toContain('EDLS')
    expect(workHtml).toContain('20/06')

    const unscheduledWorkHtml = renderToStaticMarkup(
      createElement(WorkOrdersCell, {
        rotation: {
          ...sampleRotation,
          jalons: {
            ...sampleRotation.jalons,
            ELS: { etat: 'absent', date: null }
          }
        },
        today,
        hiddenMilestones: [],
        timelineDateFormat: 'dd/mm'
      })
    )
    expect(unscheduledWorkHtml).toContain('data-milestone-code="ELS"')
    expect(unscheduledWorkHtml).toContain('border-dashed')
    expect(unscheduledWorkHtml).not.toContain('data-pill-tone="cobalt"')

    const readyWorkHtml = renderToStaticMarkup(
      createElement(WorkOrdersCell, {
        rotation: sampleRotation,
        today,
        hiddenMilestones: [],
        timelineDateFormat: 'dd/mm'
      })
    )
    expect(readyWorkHtml).toContain('data-milestone-code="VCO"')
    expect(readyWorkHtml).toContain('data-milestone-code="ELS"')
    expect(readyWorkHtml).toContain('data-pill-tone="emerald"')
    expect(readyWorkHtml).toContain('01/05')
    expect(readyWorkHtml).toContain('15/05')
    expect(readyWorkHtml).toContain('data-availability-kind="theoretical"')
    expect(readyWorkHtml).toContain('border-dashed')
    expect(readyWorkHtml).toContain('DISPO')
    expect(readyWorkHtml).toContain('20/06')

    const readyWorkNoDateHtml = renderToStaticMarkup(
      createElement(WorkOrdersCell, {
        rotation: sampleRotation,
        today,
        hiddenMilestones: [],
        timelineDateFormat: 'none'
      })
    )
    expect(readyWorkNoDateHtml).toContain('>VC<')
    expect(readyWorkNoDateHtml).toContain('>EDLS<')
    expect(readyWorkNoDateHtml).toContain('>DISPO<')
    expect(readyWorkNoDateHtml).not.toContain('data-step-pill-date')

    const manualAvailWorkHtml = renderToStaticMarkup(
      createElement(WorkOrdersCell, {
        rotation: {
          ...sampleRotation,
          disponibilite_manuelle_le: '2026-06-25',
          disponibilite_du_logement_le: '2026-06-25'
        },
        today,
        hiddenMilestones: [],
        timelineDateFormat: 'dd/mm/yy'
      })
    )
    expect(manualAvailWorkHtml).toContain('01/05/26')
    expect(manualAvailWorkHtml).toContain('15/05/26')
    expect(manualAvailWorkHtml).toContain('data-availability-kind="manual"')
    expect(manualAvailWorkHtml).not.toContain('border-dashed')
    expect(manualAvailWorkHtml).toContain('text-foreground')
    expect(manualAvailWorkHtml).toContain('DISPO')
    expect(manualAvailWorkHtml).toContain('25/06/26')

    const workWithOrderAndPlannedHtml = renderToStaticMarkup(
      createElement(WorkOrdersCell, {
        rotation: {
          ...plannedRotation,
          travaux: [
            {
              id_commande: 'W-PRE',
              nom_prestataire: 'Peinture 21',
              prestations: ['Peinture'],
              montant_engage_ht_en_euros: 500,
              montant_facture_ht_en_euros: null,
              commande_emise_le: '2026-06-01',
              debut_travaux_prevu_le: null,
              fin_travaux_prevue_le: '2026-06-30',
              debut_travaux_reel_le: null,
              fin_travaux_reelle_le: null,
              facturation_soldee_le: null
            }
          ]
        },
        today,
        hiddenMilestones: []
      })
    )
    expect(workWithOrderAndPlannedHtml.indexOf('data-milestone-code="VCO"')).toBeLessThan(
      workWithOrderAndPlannedHtml.indexOf('data-milestone-code="ELS"')
    )
    expect(workWithOrderAndPlannedHtml.indexOf('data-milestone-code="ELS"')).toBeLessThan(
      workWithOrderAndPlannedHtml.indexOf('aria-label="1 bon de commande travaux"')
    )
    expect(
      workWithOrderAndPlannedHtml.indexOf('aria-label="1 bon de commande travaux"')
    ).toBeLessThan(workWithOrderAndPlannedHtml.indexOf('data-availability-kind="theoretical"'))

    const emptyAppsHtml = renderToStaticMarkup(
      createElement(CommercialisationCell, {
        rotation: sampleRotation,
        today
      })
    )
    expect(emptyAppsHtml).toContain('text-muted-foreground')
    expect(emptyAppsHtml).not.toContain('text-muted-foreground/40')

    const conflictWorkHtml = renderToStaticMarkup(
      createElement(WorkOrdersCell, {
        rotation: { ...sampleRotation, jours_conflit_entree: 5 },
        today,
        hiddenMilestones: []
      })
    )
    expect(conflictWorkHtml).toContain('data-pill-tone="crimson"')
    expect(conflictWorkHtml).toContain('20/06')
  })
})
