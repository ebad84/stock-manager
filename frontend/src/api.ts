import type {
  AllocateInvoicePartsResult,
  BackupLog,
  DashboardDTO,
  ExtractedInvoiceDTO,
  ExtractedProductDTO,
  IdeaDetailDTO,
  IdeaStatus,
  IdeaSummary,
  InvoiceDetailDTO,
  InvoiceSummary,
  Organization,
  OrganizationSummary,
  PartAttachment,
  PartDetailDTO,
  PartSummary,
  ProjectDetailDTO,
  ProjectImage,
  ProjectPartView,
  ProjectStatus,
  ProjectSummary,
  PurchaseView,
  SkippedInvoiceAllocation,
  Tag,
  TagSummary,
} from './lib/types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });
  if (!res.ok) {
    let msg = `خطای سرور (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) msg = body.error;
    } catch {
      // ignore non-JSON errors
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getDashboard: () => request<DashboardDTO>('/api/dashboard'),

  // Parts
  listParts: (params?: { q?: string; tagId?: number; organizationId?: number }) => {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.tagId) sp.set('tagId', String(params.tagId));
    if (params?.organizationId) sp.set('organizationId', String(params.organizationId));
    const qs = sp.toString();
    return request<PartSummary[]>(`/api/parts${qs ? `?${qs}` : ''}`);
  },
  getPartDetail: (id: number) => request<PartDetailDTO>(`/api/parts/${id}`),
  createPart: (payload: {
    name: string;
    description?: string;
    sourceUrl?: string;
    imageDataUrl?: string;
    imagePath?: string | null;
    tagIds?: number[];
    initialPurchase?: {
      organizationId?: number | null;
      purchaseDate?: string;
      quantity: number;
      unitPrice?: number;
      totalPrice?: number | null;
      vendor?: string;
      link?: string;
      notes?: string;
    } | null;
  }) => request<PartSummary>('/api/parts', { method: 'POST', body: JSON.stringify(payload) }),
  updatePart: (
    id: number,
    payload: {
      name: string;
      description?: string;
      sourceUrl?: string;
      imageDataUrl?: string;
      imagePath?: string | null;
      tagIds?: number[];
    },
  ) => request<PartSummary>(`/api/parts/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deletePart: (id: number) => request<{ ok: true }>(`/api/parts/${id}`, { method: 'DELETE' }),
  extractProduct: (url: string) =>
    request<ExtractedProductDTO>('/api/extract-product', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),
  extractPartImage: (id: number, url: string) =>
    request<PartSummary>(`/api/parts/${id}/extract-image`, {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),
  addPartAttachment: (
    partId: number,
    payload: { title?: string; filename?: string; dataUrl?: string; url?: string },
  ) =>
    request<PartAttachment>(`/api/parts/${partId}/attachments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deletePartAttachment: (partId: number, attachmentId: number) =>
    request<{ ok: true }>(`/api/parts/${partId}/attachments/${attachmentId}`, {
      method: 'DELETE',
    }),
  addPurchase: (
    partId: number,
    payload: {
      organizationId?: number | null;
      purchaseDate?: string;
      quantity: number;
      unitPrice?: number;
      totalPrice?: number | null;
      vendor?: string;
      link?: string;
      notes?: string;
    },
  ) =>
    request<PurchaseView>(`/api/parts/${partId}/purchases`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deletePurchase: (partId: number, purchaseId: number) =>
    request<{ ok: true }>(`/api/parts/${partId}/purchases/${purchaseId}`, { method: 'DELETE' }),

  // Tags
  listTags: () => request<TagSummary[]>('/api/tags'),
  createTag: (name: string, color: string) =>
    request<Tag>('/api/tags', { method: 'POST', body: JSON.stringify({ name, color }) }),
  updateTag: (id: number, name: string, color: string) =>
    request<Tag>(`/api/tags/${id}`, { method: 'PUT', body: JSON.stringify({ name, color }) }),
  deleteTag: (id: number) => request<{ ok: true }>(`/api/tags/${id}`, { method: 'DELETE' }),

  // Organizations
  listOrganizations: () => request<OrganizationSummary[]>('/api/organizations'),
  createOrganization: (name: string) =>
    request<Organization>('/api/organizations', { method: 'POST', body: JSON.stringify({ name }) }),
  updateOrganization: (id: number, name: string) =>
    request<Organization>(`/api/organizations/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ name }),
    }),
  deleteOrganization: (id: number) =>
    request<{ ok: true }>(`/api/organizations/${id}`, { method: 'DELETE' }),

  // Invoices
  extractInvoiceHtml: (html: string, filename?: string) =>
    request<ExtractedInvoiceDTO>('/api/invoices/extract', {
      method: 'POST',
      body: JSON.stringify({ html, filename }),
    }),
  listInvoices: () => request<InvoiceSummary[]>('/api/invoices'),
  getInvoiceDetail: (id: number) => request<InvoiceDetailDTO>(`/api/invoices/${id}`),
  createInvoice: (payload: {
    organizationId: number;
    invoiceDate?: string;
    costDate?: string;
    receiptDate?: string;
    received?: boolean;
    notes?: string;
    invoiceImageDataUrl?: string;
    receiptImageDataUrl?: string;
    projectIds?: number[];
    items: Array<{
      partId: number | null;
      quantity: number;
      unitPrice: number;
      totalPrice?: number | null;
      notes?: string;
      tagIds?: number[];
    }>;
  }) => request<InvoiceDetailDTO>('/api/invoices', { method: 'POST', body: JSON.stringify(payload) }),
  updateInvoice: (
    id: number,
    payload: {
      organizationId: number;
      invoiceDate?: string;
      costDate?: string;
      receiptDate?: string;
      received?: boolean;
      notes?: string;
      invoiceImageDataUrl?: string;
      receiptImageDataUrl?: string;
      removeInvoiceImage?: boolean;
      removeReceiptImage?: boolean;
      projectIds?: number[];
      items: Array<{
        partId: number | null;
        quantity: number;
        unitPrice: number;
        totalPrice?: number | null;
        notes?: string;
        tagIds?: number[];
      }>;
    },
  ) =>
    request<InvoiceDetailDTO>(`/api/invoices/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteInvoice: (id: number) => request<{ ok: true }>(`/api/invoices/${id}`, { method: 'DELETE' }),

  // Projects
  listProjects: (status?: ProjectStatus | '') =>
    request<ProjectSummary[]>(`/api/projects${status ? `?status=${status}` : ''}`),
  getProjectDetail: (id: number) => request<ProjectDetailDTO>(`/api/projects/${id}`),
  createProject: (payload: {
    name: string;
    description?: string;
    status?: ProjectStatus;
    startedAt?: string;
    completedAt?: string;
  }) => request<ProjectSummary>('/api/projects', { method: 'POST', body: JSON.stringify(payload) }),
  updateProject: (
    id: number,
    payload: {
      name: string;
      description?: string;
      status?: ProjectStatus;
      startedAt?: string;
      completedAt?: string;
    },
  ) =>
    request<ProjectSummary>(`/api/projects/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteProject: (id: number) => request<{ ok: true }>(`/api/projects/${id}`, { method: 'DELETE' }),
  addProjectPart: (
    projectId: number,
    payload: {
      partId: number;
      organizationId?: number | null;
      invoiceId?: number | null;
      quantityUsed: number;
      dateAssigned?: string;
      notes?: string;
    },
  ) =>
    request<ProjectPartView>(`/api/projects/${projectId}/parts`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  removeProjectPart: (projectId: number, projectPartId: number) =>
    request<{ ok: true }>(`/api/projects/${projectId}/parts/${projectPartId}`, {
      method: 'DELETE',
    }),
  returnProjectPart: (projectId: number, projectPartId: number, quantityReturn: number) =>
    request<ProjectPartView>(`/api/projects/${projectId}/parts/${projectPartId}/return`, {
      method: 'POST',
      body: JSON.stringify({ quantityReturn }),
    }),
  completeProject: (
    projectId: number,
    payload: {
      completedAt?: string;
      returns: Array<{ projectPartId: number; quantityReturn: number }>;
      deductRemainingInvoiceParts?: boolean;
    },
  ) =>
    request<{
      project: ProjectSummary;
      returnedTotal: number;
      allocatedLines?: number;
      allocatedUnits?: number;
      skippedParts?: SkippedInvoiceAllocation[];
    }>(`/api/projects/${projectId}/complete`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  addProjectImage: (projectId: number, payload: { imageDataUrl: string; caption?: string }) =>
    request<ProjectImage>(`/api/projects/${projectId}/images`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  removeProjectImage: (projectId: number, imageId: number) =>
    request<{ ok: true }>(`/api/projects/${projectId}/images/${imageId}`, { method: 'DELETE' }),
  setProjectInvoices: (
    projectId: number,
    invoiceIds: number[],
    options?: { autoAllocateParts?: boolean; dateAssigned?: string },
  ) =>
    request<
      ProjectDetailDTO & {
        allocationSummary?: {
          allocatedLines: number;
          allocatedUnits: number;
          skippedParts: SkippedInvoiceAllocation[];
        };
      }
    >(`/api/projects/${projectId}/invoices`, {
      method: 'PUT',
      body: JSON.stringify({
        invoiceIds,
        autoAllocateParts: Boolean(options?.autoAllocateParts),
        dateAssigned: options?.dateAssigned,
      }),
    }),
  addProjectInvoices: (
    projectId: number,
    invoiceIds: number[],
    options?: { autoAllocateParts?: boolean; dateAssigned?: string },
  ) =>
    request<
      ProjectDetailDTO & {
        allocationSummary?: {
          allocatedLines: number;
          allocatedUnits: number;
          skippedParts: SkippedInvoiceAllocation[];
        };
      }
    >(`/api/projects/${projectId}/invoices`, {
      method: 'POST',
      body: JSON.stringify({
        invoiceIds,
        autoAllocateParts: Boolean(options?.autoAllocateParts),
        dateAssigned: options?.dateAssigned,
      }),
    }),
  allocateProjectInvoiceParts: (
    projectId: number,
    payload?: { invoiceIds?: number[]; dateAssigned?: string },
  ) =>
    request<AllocateInvoicePartsResult>(`/api/projects/${projectId}/allocate-invoice-parts`, {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),
  removeProjectInvoice: (projectId: number, invoiceId: number) =>
    request<ProjectDetailDTO>(`/api/projects/${projectId}/invoices/${invoiceId}`, {
      method: 'DELETE',
    }),

  // Ideas
  listIdeas: () => request<IdeaSummary[]>('/api/ideas'),
  getIdeaDetail: (id: number) => request<IdeaDetailDTO>(`/api/ideas/${id}`),
  createIdea: (payload: {
    title: string;
    description?: string;
    links?: string;
    status?: IdeaStatus;
  }) => request<IdeaSummary>('/api/ideas', { method: 'POST', body: JSON.stringify(payload) }),
  updateIdea: (
    id: number,
    payload: {
      title: string;
      description?: string;
      links?: string;
      status?: IdeaStatus;
    },
  ) => request<IdeaSummary>(`/api/ideas/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteIdea: (id: number) => request<{ ok: true }>(`/api/ideas/${id}`, { method: 'DELETE' }),
  addIdeaPart: (
    ideaId: number,
    payload: {
      mode: 'existing' | 'manual';
      partId?: number | null;
      partNameManual?: string;
      quantityNeeded: number;
      estimatedPrice?: number;
      notes?: string;
    },
  ) =>
    request(`/api/ideas/${ideaId}/parts`, { method: 'POST', body: JSON.stringify(payload) }),
  removeIdeaPart: (ideaId: number, ideaPartId: number) =>
    request<{ ok: true }>(`/api/ideas/${ideaId}/parts/${ideaPartId}`, { method: 'DELETE' }),
  convertIdeaToProject: (ideaId: number) =>
    request<{
      project: ProjectSummary;
      addedCount: number;
      skippedParts: Array<{ name: string; needed: number; available: number; reason: string }>;
    }>(`/api/ideas/${ideaId}/convert`, { method: 'POST' }),

  // Backup
  listBackupLogs: () => request<BackupLog[]>('/api/backup/logs'),
  exportBackup: async (options: {
    parts: boolean;
    projects: boolean;
    ideas: boolean;
    invoices: boolean;
    images: boolean;
  }): Promise<{ blob: Blob; filename: string }> => {
    const res = await fetch('/api/backup/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(options),
    });
    if (!res.ok) {
      throw new Error('خطا در تهیه فایل پشتیبان');
    }
    const filename = res.headers.get('X-Backup-Filename') || 'parts-backup.zip';
    const blob = await res.blob();
    return { blob, filename };
  },
  importBackup: (payload: { filename: string; zipBase64?: string; jsonPayload?: unknown }) =>
    request<{ autoBackupFilename: string; log: BackupLog }>('/api/backup/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('خواندن فایل ناموفق بود.'));
    reader.readAsDataURL(file);
  });
}
