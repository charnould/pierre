import { PANEL_IDENTITY, preloadTab, type Tab } from '@/shared/lib/tab-registry'

export type HomeDoorId = Exclude<Tab, 'home' | 'administration' | 'settings'>

const DOOR_HINT: Record<HomeDoorId, string> = {
  tickets: 'Répondre aux candidats et aux locataires, puis coordonner le suivi avec votre équipe.',
  repayment: 'Suivre les impayés, organiser les relances et piloter les plans d’apurement.',
  automations: 'Définir quand et comment {name} intervient sur vos dossiers et vos données.',
  intake: 'Publier des formulaires simples pour recueillir des réponses et justificatifs.',
  bulk: 'Envoyer des emails, courriers et RCS/SMS à plusieurs destinataires.',
  about: 'Préparer un rendez-vous, un appel ou une réunion avec une synthèse du dossier.',
  insurance: 'Suivre et relancer le renouvellement des attestations d’assurance habitation.',
  relocation: 'Coordonner la gestion locative et la remise en état jusqu’à la prochaine entrée.',
  attributions: 'Suivre les demandes et les étapes d’attribution.',
  ventes: 'Suivre les dossiers de vente et leurs prochaines étapes.'
}

export function doorHint(entry: HomeDoorId, name: string) {
  return DOOR_HINT[entry].replaceAll('{name}', name)
}

export function HomeDoor(p: { entry: HomeDoorId; agentName: string; onOpen: () => void }) {
  const { icon: Icon, label } = PANEL_IDENTITY[p.entry]
  return (
    // eslint-disable-next-line no-restricted-syntax -- Approved desktop/DESIGN.md home door tile button
    <button
      type="button"
      data-door={p.entry}
      className="home-door text-home-ink focus-visible:ring-ring/20 focus-visible:ring-offset-background flex min-h-28 w-full min-w-0 cursor-pointer flex-col items-start gap-1 rounded-md px-4 py-3 text-start outline-none select-none focus-visible:ring-2 focus-visible:ring-offset-2"
      onPointerEnter={() => preloadTab(p.entry)}
      onClick={p.onOpen}
    >
      <Icon aria-hidden className="size-5 shrink-0" strokeWidth={1.5} />
      <span className="font-heading min-w-0 text-base leading-6 font-medium text-balance">
        {label}
      </span>
      <span className="line-clamp-3 font-serif text-sm leading-5 text-pretty">
        {doorHint(p.entry, p.agentName)}
      </span>
    </button>
  )
}
