import { MAX_BATCH_SIZE, MAX_SUBJECT_LENGTH, MAX_TICKET_LENGTH, sanitizeText } from './schemas.ts';

export interface ParsedCsvTicket {
  ticket_id?: string;
  subject: string;
  body: string;
}

export interface ParsedLabeledTicket extends ParsedCsvTicket {
  ticket_id: string;
  expected_category: string;
  expected_priority: string;
  expected_sentiment: string;
  expected_team: string;
}

/**
 * RFC-4180 compliant CSV parser handling quoted fields, embedded commas,
 * escaped double-quotes (""), and CRLF/LF newlines safely without eval.
 */
export function parseCsvRecords(csvText: string): string[][] {
  const clean = csvText.replace(/^\uFEFF/, ''); // Strip UTF-8 BOM if present
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

export function parseUploadedTicketsCsv(csvText: string): {
  tickets: ParsedCsvTicket[];
  rowErrors: Array<{ row: number; error: string }>;
} {
  const rows = parseCsvRecords(csvText);
  if (rows.length < 2) {
    throw new Error('CSV must include a header row and at least one ticket row.');
  }

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const idIdx = headers.findIndex((h) => h === 'ticket_id' || h === 'id');
  const subjectIdx = headers.findIndex((h) => h === 'subject' || h === 'title');
  const bodyIdx = headers.findIndex(
    (h) => h === 'body' || h === 'message' || h === 'description' || h === 'text',
  );

  if (bodyIdx === -1) {
    throw new Error(
      "CSV is missing required column 'body' (expected headers: ticket_id, subject, body).",
    );
  }

  if (rows.length - 1 > MAX_BATCH_SIZE) {
    throw new Error(`CSV contains ${rows.length - 1} rows; maximum allowed per upload is ${MAX_BATCH_SIZE}.`);
  }

  const tickets: ParsedCsvTicket[] = [];
  const rowErrors: Array<{ row: number; error: string }> = [];

  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i];
    const rawId = idIdx >= 0 ? (cols[idIdx] ?? '').trim() : '';
    const rawSubject = subjectIdx >= 0 ? sanitizeText(cols[subjectIdx] ?? '') : '';
    const rawBody = sanitizeText(cols[bodyIdx] ?? '');

    if (rawBody.length < 5) {
      rowErrors.push({ row: i + 1, error: 'Ticket body is empty or too short (< 5 characters).' });
      continue;
    }

    if (rawBody.length > MAX_TICKET_LENGTH) {
      rowErrors.push({
        row: i + 1,
        error: `Ticket body exceeds ${MAX_TICKET_LENGTH} character limit.`,
      });
      continue;
    }

    tickets.push({
      ticket_id: rawId.length > 0 ? rawId.slice(0, 64) : undefined,
      subject: rawSubject.slice(0, MAX_SUBJECT_LENGTH),
      body: rawBody,
    });
  }

  if (tickets.length === 0) {
    throw new Error('No valid ticket rows were found in the uploaded CSV file.');
  }

  return { tickets, rowErrors };
}

export function parseLabeledEvalCsv(csvText: string): ParsedLabeledTicket[] {
  const rows = parseCsvRecords(csvText);
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim().toLowerCase());

  const idx = (name: string) => headers.indexOf(name);
  const idIdx = idx('ticket_id');
  const subjectIdx = idx('subject');
  const bodyIdx = idx('body');
  const catIdx = idx('expected_category');
  const prioIdx = idx('expected_priority');
  const sentIdx = idx('expected_sentiment');
  const teamIdx = idx('expected_team');

  return rows.slice(1).map((cols) => ({
    ticket_id: (cols[idIdx] ?? '').trim(),
    subject: sanitizeText(cols[subjectIdx] ?? ''),
    body: sanitizeText(cols[bodyIdx] ?? ''),
    expected_category: (cols[catIdx] ?? '').trim(),
    expected_priority: (cols[prioIdx] ?? '').trim(),
    expected_sentiment: (cols[sentIdx] ?? '').trim(),
    expected_team: (cols[teamIdx] ?? '').trim(),
  }));
}
