/**
 * End-to-End Crossref XML Audit Pipeline
 * Combines XML 1.0 Locator/Hygiene, W3C XSD + 5.5.0 Assertions, Semantic Pre-Flight, and Quality Scoring.
 * Developed by Ikhwan Arief (ikhwan[at]unand.ac.id).
 */

import { parseXmlWithLocations } from "./xml-locator.js";
import { detectSchemaInfo, validateAgainstXsd } from "./xsd-validator.js";
import { runSemanticChecks } from "./semantic-checks.js";
import { scoreMetadataQuality } from "./quality-scorer.js";

export const BUNDLED_VERSIONS = ["4.3.6", "4.4.2", "5.3.0", "5.3.1", "5.4.0", "5.5.0"];

const grammarMemoryCache = new Map();

export async function defaultBrowserGrammarLoader(version) {
  if (grammarMemoryCache.has(version)) return grammarMemoryCache.get(version);
  const resp = await fetch(`./schemas/crossref-${version}.json`);
  if (!resp.ok) {
    throw new Error(`Failed to load schema grammar crossref-${version}.json (HTTP ${resp.status})`);
  }
  const json = await resp.json();
  grammarMemoryCache.set(version, json);
  return json;
}

function resolveClosestBundledVersion(requested) {
  if (!requested) return { version: "5.3.1", fallbackFrom: null };
  if (BUNDLED_VERSIONS.includes(requested)) return { version: requested, fallbackFrom: null };
  if (requested.startsWith("4.3")) return { version: "4.3.6", fallbackFrom: requested };
  if (requested.startsWith("4.")) return { version: "4.4.2", fallbackFrom: requested };
  if (requested.startsWith("5.3")) return { version: "5.3.1", fallbackFrom: requested };
  if (requested.startsWith("5.4")) return { version: "5.4.0", fallbackFrom: requested };
  if (requested.startsWith("5.")) return { version: "5.5.0", fallbackFrom: requested };
  return { version: "5.3.1", fallbackFrom: requested };
}

const SEVERITY_RANK = {
  blocker: 0,
  warning: 1,
  enrichment: 2,
};

export async function runFullCrossrefAudit(xmlText, options = {}) {
  const startTime = performance.now();
  const fileName = options.fileName || "pasted-crossref.xml";
  const pinnedVersion = options.targetVersion && options.targetVersion !== "auto" ? options.targetVersion : null;
  const grammarLoader = options.grammarLoader || defaultBrowserGrammarLoader;

  const parsedDoc = parseXmlWithLocations(xmlText);
  const schemaInfo = detectSchemaInfo(parsedDoc.root);

  const requestedVersion = pinnedVersion || schemaInfo.detectedVersion || "5.3.1";
  const { version: effectiveVersion, fallbackFrom } = resolveClosestBundledVersion(requestedVersion);

  const extraIssues = [];
  if (fallbackFrom) {
    extraIssues.push({
      code: "XSD-VERSION-FALLBACK",
      severity: "warning",
      category: "xsd",
      line: parsedDoc.root?.line || 1,
      column: 1,
      message: `Schema version '${fallbackFrom}' is mapped to closest bundled official Crossref XSD '${effectiveVersion}' for structural validation.`,
      suggestion: `Select a pinned schema version or upgrade XML to Crossref ${effectiveVersion}.`,
    });
  }

  let xsdResult = { valid: false, schemaVersion: effectiveVersion, issues: [] };
  if (parsedDoc.root) {
    let grammar = await grammarLoader(effectiveVersion);
    // If user didn't pin a different version, but fallbackFrom mismatched root namespace, align root namespace check if fallback was used
    if (fallbackFrom && schemaInfo.rootNamespace === `http://www.crossref.org/schema/${fallbackFrom}`) {
      // Rewrite grammar root namespace expectation only for minor patch fallback (e.g. 4.3.7 -> 4.3.6)
      const aliasedJson = JSON.stringify(grammar).replaceAll(
        `http://www.crossref.org/schema/${effectiveVersion}`,
        schemaInfo.rootNamespace
      );
      grammar = JSON.parse(aliasedJson);
    }
    xsdResult = validateAgainstXsd(parsedDoc, grammar);
  }

  const semanticResult = runSemanticChecks(parsedDoc, schemaInfo);
  const quality = scoreMetadataQuality(parsedDoc, semanticResult.records);

  const allIssues = [
    ...parsedDoc.parseErrors,
    ...parsedDoc.hygieneIssues,
    ...extraIssues,
    ...xsdResult.issues,
    ...semanticResult.issues,
    ...quality.enrichmentIssues,
  ].sort((a, b) => {
    const sevDiff = (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9);
    if (sevDiff !== 0) return sevDiff;
    return (a.line || 1) - (b.line || 1) || (a.column || 1) - (b.column || 1);
  });

  const blockers = allIssues.filter((i) => i.severity === "blocker").length;
  const warnings = allIssues.filter((i) => i.severity === "warning").length;
  const enrichments = allIssues.filter((i) => i.severity === "enrichment").length;

  const verdict =
    blockers > 0
      ? "Deposit Blocked"
      : warnings > 0
      ? "Ready with Warnings"
      : "Ready to Deposit";

  return {
    fileName,
    verdict,
    wellFormed: parsedDoc.wellFormed,
    xsdValid: xsdResult.valid,
    schemaVersion: effectiveVersion,
    detectedVersion: schemaInfo.detectedVersion,
    pinnedVersion,
    durationMs: Math.round((performance.now() - startTime) * 10) / 10,
    counts: {
      blockers,
      warnings,
      enrichments,
      total: allIssues.length,
      records: semanticResult.records.length,
    },
    batchMeta: semanticResult.batchMeta,
    records: semanticResult.records,
    quality,
    issues: allIssues,
    lines: parsedDoc.lines,
    rawXml: typeof xmlText === "string" ? xmlText : String(xmlText ?? ""),
  };
}
