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
    rcs: { configured: boolean; from: string; secret: string }
    email: { configured: boolean; domain: string; account: string }
    maileva: {
      configured: boolean
      clientId: string
      username: string
      senderId: string
      address: string
      target: '' | 'sandbox' | 'production'
      postalReady: boolean
      electronicReady: boolean
    }
    webhooks: { rcs: string; email: string }
  }
}

export type AdminSetupResponse = {
  texts: Record<string, string | null>
  binaries: string[]
  ready: Record<string, boolean>
}
