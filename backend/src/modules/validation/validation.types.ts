export type ValidationCode =
  | 'MISSING_FIELD'
  | 'INVALID_NUMBER'
  | 'LINE_TOTAL_MISMATCH'
  | 'SUBTOTAL_MISMATCH'
  | 'TOTAL_MISMATCH'
  | 'DUPLICATE_INVOICE'
  | 'DUPLICATE_FILE'
  | 'INVALID_DATE'
  | 'INVALID_CURRENCY'
  | 'CROSS_DOC_MISMATCH'
  | 'LOW_CONFIDENCE';

export type ValidationSeverity = 'error' | 'warning';

export interface ValidationIssueItem {
  code: ValidationCode;
  severity: ValidationSeverity;
  field: string;
  message: string;
  details: Record<string, unknown>;
}

export interface ExtractedFieldInput {
  value: string | null;
  confidence: number | null;
  source?: string | null;
}

export interface LineItemInput {
  description: string | null;
  quantity: string | null;
  unit_price: string | null;
  amount: string | null;
  confidence: number;
}

export interface ExtractionInput {
  invoice_number: ExtractedFieldInput;
  invoice_date: ExtractedFieldInput;
  due_date?: ExtractedFieldInput;
  supplier_name: ExtractedFieldInput;
  supplier_address?: ExtractedFieldInput;
  customer_name: ExtractedFieldInput;
  customer_address?: ExtractedFieldInput;
  subtotal: ExtractedFieldInput;
  discount?: ExtractedFieldInput;
  tax: ExtractedFieldInput;
  total: ExtractedFieldInput;
  currency: ExtractedFieldInput;
  payment_info?: ExtractedFieldInput;
  line_items: LineItemInput[];
}

export interface CrossDocFieldDiff {
  field: string;
  original_value: string | null;
  compared_value: string | null;
  difference: string | null;
  explanation: string;
}

export interface CrossDocReference {
  documentId: string;
  filename: string;
  invoiceNo: string;
  supplier: string | null;
  invoiceDate?: string | null;
  currency?: string | null;
  subtotal?: string | null;
  tax?: string | null;
  total: string | null;
  lineItemCount?: number | null;
  lineItemSum?: string | null;
  pageNo?: number | null;
  reviewStatus?: string | null;
  sourceType: string;
}

export interface ValidationContext {
  tolerance: string;
  lowConfidenceThreshold: number;
  documentSubtype?: 'invoice' | 'credit_note';
  duplicateFileIds?: string[];
  duplicateInvoiceIds?: string[];
  crossDocMatches?: CrossDocReference[];
}

export interface ValidationResult {
  issues: ValidationIssueItem[];
  needsReview: boolean;
  overallConfidence: number;
}
