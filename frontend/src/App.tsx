import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api } from './api';
import { BackupView } from './components/BackupView';
import { DashboardView } from './components/DashboardView';
import { IdeaDetailView, IdeasView } from './components/IdeasView';
import { InvoiceDetailView, InvoicesView } from './components/InvoicesView';
import { Layout, type NavSection, type ToastMessage } from './components/Layout';
import { OrganizationsView, TagsView } from './components/OrganizationsTagsView';
import { PartDetailView } from './components/PartDetailView';
import { PartsView } from './components/PartsView';
import { ProjectDetailView } from './components/ProjectDetailView';
import { ProjectsView } from './components/ProjectsView';
import type {
  BackupLog,
  DashboardDTO,
  IdeaDetailDTO,
  IdeaSummary,
  InvoiceDetailDTO,
  InvoiceSummary,
  OrganizationSummary,
  PartDetailDTO,
  PartSummary,
  ProjectDetailDTO,
  ProjectStatus,
  ProjectSummary,
  TagSummary,
} from './lib/types';

type RouteState =
  | { section: 'dashboard' }
  | { section: 'parts'; partId?: number }
  | { section: 'projects'; projectId?: number }
  | { section: 'ideas'; ideaId?: number }
  | { section: 'invoices'; invoiceId?: number }
  | { section: 'organizations' }
  | { section: 'tags' }
  | { section: 'backup' };

export default function App() {
  const [route, setRoute] = useState<RouteState>({ section: 'dashboard' });
  const [dark, setDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('stock_mgr_theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Modal triggers from header primary action
  const [createPartOpen, setCreatePartOpen] = useState(false);
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [createIdeaOpen, setCreateIdeaOpen] = useState(false);
  const [createInvoiceOpen, setCreateInvoiceOpen] = useState(false);

  // Filters
  const [partFilters, setPartFilters] = useState({ q: '', tagId: '', organizationId: '' });
  const [projectStatus, setProjectStatus] = useState<ProjectStatus | ''>('');

  // Data slices
  const [loading, setLoading] = useState(true);
  const [dashboard, setDashboard] = useState<DashboardDTO | null>(null);
  const [parts, setParts] = useState<PartSummary[]>([]);
  const [allParts, setAllParts] = useState<PartSummary[]>([]);
  const [partDetail, setPartDetail] = useState<PartDetailDTO | null>(null);
  const [tags, setTags] = useState<TagSummary[]>([]);
  const [orgs, setOrgs] = useState<OrganizationSummary[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [allProjects, setAllProjects] = useState<ProjectSummary[]>([]);
  const [projectDetail, setProjectDetail] = useState<ProjectDetailDTO | null>(null);
  const [ideas, setIdeas] = useState<IdeaSummary[]>([]);
  const [ideaDetail, setIdeaDetail] = useState<IdeaDetailDTO | null>(null);
  const [invoices, setInvoices] = useState<InvoiceSummary[]>([]);
  const [allInvoices, setAllInvoices] = useState<InvoiceSummary[]>([]);
  const [invoiceDetail, setInvoiceDetail] = useState<InvoiceDetailDTO | null>(null);
  const [backupLogs, setBackupLogs] = useState<BackupLog[]>([]);

  useEffect(() => {
    const root = document.documentElement;
    if (dark) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('stock_mgr_theme', dark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [dark]);

  const pushToast = useCallback((kind: 'success' | 'error', text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, kind, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const loadSharedRefs = useCallback(async () => {
    const [t, o, ap, apr, ainv] = await Promise.all([
      api.listTags(),
      api.listOrganizations(),
      api.listParts(),
      api.listProjects(),
      api.listInvoices(),
    ]);
    setTags(t);
    setOrgs(o);
    setAllParts(ap);
    setAllProjects(apr);
    setAllInvoices(ainv);
  }, []);

  const refreshCurrentView = useCallback(async () => {
    setLoading(true);
    try {
      await loadSharedRefs();
      if (route.section === 'dashboard') {
        setDashboard(await api.getDashboard());
      } else if (route.section === 'parts') {
        if (route.partId) {
          setPartDetail(await api.getPartDetail(route.partId));
        } else {
          setPartDetail(null);
          setParts(
            await api.listParts({
              q: partFilters.q || undefined,
              tagId: partFilters.tagId ? Number(partFilters.tagId) : undefined,
              organizationId: partFilters.organizationId
                ? Number(partFilters.organizationId)
                : undefined,
            }),
          );
        }
      } else if (route.section === 'projects') {
        if (route.projectId) {
          setProjectDetail(await api.getProjectDetail(route.projectId));
        } else {
          setProjectDetail(null);
          setProjects(await api.listProjects(projectStatus));
        }
      } else if (route.section === 'ideas') {
        if (route.ideaId) {
          setIdeaDetail(await api.getIdeaDetail(route.ideaId));
        } else {
          setIdeaDetail(null);
          setIdeas(await api.listIdeas());
        }
      } else if (route.section === 'invoices') {
        if (route.invoiceId) {
          setInvoiceDetail(await api.getInvoiceDetail(route.invoiceId));
        } else {
          setInvoiceDetail(null);
          setInvoices(await api.listInvoices());
        }
      } else if (route.section === 'backup') {
        setBackupLogs(await api.listBackupLogs());
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'خطا در دریافت اطلاعات');
    } finally {
      setLoading(false);
    }
  }, [route, partFilters, projectStatus, loadSharedRefs, pushToast]);

  useEffect(() => {
    void refreshCurrentView();
  }, [refreshCurrentView]);

  const navigateSection = (section: NavSection) => {
    setRoute({ section } as RouteState);
  };

  // Compute Top Bar metadata & single clear primary CTA
  let pageTitle = 'داشبورد';
  let breadcrumb: string | undefined;
  let primaryAction: React.ReactNode = null;

  if (route.section === 'dashboard') {
    pageTitle = 'داشبورد انبار';
    primaryAction = (
      <button
        type="button"
        onClick={() => {
          setRoute({ section: 'parts' });
          setCreatePartOpen(true);
        }}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors whitespace-nowrap"
      >
        <Plus size={16} />
        <span>افزودن قطعه</span>
      </button>
    );
  } else if (route.section === 'parts') {
    if (route.partId && partDetail) {
      breadcrumb = 'قطعات / جزئیات قطعه';
      pageTitle = partDetail.part.name;
    } else {
      pageTitle = 'فهرست قطعات';
      primaryAction = (
        <button
          type="button"
          onClick={() => setCreatePartOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors whitespace-nowrap"
        >
          <Plus size={16} />
          <span>افزودن قطعه</span>
        </button>
      );
    }
  } else if (route.section === 'projects') {
    if (route.projectId && projectDetail) {
      breadcrumb = 'پروژه‌ها / جزئیات پروژه';
      pageTitle = projectDetail.project.name;
    } else {
      pageTitle = 'پروژه‌ها';
      primaryAction = (
        <button
          type="button"
          onClick={() => setCreateProjectOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors whitespace-nowrap"
        >
          <Plus size={16} />
          <span>پروژه جدید</span>
        </button>
      );
    }
  } else if (route.section === 'ideas') {
    if (route.ideaId && ideaDetail) {
      breadcrumb = 'ایده‌ها / جزئیات ایده';
      pageTitle = ideaDetail.idea.title;
    } else {
      pageTitle = 'ایده‌ها و برنامه‌ریزی';
      primaryAction = (
        <button
          type="button"
          onClick={() => setCreateIdeaOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors whitespace-nowrap"
        >
          <Plus size={16} />
          <span>ایده جدید</span>
        </button>
      );
    }
  } else if (route.section === 'invoices') {
    if (route.invoiceId && invoiceDetail) {
      breadcrumb = 'فاکتورها / جزئیات فاکتور';
      pageTitle = `فاکتور #${invoiceDetail.invoice.id}`;
    } else {
      pageTitle = 'فاکتورهای خرید';
      primaryAction = (
        <button
          type="button"
          onClick={() => setCreateInvoiceOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors whitespace-nowrap"
        >
          <Plus size={16} />
          <span>فاکتور جدید</span>
        </button>
      );
    }
  } else if (route.section === 'organizations') {
    pageTitle = 'سازمان‌ها و تأمین‌کنندگان';
  } else if (route.section === 'tags') {
    pageTitle = 'تگ‌ها و دسته‌بندی قطعات';
  } else if (route.section === 'backup') {
    pageTitle = 'پشتیبان‌گیری و بازیابی';
  }

  return (
    <Layout
      activeSection={route.section}
      pageTitle={pageTitle}
      breadcrumb={breadcrumb}
      primaryAction={primaryAction}
      dark={dark}
      onToggleDark={() => setDark((d) => !d)}
      mobileMenuOpen={mobileMenuOpen}
      onToggleMobileMenu={setMobileMenuOpen}
      onNavigate={navigateSection}
      toasts={toasts}
      onDismissToast={dismissToast}
    >
      {route.section === 'dashboard' && (
        <DashboardView
          data={dashboard}
          loading={loading}
          onOpenPart={(id) => setRoute({ section: 'parts', partId: id })}
          onOpenProject={(id) => setRoute({ section: 'projects', projectId: id })}
          onOpenSection={(s) => setRoute({ section: s })}
        />
      )}

      {route.section === 'parts' && !route.partId && (
        <PartsView
          parts={parts}
          tags={tags}
          orgs={orgs}
          loading={loading}
          filters={partFilters}
          onChangeFilters={setPartFilters}
          onOpenPart={(id) => setRoute({ section: 'parts', partId: id })}
          onRefresh={refreshCurrentView}
          onToast={pushToast}
          createModalOpen={createPartOpen}
          onCloseCreateModal={() => setCreatePartOpen(false)}
        />
      )}

      {route.section === 'parts' && route.partId && partDetail && (
        <PartDetailView
          detail={partDetail}
          tags={tags}
          orgs={orgs}
          onBack={() => setRoute({ section: 'parts' })}
          onOpenProject={(id) => setRoute({ section: 'projects', projectId: id })}
          onRefresh={refreshCurrentView}
          onDeleted={async () => setRoute({ section: 'parts' })}
          onToast={pushToast}
        />
      )}

      {route.section === 'projects' && !route.projectId && (
        <ProjectsView
          projects={projects}
          loading={loading}
          statusFilter={projectStatus}
          onChangeStatusFilter={setProjectStatus}
          onOpenProject={(id) => setRoute({ section: 'projects', projectId: id })}
          onRefresh={refreshCurrentView}
          onToast={pushToast}
          createModalOpen={createProjectOpen}
          onCloseCreateModal={() => setCreateProjectOpen(false)}
        />
      )}

      {route.section === 'projects' && route.projectId && projectDetail && (
        <ProjectDetailView
          detail={projectDetail}
          allParts={allParts}
          allInvoices={allInvoices}
          orgs={orgs}
          onBack={() => setRoute({ section: 'projects' })}
          onOpenPart={(id) => setRoute({ section: 'parts', partId: id })}
          onOpenInvoice={(id) => setRoute({ section: 'invoices', invoiceId: id })}
          onRefresh={refreshCurrentView}
          onDeleted={async () => setRoute({ section: 'projects' })}
          onToast={pushToast}
        />
      )}

      {route.section === 'ideas' && !route.ideaId && (
        <IdeasView
          ideas={ideas}
          loading={loading}
          onOpenIdea={(id) => setRoute({ section: 'ideas', ideaId: id })}
          onOpenProject={(id) => setRoute({ section: 'projects', projectId: id })}
          onRefresh={refreshCurrentView}
          onToast={pushToast}
          createModalOpen={createIdeaOpen}
          onCloseCreateModal={() => setCreateIdeaOpen(false)}
        />
      )}

      {route.section === 'ideas' && route.ideaId && ideaDetail && (
        <IdeaDetailView
          detail={ideaDetail}
          allParts={allParts}
          onBack={() => setRoute({ section: 'ideas' })}
          onOpenPart={(id) => setRoute({ section: 'parts', partId: id })}
          onOpenProject={(id) => setRoute({ section: 'projects', projectId: id })}
          onRefresh={refreshCurrentView}
          onDeleted={async () => setRoute({ section: 'ideas' })}
          onToast={pushToast}
        />
      )}

      {route.section === 'invoices' && !route.invoiceId && (
        <InvoicesView
          invoices={invoices}
          orgs={orgs}
          parts={allParts}
          tags={tags}
          projects={allProjects}
          loading={loading}
          onOpenInvoice={(id) => setRoute({ section: 'invoices', invoiceId: id })}
          onOpenProject={(id) => setRoute({ section: 'projects', projectId: id })}
          onRefresh={refreshCurrentView}
          onToast={pushToast}
          createModalOpen={createInvoiceOpen}
          onCloseCreateModal={() => setCreateInvoiceOpen(false)}
        />
      )}

      {route.section === 'invoices' && route.invoiceId && invoiceDetail && (
        <InvoiceDetailView
          detail={invoiceDetail}
          orgs={orgs}
          parts={allParts}
          tags={tags}
          projects={allProjects}
          onBack={() => setRoute({ section: 'invoices' })}
          onOpenPart={(id) => setRoute({ section: 'parts', partId: id })}
          onOpenProject={(id) => setRoute({ section: 'projects', projectId: id })}
          onRefresh={refreshCurrentView}
          onDeleted={async () => setRoute({ section: 'invoices' })}
          onToast={pushToast}
        />
      )}

      {route.section === 'organizations' && (
        <OrganizationsView orgs={orgs} onRefresh={refreshCurrentView} onToast={pushToast} />
      )}

      {route.section === 'tags' && (
        <TagsView tags={tags} onRefresh={refreshCurrentView} onToast={pushToast} />
      )}

      {route.section === 'backup' && (
        <BackupView logs={backupLogs} onRefresh={refreshCurrentView} onToast={pushToast} />
      )}
    </Layout>
  );
}
