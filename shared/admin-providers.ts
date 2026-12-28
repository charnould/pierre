export type EmailProviderId = '' | 'cm' | 'mailpace'
export type MobileProviderId = '' | 'cm'
export type MailProviderId = '' | 'maileva'

export type AdminEmailProviderView =
  | { provider: ''; configured: false; domain: '' }
  | { provider: 'cm'; configured: boolean; domain: string; account: string }
  | { provider: 'mailpace'; configured: boolean; domain: string }

export type AdminMobileProviderView =
  | { provider: ''; configured: false }
  | { provider: 'cm'; configured: boolean; from: string; secret: string }

export type AdminMailProviderView =
  | { provider: ''; configured: false }
  | {
      provider: 'maileva'
      configured: boolean
      clientId: string
      username: string
      senderId: string
      address: string
      target: '' | 'sandbox' | 'production'
      postalReady: boolean
      electronicReady: boolean
    }

export type AdminProvidersResponse = {
  data: {
    ai: {
      configured: boolean
      hasKey?: boolean
      type: string
      baseUrl: string
      model: string
      effort: string
    }
    email: AdminEmailProviderView
    mobile: AdminMobileProviderView
    mail: AdminMailProviderView
    webhooks: { email: string; mobile: string }
  }
}

export type AdminSetupResponse = {
  texts: Record<string, string | null>
  binaries: string[]
  ready: Record<string, boolean>
}
