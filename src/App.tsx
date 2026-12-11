import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  FileSpreadsheet,
  FlaskConical,
  Inbox,
  Loader2,
  Menu,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  PRIORITIES,
  SENTIMENTS,
  TEAMS,
  type ClassificationMode,
  type DashboardStats,
  type SupportTeam,
  type TicketCategory,
  type TicketPriority,
  type TicketRecord,
  type TicketSentiment,
} from './shared/types';
import { fetchStats, fetchTickets, loadSampleTickets } from './lib/api';
import { TriageIntakeView } from './components/TriageIntakeView';
import { DashboardQueueView } from './components/DashboardQueueView';
import { EvaluationLabView } from './components/EvaluationLabView';

type ActiveSection = 'intake' | 'dashboard' | 'evaluation';

const EMPTY_STATS: DashboardStats = {
  total_tickets: 0,
  critical_tickets: 0,
  high_priority_tickets: 0,
  frustrated_or_angry: 0,
  by_category: Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<TicketCategory, number>,
  by_priority: Object.fromEntries(PRIORITIES.map((p) => [p, 0])) as Record<TicketPriority, number>,
  by_sentiment: Object.fromEntries(SENTIMENTS.map((s) => [s, 0])) as Record<TicketSentiment, number>,
  by_team: Object.fromEntries(TEAMS.map((t) => [t, 0])) as Record<SupportTeam, number>,
  ai_configured: false,
};

const NAV_ITEMS: Array<{ id: ActiveSection; label: string; breadcrumb: string; icon: typeof Inbox }> = [
  { id: 'intake', label: 'Ticket Intake', breadcrumb: 'Operations / Ticket Intake', icon: Inbox },
  { id: 'dashboard', label: 'Analytics & Queue', breadcrumb: 'Operations / Analytics & Queue', icon: BarChart3 },
  { id: 'evaluation', label: 'Accuracy & Tests', breadcrumb: 'Quality Lab / Accuracy & Edge Cases', icon: FlaskConical },
];

export default function App() {
  const [section, setSection] = useState<ActiveSection>('intake');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mode, setMode] = useState<ClassificationMode>('ai');
  const [modeInitialized, setModeInitialized] = useState(false);

  const [stats, setStats] = useState<DashboardStats>(EMPTY_STATS);
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [loadingSamples, setLoadingSamples] = useState(false);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    setLoadingData(true);
    try {
      const [nextStats, ticketRes] = await Promise.all([fetchStats(), fetchTickets()]);
      setStats(nextStats);
      setTickets(ticketRes.tickets);
      if (!modeInitialized) {
        setMode(nextStats.ai_configured ? 'ai' : 'deterministic');
        setModeInitialized(true);
      }
    } finally {
      setLoadingData(false);
    }
  }, [modeInitialized]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const handleLoadSamples = async () => {
    setLoadingSamples(true);
    setBannerNotice(null);
    try {
      // Sample demonstration uses deterministic mode if AI key is absent or if user selected deterministic
      const effectiveMode: ClassificationMode =
        mode === 'ai' && stats.ai_configured ? 'ai' : 'deterministic';
      const res = await loadSampleTickets(effectiveMode);
      await refreshAll();
      setBannerNotice(
        `Sample dataset processed: ${res.processed.length} tickets saved${
          res.skipped_duplicates.length > 0 ? `, ${res.skipped_duplicates.length} already in SQLite` : ''
        }.`,
      );
      setSection('dashboard');
    } catch (err: unknown) {
      setBannerNotice(err instanceof Error ? err.message : 'Unable to load sample tickets.');
    } finally {
      setLoadingSamples(false);
    }
  };

  const activeNav = NAV_ITEMS.find((item) => item.id === section) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Sidebar (240px) */}
      <aside className="hidden md:flex md:flex-col w-60 shrink-0 bg-white border-r border-slate-200">
        <div className="h-14 px-5 flex items-center border-b border-slate-200">
          <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            TriageDesk
          </span>
        </div>

        <nav aria-label="Primary navigation" className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </span>
                {item.id === 'dashboard' && stats.total_tickets > 0 && (
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      isActive ? 'text-slate-300' : 'text-slate-400'
                    }`}
                  >
                    {stats.total_tickets}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 text-xs text-slate-500 space-y-1">
          <p className="font-medium text-slate-700">SQLite Queue Summary</p>
          <p className="font-mono tabular-nums">
            {stats.total_tickets} total · {stats.critical_tickets} P1 critical
          </p>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div className="w-64 bg-white h-full border-r border-slate-200 flex flex-col">
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200">
              <span className="font-display text-base font-bold text-slate-900">TriageDesk</span>
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-md text-sm font-medium ${
                      isActive
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </div>
          <div
            className="flex-1 bg-slate-900/35"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Contextual Top Bar */}
        <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded-md"
            >
              <Menu className="w-5 h-5" />
            </button>
            <p className="text-sm font-medium text-slate-600 truncate">{activeNav.breadcrumb}</p>
          </div>

          <button
            type="button"
            onClick={handleLoadSamples}
            disabled={loadingSamples}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            {loadingSamples ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileSpreadsheet className="w-3.5 h-3.5" />
            )}
            {loadingSamples ? 'Loading 36 Tickets...' : 'Load 36 Sample Tickets'}
          </button>
        </header>

        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <div className="max-w-[1320px] mx-auto space-y-6">
            {bannerNotice && (
              <div className="px-4 py-3 bg-white border border-slate-200 rounded-lg text-sm text-slate-800 flex items-center justify-between gap-4">
                <span>{bannerNotice}</span>
                <button
                  type="button"
                  onClick={() => setBannerNotice(null)}
                  className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            {section === 'intake' && (
              <TriageIntakeView
                mode={mode}
                onModeChange={setMode}
                aiConfigured={stats.ai_configured}
                onTicketsUpdated={refreshAll}
                onLoadSamples={handleLoadSamples}
                loadingSamples={loadingSamples}
              />
            )}

            {section === 'dashboard' && (
              <DashboardQueueView
                stats={stats}
                tickets={tickets}
                loading={loadingData}
                onRefresh={refreshAll}
                onLoadSamples={handleLoadSamples}
                loadingSamples={loadingSamples}
              />
            )}

            {section === 'evaluation' && (
              <EvaluationLabView
                mode={mode}
                onModeChange={setMode}
                aiConfigured={stats.ai_configured}
              />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
