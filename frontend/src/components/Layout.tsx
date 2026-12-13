import type { ReactNode } from 'react';
import {
  Building2,
  Cpu,
  DatabaseBackup,
  FileText,
  FolderKanban,
  LayoutDashboard,
  Lightbulb,
  Menu,
  Moon,
  Sun,
  Tags,
  X,
} from 'lucide-react';
import { jalaliTodayStr } from '../lib/jalali';

export type NavSection =
  | 'dashboard'
  | 'parts'
  | 'projects'
  | 'ideas'
  | 'invoices'
  | 'organizations'
  | 'tags'
  | 'backup';

export interface ToastMessage {
  id: number;
  kind: 'success' | 'error';
  text: string;
}

interface LayoutProps {
  activeSection: NavSection;
  pageTitle: string;
  breadcrumb?: string;
  primaryAction?: ReactNode;
  dark: boolean;
  onToggleDark: () => void;
  mobileMenuOpen: boolean;
  onToggleMobileMenu: (open: boolean) => void;
  onNavigate: (section: NavSection) => void;
  toasts: ToastMessage[];
  onDismissToast: (id: number) => void;
  children: ReactNode;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof LayoutDashboard;
  group: string;
}> = [
  { id: 'dashboard', label: 'داشبورد', icon: LayoutDashboard, group: 'مدیریت انبار' },
  { id: 'parts', label: 'قطعات', icon: Cpu, group: 'مدیریت انبار' },
  { id: 'invoices', label: 'فاکتورها', icon: FileText, group: 'مدیریت انبار' },
  { id: 'projects', label: 'پروژه‌ها', icon: FolderKanban, group: 'کارگاه و برنامه‌ریزی' },
  { id: 'ideas', label: 'ایده‌ها', icon: Lightbulb, group: 'کارگاه و برنامه‌ریزی' },
  { id: 'organizations', label: 'سازمان‌ها', icon: Building2, group: 'سازمان‌دهی و سیستم' },
  { id: 'tags', label: 'تگ‌ها', icon: Tags, group: 'سازمان‌دهی و سیستم' },
  { id: 'backup', label: 'پشتیبان‌گیری', icon: DatabaseBackup, group: 'سازمان‌دهی و سیستم' },
];

const NAV_GROUP_ORDER = ['مدیریت انبار', 'کارگاه و برنامه‌ریزی', 'سازمان‌دهی و سیستم'];

export function Layout({
  activeSection,
  pageTitle,
  breadcrumb,
  primaryAction,
  dark,
  onToggleDark,
  mobileMenuOpen,
  onToggleMobileMenu,
  onNavigate,
  toasts,
  onDismissToast,
  children,
}: LayoutProps) {
  const today = jalaliTodayStr();

  const handleNav = (section: NavSection) => {
    onNavigate(section);
    onToggleMobileMenu(false);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f5f0e8] dark:bg-[#1b130d] text-[#3d2b1f] dark:text-[#f5f0e8]">
      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#1b130d]/60"
            onClick={() => onToggleMobileMenu(false)}
            aria-hidden="true"
          />
          <aside className="relative z-50 w-72 max-w-[85vw] bg-[#faf7f2] dark:bg-[#241a13] border-l border-[#c8b89a] dark:border-[#4d3729] h-full shadow-xl flex flex-col">
            <div className="flex items-center justify-between px-5 h-16 border-b border-[#c8b89a] dark:border-[#4d3729]">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-md bg-[#8b5e3c] text-[#fffdf9]">
                  <Cpu size={17} />
                </span>
                <span className="font-bold text-[#3d2b1f] dark:text-[#f5f0e8]">انبار قطعات</span>
              </div>
              <button
                type="button"
                onClick={() => onToggleMobileMenu(false)}
                aria-label="بستن منو"
                className="p-2 rounded-lg text-[#7a6050] hover:bg-[#ede5d4] dark:hover:bg-[#3d2b1f]"
              >
                <X size={18} />
              </button>
            </div>

            <nav aria-label="ناوبری موبایل" className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
              {NAV_GROUP_ORDER.map((group) => (
                <div key={group}>
                  <div className="px-3 mb-1.5 text-xs font-medium text-[#7a6050] dark:text-[#c8b89a]">
                    {group}
                  </div>
                  <ul className="space-y-1">
                    {NAV_ITEMS.filter((i) => i.group === group).map((item) => {
                      const Icon = item.icon;
                      const active = activeSection === item.id;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => handleNav(item.id)}
                            aria-current={active ? 'page' : undefined}
                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                              active
                                ? 'bg-[#8b5e3c] text-white font-semibold'
                                : 'text-[#3d2b1f] dark:text-[#ede5d4] hover:bg-[#ede5d4] dark:hover:bg-[#3d2b1f]'
                            }`}
                          >
                            <Icon size={17} />
                            <span>{item.label}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </nav>

            <div className="border-t border-[#c8b89a] dark:border-[#4d3729] p-4 flex items-center justify-between">
              <span className="text-xs text-[#7a6050] dark:text-[#c8b89a] tabular-nums">{today}</span>
              <button
                type="button"
                onClick={onToggleDark}
                aria-label={dark ? 'تغییر به حالت روشن' : 'تغییر به حالت تاریک'}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#c8b89a] dark:border-[#4d3729] text-xs font-medium text-[#3d2b1f] dark:text-[#ede5d4]"
              >
                {dark ? <Sun size={14} /> : <Moon size={14} />}
                <span>{dark ? 'روشن' : 'تاریک'}</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Editorial Top Horizontal Header */}
      <header className="sticky top-0 z-30 bg-[#faf7f2]/95 dark:bg-[#241a13]/95 backdrop-blur-sm border-b border-[#c8b89a] dark:border-[#4d3729]">
        <div className="max-w-[1220px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onToggleMobileMenu(true)}
              aria-label="باز کردن منوی ناوبری"
              className="lg:hidden p-2 -mr-2 rounded-lg text-[#3d2b1f] dark:text-[#ede5d4] hover:bg-[#ede5d4] dark:hover:bg-[#3d2b1f]"
            >
              <Menu size={20} />
            </button>
            <button
              type="button"
              onClick={() => handleNav('dashboard')}
              className="flex items-center gap-2.5 text-right whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8b5e3c] rounded-md"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-md bg-[#8b5e3c] text-[#fffdf9]">
                <Cpu size={17} />
              </span>
              <span className="text-base font-bold tracking-tight text-[#3d2b1f] dark:text-[#faf7f2]">
                انبار قطعات
              </span>
            </button>
          </div>

          <nav aria-label="ناوبری اصلی" className="hidden lg:flex items-center gap-5 h-full">
            {NAV_ITEMS.map((item) => {
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`h-full inline-flex items-center text-sm transition-colors border-b-2 whitespace-nowrap shrink-0 focus:outline-none focus-visible:text-[#8b5e3c] ${
                    active
                      ? 'border-[#8b5e3c] text-[#3d2b1f] dark:text-[#d4a96a] font-bold'
                      : 'border-transparent text-[#7a6050] dark:text-[#c8b89a] hover:text-[#3d2b1f] dark:hover:text-[#faf7f2] font-medium'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onToggleDark}
              aria-label={dark ? 'تغییر به حالت روشن' : 'تغییر به حالت تاریک'}
              className="p-2 rounded-lg border border-[#c8b89a] dark:border-[#4d3729] text-[#7a6050] dark:text-[#d4a96a] hover:bg-[#ede5d4] dark:hover:bg-[#3d2b1f] transition-colors"
            >
              {dark ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            {primaryAction}
          </div>
        </div>
      </header>

      {/* Main Editorial Notebook Canvas */}
      <main className="flex-1 px-4 sm:px-6 py-7 max-w-[1220px] w-full mx-auto">
        <div className="mb-6 pb-4 border-b border-[#dfd3be] dark:border-[#4d3729] flex flex-wrap items-end justify-between gap-3">
          <div>
            {breadcrumb && (
              <div className="text-xs text-[#7a6050] dark:text-[#c8b89a] mb-1">{breadcrumb}</div>
            )}
            <h1 className="text-xl sm:text-2xl font-bold text-[#3d2b1f] dark:text-[#faf7f2]">
              {pageTitle}
            </h1>
          </div>
          <span className="text-xs text-[#7a6050] dark:text-[#c8b89a] tabular-nums">
            امروز {today}
          </span>
        </div>
        {children}
      </main>

      <footer className="border-t border-[#dfd3be] dark:border-[#3a2a1e] py-5 px-4 text-center text-xs text-[#7a6050] dark:text-[#c8b89a]">
        دفترچه مدیریت انبار قطعات الکترونیکی، پروژه‌ها و فاکتورها
      </footer>

      {/* Toasts */}
      {toasts.length > 0 && (
        <div aria-live="polite" className="fixed bottom-5 left-5 z-50 flex flex-col gap-2 max-w-md">
          {toasts.map((t) => (
            <div
              key={t.id}
              role="status"
              className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm shadow-lg ${
                t.kind === 'error'
                  ? 'border-[#c0392b]/40 bg-[#fbedeb] dark:bg-[#331512] text-[#992d22] dark:text-[#f2b8b2]'
                  : 'border-[#2e7d32]/40 bg-[#eef5ee] dark:bg-[#172b18] text-[#236026] dark:text-[#a8d8aa]'
              }`}
            >
              <span>{t.text}</span>
              <button
                type="button"
                onClick={() => onDismissToast(t.id)}
                aria-label="بستن پیام"
                className="p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X size={15} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
