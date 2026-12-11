import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  FileSpreadsheet,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  PRIORITIES,
  SENTIMENTS,
  TEAMS,
  type DashboardStats,
  type SupportTeam,
  type TicketCategory,
  type TicketPriority,
  type TicketRecord,
  type TicketSentiment,
} from '../shared/types';
import { clearTickets, removeTicket, saveTicketReply } from '../lib/api';
import { TriageCharts } from './TriageCharts';
import { priorityLabel, priorityTextClass, sentimentTextClass } from './TriageIntakeView';

interface DashboardQueueViewProps {
  stats: DashboardStats;
  tickets: TicketRecord[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onLoadSamples: () => Promise<void>;
  loadingSamples: boolean;
}

export function DashboardQueueView({
  stats,
  tickets,
  loading,
  onRefresh,
  onLoadSamples,
  loadingSamples,
}: DashboardQueueViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<TicketCategory | ''>('');
  const [priorityFilter, setPriorityFilter] = useState<TicketPriority | ''>('');
  const [sentimentFilter, setSentimentFilter] = useState<TicketSentiment | ''>('');
  const [teamFilter, setTeamFilter] = useState<SupportTeam | ''>('');
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedTicket, setSelectedTicket] = useState<TicketRecord | null>(null);
  const [drawerReply, setDrawerReply] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const filteredTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tickets.filter((t) => {
      if (categoryFilter && t.category !== categoryFilter) return false;
      if (priorityFilter && t.priority !== priorityFilter) return false;
      if (sentimentFilter && t.sentiment !== sentimentFilter) return false;
      if (teamFilter && t.team !== teamFilter) return false;
      if (q) {
        const hay = `${t.ticket_id} ${t.subject} ${t.body} ${t.reply} ${t.team}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tickets, categoryFilter, priorityFilter, sentimentFilter, teamFilter, searchQuery]);

  const hasActiveFilters =
    Boolean(categoryFilter || priorityFilter || sentimentFilter || teamFilter || searchQuery.trim());

  const openTicket = (t: TicketRecord) => {
    setSelectedTicket(t);
    setDrawerReply(t.reply);
    setSavedNotice(false);
  };

  const handleSaveDrawerReply = async () => {
    if (!selectedTicket) return;
    setSaving(true);
    try {
      const { ticket } = await saveTicketReply(selectedTicket.ticket_id, drawerReply);
      setSelectedTicket(ticket);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2000);
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore clipboard permission denial
    }
  };

  const handleDelete = async (ticketId: string) => {
    await removeTicket(ticketId);
    if (selectedTicket?.ticket_id === ticketId) {
      setSelectedTicket(null);
    }
    await onRefresh();
  };

  const handleClearAll = async () => {
    await clearTickets();
    setSelectedTicket(null);
    setConfirmClear(false);
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Support Operations Dashboard</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Live SQLite analytics, volume distributions, and filterable ticket triage queue.
          </p>
        </div>

        {stats.total_tickets > 0 && (
          <div className="flex items-center gap-2">
            {confirmClear ? (
              <>
                <span className="text-xs text-slate-600">Clear all {stats.total_tickets} stored tickets?</span>
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-md whitespace-nowrap shrink-0"
                >
                  Confirm Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap shrink-0"
                >
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-red-700 border border-slate-200 bg-white rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Reset Database
              </button>
            )}
          </div>
        )}
      </div>

      {/* 4 Summary KPI Cards (Flat Single-Elevation, Tabular Numerals) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Total Tickets</p>
          <p className="mt-2 text-3xl font-semibold font-mono tabular-nums text-slate-900">
            {stats.total_tickets}
          </p>
          <p className="mt-1 text-xs text-slate-500">Persisted in SQLite</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Critical Tickets (P1)</p>
          <p className="mt-2 text-3xl font-semibold font-mono tabular-nums text-red-700">
            {stats.critical_tickets}
          </p>
          <p className="mt-1 text-xs text-slate-500">Immediate escalation required</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">High-Priority Tickets (P2)</p>
          <p className="mt-2 text-3xl font-semibold font-mono tabular-nums text-amber-700">
            {stats.high_priority_tickets}
          </p>
          <p className="mt-1 text-xs text-slate-500">Active customer impact</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Frustrated / Angry Customers</p>
          <p className="mt-2 text-3xl font-semibold font-mono tabular-nums text-slate-900">
            {stats.frustrated_or_angry}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {stats.total_tickets > 0
              ? `${Math.round((stats.frustrated_or_angry / stats.total_tickets) * 100)}% of total volume`
              : '0% of total volume'}
          </p>
        </div>
      </div>

      {/* Empty State or Live Charts + Results Table */}
      {stats.total_tickets === 0 && !loading ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center space-y-3">
          <h2 className="text-base font-semibold text-slate-900">No tickets triaged yet</h2>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Your SQLite database is currently empty. Load the 36 realistic sample tickets across e-commerce, fintech, and fast-food, or submit a ticket in the Intake view.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={onLoadSamples}
              disabled={loadingSamples}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              {loadingSamples ? 'Loading 36 Sample Tickets...' : 'Load 36 Sample Tickets'}
            </button>
          </div>
        </div>
      ) : (
        <>
          <TriageCharts stats={stats} />

          {/* Filter Bar + High-Density Results Table */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search ticket ID, subject, body, or reply..."
                  className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as TicketCategory | '')}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="">All Categories</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by priority"
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value as TicketPriority | '')}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="">All Priorities</option>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {priorityLabel(p)}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by sentiment"
                value={sentimentFilter}
                onChange={(e) => setSentimentFilter(e.target.value as TicketSentiment | '')}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="">All Sentiments</option>
                {SENTIMENTS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by assigned team"
                value={teamFilter}
                onChange={(e) => setTeamFilter(e.target.value as SupportTeam | '')}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="">All Teams</option>
                {TEAMS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setCategoryFilter('');
                    setPriorityFilter('');
                    setSentimentFilter('');
                    setTeamFilter('');
                    setSearchQuery('');
                  }}
                  className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
                >
                  Clear Filters
                </button>
              )}
            </div>

            <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs text-slate-500">
              <span>
                Showing <span className="font-mono tabular-nums font-medium text-slate-900">{filteredTickets.length}</span> of{' '}
                <span className="font-mono tabular-nums font-medium text-slate-900">{tickets.length}</span> tickets
              </span>
              <span>Click any row to inspect message and edit drafted reply</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500 bg-white">
                    <th className="py-2.5 px-4 whitespace-nowrap">Ticket ID</th>
                    <th className="py-2.5 px-4">Subject & Summary</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Category</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Priority</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Sentiment</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Assigned Team</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredTickets.map((t) => (
                    <tr
                      key={t.ticket_id}
                      onClick={() => openTicket(t)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 font-mono text-xs font-medium text-slate-900 whitespace-nowrap tabular-nums">
                        {t.ticket_id}
                      </td>
                      <td className="py-3 px-4 max-w-md">
                        <p className="font-medium text-slate-900 truncate">
                          {t.subject || t.body.slice(0, 64)}
                        </p>
                        <p className="text-xs text-slate-500 truncate mt-0.5">{t.reply}</p>
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-slate-800 whitespace-nowrap">
                        {t.category}
                      </td>
                      <td className={`py-3 px-4 font-mono text-xs whitespace-nowrap tabular-nums ${priorityTextClass(t.priority)}`}>
                        {priorityLabel(t.priority)}
                      </td>
                      <td className={`py-3 px-4 text-xs whitespace-nowrap ${sentimentTextClass(t.sentiment)}`}>
                        {t.sentiment}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                        {t.team}
                      </td>
                      <td
                        className="py-3 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => void handleCopy(t.ticket_id, t.reply)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors"
                        >
                          {copiedId === t.ticket_id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-700" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          {copiedId === t.ticket_id ? 'Copied' : 'Copy'}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredTickets.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                        No tickets match the selected filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Slide-Over Ticket Detail & Reply Editor Drawer */}
      {selectedTicket && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/35">
          <div className="w-full max-w-xl bg-white h-full border-l border-slate-200 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono font-semibold text-slate-900">{selectedTicket.ticket_id}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedTicket.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className={`font-mono ${priorityTextClass(selectedTicket.priority)}`}>
                    {priorityLabel(selectedTicket.priority)}
                  </span>
                </div>
                <h2 className="text-base font-semibold text-slate-900 mt-0.5">
                  {selectedTicket.subject || 'Support Ticket Details'}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close details"
                onClick={() => setSelectedTicket(null)}
                className="p-2 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              <div className="grid grid-cols-2 gap-4 pb-4 border-b border-slate-100 text-xs">
                <div>
                  <span className="text-slate-500 block">Assigned Team</span>
                  <span className="font-semibold text-slate-900 mt-0.5 block">{selectedTicket.team}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Customer Sentiment</span>
                  <span className={`mt-0.5 block ${sentimentTextClass(selectedTicket.sentiment)}`}>
                    {selectedTicket.sentiment}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Classification Source</span>
                  <span className="font-mono text-slate-800 mt-0.5 block">
                    {selectedTicket.model_source} (attempts: {selectedTicket.attempts})
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Processed At</span>
                  <span className="font-mono tabular-nums text-slate-800 mt-0.5 block">
                    {new Date(selectedTicket.created_at).toLocaleString()}
                  </span>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-600 mb-1.5">Original Ticket Text</h3>
                <div className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap bg-slate-50 border border-slate-200 rounded-md p-4">
                  {selectedTicket.body}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="drawer-reply-editor" className="text-xs font-semibold text-slate-600">
                    Drafted Reply (Editable)
                  </label>
                  {savedNotice && <span className="text-xs font-medium text-emerald-700">Saved to SQLite</span>}
                </div>
                <textarea
                  id="drawer-reply-editor"
                  rows={6}
                  value={drawerReply}
                  onChange={(e) => setDrawerReply(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => void handleDelete(selectedTicket.ticket_id)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 hover:text-red-900"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Ticket
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSaveDrawerReply}
                  disabled={saving || drawerReply.trim() === selectedTicket.reply.trim()}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-45 rounded-md whitespace-nowrap shrink-0"
                >
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy(selectedTicket.ticket_id, drawerReply)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap shrink-0"
                >
                  {copiedId === selectedTicket.ticket_id ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedId === selectedTicket.ticket_id ? 'Copied Reply' : 'Copy Reply'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
