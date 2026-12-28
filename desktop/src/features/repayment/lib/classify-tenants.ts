export type TenantRepaymentRow = {
  id_bail: string
  id_client: string
  solde_locataire: number
  ratio_dette_loyer?: number | null
} & Record<string, unknown>
