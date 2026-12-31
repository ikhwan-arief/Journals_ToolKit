/**
 * Line-accurate XML 1.0 tokenizer, namespace-aware tree builder & hygiene scanner.
 * Developed by Ikhwan Arief (ikhwan[at]unand.ac.id).
 */

const PREDEFINED_ENTITIES = {
  lt: "<",
  gt: ">",
  amp: "&",
  quot: '"',
  apos: "'",
};

export const COMMON_HTML_ENTITIES = {
  nbsp: "\u00A0",
  ndash: "\u2013",
  mdash: "\u2014",
  lsquo: "\u2018",
  rsquo: "\u2019",
  ldquo: "\u201C",
  rdquo: "\u201D",
  hellip: "\u2026",
  copy: "\u00A9",
  reg: "\u00AE",
  trade: "\u2122",
  deg: "\u00B0",
  plusmn: "\u00B1",
  times: "\u00D7",
  divide: "\u00F7",
  micro: "\u00B5",
  alpha: "\u03B1",
  beta: "\u03B2",
  gamma: "\u03B3",
  delta: "\u03B4",
  aacute: "\u00E1",
  agrave: "\u00E0",
  acirc: "\u00E2",
  atilde: "\u00E3",
  auml: "\u00E4",
  aring: "\u00E5",
  aelig: "\u00E6",
  ccedil: "\u00E7",
  eacute: "\u00E9",
  egrave: "\u00E8",
  ecirc: "\u00EA",
  euml: "\u00EB",
  iacute: "\u00ED",
  igrave: "\u00EC",
  icirc: "\u00EE",
  iuml: "\u00EF",
  ntilde: "\u00F1",
  oacute: "\u00F3",
  ograve: "\u00F2",
  ocirc: "\u00F4",
  otilde: "\u00F5",
  ouml: "\u00F6",
  oslash: "\u00F8",
  uacute: "\u00FA",
  ugrave: "\u00F9",
  ucirc: "\u00FB",
  uuml: "\u00FC",
  yacute: "\u00FD",
  yuml: "\u00FF",
  szlig: "\u00DF",
  Aacute: "\u00C1",
  Eacute: "\u00C9",
  Iacute: "\u00CD",
  Oacute: "\u00D3",
  Uacute: "\u00DA",
  Ntilde: "\u00D1",
  Ccedil: "\u00C7",
  Uuml: "\u00DC",
  Ouml: "\u00D6",
  Auml: "\u00C4",
};

function buildLineIndex(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) starts.push(i + 1);
  }
  return starts;
}

export function offsetToLocation(lineStarts, offset) {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineStarts[mid] <= offset) lo = mid + 1;
    else hi = mid - 1;
  }
  const lineIdx = Math.max(0, hi);
  return {
    line: lineIdx + 1,
    column: offset - lineStarts[lineIdx] + 1,
  };
}

function isAllowedXmlCodePoint(cp) {
  return (
    cp === 0x09 ||
    cp === 0x0a ||
    cp === 0x0d ||
    (cp >= 0x20 && cp <= 0xd7ff) ||
    (cp >= 0xe000 && cp <= 0xfffd) ||
    (cp >= 0x10000 && cp <= 0x10ffff)
  );
}

function scanAndDecodeSegment(segment, baseOffset, lineStarts, parseErrors) {
  let out = "";
  let i = 0;
  while (i < segment.length) {
    const ch = segment[i];
    if (ch !== "&") {
      out += ch;
      i++;
      continue;
    }
    const semi = segment.indexOf(";", i + 1);
    const candidate = semi !== -1 && semi - i <= 32 ? segment.slice(i + 1, semi) : null;
    const loc = offsetToLocation(lineStarts, baseOffset + i);

    if (!candidate || /[\s<&"']/.test(candidate)) {
      parseErrors.push({
        code: "XML-UNESCAPED-AMPERSAND",
        severity: "blocker",
        category: "xml",
        line: loc.line,
        column: loc.column,
        message: "Unescaped '&' character in XML content. Bare ampersands break XML 1.0 parsers.",
        suggestion: "Replace bare '&' with '&amp;' (or use Auto-Fix Sanitizer).",
        ojsHint: "Check article titles, affiliation names, or publisher fields containing '&' (e.g., 'R&D').",
      });
      out += "&";
      i++;
      continue;
    }

    if (Object.prototype.hasOwnProperty.call(PREDEFINED_ENTITIES, candidate)) {
      out += PREDEFINED_ENTITIES[candidate];
      i = semi + 1;
      continue;
    }

    if (candidate.startsWith("#x") || candidate.startsWith("#X")) {
      const hex = candidate.slice(2);
      if (/^[0-9a-fA-F]+$/.test(hex)) {
        const cp = parseInt(hex, 16);
        if (!isAllowedXmlCodePoint(cp)) {
          parseErrors.push({
            code: "XML-INVALID-CHAR-REF",
            severity: "blocker",
            category: "xml",
            line: loc.line,
            column: loc.column,
            message: `Invalid numeric character reference '&${candidate};' (forbidden XML 1.0 code point).`,
            suggestion: "Remove this illegal control character reference.",
          });
        } else {
          out += String.fromCodePoint(cp);
        }
        i = semi + 1;
        continue;
      }
    }

    if (candidate.startsWith("#")) {
      const dec = candidate.slice(1);
      if (/^[0-9]+$/.test(dec)) {
        const cp = parseInt(dec, 10);
        if (!isAllowedXmlCodePoint(cp)) {
          parseErrors.push({
            code: "XML-INVALID-CHAR-REF",
            severity: "blocker",
            category: "xml",
            line: loc.line,
            column: loc.column,
            message: `Invalid numeric character reference '&${candidate};' (forbidden XML 1.0 code point).`,
            suggestion: "Remove this illegal control character reference.",
          });
        } else {
          out += String.fromCodePoint(cp);
        }
        i = semi + 1;
        continue;
      }
    }

    if (/^[A-Za-z_][A-Za-z0-9._-]*$/.test(candidate)) {
      const mapped = COMMON_HTML_ENTITIES[candidate];
      parseErrors.push({
        code: "XML-UNDECLARED-ENTITY",
        severity: "blocker",
        category: "xml",
        line: loc.line,
        column: loc.column,
        entity: candidate,
        message: `Undeclared HTML/named entity '&${candidate};'. Crossref XML only permits &amp;, &lt;, &gt;, &quot;, &apos;, or numeric references.`,
        suggestion: mapped
          ? `Replace '&${candidate};' with UTF-8 character '${candidate === "nbsp" ? "space" : mapped}' or numeric entity '&#x${mapped.codePointAt(0).toString(16).toUpperCase()};'.`
          : `Replace '&${candidate};' with its UTF-8 character or numeric character reference.`,
        ojsHint: "OJS abstract or title HTML entities copied from Word/web pages must be converted to UTF-8 or numeric XML entities.",
      });
      out += mapped || "";
      i = semi + 1;
      continue;
    }

    parseErrors.push({
      code: "XML-UNESCAPED-AMPERSAND",
      severity: "blocker",
      category: "xml",
      line: loc.line,
      column: loc.column,
      message: "Malformed '&' reference in XML content.",
      suggestion: "Escape literal ampersands as '&amp;'.",
    });
    out += "&";
    i++;
  }
  return out;
}

export function parseXmlWithLocations(rawInput) {
  const rawText = typeof rawInput === "string" ? rawInput : String(rawInput ?? "");
  const hygieneIssues = [];
  const parseErrors = [];

  let src = rawText;
  let globalOffsetAdjust = 0;

  if (src.startsWith("\uFEFF")) {
    hygieneIssues.push({
      code: "XML-UTF8-BOM",
      severity: "warning",
      category: "hygiene",
      line: 1,
      column: 1,
      message: "UTF-8 Byte Order Mark (BOM, U+FEFF) detected at byte 0. Some legacy Java/SAX deposit tools reject leading BOM bytes.",
      suggestion: "Strip the leading UTF-8 BOM (1-click Auto-Fix available).",
    });
    src = src.slice(1);
    globalOffsetAdjust = 1;
  }

  const lines = src.split(/\r\n|\n|\r/);
  const lineStarts = buildLineIndex(src);

  if (!src.trim()) {
    parseErrors.push({
      code: "XML-EMPTY",
      severity: "blocker",
      category: "xml",
      line: 1,
      column: 1,
      message: "The XML document is empty.",
      suggestion: "Upload or paste a Crossref <doi_batch> XML file.",
    });
    return { wellFormed: false, root: null, lines, hygieneIssues, parseErrors };
  }

  // Scan raw illegal XML 1.0 control characters (0x00-0x08, 0x0B, 0x0C, 0x0E-0x1F)
  for (let idx = 0; idx < src.length; idx++) {
    const code = src.charCodeAt(idx);
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) {
      const loc = offsetToLocation(lineStarts, idx);
      parseErrors.push({
        code: "XML-ILLEGAL-CONTROL-CHAR",
        severity: "blocker",
        category: "xml",
        line: loc.line,
        column: loc.column,
        message: `Illegal XML 1.0 control character 0x${code.toString(16).padStart(2, "0").toUpperCase()} detected.`,
        suggestion: "Remove invisible control characters (commonly pasted from PDFs into OJS abstracts).",
        ojsHint: "In OJS: Submission -> Publication -> Abstract / Title — clean invisible characters copied from PDF.",
      });
    }
  }

  if (/^\s*<!DOCTYPE\s+html/i.test(src)) {
    parseErrors.push({
      code: "XML-DOCTYPE-HTML",
      severity: "blocker",
      category: "xml",
      line: 1,
      column: 1,
      message: "Input appears to be an HTML webpage (<!DOCTYPE html>), not a Crossref XML deposit file.",
      suggestion: "Export the Crossref XML directly from OJS Tools -> Import/Export -> Crossref XML Export Plugin.",
    });
  }

  const rootHolder = {
    qname: "#document",
    children: [],
    orderedContent: [],
    nsMap: {
      xml: "http://www.w3.org/XML/1998/namespace",
      xmlns: "http://www.w3.org/2000/xmlns/",
    },
  };

  const stack = [rootHolder];
  let i = 0;
  const len = src.length;

  while (i < len) {
    const lt = src.indexOf("<", i);
    if (lt === -1) {
      const rawSeg = src.slice(i);
      const decoded = scanAndDecodeSegment(rawSeg, i, lineStarts, parseErrors);
      if (stack.length > 1) {
        stack[stack.length - 1].directTextParts.push(decoded);
        stack[stack.length - 1].orderedContent.push({ type: "text", value: decoded });
      } else if (decoded.trim()) {
        const loc = offsetToLocation(lineStarts, i);
        parseErrors.push({
          code: "XML-TRAILING-TEXT",
          severity: "blocker",
          category: "xml",
          line: loc.line,
          column: loc.column,
          message: "Unexpected character content outside the root XML element.",
          suggestion: "Ensure all content resides inside the single <doi_batch> root element.",
        });
      }
      break;
    }

    if (lt > i) {
      const rawSeg = src.slice(i, lt);
      const decoded = scanAndDecodeSegment(rawSeg, i, lineStarts, parseErrors);
      if (stack.length > 1) {
        stack[stack.length - 1].directTextParts.push(decoded);
        stack[stack.length - 1].orderedContent.push({ type: "text", value: decoded });
      } else if (decoded.trim()) {
        const loc = offsetToLocation(lineStarts, i);
        parseErrors.push({
          code: "XML-LEADING-TEXT",
          severity: "blocker",
          category: "xml",
          line: loc.line,
          column: loc.column,
          message: "Unexpected text before root XML element.",
          suggestion: "Remove stray text before <?xml ...?> or <doi_batch>.",
        });
      }
    }

    const tagLoc = offsetToLocation(lineStarts, lt);

    // Comment
    if (src.startsWith("<!--", lt)) {
      const end = src.indexOf("-->", lt + 4);
      if (end === -1) {
        parseErrors.push({
          code: "XML-UNCLOSED-COMMENT",
          severity: "blocker",
          category: "xml",
          line: tagLoc.line,
          column: tagLoc.column,
          message: "Unclosed XML comment '<!--'.",
          suggestion: "Close the comment with '-->'.",
        });
        break;
      }
      const body = src.slice(lt + 4, end);
      if (body.includes("--")) {
        parseErrors.push({
          code: "XML-INVALID-COMMENT",
          severity: "blocker",
          category: "xml",
          line: tagLoc.line,
          column: tagLoc.column,
          message: "XML 1.0 forbids '--' inside comments.",
          suggestion: "Remove double hyphens '--' inside XML comment text.",
        });
      }
      i = end + 3;
      continue;
    }

    // CDATA
    if (src.startsWith("<![CDATA[", lt)) {
      const end = src.indexOf("]]>", lt + 9);
      if (end === -1) {
        parseErrors.push({
          code: "XML-UNCLOSED-CDATA",
          severity: "blocker",
          category: "xml",
          line: tagLoc.line,
          column: tagLoc.column,
          message: "Unclosed CDATA section '<![CDATA['.",
          suggestion: "Close the CDATA block with ']]>'.",
        });
        break;
      }
      const cdataVal = src.slice(lt + 9, end);
      if (stack.length > 1) {
        stack[stack.length - 1].directTextParts.push(cdataVal);
        stack[stack.length - 1].orderedContent.push({ type: "text", value: cdataVal });
      }
      i = end + 3;
      continue;
    }

    // Processing Instruction / XML declaration
    if (src.startsWith("<?", lt)) {
      const end = src.indexOf("?>", lt + 2);
      if (end === -1) {
        parseErrors.push({
          code: "XML-UNCLOSED-PI",
          severity: "blocker",
          category: "xml",
          line: tagLoc.line,
          column: tagLoc.column,
          message: "Unclosed XML declaration or processing instruction '<?'.",
          suggestion: "Close the declaration with '?>'.",
        });
        break;
      }
      i = end + 2;
      continue;
    }

    // DOCTYPE / declaration
    if (src.startsWith("<!", lt)) {
      const end = src.indexOf(">", lt + 2);
      if (end === -1) {
        parseErrors.push({
          code: "XML-UNCLOSED-DECL",
          severity: "blocker",
          category: "xml",
          line: tagLoc.line,
          column: tagLoc.column,
          message: "Unclosed XML declaration '<!'.",
          suggestion: "Close the declaration with '>'.",
        });
        break;
      }
      i = end + 1;
      continue;
    }

    // Closing tag
    if (src.startsWith("</", lt)) {
      const gt = src.indexOf(">", lt + 2);
      if (gt === -1) {
        parseErrors.push({
          code: "XML-UNCLOSED-TAG-BRACKET",
          severity: "blocker",
          category: "xml",
          line: tagLoc.line,
          column: tagLoc.column,
          message: "Missing '>' on closing tag.",
          suggestion: "Add '>' to complete the closing tag.",
        });
        break;
      }
      const closeName = src.slice(lt + 2, gt).trim();
      const top = stack[stack.length - 1];
      if (stack.length <= 1) {
        parseErrors.push({
          code: "XML-EXTRA-CLOSING-TAG",
          severity: "blocker",
          category: "xml",
          line: tagLoc.line,
          column: tagLoc.column,
          message: `Unexpected closing tag '</${closeName}>' with no matching open element.`,
          suggestion: `Remove extra '</${closeName}>' or check earlier tags.`,
        });
      } else if (top.qname === closeName) {
        top.endLine = tagLoc.line;
        stack.pop();
      } else {
        parseErrors.push({
          code: "XML-TAG-MISMATCH",
          severity: "blocker",
          category: "xml",
          line: tagLoc.line,
          column: tagLoc.column,
          message: `Mismatched closing tag '</${closeName}>': expected '</${top.qname}>' (opened at line ${top.line}).`,
          suggestion: `Change '</${closeName}>' to '</${top.qname}>' or close '<${top.qname}>' before '</${closeName}>'.`,
        });
        // Recovery: if closeName matches an ancestor, pop up to it
        let ancestorIdx = -1;
        for (let s = stack.length - 2; s >= 1; s--) {
          if (stack[s].qname === closeName) {
            ancestorIdx = s;
            break;
          }
        }
        if (ancestorIdx !== -1) {
          while (stack.length > ancestorIdx) {
            stack[stack.length - 1].endLine = tagLoc.line;
            stack.pop();
          }
        } else {
          // Assume typo on leaf tag (like <surname>Arief</given_name>) and pop current leaf
          top.endLine = tagLoc.line;
          stack.pop();
        }
      }
      i = gt + 1;
      continue;
    }

    // Opening tag
    let p = lt + 1;
    while (p < len && !/[\s/>]/.test(src[p])) p++;
    const qname = src.slice(lt + 1, p);
    if (!qname || !/^[A-Za-z_:][A-Za-z0-9._:-]*$/.test(qname)) {
      parseErrors.push({
        code: "XML-INVALID-TAG-NAME",
        severity: "blocker",
        category: "xml",
        line: tagLoc.line,
        column: tagLoc.column,
        message: `Invalid XML tag or unescaped '<' near '<${qname.slice(0, 20)}'.`,
        suggestion: "If '<' is literal text (e.g. 'p < 0.05'), escape it as '&lt;'.",
        ojsHint: "Statistical comparisons like 'p < 0.05' in abstracts must be properly escaped as '&lt;'.",
      });
      i = lt + 1;
      continue;
    }

    const rawAttrs = [];
    const seenAttrNames = new Set();
    let selfClosing = false;
    let malformedTag = false;

    while (p < len) {
      while (p < len && /\s/.test(src[p])) p++;
      if (p >= len) {
        malformedTag = true;
        break;
      }
      if (src[p] === ">") {
        p++;
        break;
      }
      if (src[p] === "/" && src[p + 1] === ">") {
        selfClosing = true;
        p += 2;
        break;
      }
      if (src[p] === "<") {
        const attrErrLoc = offsetToLocation(lineStarts, p);
        parseErrors.push({
          code: "XML-UNCLOSED-TAG-BRACKET",
          severity: "blocker",
          category: "xml",
          line: attrErrLoc.line,
          column: attrErrLoc.column,
          message: `Unclosed start tag '<${qname}>' before next '<'.`,
          suggestion: `Add '>' to close '<${qname}>'.`,
        });
        malformedTag = true;
        break;
      }

      const attrOffset = p;
      const attrLoc = offsetToLocation(lineStarts, attrOffset);
      while (p < len && !/[\s=/>]/.test(src[p])) p++;
      const attrName = src.slice(attrOffset, p);
      while (p < len && /\s/.test(src[p])) p++;

      if (src[p] !== "=") {
        parseErrors.push({
          code: "XML-MALFORMED-ATTR",
          severity: "blocker",
          category: "xml",
          line: attrLoc.line,
          column: attrLoc.column,
          message: `Attribute '${attrName}' on '<${qname}>' is missing '="value"'.`,
          suggestion: `Provide a quoted value for attribute '${attrName}'.`,
        });
        while (p < len && !/[\s/>]/.test(src[p])) p++;
        continue;
      }
      p++; // skip '='
      while (p < len && /\s/.test(src[p])) p++;
      const quote = src[p];
      if (quote !== '"' && quote !== "'") {
        parseErrors.push({
          code: "XML-UNQUOTED-ATTR",
          severity: "blocker",
          category: "xml",
          line: attrLoc.line,
          column: attrLoc.column,
          message: `Attribute '${attrName}' on '<${qname}>' must have a quoted value.`,
          suggestion: `Wrap the value of '${attrName}' in double quotes.`,
        });
        while (p < len && !/[\s/>]/.test(src[p])) p++;
        continue;
      }
      const valOffset = p + 1;
      const valEnd = src.indexOf(quote, valOffset);
      if (valEnd === -1) {
        parseErrors.push({
          code: "XML-UNCLOSED-ATTR-QUOTE",
          severity: "blocker",
          category: "xml",
          line: attrLoc.line,
          column: attrLoc.column,
          message: `Unclosed quote for attribute '${attrName}' on '<${qname}>'.`,
          suggestion: `Add matching ${quote} quote.`,
        });
        p = len;
        malformedTag = true;
        break;
      }

      const rawVal = src.slice(valOffset, valEnd);
      if (rawVal.includes("<")) {
        const ltInAttrLoc = offsetToLocation(lineStarts, valOffset + rawVal.indexOf("<"));
        parseErrors.push({
          code: "XML-LT-IN-ATTR",
          severity: "blocker",
          category: "xml",
          line: ltInAttrLoc.line,
          column: ltInAttrLoc.column,
          message: `XML 1.0 forbids literal '<' inside attribute '${attrName}'.`,
          suggestion: "Escape '<' as '&lt;' inside attribute values.",
        });
      }
      const decodedVal = scanAndDecodeSegment(rawVal, valOffset, lineStarts, parseErrors);
      const valLoc = offsetToLocation(lineStarts, valOffset);

      if (seenAttrNames.has(attrName)) {
        parseErrors.push({
          code: "XML-DUPLICATE-ATTR",
          severity: "blocker",
          category: "xml",
          line: attrLoc.line,
          column: attrLoc.column,
          message: `Duplicate attribute '${attrName}' on '<${qname}>'.`,
          suggestion: `Keep only one '${attrName}' attribute on '<${qname}>'.`,
        });
      }
      seenAttrNames.add(attrName);

      rawAttrs.push({
        name: attrName,
        value: decodedVal,
        rawValue: rawVal,
        line: attrLoc.line,
        column: attrLoc.column,
        valueLine: valLoc.line,
        valueColumn: valLoc.column,
      });

      p = valEnd + 1;
    }

    i = p;
    if (malformedTag) continue;

    const parent = stack[stack.length - 1];
    const nsMap = { ...parent.nsMap };
    for (const a of rawAttrs) {
      if (a.name === "xmlns") nsMap[""] = a.value;
      else if (a.name.startsWith("xmlns:")) nsMap[a.name.slice(6)] = a.value;
    }

    const colon = qname.indexOf(":");
    const prefix = colon === -1 ? "" : qname.slice(0, colon);
    const localName = colon === -1 ? qname : qname.slice(colon + 1);
    const namespaceURI = nsMap[prefix] ?? "";
    if (prefix && !(prefix in nsMap)) {
      parseErrors.push({
        code: "XML-UNBOUND-PREFIX",
        severity: "blocker",
        category: "xml",
        line: tagLoc.line,
        column: tagLoc.column,
        message: `Unbound namespace prefix '${prefix}:' on element '<${qname}>'.`,
        suggestion: `Declare xmlns:${prefix}="..." on the root <doi_batch> element.`,
      });
    }

    const attrs = [];
    const attrMap = {};
    const attrLocations = {};

    for (const a of rawAttrs) {
      attrMap[a.name] = a.value;
      attrLocations[a.name] = {
        line: a.line,
        column: a.column,
        valueLine: a.valueLine,
        valueColumn: a.valueColumn,
      };

      if (a.name === "xmlns" || a.name.startsWith("xmlns:")) continue;

      const aColon = a.name.indexOf(":");
      const aPrefix = aColon === -1 ? "" : a.name.slice(0, aColon);
      const aLocal = aColon === -1 ? a.name : a.name.slice(aColon + 1);
      const aNs = aPrefix ? nsMap[aPrefix] ?? "" : "";
      if (aPrefix && !(aPrefix in nsMap)) {
        parseErrors.push({
          code: "XML-UNBOUND-ATTR-PREFIX",
          severity: "blocker",
          category: "xml",
          line: a.line,
          column: a.column,
          message: `Unbound namespace prefix '${aPrefix}:' on attribute '${a.name}'.`,
          suggestion: `Declare xmlns:${aPrefix}="..." on <doi_batch>.`,
        });
      }

      attrs.push({
        name: a.name,
        prefix: aPrefix,
        localName: aLocal,
        namespaceURI: aNs,
        value: a.value,
        rawValue: a.rawValue,
        line: a.line,
        column: a.column,
      });
    }

    const node = {
      qname,
      prefix,
      localName,
      namespaceURI,
      attrs,
      attrMap,
      attrLocations,
      nsMap,
      children: [],
      directTextParts: [],
      orderedContent: [],
      directText: "",
      text: "",
      hasNonWhitespaceText: false,
      line: tagLoc.line,
      column: tagLoc.column,
      endLine: tagLoc.line,
    };

    if (parent === rootHolder && rootHolder.children.length >= 1) {
      parseErrors.push({
        code: "XML-MULTIPLE-ROOTS",
        severity: "blocker",
        category: "xml",
        line: tagLoc.line,
        column: tagLoc.column,
        message: `Multiple root elements detected ('<${qname}>'). XML allows only one top-level root element.`,
        suggestion: "Wrap all records inside a single <doi_batch> root element.",
      });
    }

    parent.children.push(node);
    parent.orderedContent.push({ type: "element", node });

    if (!selfClosing) {
      stack.push(node);
    }
  }

  while (stack.length > 1) {
    const unclosed = stack.pop();
    parseErrors.push({
      code: "XML-UNCLOSED-TAG",
      severity: "blocker",
      category: "xml",
      line: unclosed.line,
      column: unclosed.column,
      message: `Unclosed element '<${unclosed.qname}>' (opened at line ${unclosed.line}, column ${unclosed.column}).`,
      suggestion: `Add matching closing tag '</${unclosed.qname}>'.`,
    });
  }

  function finalizeNode(node) {
    node.directText = node.directTextParts.join("");
    node.hasNonWhitespaceText = node.directText.trim().length > 0;
    for (const ch of node.children) finalizeNode(ch);
    let full = "";
    for (const part of node.orderedContent) {
      full += part.type === "text" ? part.value : part.node.text;
    }
    node.text = full;
    delete node.directTextParts;
    delete node.orderedContent;
  }

  for (const r of rootHolder.children) finalizeNode(r);

  const root = rootHolder.children[0] || null;
  if (!root && parseErrors.length === 0) {
    parseErrors.push({
      code: "XML-NO-ROOT",
      severity: "blocker",
      category: "xml",
      line: 1,
      column: 1,
      message: "No root XML element found in document.",
      suggestion: "Provide a valid <doi_batch> root element.",
    });
  }

  return {
    wellFormed: parseErrors.length === 0 && Boolean(root),
    root,
    lines,
    hygieneIssues,
    parseErrors,
    hadBom: globalOffsetAdjust === 1,
  };
}
