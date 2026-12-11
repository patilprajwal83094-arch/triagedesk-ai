import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Play, ShieldCheck, XCircle } from 'lucide-react';
import {
  CATEGORIES,
  type ClassificationMode,
  type EdgeCaseResult,
  type EvaluationReport,
} from '../shared/types';
import {
  fetchEvalDataset,
  runAccuracyEvaluation,
  runEdgeCaseSuite,
  type LabeledEvalItem,
} from '../lib/api';

interface EvaluationLabViewProps {
  mode: ClassificationMode;
  onModeChange: (mode: ClassificationMode) => void;
  aiConfigured: boolean;
}

export function EvaluationLabView({
  mode,
  onModeChange,
  aiConfigured,
}: EvaluationLabViewProps) {
  const [dataset, setDataset] = useState<LabeledEvalItem[]>([]);
  const [report, setReport] = useState<EvaluationReport | null>(null);
  const [runningEval, setRunningEval] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);

  const [edgeResults, setEdgeResults] = useState<{
    passed: number;
    total: number;
    tests: EdgeCaseResult[];
  } | null>(null);
  const [runningEdge, setRunningEdge] = useState(false);

  useEffect(() => {
    void fetchEvalDataset()
      .then((res) => setDataset(res.items))
      .catch(() => {
        // Handled cleanly in empty state
      });
  }, []);

  const handleRunEvaluation = async () => {
    setRunningEval(true);
    setEvalError(null);
    try {
      const result = await runAccuracyEvaluation(mode);
      setReport(result);
    } catch (err: unknown) {
      setEvalError(err instanceof Error ? err.message : 'Accuracy evaluation failed.');
    } finally {
      setRunningEval(false);
    }
  };

  const handleRunEdgeCases = async () => {
    setRunningEdge(true);
    try {
      const res = await runEdgeCaseSuite();
      setEdgeResults(res);
    } finally {
      setRunningEdge(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Accuracy Evaluation & Edge-Case Lab</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Measure unmanipulated classification accuracy on 20 manually labeled ground-truth tickets (strictly separate from the 36 demo tickets) and verify all 10 rubric edge cases.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={() => onModeChange('ai')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mode === 'ai' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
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
              Deterministic Mode
            </button>
          </div>

          <button
            type="button"
            onClick={handleRunEvaluation}
            disabled={runningEval}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            {runningEval ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            {runningEval ? 'Evaluating 20 Tickets...' : 'Run 20-Ticket Evaluation'}
          </button>
        </div>
      </div>

      {evalError && (
        <div role="alert" className="px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800">
          {evalError}
        </div>
      )}

      {/* Formula & Separation Notice */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold text-slate-600">Evaluation Methodology</p>
          <p className="text-sm text-slate-800">
            Formula:{' '}
            <code className="font-mono text-xs bg-slate-100 px-2 py-0.5 rounded text-slate-900">
              Accuracy = (Correct Predictions / Total Predictions) × 100
            </code>
          </p>
        </div>
        <div className="text-xs text-slate-500 font-mono tabular-nums">
          Evaluation Set: data/labeled_eval_tickets.csv ({dataset.length} tickets) · Demo Set: data/sample_tickets.csv (36 tickets)
        </div>
      </div>

      {/* Accuracy Scorecard & Confusion Matrix */}
      {report && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {[
              { label: 'Category Accuracy', value: report.category_accuracy },
              { label: 'Priority Accuracy', value: report.priority_accuracy },
              { label: 'Sentiment Accuracy', value: report.sentiment_accuracy },
              { label: 'Team Routing Accuracy', value: report.team_accuracy },
              { label: 'All-4 Exact Match', value: report.overall_exact_match },
            ].map((metric) => (
              <div key={metric.label} className="bg-white border border-slate-200 rounded-lg p-4">
                <p className="text-xs text-slate-500">{metric.label}</p>
                <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
                  {metric.value.toFixed(1)}%
                </p>
                <p className="mt-1 text-xs text-slate-500 font-mono">{report.model_source}</p>
              </div>
            ))}
          </div>

          {/* 6x6 Category Confusion Matrix */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">Category Confusion Matrix (Actual vs. Predicted)</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Rows represent ground-truth labels; columns represent model predictions. Diagonal cells highlight exact category matches.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-4 font-semibold">Actual \ Predicted</th>
                    {CATEGORIES.map((c) => (
                      <th key={c} className="py-2.5 px-3 text-center font-semibold whitespace-nowrap">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {CATEGORIES.map((actual) => (
                    <tr key={actual}>
                      <td className="py-2.5 px-4 font-sans font-medium text-slate-800 whitespace-nowrap">
                        {actual}
                      </td>
                      {CATEGORIES.map((pred) => {
                        const count = report.confusion_matrix[actual]?.[pred] ?? 0;
                        const isDiag = actual === pred;
                        const cellClass =
                          count === 0
                            ? 'text-slate-300'
                            : isDiag
                              ? 'bg-emerald-50 text-emerald-800 font-semibold'
                              : 'bg-red-50 text-red-700 font-semibold';
                        return (
                          <td key={pred} className={`py-2.5 px-3 text-center ${cellClass}`}>
                            {count}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Row-by-Row Ground-Truth Comparison */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">Per-Ticket Ground-Truth Comparison (20 Labeled Tickets)</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-4">ID</th>
                    <th className="py-2.5 px-4">Subject</th>
                    <th className="py-2.5 px-4">Category (Exp → Pred)</th>
                    <th className="py-2.5 px-4">Priority (Exp → Pred)</th>
                    <th className="py-2.5 px-4">Sentiment (Exp → Pred)</th>
                    <th className="py-2.5 px-4">Team (Exp → Pred)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.results.map((r) => (
                    <tr key={r.ticket_id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                        {r.ticket_id}
                      </td>
                      <td className="py-2.5 px-4 text-slate-800 max-w-xs truncate">{r.subject}</td>
                      <td className={`py-2.5 px-4 whitespace-nowrap ${r.category_correct ? 'text-emerald-700' : 'text-red-700 font-semibold'}`}>
                        {r.expected_category} → {r.predicted_category}
                      </td>
                      <td className={`py-2.5 px-4 font-mono whitespace-nowrap ${r.priority_correct ? 'text-emerald-700' : 'text-red-700 font-semibold'}`}>
                        {r.expected_priority} → {r.predicted_priority}
                      </td>
                      <td className={`py-2.5 px-4 whitespace-nowrap ${r.sentiment_correct ? 'text-emerald-700' : 'text-red-700 font-semibold'}`}>
                        {r.expected_sentiment} → {r.predicted_sentiment}
                      </td>
                      <td className={`py-2.5 px-4 whitespace-nowrap ${r.team_correct ? 'text-emerald-700' : 'text-red-700 font-semibold'}`}>
                        {r.expected_team.replace(' Team', '')} → {r.predicted_team.replace(' Team', '')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 10 Edge-Case Verification Suite */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">10-Point Security & Edge-Case Verification Suite</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Exercises empty inputs, &gt;2,000-char payloads, malformed CSVs, missing columns, duplicates, bad AI JSON, timeouts, missing keys, unknown enums, and ambiguous tickets.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunEdgeCases}
            disabled={runningEdge}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
          >
            {runningEdge ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
            {runningEdge ? 'Running Checks...' : 'Run 10 Edge-Case Checks'}
          </button>
        </div>

        {edgeResults ? (
          <div className="divide-y divide-slate-100">
            <div className="px-5 py-2.5 bg-slate-50 text-xs font-mono tabular-nums text-slate-700">
              Result: {edgeResults.passed} / {edgeResults.total} edge cases verified
            </div>
            {edgeResults.tests.map((test) => (
              <div key={test.id} className="px-5 py-3.5 flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-0.5 max-w-2xl">
                  <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
                    <span className="font-mono text-xs text-slate-500">{test.id}</span>
                    <span>{test.name}</span>
                  </div>
                  <p className="text-xs text-slate-500">{test.description}</p>
                  <p className="text-xs font-mono text-slate-700 pt-0.5">{test.detail}</p>
                </div>
                <div className="flex items-center gap-2 text-xs font-mono tabular-nums whitespace-nowrap shrink-0">
                  <span className="text-slate-500">HTTP {test.http_status}</span>
                  <span aria-hidden="true">·</span>
                  {test.status === 'PASS' ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                      <CheckCircle2 className="w-4 h-4" />
                      PASS
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-red-700 font-semibold">
                      <XCircle className="w-4 h-4" />
                      FAIL
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-6 text-xs text-slate-500">
            Click <span className="font-medium text-slate-800">Run 10 Edge-Case Checks</span> to execute live server-side validation and schema boundary tests.
          </div>
        )}
      </section>
    </div>
  );
}
