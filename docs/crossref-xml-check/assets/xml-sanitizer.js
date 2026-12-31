/**
 * Safe Non-Destructive Crossref XML Sanitizer & Line Diff Generator
 * Fixes BOM, illegal XML 1.0 control bytes, HTML named entities, bare ampersands,
 * missing/&nbsp; xsi:schemaLocation, identifier whitespace, http:// ORCIDs, and stale timestamps.
 * Developed by Ikhwan Arief (ikhwan[at]unand.ac.id).
 */

import { COMMON_HTML_ENTITIES } from "./xml-locator.js";

function makeUtcTimestamp14(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return (
    String(date.getUTCFullYear()) +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds())
  );
}

/**
 * Splits XML into protected tokens (CDATA, comments, processing instructions)
 * and normal XML markup/text chunks so CDATA and comments are never altered.
 */
function splitProtectedSegments(src) {
  const segments = [];
  const rx = /<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>/g;
  let last = 0;
  let m;
  while ((m = rx.exec(src)) !== null) {
    if (m.index > last) {
      segments.push({ protected: false, text: src.slice(last, m.index) });
    }
    segments.push({ protected: true, text: m[0] });
    last = m.index + m[0].length;
  }
  if (last < src.length) {
    segments.push({ protected: false, text: src.slice(last) });
  }
  return segments;
}

function computeLineDiff(beforeText, afterText, contextRadius = 2) {
  const oldLines = beforeText.split(/\r\n|\n|\r/);
  const newLines = afterText.split(/\r\n|\n|\r/);
  const maxLen = Math.max(oldLines.length, newLines.length);

  // Fast line-aligned diff with small lookahead for insertions/deletions
  const rawOps = [];
  let i = 0;
  let j = 0;
  while (i < oldLines.length || j < newLines.length) {
    if (i < oldLines.length && j < newLines.length && oldLines[i] === newLines[j]) {
      rawOps.push({ type: "context", oldLine: i + 1, newLine: j + 1, text: oldLines[i] });
      i++;
      j++;
      continue;
    }
    // Look ahead up to 4 lines for resync
    let synced = false;
    for (let look = 1; look <= 4 && !synced; look++) {
      if (i + look < oldLines.length && oldLines[i + look] === newLines[j]) {
        for (let k = 0; k < look; k++) {
          rawOps.push({ type: "remove", oldLine: i + 1 + k, newLine: null, text: oldLines[i + k] });
        }
        i += look;
        synced = true;
      } else if (j + look < newLines.length && oldLines[i] === newLines[j + look]) {
        for (let k = 0; k < look; k++) {
          rawOps.push({ type: "add", oldLine: null, newLine: j + 1 + k, text: newLines[j + k] });
        }
        j += look;
        synced = true;
      }
    }
    if (!synced) {
      if (i < oldLines.length) {
        rawOps.push({ type: "remove", oldLine: i + 1, newLine: null, text: oldLines[i] });
        i++;
      }
      if (j < newLines.length) {
        rawOps.push({ type: "add", oldLine: null, newLine: j + 1, text: newLines[j] });
        j++;
      }
    }
    if (rawOps.length > maxLen * 3 + 50) break;
  }

  // Keep only changed lines + contextRadius lines around changes
  const keep = new Uint8Array(rawOps.length);
  for (let idx = 0; idx < rawOps.length; idx++) {
    if (rawOps[idx].type !== "context") {
      const start = Math.max(0, idx - contextRadius);
      const end = Math.min(rawOps.length - 1, idx + contextRadius);
      for (let c = start; c <= end; c++) keep[c] = 1;
    }
  }

  const out = [];
  let prevKept = -1;
  for (let idx = 0; idx < rawOps.length; idx++) {
    if (!keep[idx]) continue;
    if (prevKept !== -1 && idx - prevKept > 1) {
      out.push({ type: "gap", oldLine: null, newLine: null, text: "..." });
    }
    out.push(rawOps[idx]);
    prevKept = idx;
  }
  return out;
}

export function sanitizeCrossrefXml(rawInput, options = {}) {
  const original = typeof rawInput === "string" ? rawInput : String(rawInput ?? "");
  let working = original;
  const appliedFixes = [];

  // 1. Strip UTF-8 BOM
  if (working.startsWith("\uFEFF")) {
    working = working.slice(1);
    appliedFixes.push("Removed leading UTF-8 Byte Order Mark (BOM).");
  }

  // 2. Strip illegal XML 1.0 control characters (0x00-0x08, 0x0B, 0x0C, 0x0E-0x1F)
  let removedCtrlCount = 0;
  working = working.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, () => {
    removedCtrlCount++;
    return "";
  });
  if (removedCtrlCount > 0) {
    appliedFixes.push(`Removed ${removedCtrlCount} illegal XML 1.0 control character(s).`);
  }

  // 3. Transform unprotected XML segments (entities & bare ampersands) without touching CDATA/comments
  let convertedEntities = 0;
  let escapedAmpersands = 0;
  const segs = splitProtectedSegments(working);
  working = segs
    .map((seg) => {
      if (seg.protected) return seg.text;
      let t = seg.text;

      // Replace known HTML named entities (excluding predefined XML entities)
      t = t.replace(/&([A-Za-z][A-Za-z0-9._-]*);/g, (full, name) => {
        if (name === "amp" || name === "lt" || name === "gt" || name === "quot" || name === "apos") {
          return full;
        }
        if (name === "nbsp") {
          convertedEntities++;
          return " ";
        }
        if (Object.prototype.hasOwnProperty.call(COMMON_HTML_ENTITIES, name)) {
          convertedEntities++;
          return COMMON_HTML_ENTITIES[name];
        }
        return full;
      });

      // Escape bare ampersands not starting a valid entity reference
      t = t.replace(/&(?!(?:amp|lt|gt|quot|apos|#[0-9]+|#x[0-9a-fA-F]+|[A-Za-z][A-Za-z0-9._-]*);)/g, () => {
        escapedAmpersands++;
        return "&amp;";
      });

      return t;
    })
    .join("");

  if (convertedEntities > 0) {
    appliedFixes.push(`Converted ${convertedEntities} HTML named entity reference(s) to valid UTF-8 characters.`);
  }
  if (escapedAmpersands > 0) {
    appliedFixes.push(`Escaped ${escapedAmpersands} bare '&' character(s) as '&amp;'.`);
  }

  // 4. Repair <doi_batch ...> root declaration (xmlns:xsi and canonical HTTPS xsi:schemaLocation)
  working = working.replace(/<([A-Za-z0-9_]+:)?doi_batch\b([^>]*)>/, (fullTag, prefixPart = "", attrsPart) => {
    let updatedAttrs = attrsPart;
    const verMatch =
      /\bversion\s*=\s*["']([0-9]+\.[0-9]+\.[0-9]+)["']/.exec(updatedAttrs) ||
      /crossref\.org\/schema\/([0-9]+\.[0-9]+\.[0-9]+)/.exec(updatedAttrs);
    const ver = verMatch ? verMatch[1] : options.defaultVersion || "5.3.1";
    const canonicalNs = `http://www.crossref.org/schema/${ver}`;
    const canonicalXsd = `https://www.crossref.org/schemas/crossref${ver}.xsd`;
    const canonicalLoc = `${canonicalNs} ${canonicalXsd}`;

    if (!/\bxmlns:xsi\s*=/.test(updatedAttrs)) {
      updatedAttrs += ` xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"`;
      appliedFixes.push("Added missing xmlns:xsi declaration on <doi_batch>.");
    }

    if (/\bxsi:schemaLocation\s*=\s*["']([^"']*)["']/.test(updatedAttrs)) {
      updatedAttrs = updatedAttrs.replace(
        /\bxsi:schemaLocation\s*=\s*(["'])([^"']*)\1/,
        (m, quote, val) => {
          const cleaned = val
            .replace(/[\u00A0\u2000-\u200B]+/g, " ")
            .replace(/&#160;|&#xA0;/gi, " ")
            .replace(/\s+/g, " ")
            .trim()
            .replace(
              new RegExp(`http://(?:data|www)\\.crossref\\.org/schemas/crossref${ver.replace(/\./g, "\\.")}\\.xsd`, "i"),
              canonicalXsd
            );
          if (cleaned !== val) {
            appliedFixes.push(`Normalized xsi:schemaLocation on <doi_batch> to canonical ASCII-spaced HTTPS XSD URL.`);
          }
          return `xsi:schemaLocation=${quote}${cleaned}${quote}`;
        }
      );
    } else {
      updatedAttrs += ` xsi:schemaLocation="${canonicalLoc}"`;
      appliedFixes.push(`Injected required xsi:schemaLocation="${canonicalLoc}" on <doi_batch>.`);
    }

    return `<${prefixPart}doi_batch${updatedAttrs}>`;
  });

  // 5. Trim extraneous whitespace inside key identifier elements & upgrade http://orcid.org/ -> https://orcid.org/
  let trimmedCount = 0;
  let upgradedOrcidCount = 0;
  const trimTags = ["doi", "resource", "issn", "ORCID", "timestamp", "email_address", "institution_id"];
  const trimRx = new RegExp(`<((?:[A-Za-z0-9_]+:)?(?:${trimTags.join("|")})\\b[^>]*)>([^<]+)<\\/((?:[A-Za-z0-9_]+:)?(?:${trimTags.join("|")}))>`, "g");

  working = working.replace(trimRx, (full, openPart, innerText, closeName) => {
    let cleaned = innerText.replace(/\u00A0/g, " ").trim();
    if (closeName.endsWith("ORCID") && /^http:\/\/orcid\.org\//i.test(cleaned)) {
      cleaned = cleaned.replace(/^http:\/\//i, "https://");
      upgradedOrcidCount++;
    }
    if (cleaned !== innerText) {
      if (!(closeName.endsWith("ORCID") && innerText.trim() !== cleaned && innerText === innerText.trim())) {
        trimmedCount++;
      }
      return `<${openPart}>${cleaned}</${closeName}>`;
    }
    return full;
  });

  if (trimmedCount > 0) {
    appliedFixes.push(`Trimmed extraneous whitespace inside ${trimmedCount} identifier/URL element(s).`);
  }
  if (upgradedOrcidCount > 0) {
    appliedFixes.push(`Upgraded ${upgradedOrcidCount} ORCID URI(s) from http:// to https://.`);
  }

  // 6. Optional timestamp refresh
  if (options.bumpTimestamp) {
    const candidateNow = options.nowTimestamp || makeUtcTimestamp14();
    working = working.replace(
      /<((?:[A-Za-z0-9_]+:)?timestamp)>([0-9\s]*)<\/((?:[A-Za-z0-9_]+:)?timestamp)>/,
      (_full, openTag, oldVal, closeTag) => {
        const cleanOld = oldVal.trim();
        let nextTs = candidateNow;
        if (/^[0-9]+$/.test(cleanOld) && /^[0-9]+$/.test(candidateNow)) {
          const oldBig = BigInt(cleanOld);
          const nowBig = BigInt(candidateNow);
          if (oldBig >= nowBig) nextTs = String(oldBig + 1n);
        }
        if (nextTs !== cleanOld) {
          appliedFixes.push(`Updated <timestamp> from '${cleanOld || "(empty)"}' to '${nextTs}'.`);
        }
        return `<${openTag}>${nextTs}</${closeTag}>`;
      }
    );
  }

  const changed = working !== original;
  const diffLines = changed ? computeLineDiff(original, working) : [];

  return {
    xml: working,
    changed,
    appliedFixes,
    diffLines,
  };
}
