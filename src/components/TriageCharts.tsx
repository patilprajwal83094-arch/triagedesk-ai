import { useEffect, useRef } from 'react';
import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  DoughnutController,
  Legend,
  LinearScale,
  Tooltip,
  type ChartConfiguration,
} from 'chart.js';
import {
  CATEGORIES,
  PRIORITIES,
  SENTIMENTS,
  TEAMS,
  type DashboardStats,
} from '../shared/types';

Chart.register(
  BarController,
  BarElement,
  CategoryScale,
  LinearScale,
  DoughnutController,
  ArcElement,
  Tooltip,
  Legend,
);

type SupportedChartConfig = ChartConfiguration<'bar'> | ChartConfiguration<'doughnut'>;

interface ChartCardProps {
  title: string;
  subtitle: string;
  config: SupportedChartConfig;
  heightClass?: string;
}

function ChartCanvasCard({ title, subtitle, config, heightClass = 'h-60' }: ChartCardProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const chart = new Chart(canvas, config as ChartConfiguration);
    return () => {
      chart.destroy();
    };
  }, [config]);

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5">
      <div className="mb-4">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
      </div>
      <div className={`relative w-full ${heightClass}`}>
        <canvas ref={canvasRef} />
      </div>
    </div>
  );
}

export function TriageCharts({ stats }: { stats: DashboardStats }) {
  const fontFamily = "'Public Sans', system-ui, sans-serif";
  const monoFont = "'IBM Plex Mono', monospace";

  const categoryConfig: ChartConfiguration<'bar'> = {
    type: 'bar',
    data: {
      labels: [...CATEGORIES],
      datasets: [
        {
          label: 'Tickets',
          data: CATEGORIES.map((c) => stats.by_category[c] ?? 0),
          backgroundColor: '#1d4ed8',
          borderRadius: 4,
          barThickness: 18,
        },
      ],
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
      },
      scales: {
        x: {
          beginAtZero: true,
          ticks: { precision: 0, font: { family: monoFont, size: 11 }, color: '#64748b' },
          grid: { color: '#f1f5f9' },
        },
        y: {
          ticks: { font: { family: fontFamily, size: 12 }, color: '#334155' },
          grid: { display: false },
        },
      },
    },
  };

  const priorityConfig: ChartConfiguration<'bar'> = {
    type: 'bar',
    data: {
      labels: ['P1 Critical', 'P2 High', 'P3 Medium', 'P4 Low'],
      datasets: [
        {
          label: 'Tickets',
          data: PRIORITIES.map((p) => stats.by_priority[p] ?? 0),
          backgroundColor: ['#dc2626', '#d97706', '#2563eb', '#16a34a'],
          borderRadius: 4,
          barThickness: 34,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
      },
      scales: {
        y: {
          beginAtZero: true,
          ticks: { precision: 0, font: { family: monoFont, size: 11 }, color: '#64748b' },
          grid: { color: '#f1f5f9' },
        },
        x: {
          ticks: { font: { family: fontFamily, size: 12 }, color: '#334155' },
          grid: { display: false },
        },
      },
    },
  };

  const sentimentConfig: ChartConfiguration<'doughnut'> = {
    type: 'doughnut',
    data: {
      labels: [...SENTIMENTS],
      datasets: [
        {
          data: SENTIMENTS.map((s) => stats.by_sentiment[s] ?? 0),
          backgroundColor: ['#16a34a', '#64748b', '#d97706', '#dc2626'],
          borderWidth: 2,
          borderColor: '#ffffff',
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '62%',
      plugins: {
        legend: {
          position: 'right',
          labels: {
            boxWidth: 10,
            padding: 14,
            font: { family: fontFamily, size: 12 },
            color: '#334155',
          },
        },
      },
    },
  };

  const teamConfig: ChartConfiguration<'bar'> = {
    type: 'bar',
    data: {
      labels: TEAMS.map((t) => t.replace(' Team', '')),
      datasets: [
        {
          label: 'Assigned Tickets',
          data: TEAMS.map((t) => stats.by_team[t] ?? 0),
          backgroundColor: '#0f172a',
          borderRadius: 4,
          barThickness: 18,
        },
      ],
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
      },
      scales: {
        x: {
          beginAtZero: true,
          ticks: { precision: 0, font: { family: monoFont, size: 11 }, color: '#64748b' },
          grid: { color: '#f1f5f9' },
        },
        y: {
          ticks: { font: { family: fontFamily, size: 12 }, color: '#334155' },
          grid: { display: false },
        },
      },
    },
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <ChartCanvasCard
        title="Tickets by Category"
        subtitle="Distribution across the six support taxonomy classes"
        config={categoryConfig}
      />
      <ChartCanvasCard
        title="Tickets by Priority"
        subtitle="Urgency and business-impact tiers from P1 Critical to P4 Low"
        config={priorityConfig}
      />
      <ChartCanvasCard
        title="Tickets by Customer Sentiment"
        subtitle="Emotional tone detected from message context"
        config={sentimentConfig}
      />
      <ChartCanvasCard
        title="Ticket Distribution by Team"
        subtitle="Automated workload routing across support queues"
        config={teamConfig}
      />
    </div>
  );
}
