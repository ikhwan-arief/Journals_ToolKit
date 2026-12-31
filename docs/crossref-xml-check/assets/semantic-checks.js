/**
 * Pre-Flight Crossref Deposit Semantic & Identifier Checksum Engine
 * Catches business-logic, identifier, URL, date, and OJS export pitfalls that pure XSD misses.
 * Developed by Ikhwan Arief (ikhwan[at]unand.ac.id).
 */

const CROCKFORD_ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";

export function validateIssnChecksum(rawIssn) {
  const cleaned = String(rawIssn || "").trim().toUpperCase().replace(/-/g, "");
  if (!/^[0-9]{7}[0-9X]$/.test(cleaned)) {
    return { valid: false, reason: "ISSN must contain 8 characters (NNNN-NNNC where C is 0-9 or X)." };
  }
  let sum = 0;
  for (let i = 0; i < 7; i++) {
    sum += parseInt(cleaned[i], 10) * (8 - i);
  }
  const rem = sum % 11;
  const expected = rem === 0 ? "0" : rem === 1 ? "X" : String(11 - rem);
  const actual = cleaned[7];
  return {
    valid: actual === expected,
    normalized: `${cleaned.slice(0, 4)}-${cleaned.slice(4)}`,
    expectedCheckDigit: expected,
    actualCheckDigit: actual,
  };
}

export function validateOrcidChecksum(rawOrcid) {
  const trimmed = String(rawOrcid || "").trim();
  const m = /^(?:(https?):\/\/orcid\.org\/)?([0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[0-9X])$/i.exec(trimmed);
  if (!m) {
    return {
      valid: false,
      hasPrefix: /^https?:\/\/orcid\.org\//i.test(trimmed),
      scheme: null,
      reason: "ORCID must match https://orcid.org/0000-0000-0000-000X.",
    };
  }
  const scheme = (m[1] || "").toLowerCase() || null;
  const digits = m[2].replace(/-/g, "").toUpperCase();
  let total = 0;
  for (let i = 0; i < 15; i++) {
    total = (total + parseInt(digits[i], 10)) * 2;
  }
  const remainder = total % 11;
  const result = (12 - remainder) % 11;
  const expected = result === 10 ? "X" : String(result);
  const actual = digits[15];
  return {
    valid: actual === expected,
    hasPrefix: Boolean(scheme),
    scheme,
    orcidId: m[2].toUpperCase(),
    expectedCheckDigit: expected,
    actualCheckDigit: actual,
  };
}

export function validateRorChecksum(rawRor) {
  const trimmed = String(rawRor || "").trim();
  const m = /^(?:https?:\/\/ror\.org\/)?(0[0-9a-hj-km-np-tv-z]{6})([0-9]{2})$/i.exec(trimmed);
  if (!m) {
    return {
      valid: false,
      reason: "ROR ID must match https://ror.org/0xxxxxxNN (9-character Crockford base32 + 2 check digits).",
    };
  }
  const body = m[1].toLowerCase();
  const actualDigits = m[2];
  let value = 0n;
  for (const ch of body) {
    const idx = CROCKFORD_ALPHABET.indexOf(ch);
    if (idx === -1) return { valid: false, reason: `Invalid character '${ch}' in ROR ID.` };
    value = value * 32n + BigInt(idx);
  }
  const expectedNum = Number(98n - ((value * 100n) % 97n));
  const expectedDigits = String(expectedNum).padStart(2, "0");
  return {
    valid: actualDigits === expectedDigits,
    expectedCheckDigit: expectedDigits,
    actualCheckDigit: actualDigits,
  };
}

function findChild(node, localName, ns = null) {
  if (!node) return null;
  return (
    node.children.find(
      (c) => c.localName === localName && (ns === null || c.namespaceURI === ns)
    ) || null
  );
}

function findChildren(node, localName, ns = null) {
  if (!node) return [];
  return node.children.filter(
    (c) => c.localName === localName && (ns === null || c.namespaceURI === ns)
  );
}

function walkDescendants(node, fn) {
  if (!node) return;
  fn(node);
  for (const ch of node.children) walkDescendants(ch, fn);
}

function isValidCalendarDate(year, month, day) {
  if (!year || !month || !day) return true;
  if (month > 12) {
    // Crossref allows seasonal codes 21-24 (Spring-Winter) and quarter/biannual 31-34 when day is omitted
    return false;
  }
  if (month < 1 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

const RECORD_CONTAINER_NAMES = new Set([
  "journal_article",
  "conference_paper",
  "content_item",
  "book_metadata",
  "book_series_metadata",
  "book_set_metadata",
  "posted_content",
  "dataset",
  "report-paper_metadata",
  "standard_metadata",
  "dissertation",
  "peer_review",
  "sa_component",
]);

export function runSemanticChecks(parsedDoc, schemaInfo) {
  const issues = [];
  const records = [];
  const batchMeta = {
    batchId: "",
    timestamp: "",
    depositorName: "",
    depositorEmail: "",
    registrant: "",
    journalTitle: "",
    abbrevTitle: "",
    issns: [],
  };

  if (!parsedDoc || !parsedDoc.root) {
    return { issues, records, batchMeta };
  }

  const root = parsedDoc.root;
  if (root.localName !== "doi_batch") {
    return { issues, records, batchMeta };
  }

  // 1. Check xsi:schemaLocation requirements for Crossref's strict /XSDParse & deposit pipeline
  const rawLoc = schemaInfo?.schemaLocationRaw || "";
  const locAttrInfo = schemaInfo?.schemaLocationAttrName
    ? root.attrLocations?.[schemaInfo.schemaLocationAttrName]
    : null;
  const locLine = locAttrInfo?.line || root.line;
  const locCol = locAttrInfo?.column || root.column;

  if (!rawLoc) {
    issues.push({
      code: "SEM-SCHEMA-LOCATION-MISSING",
      severity: "blocker",
      category: "semantic",
      line: root.line,
      column: root.column,
      element: root.qname,
      message:
        "Missing 'xsi:schemaLocation' attribute on <doi_batch>. Crossref's online XML parser (/XSDParse) rejects files without an explicit schema location declaration.",
      suggestion: `Add xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" and xsi:schemaLocation="http://www.crossref.org/schema/${
        schemaInfo?.detectedVersion || "5.3.1"
      } https://www.crossref.org/schemas/crossref${schemaInfo?.detectedVersion || "5.3.1"}.xsd" (1-click Auto-Fix available).`,
    });
  } else {
    if (/[\u00A0\u2000-\u200B\uFEFF]/.test(rawLoc)) {
      issues.push({
        code: "SEM-SCHEMA-LOCATION-NBSP",
        severity: "blocker",
        category: "semantic",
        line: locLine,
        column: locCol,
        element: root.qname,
        message:
          "Non-breaking space (U+00A0 / &nbsp;) detected inside 'xsi:schemaLocation'. Crossref's own parser.html code snippet contains a stray &nbsp; that breaks XML schema resolution when copied verbatim.",
        suggestion: "Replace U+00A0 inside xsi:schemaLocation with a standard ASCII space (1-click Auto-Fix available).",
      });
    }

    const parts = rawLoc.replace(/\u00A0/g, " ").trim().split(/\s+/).filter(Boolean);
    if (parts.length < 2 || parts.length % 2 !== 0) {
      issues.push({
        code: "SEM-SCHEMA-LOCATION-FORMAT",
        severity: "blocker",
        category: "semantic",
        line: locLine,
        column: locCol,
        element: root.qname,
        message: `Malformed xsi:schemaLocation '${rawLoc}': must contain whitespace-separated '<namespace_URI> <schema_URL>' pairs.`,
        suggestion: "Format xsi:schemaLocation as 'http://www.crossref.org/schema/5.3.1 https://www.crossref.org/schemas/crossref5.3.1.xsd'.",
      });
    } else {
      const [declaredNs, declaredUrl] = parts;
      if (root.namespaceURI && declaredNs !== root.namespaceURI) {
        issues.push({
          code: "SEM-SCHEMA-VERSION-MISMATCH",
          severity: "blocker",
          category: "semantic",
          line: locLine,
          column: locCol,
          element: root.qname,
          message: `Namespace mismatch: xmlns is '${root.namespaceURI}', while xsi:schemaLocation declares '${declaredNs}'.`,
          suggestion: "Align xmlns, version attribute, and xsi:schemaLocation to the exact same Crossref schema version.",
        });
      }
      const urlVer = /crossref([0-9]+\.[0-9]+\.[0-9]+)\.xsd/.exec(declaredUrl)?.[1];
      if (urlVer && schemaInfo?.detectedVersion && urlVer !== schemaInfo.detectedVersion) {
        issues.push({
          code: "SEM-SCHEMA-VERSION-MISMATCH",
          severity: "blocker",
          category: "semantic",
          line: locLine,
          column: locCol,
          element: root.qname,
          message: `Schema version mismatch: root declares version '${schemaInfo.detectedVersion}', while XSD URL targets 'crossref${urlVer}.xsd'.`,
          suggestion: `Point xsi:schemaLocation to crossref${schemaInfo.detectedVersion}.xsd.`,
        });
      }
      if (/^http:\/\/(?:data|www)\.crossref\.org\/schemas\//i.test(declaredUrl)) {
        issues.push({
          code: "SEM-SCHEMA-LOCATION-HTTP",
          severity: "warning",
          category: "semantic",
          line: locLine,
          column: locCol,
          element: root.qname,
          message: `Legacy unencrypted HTTP schema URL '${declaredUrl}' in xsi:schemaLocation.`,
          suggestion: `Prefer canonical HTTPS URL 'https://www.crossref.org/schemas/crossref${
            schemaInfo?.detectedVersion || urlVer || "5.3.1"
          }.xsd'.`,
        });
      }
    }
  }

  if (schemaInfo?.detectedVersion && schemaInfo.detectedVersion.startsWith("4.")) {
    issues.push({
      code: "SEM-LEGACY-SCHEMA-VERSION",
      severity: "warning",
      category: "semantic",
      line: root.line,
      column: root.column,
      element: root.qname,
      message: `Legacy Crossref schema ${schemaInfo.detectedVersion} detected. Versions 4.x lack native ROR organization identifiers and modern citation typing.`,
      suggestion: "Consider upgrading your OJS / Crossref XML export pipeline to Crossref schema 5.3.1 or 5.4.0.",
    });
  }

  // 2. Inspect <head> metadata
  const head = findChild(root, "head");
  if (head) {
    const batchIdEl = findChild(head, "doi_batch_id");
    const tsEl = findChild(head, "timestamp");
    const depEl = findChild(head, "depositor");
    const regEl = findChild(head, "registrant");

    batchMeta.batchId = batchIdEl?.text.trim() || "";
    batchMeta.timestamp = tsEl?.text.trim() || "";
    batchMeta.depositorName = findChild(depEl, "depositor_name")?.text.trim() || "";
    batchMeta.depositorEmail = findChild(depEl, "email_address")?.text.trim() || "";
    batchMeta.registrant = regEl?.text.trim() || "";

    if (tsEl) {
      const tsRaw = tsEl.text;
      if (tsRaw !== tsRaw.trim()) {
        issues.push({
          code: "SEM-IDENTIFIER-WHITESPACE",
          severity: "warning",
          category: "semantic",
          line: tsEl.line,
          column: tsEl.column,
          element: tsEl.qname,
          message: "Leading or trailing whitespace inside <timestamp>.",
          suggestion: "Trim whitespace inside <timestamp>.",
        });
      }
      const tsClean = tsRaw.trim();
      if (!/^[0-9]+$/.test(tsClean) || tsClean.length < 10) {
        issues.push({
          code: "SEM-TIMESTAMP-SHORT",
          severity: "warning",
          category: "semantic",
          line: tsEl.line,
          column: tsEl.column,
          element: tsEl.qname,
          message: `Timestamp '${tsClean}' is shorter than standard 10-14 digit UTC/Unix timestamps (e.g., YYYYMMDDHHMMSS). Re-deposits fail if <timestamp> is not strictly greater than the previous deposit.`,
          suggestion: "Use a 14-digit UTC timestamp (YYYYMMDDHHMMSS) or millisecond epoch (1-click Auto-Fix available).",
          ojsHint: "OJS generates timestamps automatically on export; stale manually edited XML files often carry old timestamps.",
        });
      }
    }
  }

  // 3. Walk journal metadata, dates, identifiers, and record items
  const body = findChild(root, "body");
  if (!body) return { issues, records, batchMeta };

  // Check all <journal_metadata> blocks for ISSN checksums & P-ISSN == E-ISSN collision
  walkDescendants(body, (node) => {
    if (node.localName === "journal_metadata") {
      const ft = findChild(node, "full_title")?.text.trim() || "";
      const ab = findChild(node, "abbrev_title")?.text.trim() || "";
      if (ft && !batchMeta.journalTitle) batchMeta.journalTitle = ft;
      if (ab && !batchMeta.abbrevTitle) batchMeta.abbrevTitle = ab;

      const issnNodes = findChildren(node, "issn");
      const seenByDigits = new Map();
      for (const issnEl of issnNodes) {
        const raw = issnEl.text;
        const mediaType = issnEl.attrMap.media_type || "electronic";
        if (raw !== raw.trim() || /\u00A0/.test(raw)) {
          issues.push({
            code: "SEM-IDENTIFIER-WHITESPACE",
            severity: "warning",
            category: "semantic",
            line: issnEl.line,
            column: issnEl.column,
            element: issnEl.qname,
            message: `Leading/trailing or non-breaking whitespace in <issn> ('${raw}').`,
            suggestion: "Trim whitespace around the ISSN value.",
            ojsHint: "OJS -> Settings -> Journal -> Masthead -> ISSN.",
          });
        }
        const chk = validateIssnChecksum(raw);
        batchMeta.issns.push({
          value: chk.normalized || raw.trim(),
          mediaType,
          valid: chk.valid,
          line: issnEl.line,
        });

        if (!chk.valid) {
          issues.push({
            code: "SEM-ISSN-CHECKSUM",
            severity: "blocker",
            category: "semantic",
            line: issnEl.line,
            column: issnEl.column,
            element: issnEl.qname,
            message: chk.expectedCheckDigit
              ? `ISSN '${raw.trim()}' (${mediaType}) failed Mod-11 checksum: expected check digit '${chk.expectedCheckDigit}', found '${chk.actualCheckDigit}'.`
              : `ISSN '${raw.trim()}' (${mediaType}) is malformed: ${chk.reason}`,
            suggestion: "Verify the registered Print/Online ISSN on portal.issn.org before depositing.",
            ojsHint: "OJS -> Settings -> Journal -> Masthead -> Print ISSN / Online ISSN.",
          });
        }

        const normKey = chk.normalized || raw.trim().toUpperCase();
        if (normKey) {
          const prev = seenByDigits.get(normKey);
          if (prev) {
            issues.push({
              code: "SEM-ISSN-DUPLICATE",
              severity: "warning",
              category: "semantic",
              line: issnEl.line,
              column: issnEl.column,
              element: issnEl.qname,
              message: `Identical ISSN '${normKey}' supplied for both '${prev.mediaType}' (line ${prev.line}) and '${mediaType}' (line ${issnEl.line}). Print and Electronic ISSNs must be distinct numbers.`,
              suggestion: "Remove the duplicate <issn> tag or enter the separate Print/Online ISSN assigned by the ISSN Centre.",
              ojsHint: "OJS -> Settings -> Journal -> Masthead — do not paste the E-ISSN into both Print ISSN and Online ISSN fields.",
            });
          } else {
            seenByDigits.set(normKey, { mediaType, line: issnEl.line });
          }
        }
      }
    }

    // Calendar date validation on every <publication_date> / <date> / <approval_date> / <acceptance_date>
    if (["publication_date", "approval_date", "acceptance_date", "posted_date"].includes(node.localName)) {
      const yTxt = findChild(node, "year")?.text.trim();
      const mTxt = findChild(node, "month")?.text.trim();
      const dTxt = findChild(node, "day")?.text.trim();
      const year = yTxt && /^[0-9]{4}$/.test(yTxt) ? parseInt(yTxt, 10) : null;
      const month = mTxt && /^[0-9]{1,2}$/.test(mTxt) ? parseInt(mTxt, 10) : null;
      const day = dTxt && /^[0-9]{1,2}$/.test(dTxt) ? parseInt(dTxt, 10) : null;

      if (year && month && day && !isValidCalendarDate(year, month, day)) {
        issues.push({
          code: "SEM-DATE-IMPOSSIBLE",
          severity: "blocker",
          category: "semantic",
          line: node.line,
          column: node.column,
          element: node.qname,
          message: `Impossible calendar date ${yTxt}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")} inside <${node.qname}>.`,
          suggestion:
            month > 12
              ? "Seasonal month codes (21-24, 31-34) cannot be combined with a <day> element."
              : "Correct the <day>/<month>/<year> values to a real calendar date.",
          ojsHint: "OJS -> Submission -> Publication -> Issue -> Date Published.",
        });
      }
    }

    // ORCID checksum & HTTPS checks
    if (node.localName === "ORCID") {
      const raw = node.text;
      if (raw !== raw.trim() || /\u00A0/.test(raw)) {
        issues.push({
          code: "SEM-IDENTIFIER-WHITESPACE",
          severity: "warning",
          category: "semantic",
          line: node.line,
          column: node.column,
          element: node.qname,
          message: "Extraneous whitespace around <ORCID> URI.",
          suggestion: "Trim whitespace inside <ORCID>.",
        });
      }
      const orc = validateOrcidChecksum(raw);
      if (!orc.valid) {
        issues.push({
          code: "SEM-ORCID-CHECKSUM",
          severity: "blocker",
          category: "semantic",
          line: node.line,
          column: node.column,
          element: node.qname,
          message: orc.expectedCheckDigit
            ? `ORCID '${raw.trim()}' failed ISO 7064 Mod 11-2 checksum: expected check digit '${orc.expectedCheckDigit}', found '${orc.actualCheckDigit}'.`
            : `ORCID '${raw.trim()}' is malformed: ${orc.reason}`,
          suggestion: "Verify the author's 16-digit ORCID iD and format as https://orcid.org/0000-0000-0000-000X.",
          ojsHint: "OJS -> Submission -> Publication -> Contributors -> Edit Author -> ORCID iD.",
        });
      }
      if (orc.scheme === "http") {
        issues.push({
          code: "SEM-ORCID-HTTP",
          severity: "warning",
          category: "semantic",
          line: node.line,
          column: node.column,
          element: node.qname,
          message: `ORCID '${raw.trim()}' uses legacy 'http://' instead of canonical 'https://orcid.org/'.`,
          suggestion: `Change to 'https://orcid.org/${orc.orcidId}' (1-click Auto-Fix available).`,
        });
      }
    }

    // ROR ID checksum checks
    if (node.localName === "institution_id" && (node.attrMap.type || "").toLowerCase() === "ror") {
      const rorRes = validateRorChecksum(node.text);
      if (!rorRes.valid) {
        issues.push({
          code: "SEM-ROR-CHECKSUM",
          severity: "blocker",
          category: "semantic",
          line: node.line,
          column: node.column,
          element: node.qname,
          message: rorRes.expectedCheckDigit
            ? `ROR ID '${node.text.trim()}' failed ISO 7064 Mod 97-10 checksum: expected trailing digits '${rorRes.expectedCheckDigit}', found '${rorRes.actualCheckDigit}'.`
            : `Invalid ROR identifier '${node.text.trim()}': ${rorRes.reason}`,
          suggestion: "Look up the exact organization ROR URL at https://ror.org/search.",
          ojsHint: "OJS -> Contributors -> Edit Author -> Affiliation / ROR plugin field.",
        });
      }
    }

    // Page range check
    if (node.localName === "pages") {
      const fp = findChild(node, "first_page")?.text.trim();
      const lp = findChild(node, "last_page")?.text.trim();
      if (fp && lp && /^[0-9]+$/.test(fp) && /^[0-9]+$/.test(lp)) {
        if (parseInt(fp, 10) > parseInt(lp, 10)) {
          issues.push({
            code: "SEM-PAGE-RANGE",
            severity: "warning",
            category: "semantic",
            line: node.line,
            column: node.column,
            element: node.qname,
            message: `Reversed page range: <first_page>${fp}</first_page> is greater than <last_page>${lp}</last_page>.`,
            suggestion: "Swap or correct first_page and last_page numbers.",
            ojsHint: "OJS -> Submission -> Publication -> Issue -> Pages.",
          });
        }
      }
    }
  });

  // 4. Extract registrable records & validate DOIs / <resource> URLs / intra-batch duplicates
  const seenDois = new Map();
  const resourceHosts = new Map();

  walkDescendants(body, (node) => {
    if (!RECORD_CONTAINER_NAMES.has(node.localName)) return;
    const doiData = findChild(node, "doi_data");
    // Only treat container as a registrable record if it owns a direct <doi_data> or is journal_article/conference_paper/posted_content/dataset
    if (!doiData && !["journal_article", "conference_paper", "posted_content", "dataset"].includes(node.localName)) {
      return;
    }

    const titlesEl = findChild(node, "titles");
    const title =
      findChild(titlesEl, "title")?.text.replace(/\s+/g, " ").trim() ||
      findChild(node, "title")?.text.replace(/\s+/g, " ").trim() ||
      `(Untitled ${node.localName} at line ${node.line})`;

    const doiEl = findChild(doiData, "doi");
    const resEl = findChild(doiData, "resource");
    const rawDoi = doiEl?.text ?? "";
    const rawRes = resEl?.text ?? "";
    const cleanDoi = rawDoi.replace(/\u00A0/g, " ").trim();
    const cleanRes = rawRes.replace(/\u00A0/g, " ").trim();

    if (doiEl && (rawDoi !== cleanDoi || /\s/.test(cleanDoi))) {
      issues.push({
        code: "SEM-IDENTIFIER-WHITESPACE",
        severity: rawDoi !== cleanDoi ? "warning" : "blocker",
        category: "semantic",
        line: doiEl.line,
        column: doiEl.column,
        element: doiEl.qname,
        message:
          /\s/.test(cleanDoi)
            ? `DOI '${cleanDoi}' contains internal whitespace, which violates Handle/DOI syntax.`
            : `DOI '${cleanDoi}' has leading/trailing whitespace inside <doi>.`,
        suggestion: "Remove whitespace inside <doi> (1-click Auto-Fix trims outer spaces).",
        ojsHint: "OJS -> Submission -> Publication -> Identifiers -> DOI.",
      });
    }

    if (cleanDoi) {
      if (!/^10\.[0-9]{4,9}\/[^\s"<>]+$/.test(cleanDoi)) {
        issues.push({
          code: "SEM-DOI-SYNTAX",
          severity: "blocker",
          category: "semantic",
          line: doiEl?.line || node.line,
          column: doiEl?.column || node.column,
          element: "doi",
          message: `Malformed DOI '${cleanDoi}': must start with '10.<4-9 digits>/' followed by a valid suffix without spaces or angle brackets.`,
          suggestion: "Correct the DOI prefix and suffix format.",
          ojsHint: "OJS -> Settings -> Distribution -> DOIs -> DOI Prefix.",
        });
      }

      const lowerDoi = cleanDoi.toLowerCase();
      if (seenDois.has(lowerDoi)) {
        const firstLine = seenDois.get(lowerDoi);
        issues.push({
          code: "SEM-DOI-DUPLICATE",
          severity: "blocker",
          category: "semantic",
          line: doiEl?.line || node.line,
          column: doiEl?.column || node.column,
          element: "doi",
          message: `Duplicate DOI '${cleanDoi}' within the same batch (already assigned at line ${firstLine}). Crossref DOIs are case-insensitive and must be unique per item.`,
          suggestion: "Assign a distinct DOI suffix to each article in the batch.",
          ojsHint: "OJS -> Settings -> Distribution -> DOIs — check custom DOI suffix pattern for collisions.",
        });
      } else {
        seenDois.set(lowerDoi, doiEl?.line || node.line);
      }
    }

    if (resEl && rawRes !== cleanRes) {
      issues.push({
        code: "SEM-IDENTIFIER-WHITESPACE",
        severity: "warning",
        category: "semantic",
        line: resEl.line,
        column: resEl.column,
        element: resEl.qname,
        message: "Leading or trailing whitespace inside <resource> landing page URL.",
        suggestion: "Trim whitespace inside <resource> (1-click Auto-Fix available).",
      });
    }

    if (cleanRes) {
      let parsedUrl = null;
      try {
        parsedUrl = new URL(cleanRes);
      } catch {
        parsedUrl = null;
      }

      if (!parsedUrl || !["http:", "https:"].includes(parsedUrl.protocol)) {
        issues.push({
          code: "SEM-RESOURCE-INVALID-URL",
          severity: "blocker",
          category: "semantic",
          line: resEl?.line || node.line,
          column: resEl?.column || node.column,
          element: "resource",
          message: `Invalid landing page URL '${cleanRes}' in <resource>: must be a full http:// or https:// URL.`,
          suggestion: "Provide the public article landing page URL.",
        });
      } else {
        const host = parsedUrl.hostname.toLowerCase();
        if (
          host === "localhost" ||
          host === "127.0.0.1" ||
          host === "0.0.0.0" ||
          host.endsWith(".local") ||
          host.endsWith(".test") ||
          host === "example.com" ||
          host === "example.org" ||
          host.endsWith(".example.org") ||
          host.endsWith(".example.com")
        ) {
          issues.push({
            code: "SEM-RESOURCE-LOCALHOST",
            severity: "blocker",
            category: "semantic",
            line: resEl?.line || node.line,
            column: resEl?.column || node.column,
            element: "resource",
            message: `Non-public staging/localhost domain '${host}' in <resource> ('${cleanRes}'). Crossref requires publicly resolvable landing page URLs.`,
            suggestion: "Export XML from your production journal domain (check base_url in OJS config.inc.php).",
            ojsHint: "OJS config.inc.php -> base_url must match your live HTTPS journal domain before exporting XML.",
          });
        } else {
          if (!resourceHosts.has(host)) resourceHosts.set(host, resEl?.line || node.line);
          if (parsedUrl.protocol === "http:") {
            issues.push({
              code: "SEM-RESOURCE-HTTP",
              severity: "warning",
              category: "semantic",
              line: resEl?.line || node.line,
              column: resEl?.column || node.column,
              element: "resource",
              message: `Unencrypted 'http://' landing page URL '${cleanRes}' in <resource>.`,
              suggestion: "Use 'https://' landing page URLs for reliable DOI resolution.",
            });
          }
        }
      }
    }

    // Collect metadata completeness flags for Participation Report scoring
    const contribsEl = findChild(node, "contributors");
    const personNodes = contribsEl ? findChildren(contribsEl, "person_name") : [];
    const orgNodes = contribsEl ? findChildren(contribsEl, "organization") : [];
    const contributorCount = personNodes.length + orgNodes.length;

    let orcidCount = 0;
    let affiliationCount = 0;
    let rorCount = 0;
    const authors = [];

    for (const p of personNodes) {
      const gn = findChild(p, "given_name")?.text.trim() || "";
      const sn = findChild(p, "surname")?.text.trim() || "";
      authors.push([gn, sn].filter(Boolean).join(" "));
      if (findChild(p, "ORCID")?.text.trim()) orcidCount++;

      const affs5 = findChild(p, "affiliations");
      const affs4 = findChildren(p, "affiliation");
      if ((affs5 && affs5.children.length > 0) || affs4.some((a) => a.text.trim())) {
        affiliationCount++;
      }
      if (affs5) {
        let hasRor = false;
        walkDescendants(affs5, (sub) => {
          if (sub.localName === "institution_id" && (sub.attrMap.type || "").toLowerCase() === "ror" && sub.text.trim()) {
            hasRor = true;
          }
        });
        if (hasRor) rorCount++;
      }
    }

    const jatsAbs = node.children.filter(
      (c) => c.localName === "abstract" && c.namespaceURI === "http://www.ncbi.nlm.nih.gov/JATS1"
    );
    const hasAbstract = jatsAbs.some((a) => a.text.trim().length >= 20);

    const licenseUrls = [];
    let hasFunding = false;
    let hasSimilarityCheck = false;

    walkDescendants(node, (sub) => {
      if (sub.localName === "license_ref" && sub.text.trim()) {
        licenseUrls.push(sub.text.trim());
      }
      if (
        sub.localName === "program" &&
        (sub.namespaceURI === "http://www.crossref.org/fundref.xsd" ||
          sub.namespaceURI.includes("fundingdata") ||
          sub.attrMap.name === "fundref")
      ) {
        if (sub.children.length > 0) hasFunding = true;
      }
      if (sub.localName === "collection" && sub.attrMap.property === "crawler-based") {
        if (sub.children.some((it) => findChild(it, "resource")?.text.trim())) {
          hasSimilarityCheck = true;
        }
      }
    });

    const citList = findChild(node, "citation_list");
    const citations = citList ? findChildren(citList, "citation") : [];

    const pubDateEl = findChild(node, "publication_date") || findChild(node, "posted_date");
    const pubYear = findChild(pubDateEl, "year")?.text.trim() || "";
    const pubMonth = findChild(pubDateEl, "month")?.text.trim() || "";
    const pubDay = findChild(pubDateEl, "day")?.text.trim() || "";
    const pagesEl = findChild(node, "pages");

    records.push({
      index: records.length + 1,
      recordType: node.localName,
      line: node.line,
      title,
      doi: cleanDoi,
      resource: cleanRes,
      authors,
      publicationDate: [pubYear, pubMonth.padStart(2, "0"), pubDay.padStart(2, "0")]
        .filter((x) => x && x !== "00")
        .join("-"),
      firstPage: findChild(pagesEl, "first_page")?.text.trim() || "",
      lastPage: findChild(pagesEl, "last_page")?.text.trim() || "",
      contributorCount,
      orcidCount,
      affiliationCount,
      rorCount,
      hasAbstract,
      hasLicense: licenseUrls.length > 0,
      licenseUrls,
      citationCount: citations.length,
      hasReferences: citations.length > 0,
      hasFunding,
      hasSimilarityCheck,
    });
  });

  if (resourceHosts.size > 1) {
    const hostsList = Array.from(resourceHosts.keys()).join(", ");
    const secondHostLine = Array.from(resourceHosts.values())[1];
    issues.push({
      code: "SEM-RESOURCE-DOMAIN-MISMATCH",
      severity: "warning",
      category: "semantic",
      line: secondHostLine,
      column: 1,
      element: "resource",
      message: `Inconsistent landing page domains across records in the same batch: ${hostsList}.`,
      suggestion: "Verify that all <resource> URLs point to the same canonical journal domain.",
    });
  }

  return { issues, records, batchMeta };
}
