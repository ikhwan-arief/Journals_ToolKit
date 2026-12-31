/**
 * Built-in Sample Crossref XML Fixtures (Valid 5.3.1 Batch & Broken OJS Export)
 * Developed by Ikhwan Arief (ikhwan[at]unand.ac.id).
 */

export const SAMPLES = {
  valid531: {
    fileName: "sample-valid-crossref-5.3.1.xml",
    label: "Valid Crossref 5.3.1 (100% Quality)",
    xml: `<?xml version="1.0" encoding="UTF-8"?>
<doi_batch version="5.3.1"
           xmlns="http://www.crossref.org/schema/5.3.1"
           xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
           xmlns:jats="http://www.ncbi.nlm.nih.gov/JATS1"
           xmlns:ai="http://www.crossref.org/AccessIndicators.xsd"
           xmlns:fr="http://www.crossref.org/fundref.xsd"
           xsi:schemaLocation="http://www.crossref.org/schema/5.3.1 https://www.crossref.org/schemas/crossref5.3.1.xsd">
  <head>
    <doi_batch_id>ajis-2026-vol6-iss2</doi_batch_id>
    <timestamp>20261231143000</timestamp>
    <depositor>
      <depositor_name>Universitas Andalas</depositor_name>
      <email_address>ikhwan@unand.ac.id</email_address>
    </depositor>
    <registrant>Universitas Andalas</registrant>
  </head>
  <body>
    <journal>
      <journal_metadata language="en">
        <full_title>Andalas Journal of Industrial Systems</full_title>
        <abbrev_title>AJIS</abbrev_title>
        <issn media_type="electronic">2775-1236</issn>
      </journal_metadata>
      <journal_issue>
        <publication_date media_type="online">
          <month>12</month>
          <day>20</day>
          <year>2026</year>
        </publication_date>
        <journal_volume>
          <volume>6</volume>
        </journal_volume>
        <issue>2</issue>
      </journal_issue>
      <journal_article publication_type="full_text">
        <titles>
          <title>Stochastic Cold-Chain Routing for <i>Perishable</i> Agro-Industrial Supply Networks</title>
        </titles>
        <contributors>
          <person_name sequence="first" contributor_role="author">
            <given_name>Ikhwan</given_name>
            <surname>Arief</surname>
            <affiliations>
              <institution>
                <institution_name>Department of Industrial Engineering, Universitas Andalas</institution_name>
                <institution_id type="ror">https://ror.org/02mhbdp94</institution_id>
              </institution>
            </affiliations>
            <ORCID>https://orcid.org/0000-0002-1825-0097</ORCID>
          </person_name>
        </contributors>
        <jats:abstract>
          <jats:p>This article formulates a multi-echelon cold-chain routing optimization model considering thermal decay and uncertain delivery windows across tropical distribution corridors.</jats:p>
        </jats:abstract>
        <publication_date media_type="online">
          <month>12</month>
          <day>20</day>
          <year>2026</year>
        </publication_date>
        <pages>
          <first_page>101</first_page>
          <last_page>116</last_page>
        </pages>
        <fr:program name="fundref">
          <fr:assertion name="fundgroup">
            <fr:assertion name="funder_name">Universitas Andalas Research Grant</fr:assertion>
            <fr:assertion name="award_number">T/14/UN16.19/PT.01.03/2026</fr:assertion>
          </fr:assertion>
        </fr:program>
        <ai:program name="AccessIndicators">
          <ai:license_ref applies_to="vor">https://creativecommons.org/licenses/by/4.0/</ai:license_ref>
        </ai:program>
        <doi_data>
          <doi>10.25077/ajis.6.2.101-116.2026</doi>
          <resource>https://ajis.unand.ac.id/index.php/ajis/article/view/201</resource>
          <collection property="crawler-based">
            <item crawler="iParadigms">
              <resource>https://ajis.unand.ac.id/index.php/ajis/article/download/201/180</resource>
            </item>
          </collection>
        </doi_data>
        <citation_list>
          <citation key="ref1">
            <unstructured_citation>Chopra, S., &amp; Meindl, P. (2023). Supply Chain Management: Strategy, Planning, and Operation.</unstructured_citation>
          </citation>
        </citation_list>
      </journal_article>
      <journal_article publication_type="full_text">
        <titles>
          <title>Digital Twin Readiness Assessment in Small-Medium Manufacturing Enterprises</title>
        </titles>
        <contributors>
          <person_name sequence="first" contributor_role="author">
            <given_name>Rina</given_name>
            <surname>Sari</surname>
            <affiliations>
              <institution>
                <institution_name>Universitas Andalas</institution_name>
                <institution_id type="ror">https://ror.org/02mhbdp94</institution_id>
              </institution>
            </affiliations>
            <ORCID>https://orcid.org/0000-0001-5109-3700</ORCID>
          </person_name>
        </contributors>
        <jats:abstract>
          <jats:p>We evaluate shop-floor sensor telemetry maturity and discrete-event simulation alignment across 48 regional manufacturing firms.</jats:p>
        </jats:abstract>
        <publication_date media_type="online">
          <month>12</month>
          <day>21</day>
          <year>2026</year>
        </publication_date>
        <pages>
          <first_page>117</first_page>
          <last_page>130</last_page>
        </pages>
        <fr:program name="fundref">
          <fr:assertion name="fundgroup">
            <fr:assertion name="funder_name">Ministry of Higher Education Research Scheme</fr:assertion>
            <fr:assertion name="award_number">082/E5/PG.02.00/2026</fr:assertion>
          </fr:assertion>
        </fr:program>
        <ai:program name="AccessIndicators">
          <ai:license_ref applies_to="vor">https://creativecommons.org/licenses/by/4.0/</ai:license_ref>
        </ai:program>
        <doi_data>
          <doi>10.25077/ajis.6.2.117-130.2026</doi>
          <resource>https://ajis.unand.ac.id/index.php/ajis/article/view/202</resource>
          <collection property="crawler-based">
            <item crawler="iParadigms">
              <resource>https://ajis.unand.ac.id/index.php/ajis/article/download/202/181</resource>
            </item>
          </collection>
        </doi_data>
        <citation_list>
          <citation key="ref1">
            <unstructured_citation>Tao, F., et al. (2022). Digital twin in industry: State-of-the-art. IEEE Transactions on Industrial Informatics, 15(4), 2405-2415.</unstructured_citation>
          </citation>
        </citation_list>
      </journal_article>
    </journal>
  </body>
</doi_batch>`,
  },

  brokenOjs: {
    fileName: "sample-broken-ojs-export.xml",
    label: "Broken OJS Export (XSD + Checksum + Hygiene Errors)",
    xml:
      "\uFEFF" +
      `<?xml version="1.0" encoding="UTF-8"?>
<doi_batch version="5.3.1"
           xmlns="http://www.crossref.org/schema/5.3.1"
           xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
           xsi:schemaLocation="http://www.crossref.org/schema/5.3.1\u00A0http://data.crossref.org/schemas/crossref5.3.1.xsd">
  <head>
    <doi_batch_id>ojs-broken-batch-09</doi_batch_id>
    <timestamp> 202601 </timestamp>
    <depositor>
      <depositor_name>Journal Admin</depositor_name>
      <email_address> admin@journal.ac.id </email_address>
    </depositor>
    <registrant>University Press</registrant>
  </head>
  <body>
    <journal>
      <journal_metadata language="en">
        <full_title>Journal of Caf&eacute; &ndash; R&D Engineering</full_title>
        <issn media_type="print">2775-1237</issn>
        <issn media_type="electronic">2775-1237</issn>
      </journal_metadata>
      <journal_article publication_type="full_text">
        <titles>
          <title>Supply Chain Resilience &amp; Quality Audit</title>
        </titles>
        <contributors>
          <person_name sequence="first" contributor_role="author">
            <given_name>Ahmad</given_name>
            <ORCID> http://orcid.org/0000-0002-1825-0098 </ORCID>
          </person_name>
        </contributors>
        <publication_date media_type="online">
          <month>02</month>
          <day>30</day>
          <year>2026</year>
        </publication_date>
        <pages>
          <first_page>140</first_page>
          <last_page>125</last_page>
        </pages>
        <doi_data>
          <doi> 10.25077/jcre.2026.01 </doi>
          <resource> http://localhost:8080/index.php/jcre/article/view/19 </resource>
        </doi_data>
      </journal_article>
    </journal>
  </body>
</doi_batch>`,
  },
};
