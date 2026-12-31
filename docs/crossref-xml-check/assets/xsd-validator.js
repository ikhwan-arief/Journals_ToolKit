/**
 * Authentic W3C XSD 1.0 + Crossref 5.5.0 CRediT Assertion Validator
 * Operates over precompiled official Crossref XSD JSON grammars in browser and Node.js.
 * Developed by Ikhwan Arief (ikhwan[at]unand.ac.id).
 */

const XSI_NS = "http://www.w3.org/2001/XMLSchema-instance";
const XML_NS = "http://www.w3.org/XML/1998/namespace";

const OJS_ELEMENT_HINTS = {
  surname: "OJS -> Submission -> Publication -> Contributors -> Edit Author -> Family Name / Surname.",
  given_name: "OJS -> Submission -> Publication -> Contributors -> Edit Author -> Given Name.",
  ORCID: "OJS -> Submission -> Publication -> Contributors -> Edit Author -> ORCID iD (must use full https://orcid.org/... URL).",
  affiliation: "Crossref 5.3.0+ replaced <affiliation> with <affiliations><institution><institution_name>. Upgrade OJS Crossref Export Plugin or select schema 4.3.6/4.4.2.",
  affiliations: "OJS -> Submission -> Publication -> Contributors -> Affiliation (and ROR plugin if enabled).",
  issn: "OJS -> Settings -> Journal -> Masthead -> Print ISSN / Online ISSN.",
  full_title: "OJS -> Settings -> Journal -> Masthead -> Journal Title.",
  publication_date: "OJS -> Issues -> Edit Issue -> Issue Data (Date Published) & Submission -> Publication -> Issue -> Date Published.",
  doi_data: "OJS -> Settings -> Distribution -> DOIs & Submission -> Publication -> Identifiers.",
  pages: "OJS -> Submission -> Publication -> Issue -> Pages (e.g., 101-114).",
  depositor: "OJS -> Tools -> Import/Export -> Crossref XML Export Plugin -> Settings (Depositor Name & Email).",
  registrant: "OJS -> Settings -> Journal -> Masthead -> Publisher / Institution.",
};

const CROSSREF_ROLE_TYPES = new Set([
  "author",
  "editor",
  "chair",
  "reviewer",
  "review-assistant",
  "stats-reviewer",
  "reviewer-external",
  "reader",
  "translator",
  "corresponding-author",
  "other",
]);

const CREDIT_ROLE_TYPES = new Set([
  "conceptualization",
  "data-curation",
  "formal-analysis",
  "funding-acquisition",
  "investigation",
  "methodology",
  "project-administration",
  "resources",
  "software",
  "supervision",
  "validation",
  "visualization",
  "writing-original-draft",
  "writing-review-editing",
]);

export function detectSchemaInfo(root) {
  if (!root) {
    return {
      isCrossrefRoot: false,
      detectedVersion: null,
      rootNamespace: "",
      versionAttr: "",
      schemaLocationRaw: "",
      schemaLocationAttrName: "",
    };
  }

  const rootNamespace = root.namespaceURI || "";
  const versionAttr = root.attrMap?.version || "";

  let schemaLocationRaw = "";
  let schemaLocationAttrName = "";
  for (const a of root.attrs || []) {
    if (a.localName === "schemaLocation" && (a.namespaceURI === XSI_NS || a.prefix === "xsi")) {
      schemaLocationRaw = a.value;
      schemaLocationAttrName = a.name;
      break;
    }
  }

  let detectedVersion = null;
  const nsMatch = /^https?:\/\/www\.crossref\.org\/schema\/([0-9]+\.[0-9]+\.[0-9]+)$/.exec(rootNamespace);
  if (nsMatch) {
    detectedVersion = nsMatch[1];
  } else if (/^[0-9]+\.[0-9]+\.[0-9]+$/.test(versionAttr.trim())) {
    detectedVersion = versionAttr.trim();
  } else {
    const locMatch = /crossref([0-9]+\.[0-9]+\.[0-9]+)\.xsd/.exec(schemaLocationRaw);
    if (locMatch) detectedVersion = locMatch[1];
  }

  return {
    isCrossrefRoot: root.localName === "doi_batch",
    detectedVersion,
    rootNamespace,
    versionAttr,
    schemaLocationRaw,
    schemaLocationAttrName,
  };
}

function normalizeWhitespace(val, mode) {
  if (mode === "preserve") return val;
  if (mode === "replace") return val.replace(/[\t\r\n]/g, " ");
  return val.replace(/[\t\r\n ]+/g, " ").trim();
}

function translateXsdRegex(pattern) {
  // Anchor entire value per W3C XSD pattern semantics
  const safe = pattern
    .replace(/\\i/g, "[A-Za-z_:]")
    .replace(/\\c/g, "[A-Za-z0-9._:-]");
  return new RegExp(`^(?:${safe})$`, "u");
}

function validateBuiltinXsdType(builtin, rawValue) {
  const collapsed = normalizeWhitespace(rawValue, "collapse");
  switch (builtin) {
    case "xsd:string":
    case "xsd:anySimpleType":
    case "xsd:anyType":
      return { ok: true, normalized: rawValue };
    case "xsd:normalizedString":
      return { ok: true, normalized: normalizeWhitespace(rawValue, "replace") };
    case "xsd:token":
      return { ok: true, normalized: collapsed };
    case "xsd:boolean":
      return {
        ok: /^(true|false|1|0)$/.test(collapsed),
        normalized: collapsed,
        reason: "must be a boolean ('true', 'false', '1', or '0')",
      };
    case "xsd:integer":
      return {
        ok: /^[+-]?[0-9]+$/.test(collapsed),
        normalized: collapsed,
        numeric: Number(collapsed),
        reason: "must be an integer",
      };
    case "xsd:positiveInteger":
      return {
        ok: /^\+?[0-9]+$/.test(collapsed) && BigInt(collapsed) > 0n,
        normalized: collapsed,
        numeric: Number(collapsed),
        reason: "must be a positive integer (>= 1)",
      };
    case "xsd:nonNegativeInteger":
    case "xsd:unsignedLong":
    case "xsd:unsignedInt":
    case "xsd:unsignedShort":
      return {
        ok: /^\+?[0-9]+$/.test(collapsed) && BigInt(collapsed) >= 0n,
        normalized: collapsed,
        numeric: Number(collapsed),
        reason: "must be a non-negative integer (>= 0)",
      };
    case "xsd:int":
    case "xsd:long":
    case "xsd:short":
    case "xsd:byte":
      return {
        ok: /^[+-]?[0-9]+$/.test(collapsed),
        normalized: collapsed,
        numeric: Number(collapsed),
        reason: "must be a whole number",
      };
    case "xsd:decimal":
    case "xsd:float":
    case "xsd:double":
      return {
        ok: /^[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(collapsed),
        normalized: collapsed,
        numeric: Number(collapsed),
        reason: "must be a valid number",
      };
    case "xsd:anyURI":
      return {
        ok: !/\s/.test(collapsed),
        normalized: collapsed,
        reason: "must be a valid URI without unencoded spaces",
      };
    case "xsd:date":
      return {
        ok: /^-?[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])(?:Z|[+-][0-9]{2}:[0-9]{2})?$/.test(collapsed),
        normalized: collapsed,
        reason: "must match ISO date format YYYY-MM-DD",
      };
    case "xsd:dateTime":
      return {
        ok: /^-?[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?(?:Z|[+-][0-9]{2}:[0-9]{2})?$/.test(collapsed),
        normalized: collapsed,
        reason: "must match ISO dateTime format YYYY-MM-DDThh:mm:ss",
      };
    case "xsd:gYear":
      return {
        ok: /^-?[0-9]{4}(?:Z|[+-][0-9]{2}:[0-9]{2})?$/.test(collapsed),
        normalized: collapsed,
        reason: "must be a 4-digit year (YYYY)",
      };
    case "xsd:gYearMonth":
      return {
        ok: /^-?[0-9]{4}-(0[1-9]|1[0-2])(?:Z|[+-][0-9]{2}:[0-9]{2})?$/.test(collapsed),
        normalized: collapsed,
        reason: "must match YYYY-MM",
      };
    case "xsd:NMTOKEN":
      return {
        ok: /^[A-Za-z0-9._:-]+$/.test(collapsed),
        normalized: collapsed,
        reason: "must be a valid XML NMTOKEN",
      };
    case "xsd:NMTOKENS":
    case "xsd:IDREFS":
      return {
        ok: collapsed.length > 0 && collapsed.split(" ").every((t) => /^[A-Za-z0-9._:-]+$/.test(t)),
        normalized: collapsed,
        reason: "must be space-separated XML tokens",
      };
    case "xsd:Name":
    case "xsd:NCName":
    case "xsd:ID":
    case "xsd:IDREF":
      return {
        ok: /^[A-Za-z_][A-Za-z0-9._-]*$/.test(collapsed),
        normalized: collapsed,
        reason: "must be a valid XML identifier (starts with letter/underscore, no spaces)",
      };
    case "xsd:language":
      return {
        ok: /^[a-zA-Z]{1,8}(-[a-zA-Z0-9]{1,8})*$/.test(collapsed),
        normalized: collapsed,
        reason: "must be a valid language tag (e.g., 'en', 'id')",
      };
    default:
      return { ok: true, normalized: rawValue };
  }
}

function getEffectiveWhiteSpaceMode(st, grammar, seen = new Set()) {
  if (!st) return "preserve";
  if (st.facets?.whiteSpace) return st.facets.whiteSpace;
  if (st.inlineBase) return getEffectiveWhiteSpaceMode(st.inlineBase, grammar, seen);
  if (st.base) {
    if (st.base === "xsd:string") return "preserve";
    if (st.base === "xsd:normalizedString") return "replace";
    if (st.base.startsWith("xsd:")) return "collapse";
    if (!seen.has(st.base) && grammar.simpleTypes[st.base]) {
      const next = new Set(seen);
      next.add(st.base);
      return getEffectiveWhiteSpaceMode(grammar.simpleTypes[st.base], grammar, next);
    }
  }
  return "preserve";
}

function validateSimpleTypeObj(st, rawValue, grammar, regexCache, seen = new Set()) {
  if (!st) return { ok: true };

  if (st.kind === "union") {
    const members = [
      ...(st.memberTypes || []).map((t) => (t.startsWith("xsd:") ? { kind: "builtin", name: t } : grammar.simpleTypes[t])),
      ...(st.inlineMemberTypes || []),
    ].filter(Boolean);
    for (const m of members) {
      const res =
        m.kind === "builtin"
          ? validateBuiltinXsdType(m.name, rawValue)
          : validateSimpleTypeObj(m, rawValue, grammar, regexCache, seen);
      if (res.ok) return { ok: true };
    }
    return { ok: false, reason: `value '${rawValue}' does not match any allowed union format` };
  }

  if (st.kind === "list") {
    const collapsed = normalizeWhitespace(rawValue, "collapse");
    if (!collapsed) return { ok: true };
    const items = collapsed.split(" ");
    for (const item of items) {
      if (st.inlineItemType) {
        const r = validateSimpleTypeObj(st.inlineItemType, item, grammar, regexCache, seen);
        if (!r.ok) return r;
      } else if (st.itemType) {
        const r = validateSimpleTypeRef(st.itemType, item, grammar, regexCache, seen);
        if (!r.ok) return r;
      }
    }
    return { ok: true };
  }

  // kind === "restriction"
  let baseCheck = { ok: true, normalized: rawValue };
  if (st.inlineBase) {
    baseCheck = validateSimpleTypeObj(st.inlineBase, rawValue, grammar, regexCache, seen);
  } else if (st.base) {
    baseCheck = validateSimpleTypeRef(st.base, rawValue, grammar, regexCache, seen);
  }
  if (!baseCheck.ok) return baseCheck;

  const facets = st.facets;
  if (!facets) return { ok: true };

  const wsMode = getEffectiveWhiteSpaceMode(st, grammar);
  const val = normalizeWhitespace(rawValue, wsMode);

  if (facets.enumeration && !facets.enumeration.includes(val)) {
    const preview = facets.enumeration.slice(0, 10).map((v) => `'${v}'`).join(", ");
    const suffix = facets.enumeration.length > 10 ? ` (or ${facets.enumeration.length - 10} more)` : "";
    return {
      ok: false,
      reason: `value '${val}' is not in allowed values: ${preview}${suffix}`,
    };
  }

  if (facets.pattern && facets.pattern.length > 0) {
    // In W3C XSD, multiple <xsd:pattern> elements in the SAME restriction step are OR'ed together
    let matchedAny = false;
    for (const pat of facets.pattern) {
      let rx = regexCache.get(pat);
      if (!rx) {
        try {
          rx = translateXsdRegex(pat);
        } catch {
          rx = /^[\s\S]*$/;
        }
        regexCache.set(pat, rx);
      }
      if (rx.test(val)) {
        matchedAny = true;
        break;
      }
    }
    if (!matchedAny) {
      return {
        ok: false,
        reason: `value '${val}' does not match required XSD pattern (${facets.pattern[0]})`,
      };
    }
  }

  const charLen = Array.from(val).length;
  if (facets.length !== undefined && charLen !== facets.length) {
    return { ok: false, reason: `length is ${charLen}, required exact length ${facets.length}` };
  }
  if (facets.minLength !== undefined && charLen < facets.minLength) {
    return { ok: false, reason: `length is ${charLen}, minimum required length is ${facets.minLength}` };
  }
  if (facets.maxLength !== undefined && charLen > facets.maxLength) {
    return { ok: false, reason: `length is ${charLen}, maximum allowed length is ${facets.maxLength}` };
  }

  if (
    facets.minInclusive !== undefined ||
    facets.maxInclusive !== undefined ||
    facets.minExclusive !== undefined ||
    facets.maxExclusive !== undefined
  ) {
    const num = Number(val);
    if (!Number.isNaN(num)) {
      if (facets.minInclusive !== undefined && num < Number(facets.minInclusive)) {
        return { ok: false, reason: `value ${val} is below minimum ${facets.minInclusive}` };
      }
      if (facets.maxInclusive !== undefined && num > Number(facets.maxInclusive)) {
        return { ok: false, reason: `value ${val} exceeds maximum ${facets.maxInclusive}` };
      }
      if (facets.minExclusive !== undefined && num <= Number(facets.minExclusive)) {
        return { ok: false, reason: `value ${val} must be greater than ${facets.minExclusive}` };
      }
      if (facets.maxExclusive !== undefined && num >= Number(facets.maxExclusive)) {
        return { ok: false, reason: `value ${val} must be less than ${facets.maxExclusive}` };
      }
    }
  }

  if (facets.totalDigits !== undefined) {
    const digitsOnly = val.replace(/^[+-]/, "").replace(".", "").replace(/^0+/, "") || "0";
    if (/^[0-9]+$/.test(digitsOnly) && digitsOnly.length > facets.totalDigits) {
      return { ok: false, reason: `value ${val} exceeds ${facets.totalDigits} total digits` };
    }
  }

  return { ok: true };
}

function validateSimpleTypeRef(typeRef, rawValue, grammar, regexCache, seen = new Set()) {
  if (!typeRef) return { ok: true };
  if (typeRef.startsWith("xsd:")) {
    return validateBuiltinXsdType(typeRef, rawValue);
  }
  if (seen.has(typeRef)) return { ok: true };
  const st = grammar.simpleTypes[typeRef];
  if (!st) return { ok: true };
  const nextSeen = new Set(seen);
  nextSeen.add(typeRef);
  return validateSimpleTypeObj(st, rawValue, grammar, regexCache, nextSeen);
}

function elemKey(ns, localName) {
  return ns ? `{${ns}}${localName}` : localName;
}

function formatElemKey(key, defaultNs) {
  const m = /^\{([^}]+)\}(.+)$/.exec(key);
  if (!m) return `<${key}>`;
  const [, ns, local] = m;
  if (ns === defaultNs) return `<${local}>`;
  if (ns === "http://www.ncbi.nlm.nih.gov/JATS1") return `<jats:${local}>`;
  if (ns === "http://www.crossref.org/AccessIndicators.xsd") return `<ai:${local}>`;
  if (ns === "http://www.crossref.org/fundref.xsd") return `<fr:${local}>`;
  if (ns === "http://www.crossref.org/relations.xsd") return `<rel:${local}>`;
  if (ns === "http://www.crossref.org/clinicaltrials.xsd") return `<ct:${local}>`;
  if (ns === "http://www.w3.org/1998/Math/MathML") return `<mml:${local}>`;
  return `<${local}>`;
}

function collectAllowedElementsInParticle(p, grammar, out = new Set(), seenGroups = new Set()) {
  if (!p) return out;
  if (p.kind === "element" && p.ref) {
    out.add(p.ref);
  } else if (p.kind === "localElement" && p.decl) {
    out.add(elemKey(p.decl.ns, p.decl.name));
  } else if (p.kind === "groupRef" && p.ref && !seenGroups.has(p.ref)) {
    seenGroups.add(p.ref);
    collectAllowedElementsInParticle(grammar.groups[p.ref], grammar, out, seenGroups);
  } else if (p.items) {
    for (const it of p.items) collectAllowedElementsInParticle(it, grammar, out, seenGroups);
  }
  return out;
}

function anyMatchesNamespace(anyParticle, childNs) {
  const spec = (anyParticle.namespace || "##any").trim();
  if (spec === "##any") return true;
  if (spec === "##other") {
    return Boolean(childNs) && childNs !== anyParticle.targetNs;
  }
  const tokens = spec.split(/\s+/);
  for (const tok of tokens) {
    if (tok === "##targetNamespace" && childNs === anyParticle.targetNs) return true;
    if (tok === "##local" && !childNs) return true;
    if (tok === childNs) return true;
  }
  return false;
}

function evaluateAssertions(node, assertions, issues) {
  for (const assertion of assertions) {
    const testExpr = assertion.test;
    if (testExpr.includes("exists(@contributor_role)") && testExpr.includes("exists(*:role)")) {
      const hasAttrRole = Object.prototype.hasOwnProperty.call(node.attrMap, "contributor_role");
      const hasChildRole = node.children.some((c) => c.localName === "role");
      if (!hasAttrRole && !hasChildRole) {
        issues.push({
          code: "XSD-ASSERTION-FAILED",
          severity: "blocker",
          category: "xsd",
          line: node.line,
          column: node.column,
          element: node.qname,
          message: `Element '<${node.qname}>' in Crossref 5.5.0 must provide either a 'contributor_role' attribute or at least one '<role>' child element.`,
          suggestion: `Add contributor_role="author" to '<${node.qname}>' or insert a '<role>' child element.`,
          ojsHint: OJS_ELEMENT_HINTS.surname,
        });
      }
    } else if (testExpr.includes("not(@vocab='crossref')")) {
      const vocab = node.attrMap.vocab || "credit";
      const roleType = node.attrMap.type || "";
      if (vocab === "crossref" && !CROSSREF_ROLE_TYPES.has(roleType)) {
        issues.push({
          code: "XSD-ASSERTION-FAILED",
          severity: "blocker",
          category: "xsd",
          line: node.line,
          column: node.column,
          element: node.qname,
          message: `Invalid role type '${roleType}' for vocab="crossref". Allowed Crossref role types: ${Array.from(CROSSREF_ROLE_TYPES).join(", ")}.`,
          suggestion: `Use a valid Crossref role type (e.g., 'author', 'editor') or switch vocab="credit" for CRediT roles.`,
        });
      }
    } else if (testExpr.includes("not(@vocab='credit')")) {
      const vocab = node.attrMap.vocab || "credit";
      const roleType = node.attrMap.type || "";
      if (vocab === "credit" && !CREDIT_ROLE_TYPES.has(roleType)) {
        issues.push({
          code: "XSD-ASSERTION-FAILED",
          severity: "blocker",
          category: "xsd",
          line: node.line,
          column: node.column,
          element: node.qname,
          message: `Invalid role type '${roleType}' for vocab="credit". Allowed CRediT role types: ${Array.from(CREDIT_ROLE_TYPES).join(", ")}.`,
          suggestion: `Use one of the 14 CRediT role slugs (e.g., 'conceptualization', 'writing-original-draft') or set vocab="crossref".`,
        });
      }
    }
  }
}

export function validateAgainstXsd(parsedDoc, grammar) {
  const issues = [];
  const regexCache = new Map();

  if (!parsedDoc || !parsedDoc.root) {
    return {
      valid: false,
      schemaVersion: grammar?.version || null,
      issues: [
        {
          code: "XSD-NO-ROOT",
          severity: "blocker",
          category: "xsd",
          line: 1,
          column: 1,
          message: "Cannot run XSD schema validation because no root XML element could be parsed.",
          suggestion: "Fix XML syntax errors first.",
        },
      ],
    };
  }

  const root = parsedDoc.root;
  const rootKey = elemKey(root.namespaceURI, root.localName);

  if (rootKey !== grammar.rootElement) {
    const expectedLabel = formatElemKey(grammar.rootElement, grammar.targetNamespace);
    issues.push({
      code: "XSD-ROOT-ELEMENT",
      severity: "blocker",
      category: "xsd",
      line: root.line,
      column: root.column,
      element: root.qname,
      message:
        root.localName === "doi_batch"
          ? `Root '<doi_batch>' namespace '${root.namespaceURI || "(none)"}' does not match target schema Crossref ${grammar.version} ('${grammar.targetNamespace}').`
          : `Expected Crossref root element ${expectedLabel} in namespace '${grammar.targetNamespace}', but found '<${root.qname}>' ('${root.namespaceURI || "no namespace"}').`,
      suggestion:
        root.localName === "doi_batch"
          ? `Update xmlns="${grammar.targetNamespace}" and version="${grammar.version}" on <doi_batch>, or select the matching schema version.`
          : "Upload a Crossref <doi_batch> deposit XML file (not an OAI-PMH feed or JATS standalone article).",
    });
    return {
      valid: false,
      schemaVersion: grammar.version,
      issues,
    };
  }

  function recordExpected(expectedMap, idx, keyOrLabel) {
    let set = expectedMap.get(idx);
    if (!set) {
      set = new Set();
      expectedMap.set(idx, set);
    }
    set.add(keyOrLabel);
  }

  /**
   * Matches particle `p` against `children` starting at `startIdx`.
   * Returns Set<number> of valid end indices.
   */
  function matchParticle(p, children, startIdx, localBindMap, expectedMap, groupCallStack = new Set()) {
    if (!p) return new Set([startIdx]);
    const min = p.min ?? 1;
    const max = p.max === "unbounded" ? Infinity : (p.max ?? 1);

    if (max === 0) return new Set([startIdx]);

    const results = new Set();
    if (min === 0) results.add(startIdx);

    let frontier = new Set([startIdx]);
    let occ = 0;

    while (frontier.size > 0 && occ < max) {
      occ++;
      const nextFrontier = new Set();
      for (const idx of frontier) {
        const stepEnds = matchParticleOnce(p, children, idx, localBindMap, expectedMap, groupCallStack);
        for (const endIdx of stepEnds) {
          if (occ >= min) results.add(endIdx);
          // Prevent infinite zero-width loops once minimum occurrence count is satisfied
          if (endIdx > idx || occ < min) {
            nextFrontier.add(endIdx);
          }
        }
      }
      frontier = nextFrontier;
      // Safety cap if optional empty group still hasn't advanced
      if (occ >= min && Array.from(frontier).every((x) => results.has(x) && x === startIdx)) {
        break;
      }
    }

    return results;
  }

  function matchParticleOnce(p, children, idx, localBindMap, expectedMap, groupCallStack) {
    if (p.kind === "element") {
      if (idx < children.length) {
        const child = children[idx];
        const cKey = elemKey(child.namespaceURI, child.localName);
        if (cKey === p.ref) {
          return new Set([idx + 1]);
        }
      }
      recordExpected(expectedMap, idx, p.ref);
      return new Set();
    }

    if (p.kind === "localElement") {
      const targetKey = elemKey(p.decl.ns, p.decl.name);
      if (idx < children.length) {
        const child = children[idx];
        const cKey = elemKey(child.namespaceURI, child.localName);
        if (cKey === targetKey) {
          localBindMap.set(idx, p.decl);
          return new Set([idx + 1]);
        }
      }
      recordExpected(expectedMap, idx, targetKey);
      return new Set();
    }

    if (p.kind === "any") {
      if (idx < children.length) {
        const child = children[idx];
        if (anyMatchesNamespace(p, child.namespaceURI)) {
          localBindMap.set(idx, { __any: p.processContents || "strict" });
          return new Set([idx + 1]);
        }
      }
      recordExpected(expectedMap, idx, `any(${p.namespace || "##any"})`);
      return new Set();
    }

    if (p.kind === "groupRef") {
      const callKey = `${p.ref}@${idx}`;
      if (groupCallStack.has(callKey)) return new Set();
      const grp = grammar.groups[p.ref];
      if (!grp) return new Set([idx]);
      const nextStack = new Set(groupCallStack);
      nextStack.add(callKey);
      return matchParticle(grp, children, idx, localBindMap, expectedMap, nextStack);
    }

    if (p.kind === "sequence") {
      let current = new Set([idx]);
      for (const item of p.items || []) {
        const next = new Set();
        for (const pos of current) {
          const itemEnds = matchParticle(item, children, pos, localBindMap, expectedMap, groupCallStack);
          for (const e of itemEnds) next.add(e);
        }
        current = next;
        if (current.size === 0) break;
      }
      return current;
    }

    if (p.kind === "choice") {
      const out = new Set();
      for (const item of p.items || []) {
        const itemEnds = matchParticle(item, children, idx, localBindMap, expectedMap, groupCallStack);
        for (const e of itemEnds) out.add(e);
      }
      return out;
    }

    if (p.kind === "all") {
      // In W3C XSD 1.0, <xsd:all> items are individual elements with minOccurs in {0,1} and maxOccurs=1 in any order
      const items = p.items || [];
      const counts = new Map();
      const allowedByKey = new Map();
      for (const it of items) {
        const key = it.kind === "element" ? it.ref : it.decl ? elemKey(it.decl.ns, it.decl.name) : null;
        if (key) allowedByKey.set(key, it);
      }
      let cur = idx;
      while (cur < children.length) {
        const cKey = elemKey(children[cur].namespaceURI, children[cur].localName);
        const spec = allowedByKey.get(cKey);
        if (!spec || (counts.get(cKey) || 0) >= 1) break;
        counts.set(cKey, 1);
        if (spec.kind === "localElement") localBindMap.set(cur, spec.decl);
        cur++;
      }
      for (const [key, spec] of allowedByKey.entries()) {
        if ((spec.min ?? 1) >= 1 && !counts.get(key)) {
          recordExpected(expectedMap, cur, key);
          return new Set();
        }
      }
      return new Set([cur]);
    }

    return new Set([idx]);
  }

  function validateElementNode(node, decl) {
    if (!decl) return;

    // Resolve complexType or simpleType
    let ct = decl.inlineType || null;
    let st = decl.inlineSimpleType || null;
    let stRef = null;

    if (!ct && !st && decl.type) {
      if (decl.type === "xsd:anyType") {
        for (const ch of node.children) {
          const chKey = elemKey(ch.namespaceURI, ch.localName);
          if (grammar.elements[chKey]) validateElementNode(ch, grammar.elements[chKey]);
        }
        return;
      }
      if (decl.type.startsWith("xsd:") || grammar.simpleTypes[decl.type]) {
        stRef = decl.type;
      } else if (grammar.complexTypes[decl.type]) {
        ct = grammar.complexTypes[decl.type];
      }
    }

    // Check fixed element value if specified
    if (decl.fixed !== undefined) {
      const collapsed = normalizeWhitespace(node.text, "collapse");
      if (collapsed !== decl.fixed) {
        issues.push({
          code: "XSD-FIXED-ELEMENT-VALUE",
          severity: "blocker",
          category: "xsd",
          line: node.line,
          column: node.column,
          element: node.qname,
          message: `Element '<${node.qname}>' must have fixed value '${decl.fixed}', found '${collapsed}'.`,
          suggestion: `Set '<${node.qname}>${decl.fixed}</${node.qname}>'.`,
        });
      }
    }

    // Simple-typed element (no complexType)
    if (!ct) {
      if (node.children.length > 0) {
        issues.push({
          code: "XSD-NO-CHILD-ELEMENTS",
          severity: "blocker",
          category: "xsd",
          line: node.children[0].line,
          column: node.children[0].column,
          element: node.qname,
          message: `Element '<${node.qname}>' expects text content only, but found child element '<${node.children[0].qname}>'.`,
          suggestion: `Remove '<${node.children[0].qname}>' from inside '<${node.qname}>'.`,
        });
      }
      for (const a of node.attrs) {
        if (a.namespaceURI === XSI_NS) continue;
        issues.push({
          code: "XSD-UNEXPECTED-ATTRIBUTE",
          severity: "blocker",
          category: "xsd",
          line: a.line,
          column: a.column,
          element: node.qname,
          message: `Attribute '${a.name}' is not allowed on simple element '<${node.qname}>'.`,
          suggestion: `Remove attribute '${a.name}' from '<${node.qname}>'.`,
        });
      }
      const valCheck = st
        ? validateSimpleTypeObj(st, node.directText, grammar, regexCache)
        : validateSimpleTypeRef(stRef, node.directText, grammar, regexCache);
      if (!valCheck.ok) {
        issues.push({
          code: "XSD-SIMPLE-TYPE-VALUE",
          severity: "blocker",
          category: "xsd",
          line: node.line,
          column: node.column,
          element: node.qname,
          message: `Invalid value for '<${node.qname}>': ${valCheck.reason}.`,
          suggestion: decl.doc || `Provide a valid value conforming to Crossref ${grammar.version} schema rules.`,
          ojsHint: OJS_ELEMENT_HINTS[node.localName] || undefined,
        });
      }
      return;
    }

    // Validate attributes on complexType
    const allowedAttrMap = new Map();
    for (const aSpec of ct.attributes || []) {
      allowedAttrMap.set(elemKey(aSpec.ns || "", aSpec.name), aSpec);
    }

    const presentAttrKeys = new Set();
    for (const a of node.attrs) {
      if (a.namespaceURI === XSI_NS) continue;
      const aKey = elemKey(a.namespaceURI || "", a.localName);
      presentAttrKeys.add(aKey);
      const spec = allowedAttrMap.get(aKey);
      if (!spec) {
        // xml:lang is broadly accepted on JATS/xml-aware containers when anyAttribute or xml namespace is used
        if (ct.anyAttribute || (a.namespaceURI === XML_NS && a.localName === "lang")) continue;
        issues.push({
          code: "XSD-UNEXPECTED-ATTRIBUTE",
          severity: "blocker",
          category: "xsd",
          line: a.line,
          column: a.column,
          element: node.qname,
          message: `Attribute '${a.name}' is not allowed on element '<${node.qname}>'.`,
          suggestion:
            allowedAttrMap.size > 0
              ? `Allowed attributes on '<${node.qname}>': ${Array.from(allowedAttrMap.values())
                  .map((x) => x.name)
                  .join(", ")}.`
              : `Remove attribute '${a.name}' from '<${node.qname}>'.`,
        });
        continue;
      }

      if (spec.fixed !== undefined && a.value !== spec.fixed) {
        issues.push({
          code: "XSD-FIXED-ATTRIBUTE",
          severity: "blocker",
          category: "xsd",
          line: a.line,
          column: a.column,
          element: node.qname,
          message: `Attribute '${a.name}' on '<${node.qname}>' must equal '${spec.fixed}', found '${a.value}'.`,
          suggestion: `Change ${a.name}="${a.value}" to ${a.name}="${spec.fixed}".`,
        });
      }

      const attrTypeRes = spec.inlineSimpleType
        ? validateSimpleTypeObj(spec.inlineSimpleType, a.value, grammar, regexCache)
        : validateSimpleTypeRef(spec.type, a.value, grammar, regexCache);
      if (!attrTypeRes.ok) {
        issues.push({
          code: "XSD-ATTRIBUTE-VALUE",
          severity: "blocker",
          category: "xsd",
          line: a.line,
          column: a.column,
          element: node.qname,
          message: `Invalid attribute ${a.name}="${a.value}" on '<${node.qname}>': ${attrTypeRes.reason}.`,
          suggestion: `Update '${a.name}' on '<${node.qname}>' to an allowed schema value.`,
        });
      }
    }

    for (const [aKey, spec] of allowedAttrMap.entries()) {
      if (spec.use === "required" && !presentAttrKeys.has(aKey)) {
        issues.push({
          code: "XSD-MISSING-ATTRIBUTE",
          severity: "blocker",
          category: "xsd",
          line: node.line,
          column: node.column,
          element: node.qname,
          message: `Missing required attribute '${spec.name}' on element '<${node.qname}>'.`,
          suggestion: `Add ${spec.name}="..." to '<${node.qname}>'.`,
        });
      }
    }

    // Evaluate XSD 1.1 assertions (Crossref 5.5.0 CRediT rules)
    if (ct.assertions && ct.assertions.length > 0) {
      evaluateAssertions(node, ct.assertions, issues);
    }

    // Content validation
    if (ct.contentKind === "simple") {
      if (node.children.length > 0) {
        issues.push({
          code: "XSD-NO-CHILD-ELEMENTS",
          severity: "blocker",
          category: "xsd",
          line: node.children[0].line,
          column: node.children[0].column,
          element: node.qname,
          message: `Element '<${node.qname}>' allows text only, not child element '<${node.children[0].qname}>'.`,
          suggestion: `Remove '<${node.children[0].qname}>' from inside '<${node.qname}>'.`,
        });
      }
      const scRes = ct.inlineSimpleType
        ? validateSimpleTypeObj(ct.inlineSimpleType, node.directText, grammar, regexCache)
        : validateSimpleTypeRef(ct.simpleBase, node.directText, grammar, regexCache);
      if (!scRes.ok) {
        issues.push({
          code: "XSD-SIMPLE-CONTENT-VALUE",
          severity: "blocker",
          category: "xsd",
          line: node.line,
          column: node.column,
          element: node.qname,
          message: `Invalid text value in '<${node.qname}>': ${scRes.reason}.`,
          suggestion: ct.doc || decl.doc || `Fix the value inside '<${node.qname}>'.`,
          ojsHint: OJS_ELEMENT_HINTS[node.localName] || undefined,
        });
      }
      return;
    }

    if (ct.contentKind === "empty") {
      if (node.children.length > 0) {
        issues.push({
          code: "XSD-EMPTY-ELEMENT-CHILDREN",
          severity: "blocker",
          category: "xsd",
          line: node.children[0].line,
          column: node.children[0].column,
          element: node.qname,
          message: `Element '<${node.qname}>' must be empty, but contains child '<${node.children[0].qname}>'.`,
          suggestion: `Make '<${node.qname}/>' an empty element.`,
        });
      }
      if (!ct.mixed && node.hasNonWhitespaceText) {
        issues.push({
          code: "XSD-UNEXPECTED-TEXT",
          severity: "blocker",
          category: "xsd",
          line: node.line,
          column: node.column,
          element: node.qname,
          message: `Element '<${node.qname}>' must be empty and cannot contain text.`,
          suggestion: `Remove text content inside '<${node.qname}>'.`,
        });
      }
      return;
    }

    // contentKind === "elements"
    if (!ct.mixed && node.hasNonWhitespaceText) {
      issues.push({
        code: "XSD-TEXT-IN-ELEMENT-ONLY",
        severity: "blocker",
        category: "xsd",
        line: node.line,
        column: node.column,
        element: node.qname,
        message: `Element '<${node.qname}>' only permits child elements, not direct text ('${node.directText.trim().slice(0, 40)}').`,
        suggestion: `Wrap text inside the appropriate child element of '<${node.qname}>'.`,
      });
    }

    const localBindMap = new Map();
    const expectedMap = new Map();
    const validEnds = matchParticle(ct.particle, node.children, 0, localBindMap, expectedMap);

    if (!validEnds.has(node.children.length)) {
      let furthestIdx = 0;
      for (const k of expectedMap.keys()) {
        if (k > furthestIdx) furthestIdx = k;
      }
      for (const e of validEnds) {
        if (e > furthestIdx && e <= node.children.length) furthestIdx = e;
      }

      const expectedRaw = Array.from(expectedMap.get(furthestIdx) || []);
      const expectedFormatted = expectedRaw
        .slice(0, 8)
        .map((k) => (k.startsWith("any(") ? k : formatElemKey(k, grammar.targetNamespace)));
      const expectedSummary =
        expectedFormatted.length > 0
          ? `Expected ${expectedFormatted.length > 1 ? "one of " : ""}${expectedFormatted.join(", ")}${
              expectedRaw.length > 8 ? ", ..." : ""
            }.`
          : "";

      if (furthestIdx < node.children.length) {
        const offending = node.children[furthestIdx];
        const offKey = elemKey(offending.namespaceURI, offending.localName);
        const allAllowed = collectAllowedElementsInParticle(ct.particle, grammar);
        const isOrderIssue = allAllowed.has(offKey);

        let hint = OJS_ELEMENT_HINTS[offending.localName] || OJS_ELEMENT_HINTS[node.localName];
        if (offending.localName === "affiliation" && grammar.version.startsWith("5.")) {
          hint = OJS_ELEMENT_HINTS.affiliation;
        }

        issues.push({
          code: isOrderIssue ? "XSD-ELEMENT-ORDER" : "XSD-UNEXPECTED-ELEMENT",
          severity: "blocker",
          category: "xsd",
          line: offending.line,
          column: offending.column,
          element: offending.qname,
          parentElement: node.qname,
          message: isOrderIssue
            ? `Element '<${offending.qname}>' is out of sequence (or exceeds allowed occurrences) inside '<${node.qname}>'. ${expectedSummary}`.trim()
            : `Element '<${offending.qname}>' is not permitted inside '<${node.qname}>' in Crossref ${grammar.version}. ${expectedSummary}`.trim(),
          suggestion: isOrderIssue
            ? `Reorder child elements of '<${node.qname}>' so ${expectedFormatted.join(" / ") || "required preceding elements"} appear before '<${offending.qname}>'.`
            : offending.localName === "affiliation" && grammar.version.startsWith("5.")
            ? "Replace <affiliation>Text</affiliation> with <affiliations><institution><institution_name>Text</institution_name></institution></affiliations>."
            : `Remove '<${offending.qname}>' or replace it with a valid child of '<${node.qname}>'.`,
          ...(hint ? { ojsHint: hint } : {}),
        });
      } else {
        const firstMissingLocal = expectedRaw[0]?.replace(/^\{[^}]+\}/, "") || "";
        const hint = OJS_ELEMENT_HINTS[firstMissingLocal] || OJS_ELEMENT_HINTS[node.localName];
        issues.push({
          code: "XSD-MISSING-CHILD",
          severity: "blocker",
          category: "xsd",
          line: node.endLine || node.line,
          column: node.column,
          element: node.qname,
          message: `Incomplete content inside '<${node.qname}>': missing required child element. ${expectedSummary}`.trim(),
          suggestion: `Add ${expectedFormatted.join(" or ") || "the required child element"} inside '<${node.qname}>'.`,
          ...(hint ? { ojsHint: hint } : {}),
        });
      }
    }

    // Recursively validate every child element whose global/local declaration is known
    for (let idx = 0; idx < node.children.length; idx++) {
      const ch = node.children[idx];
      const bound = localBindMap.get(idx);
      if (bound && bound.__any === "skip") continue;
      if (bound && !bound.__any) {
        validateElementNode(ch, bound);
        continue;
      }
      const chKey = elemKey(ch.namespaceURI, ch.localName);
      const globalDecl = grammar.elements[chKey];
      if (globalDecl) {
        validateElementNode(ch, globalDecl);
      } else if (bound && bound.__any === "strict") {
        issues.push({
          code: "XSD-STRICT-ANY-UNRESOLVED",
          severity: "blocker",
          category: "xsd",
          line: ch.line,
          column: ch.column,
          element: ch.qname,
          message: `Unrecognized wildcard element '<${ch.qname}>' in namespace '${ch.namespaceURI}'.`,
          suggestion: `Verify namespace and tag spelling for '<${ch.qname}>'.`,
        });
      }
    }
  }

  validateElementNode(root, grammar.elements[rootKey]);

  return {
    valid: issues.length === 0,
    schemaVersion: grammar.version,
    issues,
  };
}
