/**
 * Crossref XML Check — Browser Application Controller
 * Developed by Ikhwan Arief (ikhwan[at]unand.ac.id).
 */

import { runFullCrossrefAudit } from "./audit-pipeline.js";
import { sanitizeCrossrefXml } from "./xml-sanitizer.js";
import { runLiveCrossrefPreFlight } from "./crossref-api.js";
import { exportAuditReport } from "./report-exporter.js";
import { SAMPLES } from "./samples.js";

const state = {
  mode: "upload",
  files: [], // Array<{ fileName, xml, audit, sanitizeResult, liveResult }>
  activeIndex: -1,
  activeTab: "diagnostics",
  severityFilter: "all",
  searchQuery: "",
  focusedLine: null,
};

const el = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function activeEntry() {
  return state.activeIndex >= 0 && state.activeIndex < state.files.length
    ? state.files[state.activeIndex]
    : null;
}

function setMode(mode) {
  state.mode = mode;
  const isUpload = mode === "upload";
  el("modeUploadBtn").setAttribute("aria-pressed", String(isUpload));
  el("modeEditorBtn").setAttribute("aria-pressed", String(!isUpload));
  el("uploadDropWrap").hidden = !isUpload;
  el("editorPanelWrap").hidden = isUpload;
}

function setActiveTab(tabId) {
  state.activeTab = tabId;
  const map = {
    diagnostics: ["tabBtnDiagnostics", "paneDiagnostics"],
    source: ["tabBtnSource", "paneSource"],
    quality: ["tabBtnQuality", "paneQuality"],
    autofix: ["tabBtnAutofix", "paneAutofix"],
  };
  for (const [key, [btnId, paneId]] of Object.entries(map)) {
    const active = key === tabId;
    const btn = el(btnId);
    const pane = el(paneId);
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
    pane.hidden = !active;
  }
}

async function auditSingleEntry(entry) {
  const targetVersion = el("schemaSelect").value;
  entry.audit = await runFullCrossrefAudit(entry.xml, {
    fileName: entry.fileName,
    targetVersion,
  });
  entry.sanitizeResult = sanitizeCrossrefXml(entry.xml, {
    bumpTimestamp: el("bumpTimestampCheck").checked,
    defaultVersion: entry.audit.schemaVersion || "5.3.1",
  });
}

async function loadEntriesAndValidate(entries) {
  el("validateBtn").disabled = true;
  el("validateBtn").textContent = "Validating...";
  try {
    state.files = entries.map((item) => ({
      fileName: item.fileName,
      xml: item.xml,
      audit: null,
      sanitizeResult: null,
      liveResult: null,
    }));
    for (const entry of state.files) {
      await auditSingleEntry(entry);
    }
    state.activeIndex = 0;
    state.focusedLine = null;
    if (state.files[0]) {
      el("xmlEditorInput").value = state.files[0].xml;
      el("fileDropLabel").textContent =
        state.files.length === 1
          ? `Loaded: ${state.files[0].fileName}`
          : `Loaded ${state.files.length} XML files`;
    }
    renderAll();
  } catch (err) {
    alert(`Validation error: ${err?.message || err}`);
  } finally {
    el("validateBtn").disabled = false;
    el("validateBtn").textContent = "Validate XML";
  }
}

function renderBatchSwitcher() {
  const card = el("batchFilesCard");
  if (state.files.length <= 1) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  el("batchCountLabel").textContent = `${state.files.length} files analyzed in batch`;
  const pillsHtml = state.files
    .map((f, idx) => {
      const a = f.audit;
      const dotCls = a.counts.blockers > 0 ? "err" : a.counts.warnings > 0 ? "warn" : "ok";
      const activeCls = idx === state.activeIndex ? "active" : "";
      return `<button type="button" class="batch-pill ${activeCls}" data-batch-idx="${idx}">
        <span class="dot ${dotCls}"></span>
        <span>${escapeHtml(f.fileName)}</span>
        <span class="muted">(${a.counts.blockers}E / ${a.counts.warnings}W · ${a.quality.overallScore}%)</span>
      </button>`;
    })
    .join("");
  el("batchFilePills").innerHTML = pillsHtml;
}

function renderSummary(entry) {
  const a = entry.audit;
  const banner = el("verdictBanner");
  banner.className = "verdict-banner";
  if (a.counts.blockers > 0) {
    banner.classList.add("blocked");
    el("verdictTitle").textContent = `Deposit Blocked — ${a.counts.blockers} Required Fix(es) Found`;
    el("verdictSubtitle").textContent = `File '${a.fileName}' failed XML/XSD or pre-flight identifier validation (${a.durationMs} ms). Resolve all blockers before depositing to Crossref.`;
  } else if (a.counts.warnings > 0) {
    banner.classList.add("warnings");
    el("verdictTitle").textContent = `Valid Crossref XSD — ${a.counts.warnings} Pre-Flight Warning(s)`;
    el("verdictSubtitle").textContent = `File '${a.fileName}' conforms to Crossref ${a.schemaVersion} XSD (${a.durationMs} ms), but review pre-flight warnings to avoid registry conflicts.`;
  } else {
    banner.classList.add("ready");
    el("verdictTitle").textContent = "Ready to Deposit — 0 Schema or Pre-Flight Errors";
    el("verdictSubtitle").textContent = `File '${a.fileName}' passed Crossref ${a.schemaVersion} XSD and semantic pre-flight checks cleanly in ${a.durationMs} ms ( never deposited by this tool ).`;
  }

  el("quickAutoFixBtn").hidden = !entry.sanitizeResult?.changed;

  const vEl = el("metricVerdict");
  vEl.textContent = a.counts.blockers > 0 ? "Blocked" : a.counts.warnings > 0 ? "Warnings" : "Ready";
  vEl.className =
    "audit-metric-value " +
    (a.counts.blockers > 0 ? "text-blocker" : a.counts.warnings > 0 ? "text-warning" : "text-ready");
  el("metricVerdictSub").textContent = a.wellFormed ? "Well-formed XML 1.0" : "XML syntax/hygiene errors";

  el("metricSchema").textContent = `v${a.schemaVersion}`;
  el("metricSchemaSub").textContent = a.pinnedVersion
    ? "Pinned manually"
    : a.detectedVersion
    ? "Auto-detected"
    : "Defaulted to 5.3.1";

  const bEl = el("metricBlockers");
  bEl.textContent = String(a.counts.blockers);
  bEl.className = "audit-metric-value " + (a.counts.blockers > 0 ? "text-blocker" : "text-ready");

  const wEl = el("metricWarnings");
  wEl.textContent = String(a.counts.warnings);
  wEl.className = "audit-metric-value " + (a.counts.warnings > 0 ? "text-warning" : "");

  el("metricQuality").textContent = `${a.quality.overallScore}%`;
  el("metricQualitySub").textContent = `Participation: ${a.quality.grade}`;

  el("metricRecords").textContent = String(a.counts.records);
  el("metricRecordsSub").textContent = a.batchMeta.journalTitle || "Registrable items";

  // Update tab button badges
  el("tabBtnDiagnostics").textContent = `Diagnostics (${a.counts.total})`;
  el("tabBtnSource").textContent = `XML Source (${a.lines.length} lines)`;
  el("tabBtnQuality").textContent = `Quality & Records (${a.counts.records})`;
  const fixCount = entry.sanitizeResult?.appliedFixes?.length || 0;
  el("tabBtnAutofix").textContent = fixCount > 0 ? `Auto-Fix & Export (${fixCount})` : "Auto-Fix & Export";
}

function getCombinedIssues(entry) {
  const base = entry.audit?.issues || [];
  const live = entry.liveResult?.issues || [];
  return [...live, ...base];
}

function renderDiagnostics(entry) {
  const allIssues = getCombinedIssues(entry);
  const counts = {
    all: allIssues.length,
    blocker: allIssues.filter((i) => i.severity === "blocker").length,
    warning: allIssues.filter((i) => i.severity === "warning").length,
    enrichment: allIssues.filter((i) => i.severity === "enrichment").length,
  };

  const filterDefs = [
    ["all", `All (${counts.all})`],
    ["blocker", `Blockers (${counts.blocker})`],
    ["warning", `Warnings (${counts.warning})`],
    ["enrichment", `Quality Tips (${counts.enrichment})`],
  ];

  el("filterPillsWrap").innerHTML = filterDefs
    .map(
      ([id, label]) =>
        `<button type="button" class="filter-pill ${state.severityFilter === id ? "active" : ""}" data-sev-filter="${id}">${escapeHtml(label)}</button>`
    )
    .join("");

  const q = state.searchQuery.trim().toLowerCase();
  const filtered = allIssues.filter((item) => {
    if (state.severityFilter !== "all" && item.severity !== state.severityFilter) return false;
    if (!q) return true;
    return (
      String(item.code || "").toLowerCase().includes(q) ||
      String(item.message || "").toLowerCase().includes(q) ||
      String(item.suggestion || "").toLowerCase().includes(q) ||
      String(item.ojsHint || "").toLowerCase().includes(q)
    );
  });

  if (filtered.length === 0) {
    el("diagList").innerHTML = `<div class="empty-state">
      <strong>${allIssues.length === 0 ? "Zero issues detected!" : "No diagnostics match the current filter."}</strong>
      <p class="muted" style="margin:6px 0 0;">${
        allIssues.length === 0
          ? "This XML satisfies official Crossref XSD rules, identifier checksums, and Participation Report enrichment dimensions."
          : "Try switching severity filters or clearing the search box."
      }</p>
    </div>`;
    return;
  }

  el("diagList").innerHTML = filtered
    .map((issue) => {
      const ln = issue.line || 1;
      const col = issue.column || 1;
      return `<article class="diag-card sev-${escapeHtml(issue.severity)}">
        <div class="diag-head">
          <div class="diag-badges">
            <span class="sev-tag ${escapeHtml(issue.severity)}">${escapeHtml(issue.severity)}</span>
            <span class="diag-code">${escapeHtml(issue.code)}</span>
          </div>
          <button type="button" class="jump-line-btn" data-jump-line="${ln}">Line ${ln} : Col ${col} →</button>
        </div>
        <p class="diag-msg">${escapeHtml(issue.message)}</p>
        ${issue.suggestion ? `<p class="diag-fix"><strong>Fix:</strong> ${escapeHtml(issue.suggestion)}</p>` : ""}
        ${issue.ojsHint ? `<div class="diag-ojs"><strong>OJS Path:</strong> ${escapeHtml(issue.ojsHint)}</div>` : ""}
      </article>`;
    })
    .join("");
}

function renderSourceViewer(entry) {
  const lines = entry.audit.lines || [];
  const lineSeverity = new Map();
  const lineTitles = new Map();

  for (const issue of getCombinedIssues(entry)) {
    const ln = issue.line || 1;
    const prev = lineSeverity.get(ln);
    if (issue.severity === "blocker" || (!prev && issue.severity === "warning")) {
      lineSeverity.set(ln, issue.severity);
    }
    const list = lineTitles.get(ln) || [];
    list.push(`[${issue.severity.toUpperCase()}] ${issue.code}: ${issue.message}`);
    lineTitles.set(ln, list);
  }

  el("codeViewerStatus").textContent = state.focusedLine
    ? `Focused on Line ${state.focusedLine} (click any diagnostic line badge to jump).`
    : `Showing ${lines.length} lines with inline blocker (!) and warning (~) markers.`;

  el("codeViewerBox").innerHTML = lines
    .map((text, idx) => {
      const ln = idx + 1;
      const sev = lineSeverity.get(ln);
      const cls = [
        "code-line",
        sev === "blocker" ? "line-blocker" : sev === "warning" ? "line-warning" : "",
        state.focusedLine === ln ? "line-focused" : "",
      ]
        .filter(Boolean)
        .join(" ");
      const marker = sev === "blocker" ? "!" : sev === "warning" ? "~" : "";
      const titleAttr = lineTitles.has(ln) ? ` title="${escapeHtml(lineTitles.get(ln).join("\n"))}"` : "";
      return `<div class="${cls}" id="xml-src-line-${ln}"${titleAttr}>
        <span class="code-ln">${ln}</span>
        <span class="code-marker">${marker}</span>
        <span class="code-text">${escapeHtml(text) || " "}</span>
      </div>`;
    })
    .join("");
}

function jumpToSourceLine(lineNum) {
  state.focusedLine = lineNum;
  setActiveTab("source");
  const entry = activeEntry();
  if (entry) renderSourceViewer(entry);
  const row = document.getElementById(`xml-src-line-${lineNum}`);
  if (row) row.scrollIntoView({ behavior: "smooth", block: "center" });
}

function renderQualityAndRecords(entry) {
  const a = entry.audit;
  el("qualityBarsGrid").innerHTML = a.quality.dimensions
    .map(
      (d) => `<div class="quality-item">
        <div class="quality-item-top">
          <span>${escapeHtml(d.label)}</span>
          <span>${d.coveredCount}/${d.totalCount} (${d.percentage}%)</span>
        </div>
        <div class="progress-track"><div class="progress-bar" style="width:${d.percentage}%"></div></div>
      </div>`
    )
    .join("");

  const bm = a.batchMeta;
  const issnText =
    bm.issns.length > 0
      ? bm.issns.map((x) => `${x.value} (${x.mediaType}${x.valid ? "" : " - invalid"})`).join(", ")
      : "—";

  const kvs = [
    ["Journal / Container Title", bm.journalTitle || "—"],
    ["ISSN(s)", issnText],
    ["DOI Batch ID", bm.batchId || "—"],
    ["Timestamp (<head>)", bm.timestamp || "—"],
    ["Depositor", [bm.depositorName, bm.depositorEmail ? `<${bm.depositorEmail}>` : ""].filter(Boolean).join(" ") || "—"],
    ["Registrant", bm.registrant || "—"],
  ];
  el("batchMetaGrid").innerHTML = kvs
    .map(
      ([label, val]) => `<div class="meta-kv"><span>${escapeHtml(label)}</span><strong>${escapeHtml(val)}</strong></div>`
    )
    .join("");

  if (a.records.length === 0) {
    el("recordsTableBody").innerHTML = `<tr><td colspan="5" class="muted">No registrable records (<journal_article>, <conference_paper>, <content_item>, <posted_content>, <dataset>) detected.</td></tr>`;
  } else {
    const scoreByIdx = new Map(a.quality.articleScores.map((s) => [s.index, s]));
    el("recordsTableBody").innerHTML = a.records
      .map((r) => {
        const sc = scoreByIdx.get(r.index);
        const pages = [r.firstPage, r.lastPage].filter(Boolean).join("–");
        const pubMeta = [r.publicationDate, pages ? `pp. ${pages}` : ""].filter(Boolean).join(" · ") || "—";
        const missingNote =
          sc && sc.missing.length > 0
            ? `<div class="muted" style="font-size:12px;margin-top:4px;">Missing: ${escapeHtml(sc.missing.join(", "))}</div>`
            : `<div style="font-size:12px;color:#047857;margin-top:4px;">Complete across all 8 dimensions</div>`;
        return `<tr>
          <td>${r.index}</td>
          <td>
            <strong>${escapeHtml(r.title)}</strong>
            ${r.authors.length ? `<div class="muted" style="font-size:12.5px;">${escapeHtml(r.authors.join(", "))}</div>` : ""}
            <div class="muted" style="font-size:12px;">${escapeHtml(pubMeta)} · Line ${r.line}</div>
          </td>
          <td><code>${escapeHtml(r.doi || "—")}</code></td>
          <td style="overflow-wrap:anywhere;">${
            r.resource
              ? `<a href="${escapeHtml(r.resource)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.resource)}</a>`
              : "—"
          }</td>
          <td><strong>${sc ? sc.score : 0}%</strong>${missingNote}</td>
        </tr>`;
      })
      .join("");
  }

  // Live API status
  const liveBox = el("liveApiResultsBox");
  if (!entry.liveResult) {
    liveBox.innerHTML = `<p class="muted" style="margin:10px 0 0;">Not yet executed. Click <strong>Run Live Crossref Registry Check</strong> to query public <code>api.crossref.org</code> metadata for ISSN-title ownership alignment and existing DOI deposit timestamps.</p>`;
  } else {
    const lr = entry.liveResult;
    const jRows = lr.journalChecks
      .map((j) =>
        j.found
          ? `<li>ISSN <code>${escapeHtml(j.issn)}</code> → Registered in Crossref as <strong>${escapeHtml(
              j.registeredTitle
            )}</strong> (${j.matched ? "Title matches" : "Title mismatch warning!"})</li>`
          : `<li>ISSN <code>${escapeHtml(j.issn)}</code> → ${escapeHtml(j.error || "Not found in public Crossref /journals registry")}</li>`
      )
      .join("");
    const dRows = lr.doiChecks
      .map(
        (d) =>
          `<li><code>${escapeHtml(d.doi)}</code> → <strong>${escapeHtml(d.statusLabel)}</strong>${
            d.lastDepositedAt ? ` (last deposited ${escapeHtml(d.lastDepositedAt)})` : ""
          }</li>`
      )
      .join("");
    liveBox.innerHTML = `
      <div style="margin-top:12px;">
        ${jRows ? `<strong>Journal ISSN Registry:</strong><ul style="margin:6px 0 12px;">${jRows}</ul>` : ""}
        ${dRows ? `<strong>Sampled DOI Registration Status:</strong><ul style="margin:6px 0 0;">${dRows}</ul>` : ""}
      </div>
    `;
  }
}

function renderAutoFixAndExport(entry) {
  const sr = sanitizeCrossrefXml(entry.xml, {
    bumpTimestamp: el("bumpTimestampCheck").checked,
    defaultVersion: entry.audit.schemaVersion || "5.3.1",
  });
  entry.sanitizeResult = sr;

  if (!sr.changed) {
    el("sanitizerNotice").textContent =
      "No automatic hygiene transformations needed (or enable 'Refresh <timestamp>' to generate an incremented re-deposit timestamp).";
    el("appliedFixesList").hidden = true;
    el("diffViewerBox").hidden = true;
  } else {
    el("sanitizerNotice").textContent = `${sr.appliedFixes.length} safe transformation(s) ready to apply:`;
    el("appliedFixesList").hidden = false;
    el("appliedFixesList").innerHTML = sr.appliedFixes.map((f) => `<li>${escapeHtml(f)}</li>`).join("");
    el("diffViewerBox").hidden = false;
    el("diffViewerBox").innerHTML = sr.diffLines
      .map((d) => {
        if (d.type === "gap") {
          return `<div class="diff-row gap"><span class="diff-ln">…</span><span class="diff-ln">…</span><span class="diff-sign"></span><span class="diff-code">…</span></div>`;
        }
        const sign = d.type === "add" ? "+" : d.type === "remove" ? "-" : " ";
        return `<div class="diff-row ${d.type}">
          <span class="diff-ln">${d.oldLine ?? ""}</span>
          <span class="diff-ln">${d.newLine ?? ""}</span>
          <span class="diff-sign">${sign}</span>
          <span class="diff-code">${escapeHtml(d.text) || " "}</span>
        </div>`;
      })
      .join("");
  }

  el("cleanXmlOutput").value = sr.xml;
  el("applySanitizerBtn").disabled = !sr.changed;
}

function renderAll() {
  const entry = activeEntry();
  if (!entry || !entry.audit) {
    el("resultsShell").hidden = true;
    el("batchFilesCard").hidden = true;
    return;
  }
  el("resultsShell").hidden = false;
  renderBatchSwitcher();
  renderSummary(entry);
  renderDiagnostics(entry);
  renderSourceViewer(entry);
  renderQualityAndRecords(entry);
  renderAutoFixAndExport(entry);
}

function downloadBlob(content, fileName, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function handleFileList(fileList) {
  const files = Array.from(fileList || []);
  if (files.length === 0) return;
  const loaded = [];
  for (const f of files) {
    const text = await f.text();
    loaded.push({ fileName: f.name, xml: text });
  }
  await loadEntriesAndValidate(loaded);
}

function initEvents() {
  el("modeUploadBtn").addEventListener("click", () => setMode("upload"));
  el("modeEditorBtn").addEventListener("click", () => setMode("editor"));

  const fileInput = el("xmlFileInput");
  fileInput.addEventListener("change", () => handleFileList(fileInput.files));

  const dropZone = el("fileDropZone");
  dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropZone.classList.add("drag-over");
  });
  dropZone.addEventListener("dragleave", () => dropZone.classList.remove("drag-over"));
  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropZone.classList.remove("drag-over");
    if (e.dataTransfer?.files?.length) {
      handleFileList(e.dataTransfer.files);
    }
  });

  el("loadValidSampleBtn").addEventListener("click", async () => {
    await loadEntriesAndValidate([{ fileName: SAMPLES.valid531.fileName, xml: SAMPLES.valid531.xml }]);
  });

  el("loadBrokenSampleBtn").addEventListener("click", async () => {
    await loadEntriesAndValidate([{ fileName: SAMPLES.brokenOjs.fileName, xml: SAMPLES.brokenOjs.xml }]);
  });

  el("validateBtn").addEventListener("click", async () => {
    if (state.mode === "editor" || state.files.length === 0) {
      const editorText = el("xmlEditorInput").value;
      const curName = activeEntry()?.fileName || "edited-crossref.xml";
      await loadEntriesAndValidate([{ fileName: curName, xml: editorText }]);
    } else {
      // Re-validate loaded batch (e.g. after changing Schema Version dropdown)
      if (state.files.length === 1 && el("xmlEditorInput").value.trim()) {
        state.files[0].xml = el("xmlEditorInput").value;
      }
      for (const entry of state.files) {
        await auditSingleEntry(entry);
      }
      renderAll();
    }
  });

  el("schemaSelect").addEventListener("change", async () => {
    if (state.files.length === 0) return;
    for (const entry of state.files) {
      await auditSingleEntry(entry);
    }
    renderAll();
  });

  el("resetBtn").addEventListener("click", () => {
    state.files = [];
    state.activeIndex = -1;
    state.severityFilter = "all";
    state.searchQuery = "";
    state.focusedLine = null;
    el("xmlFileInput").value = "";
    el("xmlEditorInput").value = "";
    el("fileDropLabel").textContent = "Drop Crossref .xml file(s) here or click to browse";
    el("schemaSelect").value = "auto";
    renderAll();
  });

  el("batchFilePills").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-batch-idx]");
    if (!btn) return;
    state.activeIndex = Number(btn.dataset.batchIdx);
    state.focusedLine = null;
    const entry = activeEntry();
    if (entry) el("xmlEditorInput").value = entry.xml;
    renderAll();
  });

  // Tabs
  el("tabBtnDiagnostics").addEventListener("click", () => setActiveTab("diagnostics"));
  el("tabBtnSource").addEventListener("click", () => setActiveTab("source"));
  el("tabBtnQuality").addEventListener("click", () => setActiveTab("quality"));
  el("tabBtnAutofix").addEventListener("click", () => setActiveTab("autofix"));

  el("quickAutoFixBtn").addEventListener("click", () => setActiveTab("autofix"));

  // Filter pills & jump to line
  el("filterPillsWrap").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-sev-filter]");
    if (!btn) return;
    state.severityFilter = btn.dataset.sevFilter;
    const entry = activeEntry();
    if (entry) renderDiagnostics(entry);
  });

  el("diagSearchInput").addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    const entry = activeEntry();
    if (entry) renderDiagnostics(entry);
  });

  el("diagList").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-jump-line]");
    if (!btn) return;
    jumpToSourceLine(Number(btn.dataset.jumpLine));
  });

  // Live Crossref API check
  el("runLiveApiBtn").addEventListener("click", async () => {
    const entry = activeEntry();
    if (!entry) return;
    const btn = el("runLiveApiBtn");
    btn.disabled = true;
    btn.textContent = "Querying api.crossref.org...";
    try {
      entry.liveResult = await runLiveCrossrefPreFlight(entry.audit.batchMeta, entry.audit.records);
      renderDiagnostics(entry);
      renderSourceViewer(entry);
      renderQualityAndRecords(entry);
    } finally {
      btn.disabled = false;
      btn.textContent = "Run Live Crossref Registry Check";
    }
  });

  // Auto-Fix controls
  el("bumpTimestampCheck").addEventListener("change", () => {
    const entry = activeEntry();
    if (entry) renderAutoFixAndExport(entry);
  });

  el("applySanitizerBtn").addEventListener("click", async () => {
    const entry = activeEntry();
    if (!entry || !entry.sanitizeResult?.changed) return;
    entry.xml = entry.sanitizeResult.xml;
    el("xmlEditorInput").value = entry.xml;
    await auditSingleEntry(entry);
    renderAll();
    setActiveTab("diagnostics");
  });

  el("copyCleanXmlBtn").addEventListener("click", async () => {
    const txt = el("cleanXmlOutput").value;
    if (!txt) return;
    await navigator.clipboard.writeText(txt);
    const btn = el("copyCleanXmlBtn");
    const prev = btn.textContent;
    btn.textContent = "Copied!";
    setTimeout(() => {
      btn.textContent = prev;
    }, 1800);
  });

  el("downloadCleanXmlBtn").addEventListener("click", () => {
    const entry = activeEntry();
    if (!entry) return;
    const cleanName = entry.fileName.replace(/\.xml$/i, "") + "-clean.xml";
    downloadBlob(el("cleanXmlOutput").value, cleanName, "application/xml;charset=utf-8");
  });

  el("exportMdBtn").addEventListener("click", () => {
    const entry = activeEntry();
    if (!entry) return;
    const md = exportAuditReport({ ...entry.audit, issues: getCombinedIssues(entry) }, "markdown");
    downloadBlob(md, entry.fileName.replace(/\.xml$/i, "") + "-audit.md", "text/markdown;charset=utf-8");
  });

  el("exportCsvBtn").addEventListener("click", () => {
    const entry = activeEntry();
    if (!entry) return;
    const csv = exportAuditReport({ ...entry.audit, issues: getCombinedIssues(entry) }, "csv");
    downloadBlob(csv, entry.fileName.replace(/\.xml$/i, "") + "-diagnostics.csv", "text/csv;charset=utf-8");
  });

  el("exportJsonBtn").addEventListener("click", () => {
    const entry = activeEntry();
    if (!entry) return;
    const js = exportAuditReport({ ...entry.audit, issues: getCombinedIssues(entry) }, "json");
    downloadBlob(js, entry.fileName.replace(/\.xml$/i, "") + "-audit.json", "application/json;charset=utf-8");
  });
}

initEvents();
