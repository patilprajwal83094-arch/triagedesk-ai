import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  CATEGORIES,
  PRIORITIES,
  SENTIMENTS,
  TEAMS,
  type DashboardStats,
  type TicketCategory,
  type TicketPriority,
  type TicketRecord,
  type TicketSentiment,
  type SupportTeam,
} from '../src/shared/types.ts';

const dbPathEnv = process.env.DATABASE_PATH || 'data/triage.db';
const resolvedDbPath = path.resolve(process.cwd(), dbPathEnv);

// Ensure parent directory exists
fs.mkdirSync(path.dirname(resolvedDbPath), { recursive: true });

export const db = new DatabaseSync(resolvedDbPath);

// Enable WAL mode for safe concurrent reads and writes
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id TEXT NOT NULL UNIQUE,
    content_hash TEXT NOT NULL UNIQUE,
    subject TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    original_text TEXT NOT NULL,
    category TEXT NOT NULL,
    priority TEXT NOT NULL,
    sentiment TEXT NOT NULL,
    team TEXT NOT NULL,
    reply TEXT NOT NULL,
    model_source TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
    attempts INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_tickets_category ON tickets(category);
  CREATE INDEX IF NOT EXISTS idx_tickets_priority ON tickets(priority);
  CREATE INDEX IF NOT EXISTS idx_tickets_sentiment ON tickets(sentiment);
  CREATE INDEX IF NOT EXISTS idx_tickets_team ON tickets(team);
  CREATE INDEX IF NOT EXISTS idx_tickets_created_at ON tickets(created_at DESC);
`);

export function computeContentHash(subject: string, body: string): string {
  const normalized = `${subject.trim().toLowerCase()}|${body.trim().toLowerCase()}`;
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

export function generateTicketId(): string {
  const randomSuffix = crypto.randomInt(10000, 99999);
  return `TKT-${randomSuffix}`;
}

export interface InsertTicketInput {
  ticket_id?: string;
  subject: string;
  body: string;
  category: TicketCategory;
  priority: TicketPriority;
  sentiment: TicketSentiment;
  team: SupportTeam;
  reply: string;
  model_source: string;
  attempts: number;
}

export function findDuplicateTicket(ticketId: string | undefined, contentHash: string): TicketRecord | null {
  if (ticketId) {
    const byId = db
      .prepare('SELECT * FROM tickets WHERE ticket_id = ? LIMIT 1')
      .get(ticketId) as unknown as TicketRecord | undefined;
    if (byId) return byId;
  }
  const byHash = db
    .prepare('SELECT * FROM tickets WHERE content_hash = ? LIMIT 1')
    .get(contentHash) as unknown as TicketRecord | undefined;
  return byHash ?? null;
}

export function insertTicket(input: InsertTicketInput): TicketRecord {
  const ticketId = input.ticket_id || generateTicketId();
  const contentHash = computeContentHash(input.subject, input.body);
  const originalText = input.subject ? `${input.subject}\n\n${input.body}` : input.body;
  const now = new Date().toISOString();

  const stmt = db.prepare(`
    INSERT INTO tickets (
      ticket_id, content_hash, subject, body, original_text,
      category, priority, sentiment, team, reply,
      model_source, attempts, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    ticketId,
    contentHash,
    input.subject,
    input.body,
    originalText,
    input.category,
    input.priority,
    input.sentiment,
    input.team,
    input.reply,
    input.model_source,
    input.attempts,
    now,
    now,
  );

  const inserted = db
    .prepare('SELECT * FROM tickets WHERE ticket_id = ?')
    .get(ticketId) as unknown as TicketRecord;
  return inserted;
}

export interface TicketFilters {
  category?: TicketCategory;
  priority?: TicketPriority;
  sentiment?: TicketSentiment;
  team?: SupportTeam;
  search?: string;
}

export function listTickets(filters: TicketFilters = {}): TicketRecord[] {
  const conditions: string[] = [];
  const params: Array<string> = [];

  if (filters.category) {
    conditions.push('category = ?');
    params.push(filters.category);
  }
  if (filters.priority) {
    conditions.push('priority = ?');
    params.push(filters.priority);
  }
  if (filters.sentiment) {
    conditions.push('sentiment = ?');
    params.push(filters.sentiment);
  }
  if (filters.team) {
    conditions.push('team = ?');
    params.push(filters.team);
  }
  if (filters.search && filters.search.trim().length > 0) {
    const term = `%${filters.search.trim()}%`;
    conditions.push('(ticket_id LIKE ? OR subject LIKE ? OR body LIKE ? OR reply LIKE ?)');
    params.push(term, term, term, term);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const query = `
    SELECT id, ticket_id, subject, body, original_text, category, priority, sentiment, team, reply, model_source, attempts, created_at, updated_at
    FROM tickets
    ${whereClause}
    ORDER BY id DESC
  `;

  return db.prepare(query).all(...params) as unknown as TicketRecord[];
}

export function updateTicketReply(ticketId: string, reply: string): TicketRecord | null {
  const now = new Date().toISOString();
  const result = db
    .prepare('UPDATE tickets SET reply = ?, updated_at = ? WHERE ticket_id = ?')
    .run(reply, now, ticketId);

  if (result.changes === 0) {
    return null;
  }

  return db
    .prepare(
      'SELECT id, ticket_id, subject, body, original_text, category, priority, sentiment, team, reply, model_source, attempts, created_at, updated_at FROM tickets WHERE ticket_id = ?',
    )
    .get(ticketId) as unknown as TicketRecord;
}

export function deleteTicket(ticketId: string): boolean {
  const result = db.prepare('DELETE FROM tickets WHERE ticket_id = ?').run(ticketId);
  return Number(result.changes) > 0;
}

export function clearAllTickets(): number {
  const result = db.prepare('DELETE FROM tickets').run();
  return Number(result.changes);
}

export function getDashboardStats(aiConfigured: boolean): DashboardStats {
  const totalRow = db.prepare('SELECT COUNT(*) as cnt FROM tickets').get() as { cnt: number };
  const criticalRow = db
    .prepare("SELECT COUNT(*) as cnt FROM tickets WHERE priority = 'P1'")
    .get() as { cnt: number };
  const highRow = db
    .prepare("SELECT COUNT(*) as cnt FROM tickets WHERE priority = 'P2'")
    .get() as { cnt: number };
  const negRow = db
    .prepare("SELECT COUNT(*) as cnt FROM tickets WHERE sentiment IN ('Frustrated', 'Angry')")
    .get() as { cnt: number };

  const byCategory = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<
    TicketCategory,
    number
  >;
  const byPriority = Object.fromEntries(PRIORITIES.map((p) => [p, 0])) as Record<
    TicketPriority,
    number
  >;
  const bySentiment = Object.fromEntries(SENTIMENTS.map((s) => [s, 0])) as Record<
    TicketSentiment,
    number
  >;
  const byTeam = Object.fromEntries(TEAMS.map((t) => [t, 0])) as Record<SupportTeam, number>;

  const catRows = db
    .prepare('SELECT category as k, COUNT(*) as cnt FROM tickets GROUP BY category')
    .all() as Array<{ k: TicketCategory; cnt: number }>;
  for (const r of catRows) {
    if (r.k in byCategory) byCategory[r.k] = r.cnt;
  }

  const prioRows = db
    .prepare('SELECT priority as k, COUNT(*) as cnt FROM tickets GROUP BY priority')
    .all() as Array<{ k: TicketPriority; cnt: number }>;
  for (const r of prioRows) {
    if (r.k in byPriority) byPriority[r.k] = r.cnt;
  }

  const sentRows = db
    .prepare('SELECT sentiment as k, COUNT(*) as cnt FROM tickets GROUP BY sentiment')
    .all() as Array<{ k: TicketSentiment; cnt: number }>;
  for (const r of sentRows) {
    if (r.k in bySentiment) bySentiment[r.k] = r.cnt;
  }

  const teamRows = db
    .prepare('SELECT team as k, COUNT(*) as cnt FROM tickets GROUP BY team')
    .all() as Array<{ k: SupportTeam; cnt: number }>;
  for (const r of teamRows) {
    if (r.k in byTeam) byTeam[r.k] = r.cnt;
  }

  return {
    total_tickets: totalRow.cnt,
    critical_tickets: criticalRow.cnt,
    high_priority_tickets: highRow.cnt,
    frustrated_or_angry: negRow.cnt,
    by_category: byCategory,
    by_priority: byPriority,
    by_sentiment: bySentiment,
    by_team: byTeam,
    ai_configured: aiConfigured,
  };
}
