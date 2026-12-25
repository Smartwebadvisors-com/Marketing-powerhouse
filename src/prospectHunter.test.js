/**
 * @jest-environment node
 */
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const express = require("express");

jest.mock("../server/fleetSearch", () => ({
  executeFleetSearch: jest.fn(),
  getSearchStatus: jest.fn(),
}));
jest.mock("../server/brandAudit", () => ({
  fetchPublicPage: jest.fn(),
}));

const { executeFleetSearch, getSearchStatus } = require("../server/fleetSearch");
const { fetchPublicPage } = require("../server/brandAudit");
const { mountStudio } = require("../server/studio");
const { mountProspectHunter, analyzeHomepage, buildProspectQueries, dedupeSearchResults, geographyTerms, assessGeographyRelevance } = require("../server/prospectHunter");

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function request(port, method, urlPath, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request({
      host: "127.0.0.1",
      port,
      path: urlPath,
      method,
      headers: {
        ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}),
        ...headers,
      },
    }, (res) => {
      let data = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { data += chunk; });
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function cookiePair(res) {
  const raw = res.headers["set-cookie"];
  const line = Array.isArray(raw) ? raw[0] : raw;
  return line ? line.split(";")[0] : "";
}

const GOOD_HTML = `<!doctype html><html><head>
<title>ABC Roofing - Roof Repair in Bethlehem PA</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="Local roof repair, replacement, and inspections in Bethlehem PA.">
<script type="application/ld+json">{"@type":"LocalBusiness"}</script>
</head><body><h1>ABC Roofing</h1><a href="tel:6105551212">Call for a quote</a><a href="https://facebook.com/abcroofing">Facebook</a><p>${"Quality roofing services for local homeowners. ".repeat(80)}</p><footer>© 2026</footer></body></html>`;

const WEAK_HTML = `<!doctype html><html><head><title>Home</title></head><body><p>Welcome. Serving Bethlehem PA.</p><footer>Copyright 2021</footer></body></html>`;

describe("prospect hunter analysis", () => {
  test("builds flexible geography queries without hardcoding one region", () => {
    expect(buildProspectQueries({ geography: "Austin, TX", industry: "dentists", serviceFocus: "seo" })).toContain("dentists Austin, TX official website");
    expect(buildProspectQueries({ geography: "United States", industry: "", serviceFocus: "all" })).toContain("small business United States official website");
  });

  test("scores deterministic website gaps with evidence and service recommendations", () => {
    const audit = analyzeHomepage({ html: WEAK_HTML, finalUrl: "http://example.com", status: 200 });
    expect(audit.secure).toBe(false);
    expect(audit.opportunityScore).toBeGreaterThan(70);
    expect(audit.priority).toBe("hot");
    expect(audit.issues.map((i) => i.finding).join(" ")).toMatch(/missing meta description/i);
    expect(audit.recommendedServices).toContain("SEO optimization");
    expect(audit.recommendedServices).toContain("Social media setup/management");
  });

  test("recognizes stronger SEO/mobile/social signals", () => {
    const audit = analyzeHomepage({ html: GOOD_HTML, finalUrl: "https://abcroofing.com", status: 200 });
    expect(audit.secure).toBe(true);
    expect(audit.viewport).toBe(true);
    expect(audit.hasLocalSchema).toBe(true);
    expect(audit.hasContactCta).toBe(true);
    expect(audit.opportunityScore).toBeLessThan(35);
  });


  test("derives location evidence terms and rejects mismatched geography", () => {
    expect(geographyTerms("Lehigh Valley, PA")).toEqual(expect.arrayContaining(["lehigh valley", "pa", "pennsylvania"]));
    expect(geographyTerms("Lehigh Valley, PA")).not.toContain("lehigh");
    expect(geographyTerms("Austin Texas")).toEqual(expect.arrayContaining(["austin", "texas", "tx"]));
    expect(geographyTerms("Lehigh Valley Pennsylvania")).toEqual(expect.arrayContaining(["lehigh valley", "pennsylvania", "pa"]));
    expect(geographyTerms("United States")).toEqual([]);
    const relevant = assessGeographyRelevance({
      geography: "Bethlehem, PA",
      result: { title: "ABC Roofing", snippet: "Roofing company", url: "https://abcroofing.com" },
      evaluation: { title: "ABC Roofing", description: "Bethlehem PA roof repair" },
      html: "<html><body>Serving Bethlehem PA</body></html>",
    });
    expect(relevant.verified).toBe(true);
    const irrelevant = assessGeographyRelevance({
      geography: "Bethlehem, PA",
      result: { title: "Pearland Roofing", snippet: "Pearland TX", url: "https://example.com" },
      evaluation: { title: "Pearland Roofing", description: "Pearland TX roof repair" },
      html: "<html><body>Serving Pearland TX</body></html>",
    });
    expect(irrelevant.verified).toBe(false);
  });

  test("requires city and state evidence together for city-state hunts", () => {
    const stateOnlyMatch = assessGeographyRelevance({
      geography: "Austin, TX",
      result: { title: "Dallas Dental Care", snippet: "Dallas TX dentist", url: "https://example.com" },
      evaluation: { title: "Dallas Dental Care", description: "Serving Dallas TX" },
      html: "<html><body>Serving Dallas TX</body></html>",
    });
    expect(stateOnlyMatch.verified).toBe(false);

    const ordinaryOrDoesNotProveOregon = assessGeographyRelevance({
      geography: "Portland, OR",
      result: { title: "Portland Dental", snippet: "quality care or service", url: "https://example.com" },
      evaluation: { title: "Portland Dental", description: "quality care or service" },
      html: "<html><body>quality care or service in Portland</body></html>",
    });
    expect(ordinaryOrDoesNotProveOregon.verified).toBe(false);

    const postalAddress = assessGeographyRelevance({
      geography: "Portland, OR",
      result: { title: "Portland Dental", snippet: "123 Main St, Portland, OR 97205", url: "https://example.com" },
      evaluation: { title: "Portland Dental", description: "123 Main St, Portland, OR 97205" },
      html: "<html><body>123 Main St, Portland, OR 97205</body></html>",
    });
    expect(postalAddress.verified).toBe(true);
    expect(postalAddress.matchedState).toContain("or");

    const lowercasePostalZip = assessGeographyRelevance({
      geography: "Portland, OR",
      result: { title: "Portland Dental", snippet: "123 Main St, Portland, or 97205", url: "https://example.com" },
      evaluation: { title: "Portland Dental", description: "123 Main St, Portland, or 97205" },
      html: "<html><body>123 Main St, Portland, or 97205</body></html>",
    });
    expect(lowercasePostalZip.verified).toBe(true);

    const commaFreeInput = assessGeographyRelevance({
      geography: "Austin Texas",
      result: { title: "Austin Dental", snippet: "456 Congress Ave, Austin, TX 78701", url: "https://example.com" },
      evaluation: { title: "Austin Dental", description: "456 Congress Ave, Austin, TX 78701" },
      html: "<html><body>456 Congress Ave, Austin, TX 78701</body></html>",
    });
    expect(commaFreeInput.verified).toBe(true);

    const lowercaseConjunction = assessGeographyRelevance({
      geography: "Portland, OR",
      result: { title: "Maine Dental", snippet: "Serving Portland, or anywhere in southern Maine", url: "https://example.com" },
      evaluation: { title: "Maine Dental", description: "Serving Portland, or anywhere in southern Maine" },
      html: "<html><body>Serving Portland, or anywhere in southern Maine</body></html>",
    });
    expect(lowercaseConjunction.verified).toBe(false);

    const partialCity = assessGeographyRelevance({
      geography: "Columbus Grove, OH",
      result: { title: "Columbus Dental", snippet: "456 Broad St, Columbus, OH 43215", url: "https://example.com" },
      evaluation: { title: "Columbus Dental", description: "456 Broad St, Columbus, OH 43215" },
      html: "<html><body>456 Broad St, Columbus, OH 43215</body></html>",
    });
    expect(partialCity.verified).toBe(false);

    const regionalStateOnly = assessGeographyRelevance({
      geography: "Northern California",
      result: { title: "California Dental", snippet: "Serving California", url: "https://example.com" },
      evaluation: { title: "California Dental", description: "Serving California" },
      html: "<html><body>Serving California</body></html>",
    });
    expect(regionalStateOnly.verified).toBe(false);

    const regionalMatch = assessGeographyRelevance({
      geography: "Northern California",
      result: { title: "North State Dental", snippet: "Serving Northern California", url: "https://example.com" },
      evaluation: { title: "North State Dental", description: "Serving Northern California" },
      html: "<html><body>Serving Northern California</body></html>",
    });
    expect(regionalMatch.verified).toBe(true);

    const shortCityStateOnly = assessGeographyRelevance({
      geography: "Ely Nevada",
      result: { title: "Nevada Dental", snippet: "Serving Nevada", url: "https://example.com" },
      evaluation: { title: "Nevada Dental", description: "Serving Nevada" },
      html: "<html><body>Serving Nevada</body></html>",
    });
    expect(shortCityStateOnly.verified).toBe(false);

    const canadianDomain = assessGeographyRelevance({
      geography: "California",
      result: { title: "Canadian Dental", snippet: "Dental practice", url: "https://example.ca" },
      evaluation: { title: "Canadian Dental", description: "Dental practice" },
      html: "<html><body>Dental practice</body></html>",
    });
    expect(canadianDomain.verified).toBe(false);

    const statewideLowercaseZip = assessGeographyRelevance({
      geography: "California",
      result: { title: "Los Angeles Dental", snippet: "Dental practice", url: "https://example.com" },
      evaluation: { title: "Los Angeles Dental", description: "123 Main St, Los Angeles, ca 90001" },
      html: "<html><body>123 Main St, Los Angeles, ca 90001</body></html>",
    });
    expect(statewideLowercaseZip.verified).toBe(true);

    const separateAddresses = assessGeographyRelevance({
      geography: "Portland, OR",
      result: { title: "Portland Dental", snippet: "Portland, Maine office", url: "https://example.com" },
      evaluation: { title: "Portland Dental", description: "Portland, Maine office and 900 Bend Ave, Bend, OR 97701" },
      html: "<html><body>Portland, Maine office and 900 Bend Ave, Bend, OR 97701</body></html>",
    });
    expect(separateAddresses.verified).toBe(false);

    const distantFullStateAddress = assessGeographyRelevance({
      geography: "Portland, OR",
      result: { title: "Dental Practice", snippet: "", url: "https://example.com" },
      evaluation: { title: "Dental Practice", description: `Portland, Maine office. ${"x".repeat(100)} Bend, Oregon office.` },
      html: "",
    });
    expect(distantFullStateAddress.verified).toBe(false);

    const ordinaryInBeforeZip = assessGeographyRelevance({
      geography: "Indiana",
      result: { title: "New York Dental", snippet: "Appointments available in 10001", url: "https://example.com" },
      evaluation: { title: "New York Dental", description: "Appointments available in 10001" },
      html: "<html><body>Appointments available in 10001</body></html>",
    });
    expect(ordinaryInBeforeZip.verified).toBe(false);

    const abbreviatedCityPostal = assessGeographyRelevance({
      geography: "St. Louis, MO",
      result: { title: "St Louis Dental", snippet: "210 Market St, St. Louis, MO 63101", url: "https://example.com" },
      evaluation: { title: "St Louis Dental", description: "210 Market St, St. Louis, MO 63101" },
      html: "<html><body>210 Market St, St. Louis, MO 63101</body></html>",
    });
    expect(abbreviatedCityPostal.verified).toBe(true);

    const compactCommaPostal = assessGeographyRelevance({
      geography: "Portland, OR",
      result: { title: "Portland Dental", snippet: "123 Main St, Portland,OR 97205", url: "https://example.com" },
      evaluation: { title: "Portland Dental", description: "123 Main St, Portland,OR 97205" },
      html: "<html><body>123 Main St, Portland,OR 97205</body></html>",
    });
    expect(compactCommaPostal.verified).toBe(true);

    const uppercaseConjunction = assessGeographyRelevance({
      geography: "Portland, OR",
      result: { title: "PORTLAND OR BANGOR Dental", snippet: "PORTLAND OR BANGOR", url: "https://example.com" },
      evaluation: { title: "PORTLAND OR BANGOR Dental", description: "PORTLAND OR BANGOR" },
      html: "<html><body>PORTLAND OR BANGOR</body></html>",
    });
    expect(uppercaseConjunction.verified).toBe(false);

    const statewideAmbiguousLowercaseZip = assessGeographyRelevance({
      geography: "Indiana",
      result: { title: "Indianapolis Dental", snippet: "Dental practice", url: "https://example.com" },
      evaluation: { title: "Indianapolis Dental", description: "200 Meridian St, Indianapolis, in 46204" },
      html: "<html><body>200 Meridian St, Indianapolis, in 46204</body></html>",
    });
    expect(statewideAmbiguousLowercaseZip.verified).toBe(true);
  });

  test("filters directories and duplicate hosts from discovery results", () => {
    const rows = dedupeSearchResults([
      { title: "Yelp listing", url: "https://www.yelp.com/biz/example" },
      { title: "Find roofers directory", url: "https://roofing-directory.example/list", snippet: "View current contact information in our directory" },
      { title: "DentistsRanked: the best dentists in every US and Canadian city", url: "https://dentistsranked.com/austin" },
      { title: "ABC Roofing", url: "https://www.abcroofing.com/services" },
      { title: "ABC Roofing careers", url: "https://abcroofing.com/careers" },
    ], 8);
    expect(rows).toHaveLength(1);
    expect(rows[0].url).toContain("abcroofing.com");
  });
});

describe("prospect hunter API", () => {
  const savedEnv = { ...process.env };
  let server;
  let tmpDir;
  let cookie;

  beforeEach(async () => {
    jest.clearAllMocks();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mp-prospect-test-"));
    process.env.STUDIO_DATA_PATH = path.join(tmpDir, "studio.json");
    process.env.STUDIO_PASSWORD = "prospect-test-pass";
    delete process.env.STUDIO_AUTH_REQUIRED;
    fs.writeFileSync(process.env.STUDIO_DATA_PATH, JSON.stringify({ clients: [] }));
    const app = express();
    mountStudio(app);
    mountProspectHunter(app);
    server = await listen(app);
    const login = await request(server.address().port, "POST", "/api/login", { password: "prospect-test-pass" });
    cookie = cookiePair(login);
    getSearchStatus.mockResolvedValue({ configured: true, connected: true, status: "connected" });
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.env = { ...savedEnv };
  });

  test("requires authentication", async () => {
    const out = await request(server.address().port, "GET", "/api/prospects");
    expect(out.status).toBe(401);
  });

  test("hunts, evaluates, persists, promotes, and deletes prospects", async () => {
    const port = server.address().port;
    executeFleetSearch.mockResolvedValue({
      query: "roofers in Bethlehem, PA",
      count: 1,
      engineUsed: "searxng",
      results: [{ title: "ABC Roofing | Roof repair", url: "https://www.abcroofing.com/services", snippet: "Roofing company", engine: "searxng" }],
    });
    fetchPublicPage.mockResolvedValue({
      finalUrl: "http://abcroofing.com/",
      res: { ok: true, status: 200, text: async () => WEAK_HTML },
    });
    const hunted = await request(port, "POST", "/api/prospects/hunt", { geography: "Bethlehem, PA", industry: "roofers", maxResults: 4 }, { Cookie: cookie });
    expect(hunted.status).toBe(201);
    const payload = JSON.parse(hunted.body);
    expect(payload.prospects).toHaveLength(1);
    const prospect = payload.prospects[0];
    expect(prospect.businessName).toContain("ABC Roofing");
    expect(prospect.opportunityScore).toBeGreaterThan(70);
    expect(prospect.recommendedServices).toContain("SEO optimization");
    expect(executeFleetSearch).toHaveBeenCalledTimes(3);
    expect(executeFleetSearch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ engine: "jina" }));

    const list = await request(port, "GET", "/api/prospects", null, { Cookie: cookie });
    expect(list.status).toBe(200);
    expect(JSON.parse(list.body).prospects[0].host).toBe("abcroofing.com");

    const promoted = await request(port, "POST", `/api/prospects/${prospect.id}/create-client`, {}, { Cookie: cookie });
    expect(promoted.status).toBe(201);
    const client = JSON.parse(promoted.body).client;
    expect(client.businessName).toBe(prospect.businessName);
    expect(client.website).toBe("https://www.abcroofing.com");
    expect(client.location).toBe("Bethlehem, PA");
    expect(client.platforms).toEqual([]);

    const again = await request(port, "POST", `/api/prospects/${prospect.id}/create-client`, {}, { Cookie: cookie });
    expect(again.status).toBe(200);
    expect(JSON.parse(again.body).existing).toBe(true);

    const removed = await request(port, "DELETE", `/api/prospects/${prospect.id}`, null, { Cookie: cookie });
    expect(removed.status).toBe(200);
  });

  test("rejects a missing geography", async () => {
    const out = await request(server.address().port, "POST", "/api/prospects/hunt", { industry: "dentists" }, { Cookie: cookie });
    expect(out.status).toBe(400);
  });
});
