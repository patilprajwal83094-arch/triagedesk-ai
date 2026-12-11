export const CATEGORIES = [
  'Billing',
  'Bug Report',
  'Account',
  'Order',
  'Technical Support',
  'General Inquiry',
] as const;

export type TicketCategory = (typeof CATEGORIES)[number];

export const PRIORITIES = ['P1', 'P2', 'P3', 'P4'] as const;
export type TicketPriority = (typeof PRIORITIES)[number];

export const SENTIMENTS = ['Positive', 'Neutral', 'Frustrated', 'Angry'] as const;
export type TicketSentiment = (typeof SENTIMENTS)[number];

export const TEAMS = [
  'Payments Team',
  'Technical Support Team',
  'Account Management Team',
  'Order Support Team',
  'General Support Team',
] as const;
export type SupportTeam = (typeof TEAMS)[number];

export type ClassificationMode = 'ai' | 'deterministic';

export interface TriageClassification {
  category: TicketCategory;
  priority: TicketPriority;
  sentiment: TicketSentiment;
  team: SupportTeam;
  reply: string;
}

export interface TicketRecord {
  id: number;
  ticket_id: string;
  subject: string;
  body: string;
  original_text: string;
  category: TicketCategory;
  priority: TicketPriority;
  sentiment: TicketSentiment;
  team: SupportTeam;
  reply: string;
  model_source: string;
  attempts: number;
  created_at: string;
  updated_at: string;
}

export interface DashboardStats {
  total_tickets: number;
  critical_tickets: number;
  high_priority_tickets: number;
  frustrated_or_angry: number;
  by_category: Record<TicketCategory, number>;
  by_priority: Record<TicketPriority, number>;
  by_sentiment: Record<TicketSentiment, number>;
  by_team: Record<SupportTeam, number>;
  ai_configured: boolean;
}

export interface BatchTriageResult {
  processed: TicketRecord[];
  skipped_duplicates: string[];
  errors: Array<{ ticket_id: string; error: string }>;
  total_submitted: number;
}

export interface EvaluationItemResult {
  ticket_id: string;
  subject: string;
  expected_category: TicketCategory;
  predicted_category: TicketCategory;
  category_correct: boolean;
  expected_priority: TicketPriority;
  predicted_priority: TicketPriority;
  priority_correct: boolean;
  expected_sentiment: TicketSentiment;
  predicted_sentiment: TicketSentiment;
  sentiment_correct: boolean;
  expected_team: SupportTeam;
  predicted_team: SupportTeam;
  team_correct: boolean;
}

export interface EvaluationReport {
  mode: ClassificationMode;
  model_source: string;
  total_tickets: number;
  category_accuracy: number;
  priority_accuracy: number;
  sentiment_accuracy: number;
  team_accuracy: number;
  overall_exact_match: number;
  confusion_matrix: Record<TicketCategory, Record<TicketCategory, number>>;
  results: EvaluationItemResult[];
  evaluated_at: string;
}

export interface EdgeCaseResult {
  id: string;
  name: string;
  description: string;
  status: 'PASS' | 'FAIL';
  http_status: number;
  detail: string;
}
