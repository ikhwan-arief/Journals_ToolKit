/**
 * Crossref Participation Report Metadata Quality & Enrichment Scorer
 * Evaluates batch and per-record completeness across 8 Crossref metadata dimensions.
 * Developed by Ikhwan Arief (ikhwan[at]unand.ac.id).
 */

const DIMENSIONS = [
  {
    id: "abstracts",
    label: "Abstracts (JATS)",
    weight: 20,
    check: (rec) => rec.hasAbstract,
    code: "ENR-MISSING-ABSTRACT",
    message: (rec) => `Record #${rec.index} ('${rec.title.slice(0, 60)}') has no <jats:abstract> metadata.`,
    suggestion: "Include <jats:abstract><jats:p>...</jats:p></jats:abstract> to boost discoverability in Crossref, OpenAlex, and Scopus/DOAJ harvesters.",
    ojsHint: "OJS -> Submission -> Publication -> Title & Abstract (ensure abstract is filled before Crossref export).",
  },
  {
    id: "orcids",
    label: "Author ORCID iDs",
    weight: 18,
    check: (rec) => rec.contributorCount > 0 && rec.orcidCount > 0,
    ratio: (rec) => (rec.contributorCount > 0 ? rec.orcidCount / rec.contributorCount : 0),
    code: "ENR-MISSING-ORCID",
    message: (rec) => `Record #${rec.index} ('${rec.title.slice(0, 60)}') has 0 authenticated author <ORCID> identifiers.`,
    suggestion: "Collect authenticated https://orcid.org/... identifiers for contributors.",
    ojsHint: "OJS -> Settings -> Workflow -> ORCID Profile Plugin (or Contributors -> Edit Author -> ORCID iD).",
  },
  {
    id: "licenses",
    label: "License URLs (Open Access)",
    weight: 16,
    check: (rec) => rec.hasLicense,
    code: "ENR-MISSING-LICENSE",
    message: (rec) => `Record #${rec.index} ('${rec.title.slice(0, 60)}') is missing <ai:license_ref> license metadata.`,
    suggestion: "Deposit <ai:program name=\"AccessIndicators\"><ai:license_ref>https://creativecommons.org/licenses/...</ai:license_ref></ai:program>.",
    ojsHint: "OJS -> Settings -> Distribution -> License -> Copyright & License URL.",
  },
  {
    id: "references",
    label: "References (<citation_list>)",
    weight: 18,
    check: (rec) => rec.hasReferences,
    code: "ENR-MISSING-REFERENCES",
    message: (rec) => `Record #${rec.index} ('${rec.title.slice(0, 60)}') has no deposited <citation_list> references.`,
    suggestion: "Deposit article references inside <citation_list> to participate in Cited-by and open citation indexing.",
    ojsHint: "OJS -> Settings -> Workflow -> Submission -> Enable 'References' metadata & paste references per line before export.",
  },
  {
    id: "affiliations",
    label: "Author Affiliations",
    weight: 10,
    check: (rec) => rec.contributorCount > 0 && rec.affiliationCount > 0,
    ratio: (rec) => (rec.contributorCount > 0 ? rec.affiliationCount / rec.contributorCount : 0),
    code: "ENR-MISSING-AFFILIATION",
    message: (rec) => `Record #${rec.index} ('${rec.title.slice(0, 60)}') lacks contributor affiliation metadata.`,
    suggestion: "Include <affiliations><institution><institution_name>...</institution_name></institution></affiliations> for contributors.",
    ojsHint: "OJS -> Submission -> Publication -> Contributors -> Edit Author -> Affiliation.",
  },
  {
    id: "ror",
    label: "ROR Organization IDs",
    weight: 6,
    check: (rec) => rec.rorCount > 0,
    code: "ENR-MISSING-ROR",
    message: (rec) => `Record #${rec.index} ('${rec.title.slice(0, 60)}') has no ROR <institution_id type="ror"> identifier.`,
    suggestion: "Use Crossref 5.3.1+ and attach <institution_id type=\"ror\">https://ror.org/...</institution_id> where available.",
    ojsHint: "OJS 3.4+ / ROR Plugin -> Select official ROR organization entry for author affiliations.",
  },
  {
    id: "similarityCheck",
    label: "Similarity Check Full-Text URLs",
    weight: 6,
    check: (rec) => rec.hasSimilarityCheck,
    code: "ENR-MISSING-SIMILARITY-CHECK",
    message: (rec) => `Record #${rec.index} ('${rec.title.slice(0, 60)}') omits crawler-based full-text PDF URL for Similarity Check (iThenticate).`,
    suggestion: "Include <collection property=\"crawler-based\"><item crawler=\"iParadigms\"><resource>PDF_URL</resource></item></collection> inside <doi_data>.",
    ojsHint: "OJS -> Upload PDF Galley before exporting Crossref XML so OJS automatically includes the crawler-based PDF resource URL.",
  },
  {
    id: "funding",
    label: "Funding Metadata (FundRef)",
    weight: 6,
    check: (rec) => rec.hasFunding,
    code: "ENR-MISSING-FUNDING",
    message: (rec) => `Record #${rec.index} ('${rec.title.slice(0, 60)}') contains no FundRef / funding metadata (acceptable if unfunded).`,
    suggestion: "When research is grant-funded, deposit <fr:program name=\"fundref\"> with funder name/DOI and award number.",
    ojsHint: "OJS -> Funding Plugin (if installed) -> Add Funder & Grant Number under Submission Workflow.",
  },
];

function computeGrade(score) {
  if (score >= 85) return "Excellent";
  if (score >= 65) return "Good";
  if (score >= 40) return "Needs Enrichment";
  return "Minimal";
}

export function scoreMetadataQuality(_parsedDoc, records = []) {
  if (!records || records.length === 0) {
    return {
      overallScore: 0,
      grade: "N/A",
      dimensions: DIMENSIONS.map((d) => ({
        id: d.id,
        label: d.label,
        weight: d.weight,
        coveredCount: 0,
        totalCount: 0,
        percentage: 0,
      })),
      enrichmentIssues: [],
      articleScores: [],
    };
  }

  const enrichmentIssues = [];
  const totalRecords = records.length;

  const dimensions = DIMENSIONS.map((dim) => {
    let coveredCount = 0;
    let ratioSum = 0;
    for (const rec of records) {
      const ok = Boolean(dim.check(rec));
      if (ok) coveredCount++;
      ratioSum += dim.ratio ? Math.min(1, dim.ratio(rec)) : ok ? 1 : 0;

      if (!ok) {
        enrichmentIssues.push({
          code: dim.code,
          severity: "enrichment",
          category: "quality",
          dimension: dim.id,
          line: rec.line,
          column: 1,
          recordIndex: rec.index,
          doi: rec.doi,
          message: dim.message(rec),
          suggestion: dim.suggestion,
          ojsHint: dim.ojsHint,
        });
      }
    }
    const percentage = Math.round((coveredCount / totalRecords) * 100);
    return {
      id: dim.id,
      label: dim.label,
      weight: dim.weight,
      coveredCount,
      totalCount: totalRecords,
      percentage,
      weightedRatio: ratioSum / totalRecords,
    };
  });

  const totalWeight = DIMENSIONS.reduce((acc, d) => acc + d.weight, 0);
  const weightedPoints = dimensions.reduce((acc, d) => acc + d.weight * (d.coveredCount / totalRecords), 0);
  const overallScore = Math.round((weightedPoints / totalWeight) * 100);

  const articleScores = records.map((rec) => {
    let pts = 0;
    const present = [];
    const missing = [];
    for (const dim of DIMENSIONS) {
      if (dim.check(rec)) {
        pts += dim.weight;
        present.push(dim.label);
      } else {
        missing.push(dim.label);
      }
    }
    const score = Math.round((pts / totalWeight) * 100);
    return {
      index: rec.index,
      title: rec.title,
      doi: rec.doi,
      score,
      grade: computeGrade(score),
      present,
      missing,
    };
  });

  return {
    overallScore,
    grade: computeGrade(overallScore),
    dimensions,
    enrichmentIssues,
    articleScores,
  };
}
