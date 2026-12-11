import { useRef, useState, type DragEvent, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  Loader2,
  Send,
  Upload,
} from 'lucide-react';
import type {
  BatchTriageResult,
  ClassificationMode,
  TicketPriority,
  TicketRecord,
  TicketSentiment,
} from '../shared/types';
import { saveTicketReply, triageSingleTicket, uploadTicketsCsv } from '../lib/api';

const MAX_CHARS = 2000;

const QUICK_EXAMPLES = [
  {
    label: 'Double Charge',
    ticket_id: 'ORD-10482',
    subject: 'Double charge on March subscription',
    body: 'Hi, I was charged twice for my March subscription. Please review and refund one payment today, this is urgent. Order #10482.',
  },
  {
    label: 'Account Takeover',
    ticket_id: 'SEC-9041',
    subject: 'Unauthorized wire transfer alert',
    body: 'URGENT! Someone logged into my fintech wallet from overseas and initiated a $2,400 wire transfer I did not authorize. Freeze my account immediately!',
  },
  {
    label: 'Missing Food Items',
    ticket_id: 'FF-4092',
    subject: 'Missing burger and cold fries',
    body: 'My delivery order #FF-4092 arrived 45 minutes late, the fries are cold, and the veggie burger is completely missing from the sealed bag.',
  },
];

export function priorityTextClass(priority: TicketPriority): string {
  switch (priority) {
    case 'P1':
      return 'text-red-700 font-semibold';
    case 'P2':
      return 'text-amber-700 font-semibold';
    case 'P3':
      return 'text-blue-700 font-medium';
    case 'P4':
      return 'text-emerald-700 font-medium';
  }
}

export function priorityLabel(priority: TicketPriority): string {
  switch (priority) {
    case 'P1':
      return 'P1 Critical';
    case 'P2':
      return 'P2 High';
    case 'P3':
      return 'P3 Medium';
    case 'P4':
      return 'P4 Low';
  }
}

export function sentimentTextClass(sentiment: TicketSentiment): string {
  switch (sentiment) {
    case 'Angry':
      return 'text-red-700 font-semibold';
    case 'Frustrated':
      return 'text-amber-700 font-medium';
    case 'Neutral':
      return 'text-slate-600';
    case 'Positive':
      return 'text-emerald-700 font-medium';
  }
}

interface TriageIntakeViewProps {
  mode: ClassificationMode;
  onModeChange: (mode: ClassificationMode) => void;
  aiConfigured: boolean;
  onTicketsUpdated: () => Promise<void>;
  onLoadSamples: () => Promise<void>;
  loadingSamples: boolean;
}

export function TriageIntakeView({
  mode,
  onModeChange,
  aiConfigured,
  onTicketsUpdated,
  onLoadSamples,
  loadingSamples,
}: TriageIntakeViewProps) {
  const [ticketId, setTicketId] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [batchSummary, setBatchSummary] = useState<
    (BatchTriageResult & { csv_row_errors?: Array<{ row: number; error: string }> }) | null
  >(null);

  const [latestTicket, setLatestTicket] = useState<TicketRecord | null>(null);
  const [editableReply, setEditableReply] = useState('');
  const [savingReply, setSavingReply] = useState(false);
  const [replySaved, setReplySaved] = useState(false);
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleSingleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBatchSummary(null);

    if (body.trim().length < 5) {
      setErrorMsg('Please enter at least 5 characters of customer ticket text.');
      return;
    }

    setSubmitting(true);
    try {
      const { ticket } = await triageSingleTicket({
        ticket_id: ticketId.trim() || undefined,
        subject: subject.trim(),
        body: body.trim(),
        mode,
      });
      setLatestTicket(ticket);
      setEditableReply(ticket.reply);
      setReplySaved(false);
      await onTicketsUpdated();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to classify ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCsvFile = async (file: File) => {
    setErrorMsg(null);
    setBatchSummary(null);

    if (!file.name.toLowerCase().endsWith('.csv')) {
      setErrorMsg('Unsupported file type. Please upload a valid .csv file.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setErrorMsg('File exceeds the 2 MB upload limit.');
      return;
    }

    setUploading(true);
    try {
      const result = await uploadTicketsCsv(file, mode);
      setBatchSummary(result);
      if (result.processed.length > 0) {
        const first = result.processed[0];
        setLatestTicket(first);
        setEditableReply(first.reply);
      }
      await onTicketsUpdated();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to process CSV upload.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleCsvFile(file);
    }
  };

  const handleSaveReply = async () => {
    if (!latestTicket) return;
    setSavingReply(true);
    setErrorMsg(null);
    try {
      const { ticket } = await saveTicketReply(latestTicket.ticket_id, editableReply);
      setLatestTicket(ticket);
      setReplySaved(true);
      setTimeout(() => setReplySaved(false), 2000);
      await onTicketsUpdated();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save edited reply.');
    } finally {
      setSavingReply(false);
    }
  };

  const handleCopyReply = async () => {
    try {
      await navigator.clipboard.writeText(editableReply);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setErrorMsg('Clipboard access was blocked by the browser.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Workspace Toolbar: Classification Engine Selector & Quick Presets */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Ticket Intake & Classification</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Paste a single customer message or upload a CSV batch to classify, score priority, detect sentiment, and draft a first response.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
          <button
            type="button"
            onClick={() => onModeChange('ai')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'ai'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Gemini AI {aiConfigured ? '' : '(Key Required)'}
          </button>
          <button
            type="button"
            onClick={() => onModeChange('deterministic')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'deterministic'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Deterministic Test Mode
          </button>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800 flex items-center justify-between gap-4"
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-xs font-medium text-red-700 hover:text-red-900 whitespace-nowrap shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {batchSummary && (
        <div className="px-4 py-3 bg-blue-50 border border-blue-200 rounded-lg text-sm text-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <p className="font-medium text-slate-900">
              Batch processing complete: <span className="font-mono tabular-nums">{batchSummary.processed.length}</span> saved
              {batchSummary.skipped_duplicates.length > 0 && (
                <>
                  {' · '}
                  <span className="font-mono tabular-nums">{batchSummary.skipped_duplicates.length}</span> duplicates skipped
                </>
              )}
              {batchSummary.errors.length > 0 && (
                <>
                  {' · '}
                  <span className="font-mono tabular-nums text-red-700">{batchSummary.errors.length}</span> errors
                </>
              )}
            </p>
            {batchSummary.errors.length > 0 && (
              <p className="text-xs text-red-700">{batchSummary.errors[0].error}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setBatchSummary(null)}
            className="text-xs font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap shrink-0"
          >
            Close
          </button>
        </div>
      )}

      {/* Main Two-Column Intake Layout (Single Ticket + CSV Upload) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Single Ticket Paste Form */}
        <form
          onSubmit={handleSingleSubmit}
          className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Single Ticket Text</h2>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span>Fill example:</span>
                {QUICK_EXAMPLES.map((ex, idx) => (
                  <span key={ex.label} className="inline-flex items-center gap-2">
                    {idx > 0 && <span aria-hidden="true">·</span>}
                    <button
                      type="button"
                      onClick={() => {
                        setTicketId(ex.ticket_id);
                        setSubject(ex.subject);
                        setBody(ex.body);
                        setErrorMsg(null);
                      }}
                      className="text-blue-700 hover:text-blue-900 hover:underline font-medium whitespace-nowrap"
                    >
                      {ex.label}
                    </button>
                  </span>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="ticket-id" className="block text-xs font-medium text-slate-600 mb-1">
                  Ticket ID (optional)
                </label>
                <input
                  id="ticket-id"
                  type="text"
                  maxLength={64}
                  value={ticketId}
                  onChange={(e) => setTicketId(e.target.value)}
                  placeholder="e.g. ORD-10482"
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="ticket-subject" className="block text-xs font-medium text-slate-600 mb-1">
                  Subject
                </label>
                <input
                  id="ticket-subject"
                  type="text"
                  maxLength={200}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Brief summary of customer issue"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="ticket-body" className="block text-xs font-medium text-slate-600">
                  Customer Message
                </label>
                <span
                  className={`text-xs font-mono tabular-nums ${
                    body.length > MAX_CHARS ? 'text-red-700 font-semibold' : 'text-slate-500'
                  }`}
                >
                  {body.length} / {MAX_CHARS} characters
                </span>
              </div>
              <textarea
                id="ticket-body"
                rows={6}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Paste the customer support complaint or inquiry here..."
                className="w-full px-3 py-2.5 text-sm leading-relaxed bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 resize-y"
              />
            </div>
          </div>

          <div className="pt-4 mt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={submitting || body.length > MAX_CHARS}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                {submitting ? 'Classifying...' : 'Triage Ticket'}
              </button>
              <button
                type="button"
                onClick={onLoadSamples}
                disabled={loadingSamples}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                {loadingSamples ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />}
                {loadingSamples ? 'Processing 36...' : 'Load Sample Tickets'}
              </button>
            </div>
            <span className="text-xs text-slate-500">Input is capped at 2,000 characters</span>
          </div>
        </form>

        {/* Right: CSV Batch Upload */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Batch CSV Upload</h2>
              <a
                href="/api/samples/csv"
                download="sample_tickets.csv"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-900 hover:underline whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Download Sample CSV
              </a>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
              }}
              className={`border-2 border-dashed rounded-lg p-8 text-center cursor-pointer transition-colors ${
                dragActive
                  ? 'border-blue-600 bg-blue-50/50'
                  : 'border-slate-300 hover:border-slate-400 bg-slate-50/60'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleCsvFile(f);
                }}
              />
              {uploading ? (
                <div className="flex flex-col items-center gap-2">
                  <Loader2 className="w-7 h-7 text-blue-700 animate-spin" />
                  <p className="text-sm font-medium text-slate-900">Validating and triaging CSV batch...</p>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2">
                  <Upload className="w-7 h-7 text-slate-500" />
                  <p className="text-sm font-medium text-slate-900">Drop tickets.csv here or click to browse</p>
                  <p className="text-xs text-slate-500">
                    Required column: <span className="font-mono text-slate-700">body</span> · Optional:{' '}
                    <span className="font-mono text-slate-700">ticket_id, subject</span>
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="pt-4 mt-4 border-t border-slate-100 text-xs text-slate-500 space-y-1">
            <p>Upload rules: .csv only, max 2 MB, up to 100 tickets per batch, 2,000 chars per body.</p>
            <p>Duplicate ticket IDs and identical ticket bodies are safely skipped automatically.</p>
          </div>
        </div>
      </div>

      {/* Live Result Inspector (Matches & Enhances Wireframe Result Card) */}
      {latestTicket && (
        <section className="bg-white border border-slate-200 rounded-lg p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1">
                <span className="font-mono font-semibold text-slate-900">{latestTicket.ticket_id}</span>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-slate-800">{latestTicket.category}</span>
                <span aria-hidden="true">·</span>
                <span className={`font-mono ${priorityTextClass(latestTicket.priority)}`}>
                  {priorityLabel(latestTicket.priority)}
                </span>
                <span aria-hidden="true">·</span>
                <span className={sentimentTextClass(latestTicket.sentiment)}>{latestTicket.sentiment}</span>
              </div>
              <h2 className="text-base font-semibold text-slate-900">
                {latestTicket.subject || 'Triaged Support Ticket'}
              </h2>
            </div>

            <div className="text-xs text-slate-500 font-mono tabular-nums">
              Route to: <span className="font-sans font-semibold text-slate-900">{latestTicket.team}</span>
              {' · '}
              Engine: {latestTicket.model_source}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-5">
            <div className="lg:col-span-5 space-y-2">
              <h3 className="text-xs font-semibold text-slate-600">Original Customer Message</h3>
              <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap bg-slate-50 border border-slate-200 rounded-md p-3.5">
                {latestTicket.body}
              </p>
            </div>

            <div className="lg:col-span-7 space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="latest-draft-reply" className="text-xs font-semibold text-slate-600">
                  Drafted First Reply (Editable before copying)
                </label>
                {replySaved && <span className="text-xs font-medium text-emerald-700">Saved to SQLite</span>}
              </div>
              <textarea
                id="latest-draft-reply"
                rows={4}
                value={editableReply}
                onChange={(e) => setEditableReply(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleCopyReply}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied Reply' : 'Copy Reply'}
                </button>
                <button
                  type="button"
                  onClick={handleSaveReply}
                  disabled={savingReply || editableReply.trim() === latestTicket.reply.trim()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-45 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  {savingReply ? 'Saving...' : 'Save Edited Reply'}
                </button>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
