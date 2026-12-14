export type ProjectStatus = 'active' | 'paused' | 'completed';
export type IdeaStatus = 'pending' | 'active' | 'done' | 'cancelled';

export interface Tag {
  id: number;
  name: string;
  color: string;
}

export interface Organization {
  id: number;
  name: string;
  isSelf: boolean;
}

export interface Purchase {
  id: number;
  partId: number;
  organizationId: number | null;
  invoiceId: number | null;
  purchaseDate: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  vendor: string;
  link: string;
  notes: string;
  createdAt: string;
}

export interface PartAttachment {
  id: number;
  partId: number;
  title: string;
  originalName: string;
  filePath: string;
  mimeType: string;
  fileSize: number;
  kind: 'image' | 'pdf' | 'document';
  createdAt: string;
}

export interface Part {
  id: number;
  name: string;
  description: string;
  sourceUrl: string;
  imagePath: string | null;
  tagIds: number[];
  createdAt: string;
}

export interface InvoiceItem {
  id: number;
  invoiceId: number;
  partId: number | null;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  notes: string;
}

export interface Invoice {
  id: number;
  organizationId: number;
  invoiceDate: string;
  costDate: string;
  receiptDate: string;
  received: boolean;
  notes: string;
  invoiceImagePath: string | null;
  receiptImagePath: string | null;
  createdAt: string;
}

export interface Project {
  id: number;
  name: string;
  description: string;
  status: ProjectStatus;
  startedAt: string;
  completedAt: string;
  createdAt: string;
}

export interface ProjectPart {
  id: number;
  projectId: number;
  partId: number;
  organizationId: number | null;
  invoiceId?: number | null;
  quantityUsed: number;
  quantityReturned: number;
  dateAssigned: string;
  notes: string;
}

export interface ProjectImage {
  id: number;
  projectId: number;
  imagePath: string;
  caption: string;
  createdAt: string;
}

export interface Idea {
  id: number;
  title: string;
  description: string;
  links: string;
  status: IdeaStatus;
  convertedToProjectId: number | null;
  createdAt: string;
}

export interface IdeaPart {
  id: number;
  ideaId: number;
  partId: number | null;
  partNameManual: string;
  quantityNeeded: number;
  estimatedPrice: number;
  notes: string;
}

export interface BackupLog {
  id: number;
  action: 'export' | 'import';
  filename: string;
  detail: string;
  createdAt: string;
}

// Computed DTOs returned by Store & API
export interface OrgStockBreakdown {
  organizationId: number | null;
  organizationName: string;
  isSelf: boolean;
  purchased: number;
  used: number;
  free: number;
}

export interface PartSummary extends Part {
  tags: Tag[];
  quantityTotal: number;
  quantityInUse: number;
  quantityFree: number;
  totalCost: number;
  avgPrice: number;
  lastVendor: string;
  lastLink: string;
  purchaseCount: number;
  attachmentCount: number;
}

export interface PurchaseView extends Purchase {
  organizationName: string | null;
  partName: string;
}

export interface ProjectPartView extends ProjectPart {
  partName: string;
  partImagePath: string | null;
  partAvgPrice: number;
  organizationName: string | null;
  quantityActive: number;
  activeCost: number;
}

export interface PartDetailDTO {
  part: PartSummary;
  purchases: PurchaseView[];
  usages: Array<ProjectPartView & { projectName: string; projectStatus: ProjectStatus }>;
  orgStock: OrgStockBreakdown[];
  attachments: PartAttachment[];
}

export interface ExtractedProductDTO {
  sourceUrl: string;
  name: string;
  description: string;
  vendor: string;
  unitPrice: number | null;
  currencyNote: string;
  imageUrl: string | null;
  imagePath: string | null;
  datasheets: Array<{ title: string; url: string }>;
  specs: Array<{ key: string; value: string }>;
  warning?: string;
}

export type InvoiceCurrency = 'IRR' | 'IRT';

export interface ExtractedInvoiceItem {
  index: number;
  name: string;
  sku: string;
  partNumber: string;
  description: string;
  productUrl: string;
  quantity: number;
  unitPriceOriginal: number;
  totalPriceOriginal: number;
  unitPriceToman: number;
  totalPriceToman: number;
}

export interface ExtractedInvoiceDTO {
  storeKey: 'lion' | 'caferobot' | 'eca' | 'generic';
  storeName: string;
  sourceUrl: string;
  invoiceNumber: string;
  orderNumber: string;
  orderDate: string;
  status: string;
  originalCurrency: InvoiceCurrency;
  currencyLabel: string;
  items: ExtractedInvoiceItem[];
  subtotalOriginal: number;
  shippingCostOriginal: number;
  discountOriginal: number;
  grandTotalOriginal: number;
  subtotalToman: number;
  shippingCostToman: number;
  discountToman: number;
  grandTotalToman: number;
  shippingMethod: string;
  trackingCode: string;
  paymentMethod: string;
  customerNotes: string;
  warnings: string[];
}

export interface OrganizationSummary extends Organization {
  purchaseCount: number;
  totalQuantity: number;
  freeQuantity: number;
  totalValue: number;
  invoiceCount: number;
}

export interface TagSummary extends Tag {
  partCount: number;
}

export interface InvoiceItemView extends InvoiceItem {
  partName: string | null;
  partTags: Tag[];
}

export interface InvoiceProjectRef {
  id: number;
  name: string;
}

export interface InvoiceSummary extends Invoice {
  organizationName: string;
  itemCount: number;
  totalAmount: number;
  projects: InvoiceProjectRef[];
}

export interface InvoiceDetailDTO {
  invoice: InvoiceSummary;
  items: InvoiceItemView[];
}

export interface ProjectSummary extends Project {
  partCount: number;
  activePartUnits: number;
  totalCost: number;
  imageCount: number;
  invoiceCount: number;
  invoicesTotalCost: number;
}

export interface ProjectInvoicePartSummary {
  invoiceId: number;
  invoiceDate: string;
  organizationId: number;
  organizationName: string;
  partId: number;
  partName: string;
  partImagePath: string | null;
  invoiceQuantity: number;
  allocatedQuantity: number;
  remainingQuantity: number;
  freeInOrg: number;
  freeTotal: number;
}

export interface SkippedInvoiceAllocation {
  invoiceId: number;
  partId: number;
  partName: string;
  needed: number;
  allocated: number;
  reason: string;
}

export interface AllocateInvoicePartsResult {
  detail: ProjectDetailDTO;
  allocatedLines: number;
  allocatedUnits: number;
  skippedParts: SkippedInvoiceAllocation[];
}

export interface ProjectDetailDTO {
  project: ProjectSummary;
  parts: ProjectPartView[];
  images: ProjectImage[];
  invoices: InvoiceSummary[];
  invoiceParts: ProjectInvoicePartSummary[];
}

export interface IdeaPartView extends IdeaPart {
  displayName: string;
  inStockFree: number | null;
  partAvgPrice: number | null;
  lineEstimatedCost: number;
}

export interface IdeaSummary extends Idea {
  partCount: number;
  haveCount: number;
  needBuyCount: number;
  totalEstimatedCost: number;
  buyCost: number;
  convertedProjectName: string | null;
}

export interface IdeaDetailDTO {
  idea: IdeaSummary;
  parts: IdeaPartView[];
  have: IdeaPartView[];
  needBuy: IdeaPartView[];
}

export interface DashboardDTO {
  stats: {
    partTypes: number;
    totalItems: number;
    freeItems: number;
    inUseItems: number;
    activeProjects: number;
    ideasCount: number;
    pendingInvoices: number;
    inventoryValue: number;
  };
  latestParts: PartSummary[];
  lowStockParts: PartSummary[];
  activeProjects: ProjectSummary[];
  latestPurchases: PurchaseView[];
  orgSummaries: OrganizationSummary[];
}

export interface BackupDataPayload {
  version: number;
  exported_at: string;
  organizations: Array<{ name: string; is_self: boolean }>;
  tags: Array<{ name: string; color: string }>;
  parts: Array<{
    ref_id?: number;
    name: string;
    description: string;
    source_url?: string;
    image_path: string | null;
    tags: string[];
    attachments?: Array<{
      title: string;
      original_name: string;
      file_path: string;
      mime_type: string;
      file_size: number;
      kind: 'image' | 'pdf' | 'document';
    }>;
    purchases: Array<{
      organization_name: string | null;
      invoice_ref?: number | null;
      quantity: number;
      unit_price: number;
      total_price: number;
      vendor: string;
      link: string;
      purchase_date: string;
      notes: string;
    }>;
  }>;
  projects: Array<{
    ref_id?: number;
    name: string;
    description: string;
    status: ProjectStatus;
    started_at: string;
    completed_at: string;
    parts: Array<{
      part_ref?: number;
      part_name: string;
      organization_name: string | null;
      invoice_ref?: number | null;
      quantity_used: number;
      quantity_returned: number;
      date_assigned: string;
      notes: string;
    }>;
    images: Array<{
      image_path: string;
      caption: string;
    }>;
    invoice_refs?: number[];
  }>;
  ideas: Array<{
    title: string;
    description: string;
    links: string;
    status: IdeaStatus;
    converted_project_ref?: number | null;
    parts: Array<{
      part_ref?: number | null;
      part_name: string | null;
      part_name_manual: string;
      quantity_needed: number;
      estimated_price: number;
      notes: string;
    }>;
  }>;
  invoices: Array<{
    ref_id?: number;
    organization_name: string;
    invoice_date: string;
    cost_date: string;
    receipt_date: string;
    received: boolean;
    notes: string;
    invoice_image_path?: string | null;
    receipt_image_path?: string | null;
    items: Array<{
      part_ref?: number | null;
      part_name: string | null;
      quantity: number;
      unit_price: number;
      total_price: number;
      notes: string;
    }>;
  }>;
}
