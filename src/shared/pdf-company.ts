import type { PDFDocument } from 'pdf-lib'
import { BW_COMPANY_NAME } from './corporate-footer'

/** A PDF carries the company's name in its details, not the name of the tool that made it. */
export function markCompanyPdf(doc: PDFDocument): void {
  doc.setProducer(BW_COMPANY_NAME)
  doc.setCreator(BW_COMPANY_NAME)
  doc.setAuthor(BW_COMPANY_NAME)
}
