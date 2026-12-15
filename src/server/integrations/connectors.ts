export interface ConnectorField {
  key: string
  label: string
  type: 'text' | 'password' | 'select' | 'bool' | 'number' | 'textarea'
  options?: { value: string; label: string }[]
  help?: string
  placeholder?: string
}

export interface ConnectorSection {
  key: string
  title: string
  icon: string
  summary: string
  setup?: string
  fields: ConnectorField[]
  test?: boolean
  webhooks?: { key: string; label: string; path: string; secret?: boolean }[]
}

const t = (key: string, label: string, extra: Partial<ConnectorField> = {}): ConnectorField => ({ key, label, type: 'text', ...extra })
const pw = (key: string, label: string): ConnectorField => ({ key, label, type: 'password' })
const on = (key: string, label: string): ConnectorField => ({ key, label, type: 'bool' })

/** Partner and portal connections for Betterway Mortgages. Credentials are stored encrypted in settings. */
export const CONNECTOR_SECTIONS: ConnectorSection[] = [
  {
    key: 'meta_leads',
    title: 'Meta Lead Ads (Facebook / Instagram)',
    icon: 'Megaphone',
    test: true,
    summary: 'New mortgage Lead Ad submissions arrive in Betterway OS within seconds, de-duplicated and routed by your rules.',
    setup: 'In Meta for Developers create an app, add Webhooks, subscribe the Page to "leadgen" and enter the callback URL and verify token below.',
    webhooks: [{ key: 'meta_webhook_path', label: 'Callback URL', path: '/api/public/meta-leads' }],
    fields: [
      on('meta_enabled', 'Enable Meta Lead Ads'),
      pw('meta_verify_token', 'Webhook verify token'),
      pw('meta_page_token', 'Page access token'),
      pw('meta_app_secret', 'App secret (verifies signatures)'),
    ],
  },
  {
    key: 'property_finder',
    title: 'Property Finder',
    icon: 'Building2',
    test: true,
    summary: 'Mortgage buyer enquiry sync from Property Finder.',
    setup: 'Enter the API credentials issued by your Property Finder partner manager.',
    fields: [
      on('pf_enabled', 'Enable Property Finder'),
      t('pf_api_base', 'API base URL'),
      t('pf_client_id', 'Client / API key ID'),
      pw('pf_client_secret', 'Client secret / API key'),
      t('pf_agency_id', 'Partner ID'),
    ],
  },
  {
    key: 'bayut_dubizzle',
    title: 'Bayut and Dubizzle',
    icon: 'Building2',
    test: true,
    summary: 'Buyer mortgage enquiry sync with Bayut and Dubizzle (Dubizzle Group).',
    setup: 'Enter the partner API credentials issued by Bayut / Dubizzle.',
    fields: [
      on('bayut_enabled', 'Enable Bayut'),
      t('bayut_api_base', 'Bayut API base URL'),
      pw('bayut_api_key', 'Bayut API key'),
      t('bayut_agency_id', 'Bayut partner ID'),
      on('dubizzle_enabled', 'Enable Dubizzle'),
      t('dubizzle_api_base', 'Dubizzle API base URL'),
      pw('dubizzle_api_key', 'Dubizzle API key'),
      t('dubizzle_agency_id', 'Dubizzle partner ID'),
    ],
  },
  {
    key: 'esign',
    title: 'E-signature (DocuSign)',
    icon: 'FileSignature',
    test: true,
    summary: 'Send client mandates, Key Facts Statements (KFS), and fee letters for electronic signature.',
    fields: [
      on('docusign_enabled', 'Enable DocuSign'),
      t('docusign_account_id', 'Account ID'),
      t('docusign_integration_key', 'Integration key'),
      pw('docusign_secret', 'Secret key'),
      t('docusign_base_uri', 'Base URI', { placeholder: 'https://demo.docusign.net' }),
    ],
  },
  {
    key: 'calendar_sync',
    title: 'Google / Outlook calendar',
    icon: 'CalendarDays',
    test: true,
    summary: 'Two-way calendar sync for bank RM consultations, valuations, FOL signings, and trustee dates.',
    fields: [
      on('gcal_enabled', 'Enable Google Calendar'),
      t('gcal_client_id', 'Google client ID'),
      pw('gcal_client_secret', 'Google client secret'),
      on('outlook_enabled', 'Enable Outlook'),
      t('outlook_client_id', 'Microsoft client ID'),
      pw('outlook_client_secret', 'Microsoft client secret'),
    ],
  },
  {
    key: 'bank_partners',
    title: 'UAE Bank & Website Rate Feeds',
    icon: 'Landmark',
    test: true,
    summary: 'Live CBUAE EIBOR, Google Sheet bank rate sync, and betterwaymortgages.ae CMS revalidation.',
    fields: [
      on('website_sync_enabled', 'Enable Website CMS sync'),
      t('website_sync_url', 'Website revalidation endpoint'),
      pw('website_sync_secret', 'Website revalidation secret'),
      t('rate_sheet_csv_url', 'Bank rate sheet CSV URL'),
    ],
  },
]

export const CONNECTOR_FIELDS = CONNECTOR_SECTIONS.flatMap(s => s.fields)
export const CONNECTOR_SECRET_KEYS = CONNECTOR_FIELDS.filter(f => f.type === 'password').map(f => f.key)
