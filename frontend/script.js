/* Vanilla JavaScript client for TriageDesk FastAPI backend (XSS-safe DOM bindings). */

const CATEGORIES = ["Billing", "Bug Report", "Account", "Order", "Technical Support", "General Inquiry"];
const PRIORITIES = ["P1", "P2", "P3", "P4"];
const SENTIMENTS = ["Positive", "Neutral", "Frustrated", "Angry"];
const TEAMS = [
  "Payments Team",
  "Technical Support Team",
  "Account Management Team",
  "Order Support Team",
  "General Support Team",
];

const charts = {};

function showBanner(message, isError = false) {
  const el = document.getElementById("statusBanner");
  el.textContent = message;
  el.style.borderColor = isError ? "#fecaca" : "#bfdbfe";
  el.style.background = isError ? "#fef2f2" : "#eff6ff";
  el.style.color = isError ? "#991b1b" : "#1e3a8a";
  el.classList.remove("hidden");
}

function populateSelect(id, values) {
  const select = document.getElementById(id);
  values.forEach((val) => {
    const opt = document.createElement("option");
    opt.value = val;
    opt.textContent = val;
    select.appendChild(opt);
  });
}

function renderChart(canvasId, type, labels, data, colors, horizontal = false) {
  const ctx = document.getElementById(canvasId);
  if (charts[canvasId]) charts[canvasId].destroy();
  charts[canvasId] = new Chart(ctx, {
    type,
    data: {
      labels,
      datasets: [{ label: "Tickets", data, backgroundColor: colors, borderRadius: 4 }],
    },
    options: {
      indexAxis: horizontal ? "y" : "x",
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: type === "doughnut", position: "right" } },
      scales: type === "doughnut" ? {} : { y: { beginAtZero: true }, x: { beginAtZero: true } },
    },
  });
}

async function refreshDashboard() {
  const statsRes = await fetch("/api/stats");
  const stats = await statsRes.json();

  document.getElementById("kpiTotal").textContent = String(stats.total_tickets);
  document.getElementById("kpiCritical").textContent = String(stats.critical_tickets);
  document.getElementById("kpiHigh").textContent = String(stats.high_priority_tickets);
  document.getElementById("kpiNegative").textContent = String(stats.frustrated_or_angry);

  renderChart("categoryChart", "bar", CATEGORIES, CATEGORIES.map((c) => stats.by_category[c] || 0), "#1d4ed8", true);
  renderChart("priorityChart", "bar", PRIORITIES, PRIORITIES.map((p) => stats.by_priority[p] || 0), ["#dc2626", "#d97706", "#2563eb", "#16a34a"]);
  renderChart("sentimentChart", "doughnut", SENTIMENTS, SENTIMENTS.map((s) => stats.by_sentiment[s] || 0), ["#16a34a", "#64748b", "#d97706", "#dc2626"]);
  renderChart("teamChart", "bar", TEAMS, TEAMS.map((t) => stats.by_team[t] || 0), "#0f172a", true);

  await refreshTicketsTable();
}

async function refreshTicketsTable() {
  const params = new URLSearchParams();
  const cat = document.getElementById("filterCategory").value;
  const prio = document.getElementById("filterPriority").value;
  const sent = document.getElementById("filterSentiment").value;
  const team = document.getElementById("filterTeam").value;
  if (cat) params.set("category", cat);
  if (prio) params.set("priority", prio);
  if (sent) params.set("sentiment", sent);
  if (team) params.set("team", team);

  const res = await fetch(`/api/tickets?${params.toString()}`);
  const data = await res.json();
  const tbody = document.getElementById("ticketsTbody");
  tbody.replaceChildren();

  data.tickets.forEach((ticket) => {
    const tr = document.createElement("tr");

    const cells = [ticket.ticket_id, ticket.category, ticket.priority, ticket.sentiment, ticket.team];
    cells.forEach((val, idx) => {
      const td = document.createElement("td");
      td.textContent = val;
      if (idx === 0 || idx === 2) td.classList.add("mono");
      tr.appendChild(td);
    });

    const replyTd = document.createElement("td");
    replyTd.className = "reply-cell";

    const textarea = document.createElement("textarea");
    textarea.rows = 3;
    textarea.value = ticket.reply;

    const actions = document.createElement("div");
    actions.className = "reply-actions";

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn-primary";
    copyBtn.textContent = "Copy Reply";
    copyBtn.addEventListener("click", async () => {
      await navigator.clipboard.writeText(textarea.value);
      copyBtn.textContent = "Copied";
      setTimeout(() => { copyBtn.textContent = "Copy Reply"; }, 1500);
    });

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn-secondary";
    saveBtn.textContent = "Save Edit";
    saveBtn.addEventListener("click", async () => {
      const patchRes = await fetch(`/api/tickets/${encodeURIComponent(ticket.ticket_id)}/reply`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reply: textarea.value }),
      });
      if (patchRes.ok) {
        showBanner(`Updated reply saved for ${ticket.ticket_id}.`);
      } else {
        showBanner("Failed to save edited reply.", true);
      }
    });

    actions.append(copyBtn, saveBtn);
    replyTd.append(textarea, actions);
    tr.appendChild(replyTd);
    tbody.appendChild(tr);
  });
}

document.addEventListener("DOMContentLoaded", () => {
  populateSelect("filterCategory", CATEGORIES);
  populateSelect("filterPriority", PRIORITIES);
  populateSelect("filterSentiment", SENTIMENTS);
  populateSelect("filterTeam", TEAMS);

  const bodyInput = document.getElementById("ticketBody");
  const counter = document.getElementById("charCounter");
  bodyInput.addEventListener("input", () => {
    counter.textContent = `${bodyInput.value.length} / 2000`;
  });

  ["filterCategory", "filterPriority", "filterSentiment", "filterTeam"].forEach((id) => {
    document.getElementById(id).addEventListener("change", refreshTicketsTable);
  });

  document.getElementById("ticketForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const mode = document.getElementById("modeSelect").value;
    const payload = {
      ticket_id: document.getElementById("ticketId").value.trim() || null,
      subject: document.getElementById("ticketSubject").value.trim(),
      body: bodyInput.value.trim(),
      mode,
    };
    const res = await fetch("/api/tickets/triage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      showBanner(data.detail || "Unable to classify ticket.", true);
      return;
    }
    showBanner(`Triaged ${data.ticket.ticket_id}: ${data.ticket.category} · ${data.ticket.priority} → ${data.ticket.team}`);
    await refreshDashboard();
  });

  document.getElementById("uploadCsvBtn").addEventListener("click", async () => {
    const fileInput = document.getElementById("csvFileInput");
    const file = fileInput.files[0];
    if (!file) {
      showBanner("Please select a .csv file first.", true);
      return;
    }
    const form = new FormData();
    form.append("file", file);
    form.append("mode", document.getElementById("modeSelect").value);
    const res = await fetch("/api/tickets/upload-csv", { method: "POST", body: form });
    const data = await res.json();
    if (!res.ok) {
      showBanner(data.detail || "CSV upload failed.", true);
      return;
    }
    showBanner(`Processed ${data.processed.length} tickets (${data.skipped_duplicates.length} duplicates skipped).`);
    await refreshDashboard();
  });

  document.getElementById("loadSamplesBtn").addEventListener("click", async () => {
    const mode = document.getElementById("modeSelect").value;
    const res = await fetch(`/api/tickets/load-samples?mode=${encodeURIComponent(mode)}`, { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      showBanner(data.detail || "Failed to load samples.", true);
      return;
    }
    showBanner(`Loaded ${data.processed.length} sample tickets (${data.skipped_duplicates.length} already stored).`);
    await refreshDashboard();
  });

  document.getElementById("clearDbBtn").addEventListener("click", async () => {
    await fetch("/api/tickets", { method: "DELETE" });
    showBanner("Database reset complete.");
    await refreshDashboard();
  });

  refreshDashboard();
});
