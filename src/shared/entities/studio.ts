import type { EntityDef } from '../types'
import { T, TA, B, S, R, DT, D } from '../dsl'

export const STUDIO_CATEGORIES = [
  'Lead & Enquiry Stage',
  'Case Login & Bank Submission',
  'Pre-Approval, Valuation & FOL',
  'Developer NOC & DLD Closing',
  'Company Ops, DSA & Finance',
  'HR & Staff Operations',
  'Compliance, AML & UAE PDPL',
  'Corporate Governance',
  'Other',
]

export const STUDIO_KINDS = ['Document', 'Letter', 'Form', 'Agreement', 'Certificate', 'Policy', 'Report', 'E-mail']
export const STUDIO_STATUS = ['Draft', 'Final', 'Issued', 'Cancelled']

export const studio: EntityDef[] = [
  {
    key: 'doc_templates',
    label: 'Document template',
    plural: 'Document Studio Templates (40)',
    module: 'documents',
    icon: 'FilePenLine',
    title: ['code', 'title'],
    titleSep: ' – ',
    description:
      '40 official Betterway Mortgage Document Studio & KYC templates on Betterway letterhead. Supports View/Hide/Edit before PDF/DOCX export.',
    fields: [
      T('code', 'Code', { required: true, unique: true, list: true, search: true, section: 'Template' }),
      T('title', 'Title', { required: true, list: true, search: true, span: 2 }),
      S('category', 'Category', STUDIO_CATEGORIES, { required: true, list: true }),
      T('category_id', 'Category ID', { hidden: true }),
      T('stage_tag', 'Stage Tag', { list: true }),
      T('audience', 'Audience', { list: true }),
      S('kind', 'Type', STUDIO_KINDS, { default: 'Document', list: true }),
      S('orientation', 'Page', ['Portrait', 'Landscape'], { default: 'Portrait' }),
      B('letterhead', 'Company letterhead', { default: true }),
      B('active', 'Available', { default: true, list: true }),
      B('is_system', 'Built-in', { readonly: true, list: true }),
      T('tags', 'Tags', { span: 2 }),
      TA('description', 'Purpose'),
      TA('content', 'Template Body', { hidden: true, heavy: true, maxLength: 4_000_000 }),
    ],
    defaultSort: { field: 'code', dir: 'asc' },
  },
  {
    key: 'generated_docs',
    label: 'Generated Document',
    plural: 'Generated Studio Documents',
    module: 'documents',
    icon: 'FileText',
    title: ['doc_no', 'title'],
    titleSep: ' – ',
    panel: true,
    statusField: 'status',
    print: 'studio',
    numbering: { field: 'doc_no', pattern: 'DOC{YY}{seq:5}' },
    description: 'Mortgage mandates, NOC letters, buyout authorizations, and corporate documents generated on Betterway letterhead.',
    fields: [
      T('doc_no', 'Document no.', { readonly: true, list: true, search: true, section: 'Document' }),
      T('title', 'Title', { required: true, list: true, search: true, span: 2 }),
      S('category', 'Category', STUDIO_CATEGORIES, { list: true }),
      S('status', 'Status', STUDIO_STATUS, { default: 'Draft', list: true }),
      R('template_id', 'Template', 'doc_templates', { hidden: true }),
      R('party_id', 'Client / party', 'parties', { list: true }),
      R('mortgage_case_id', 'Mortgage Case', 'mortgage_cases', { list: true }),
      S('orientation', 'Page', ['Portrait', 'Landscape'], { default: 'Portrait' }),
      B('letterhead', 'Company letterhead', { default: true }),
      B('include_seal', 'Include Corporate Seal (Owner Sign-Off)', { default: false }),
      B('include_signature', 'Include Owner Signature', { default: false }),
      B('page_numbers', 'Page numbers in PDF', { default: true }),
      T('footer_text', 'Footer line', { span: 2 }),
      B('ai_assisted', 'AI-assisted', { hidden: true }),
      DT('issued_at', 'Issued at', { readonly: true }),
      D('doc_date', 'Document date'),
      TA('notes', 'Internal notes'),
      TA('content', 'Content', { hidden: true, heavy: true, maxLength: 4_000_000 }),
    ],
    defaultSort: { field: 'id', dir: 'desc' },
  },
]
