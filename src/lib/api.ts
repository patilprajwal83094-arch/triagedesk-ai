import type {
  BatchTriageResult,
  ClassificationMode,
  DashboardStats,
  EdgeCaseResult,
  EvaluationReport,
  SupportTeam,
  TicketCategory,
  TicketPriority,
  TicketRecord,
  TicketSentiment,
} from '../shared/types';

async function handleResponse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      typeof data?.error === 'string' ? data.error : `Request failed with status ${res.status}.`;
    throw new Error(message);
  }
  return data as T;
}

export async function fetchStats(): Promise<DashboardStats> {
  const res = await fetch('/api/stats');
  return handleResponse<DashboardStats>(res);
}

export interface TicketFilterParams {
  category?: TicketCategory | '';
  priority?: TicketPriority | '';
  sentiment?: TicketSentiment | '';
  team?: SupportTeam | '';
  search?: string;
}

export async function fetchTickets(
  filters: TicketFilterParams = {},
): Promise<{ tickets: TicketRecord[]; count: number }> {
  const params = new URLSearchParams();
  if (filters.category) params.set('category', filters.category);
  if (filters.priority) params.set('priority', filters.priority);
  if (filters.sentiment) params.set('sentiment', filters.sentiment);
  if (filters.team) params.set('team', filters.team);
  if (filters.search?.trim()) params.set('search', filters.search.trim());
  const qs = params.toString();
  const res = await fetch(`/api/tickets${qs ? `?${qs}` : ''}`);
  return handleResponse<{ tickets: TicketRecord[]; count: number }>(res);
}

export async function triageSingleTicket(payload: {
  ticket_id?: string;
  subject: string;
  body: string;
  mode: ClassificationMode;
}): Promise<{ ticket: TicketRecord }> {
  const res = await fetch('/api/tickets/triage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleResponse<{ ticket: TicketRecord }>(res);
}

export async function uploadTicketsCsv(
  file: File,
  mode: ClassificationMode,
): Promise<BatchTriageResult & { csv_row_errors?: Array<{ row: number; error: string }> }> {
  const form = new FormData();
  form.append('file', file);
  form.append('mode', mode);
  const res = await fetch('/api/tickets/upload-csv', {
    method: 'POST',
    body: form,
  });
  return handleResponse<
    BatchTriageResult & { csv_row_errors?: Array<{ row: number; error: string }> }
  >(res);
}

export async function loadSampleTickets(mode: ClassificationMode): Promise<BatchTriageResult> {
  const res = await fetch('/api/tickets/load-samples', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode }),
  });
  return handleResponse<BatchTriageResult>(res);
}

export async function saveTicketReply(
  ticketId: string,
  reply: string,
): Promise<{ ticket: TicketRecord }> {
  const res = await fetch(`/api/tickets/${encodeURIComponent(ticketId)}/reply`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reply }),
  });
  return handleResponse<{ ticket: TicketRecord }>(res);
}

export async function removeTicket(ticketId: string): Promise<{ deleted: string }> {
  const res = await fetch(`/api/tickets/${encodeURIComponent(ticketId)}`, {
    method: 'DELETE',
  });
  return handleResponse<{ deleted: string }>(res);
}

export async function clearTickets(): Promise<{ cleared: number }> {
  const res = await fetch('/api/tickets', { method: 'DELETE' });
  return handleResponse<{ cleared: number }>(res);
}

export interface LabeledEvalItem {
  ticket_id: string;
  subject: string;
  body: string;
  expected_category: TicketCategory;
  expected_priority: TicketPriority;
  expected_sentiment: TicketSentiment;
  expected_team: SupportTeam;
}

export async function fetchEvalDataset(): Promise<{ count: number; items: LabeledEvalItem[] }> {
  const res = await fetch('/api/eval-dataset');
  return handleResponse<{ count: number; items: LabeledEvalItem[] }>(res);
}

export async function runAccuracyEvaluation(mode: ClassificationMode): Promise<EvaluationReport> {
  const res = await fetch('/api/evaluate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode }),
  });
  return handleResponse<EvaluationReport>(res);
}

export async function runEdgeCaseSuite(): Promise<{
  passed: number;
  total: number;
  tests: EdgeCaseResult[];
}> {
  const res = await fetch('/api/edge-cases/run', { method: 'POST' });
  return handleResponse<{ passed: number; total: number; tests: EdgeCaseResult[] }>(res);
}
