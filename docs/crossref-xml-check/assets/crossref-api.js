/**
 * Opt-in Live Crossref REST API Pre-Flight Verifier (Read-Only)
 * Verifies ISSN-title ownership alignment and checks existing DOI deposit timestamps.
 * Developed by Ikhwan Arief (ikhwan[at]unand.ac.id).
 */

const API_BASE = "https://api.crossref.org";

function normalizeTitleForComparison(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/&amp;/g, "and")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function titlesReasonablyMatch(a, b) {
  const na = normalizeTitleForComparison(a);
  const nb = normalizeTitleForComparison(b);
  if (!na || !nb) return true;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const wordsA = new Set(na.split(" ").filter((w) => w.length > 2));
  const wordsB = new Set(nb.split(" ").filter((w) => w.length > 2));
  if (wordsA.size === 0 || wordsB.size === 0) return true;
  let overlap = 0;
  for (const w of wordsA) if (wordsB.has(w)) overlap++;
  return overlap / Math.max(wordsA.size, wordsB.size) >= 0.6;
}

function parseBatchTimestampToEpochMs(tsStr) {
  const clean = String(tsStr || "").trim();
  if (!/^[0-9]+$/.test(clean)) return null;
  // YYYYMMDDHHMMSS (14 digits) or YYYYMMDDHHMM (12 digits)
  if (clean.length === 14 && clean.startsWith("20")) {
    const y = Number(clean.slice(0, 4));
    const mo = Number(clean.slice(4, 6)) - 1;
    const d = Number(clean.slice(6, 8));
    const h = Number(clean.slice(8, 10));
    const mi = Number(clean.slice(10, 12));
    const s = Number(clean.slice(12, 14));
    return Date.UTC(y, mo, d, h, mi, s);
  }
  if (clean.length === 12 && clean.startsWith("20")) {
    const y = Number(clean.slice(0, 4));
    const mo = Number(clean.slice(4, 6)) - 1;
    const d = Number(clean.slice(6, 8));
    const h = Number(clean.slice(8, 10));
    const mi = Number(clean.slice(10, 12));
    return Date.UTC(y, mo, d, h, mi, 0);
  }
  if (clean.length === 13) return Number(clean);
  if (clean.length === 10) return Number(clean) * 1000;
  return null;
}

export async function runLiveCrossrefPreFlight(batchMeta, records = [], options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const maxDoiChecks = options.maxDoiChecks ?? 10;
  const issues = [];
  const journalChecks = [];
  const doiChecks = [];

  if (typeof fetchImpl !== "function") {
    return {
      checked: false,
      error: "Fetch API is unavailable in this environment.",
      issues,
      journalChecks,
      doiChecks,
    };
  }

  // 1. Check valid ISSNs against Crossref /journals/{issn}
  const validIssns = (batchMeta?.issns || []).filter((x) => x.valid);
  const checkedIssnSet = new Set();

  for (const item of validIssns) {
    if (checkedIssnSet.has(item.value)) continue;
    checkedIssnSet.add(item.value);
    try {
      const resp = await fetchImpl(`${API_BASE}/journals/${encodeURIComponent(item.value)}`, {
        headers: { Accept: "application/json" },
      });
      if (resp.status === 404) {
        journalChecks.push({
          issn: item.value,
          found: false,
          registeredTitle: null,
        });
        continue;
      }
      if (!resp.ok) continue;
      const payload = await resp.json();
      const regTitle = payload?.message?.title || "";
      const publisher = payload?.message?.publisher || "";
      const matched = titlesReasonablyMatch(batchMeta.journalTitle, regTitle);

      journalChecks.push({
        issn: item.value,
        found: true,
        registeredTitle: regTitle,
        publisher,
        matched,
      });

      if (!matched && batchMeta.journalTitle && regTitle) {
        issues.push({
          code: "LIVE-ISSN-TITLE-MISMATCH",
          severity: "warning",
          category: "live-crossref",
          line: item.line || 1,
          column: 1,
          message: `Crossref Registry title mismatch for ISSN ${item.value}: XML has '${batchMeta.journalTitle}', while Crossref records '${regTitle}'. Title mismatches trigger deposit ownership/title conflicts.`,
          suggestion: `Match <full_title> exactly to '${regTitle}' or request a title update with Crossref Support.`,
          ojsHint: "OJS -> Settings -> Journal -> Masthead -> Journal Title.",
        });
      }
    } catch (err) {
      journalChecks.push({
        issn: item.value,
        found: false,
        error: err?.message || "Network error",
      });
    }
  }

  // 2. Check up to maxDoiChecks DOIs against Crossref /works/{doi}
  const batchEpochMs = parseBatchTimestampToEpochMs(batchMeta?.timestamp);
  const sampleRecords = records.filter((r) => r.doi).slice(0, maxDoiChecks);

  for (const rec of sampleRecords) {
    try {
      const resp = await fetchImpl(`${API_BASE}/works/${encodeURIComponent(rec.doi)}`, {
        headers: { Accept: "application/json" },
      });
      if (resp.status === 404) {
        doiChecks.push({
          doi: rec.doi,
          registered: false,
          statusLabel: "New DOI (not yet registered)",
        });
        continue;
      }
      if (!resp.ok) continue;
      const payload = await resp.json();
      const deposited = payload?.message?.deposited;
      const regEpochMs = deposited?.timestamp || (deposited?.["date-time"] ? Date.parse(deposited["date-time"]) : null);
      const regDateTime = deposited?.["date-time"] || null;

      const potentiallyStale = Boolean(batchEpochMs && regEpochMs && batchEpochMs <= regEpochMs);
      doiChecks.push({
        doi: rec.doi,
        registered: true,
        lastDepositedAt: regDateTime,
        potentiallyStale,
        statusLabel: potentiallyStale ? "Registered (XML timestamp looks older)" : "Registered (update-ready)",
      });

      if (potentiallyStale) {
        issues.push({
          code: "LIVE-TIMESTAMP-POTENTIALLY-STALE",
          severity: "warning",
          category: "live-crossref",
          line: rec.line || 1,
          column: 1,
          doi: rec.doi,
          message: `DOI '${rec.doi}' is already registered at Crossref (last deposited ${regDateTime}), and your XML <timestamp> (${batchMeta.timestamp}) appears older than or equal to the existing deposit.`,
          suggestion: "Refresh <timestamp> to current UTC YYYYMMDDHHMMSS (use Auto-Fix with 'Refresh <timestamp>' checked) so Crossref accepts the metadata update.",
        });
      }
    } catch (err) {
      doiChecks.push({
        doi: rec.doi,
        registered: false,
        error: err?.message || "Network error",
      });
    }
  }

  return {
    checked: true,
    issues,
    journalChecks,
    doiChecks,
    truncatedCount: Math.max(0, records.filter((r) => r.doi).length - sampleRecords.length),
  };
}
