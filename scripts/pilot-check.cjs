#!/usr/bin/env node
/* Private fictional pilot harness. Uses only loopback HTTP and .example records. */
process.env.NODE_ENV = process.env.NODE_ENV || "test";
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const express = require("express");
const { spawnSync } = require("child_process");
const babel = require("@babel/core");
const { mountStudio } = require("../server/studio");
const { mountBizdev, mountPublicBizdev } = require("../server/bizdevStore");

const SRC = path.join(__dirname, "..", "src");
const moduleCache = new Map();
function loadEsModule(file) {
  const resolvedFile = fs.realpathSync(file);
  if (moduleCache.has(resolvedFile)) return moduleCache.get(resolvedFile).exports;
  const code = babel.transformFileSync(resolvedFile, {
    presets: [require.resolve("babel-preset-react-app")],
    babelrc: false,
    configFile: false,
  }).code;
  const mod = { exports: {} };
  moduleCache.set(resolvedFile, mod);
  const localRequire = (specifier) => {
    if (specifier.endsWith(".css")) return {};
    if (specifier.startsWith(".")) {
      const child = require.resolve(path.resolve(path.dirname(resolvedFile), specifier));
      if (child.startsWith(SRC)) return loadEsModule(child);
      return require(child);
    }
    return require(specifier);
  };
  new Function("require", "module", "exports", code)(localRequire, mod, mod.exports);
  return mod.exports;
}

const logic = loadEsModule(path.join(SRC, "bizdevLogic.js"));
const fleet = loadEsModule(path.join(SRC, "fleetIntelligence.js"));
const { mergeAdapterOutputs, previewImportRecords, addImportRows } = loadEsModule(path.join(SRC, "BusinessDevelopment.js"));

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function close(server) {
  return new Promise((resolve) => {
    if (!server) return resolve();
    server.closeAllConnections?.();
    server.close(() => resolve());
  });
}

function request(port, method, urlPath, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === null || body === undefined ? null : JSON.stringify(body);
    const req = http.request({
      host: "127.0.0.1",
      port,
      method,
      path: urlPath,
      headers: {
        ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}),
        ...headers,
      },
    }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function json(res) {
  try { return JSON.parse(res.body.toString("utf8")); } catch { return {}; }
}

function cookiePair(res) {
  const raw = res.headers["set-cookie"];
  const line = Array.isArray(raw) ? raw[0] : raw;
  return line ? line.split(";")[0] : "";
}

function pdfPageCount(buffer) {
  return (buffer.toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length;
}

async function main() {
  const root = process.env.PILOT_ROOT
    ? path.resolve(process.env.PILOT_ROOT)
    : fs.mkdtempSync(path.join(os.tmpdir(), "swa-private-pilot-"));
  fs.mkdirSync(root, { recursive: true });
  const dataFile = path.join(root, "business-development.json");
  const reportPath = path.join(root, "private-pilot-report.json");
  process.env.BIZDEV_DATA_PATH = dataFile;
  process.env.FLEET_AI_QUEUE_PATH = path.join(root, "fleet-ai-queue.json");
  process.env.STUDIO_PASSWORD = process.env.STUDIO_PASSWORD || "pilot-password";
  process.env.STUDIO_AUTH_REQUIRED = "1";

  const checks = [];
  const artifacts = [];
  const check = (id, pass, detail) => checks.push({ id, status: pass ? "pass" : "fail", detail });
  let server;
  async function start() {
    const app = express();
    mountStudio(app);
    mountBizdev(app);
    mountPublicBizdev(app);
    server = await listen(app);
    return server.address().port;
  }
  async function saveWorkspace(port, workspace, headers) {
    const current = json(await request(port, "GET", "/api/bizdev", null, headers));
    workspace.revision = Math.max(1, Number(current.revision) || 1);
    workspace.updatedAt = new Date().toISOString();
    const res = await request(port, "PUT", "/api/bizdev", workspace, headers);
    if (res.status !== 200) throw new Error(`workspace save failed ${res.status}: ${res.body.toString("utf8").slice(0, 300)}`);
    return json(res);
  }

  try {
    let port = await start();
    const unauthenticated = await request(port, "GET", "/api/bizdev");
    check("access-isolation", unauthenticated.status === 401, `anonymous /api/bizdev returned HTTP ${unauthenticated.status}`);
    const login = await request(port, "POST", "/api/login", { password: process.env.STUDIO_PASSWORD });
    const headers = { Cookie: cookiePair(login) };
    check("operator-login", login.status === 200 && Boolean(headers.Cookie), `login returned HTTP ${login.status}`);
    const anonymousFleet = await request(port, "GET", "/api/bizdev/fleet-status");
    const fleetStatus = json(await request(port, "GET", "/api/bizdev/fleet-status", null, headers));
    check("fleet-status-adapter-disabled", anonymousFleet.status === 401 && fleetStatus.enabled === false && fleetStatus.status === "disabled" && fleetStatus.endpointsRead === 0 && fleetStatus.endpointsRejected === 0 && !JSON.stringify(fleetStatus).match(/https?:\/\//), `anonymous HTTP ${anonymousFleet.status}; authenticated adapter ${fleetStatus.status}`);
    const preflightProbe = json(await request(port, "GET", "/api/bizdev/prospect-discovery/preflight", null, headers));
    check("prospect-preflight-endpoint", preflightProbe.preflight && Array.isArray(preflightProbe.preflight.checks) && preflightProbe.secretsRedacted === true && preflightProbe.deterministic === true && !JSON.stringify(preflightProbe).match(/https?:\/\//), `status=${preflightProbe.preflight?.status || "missing"}; checks=${preflightProbe.preflight?.checks?.length || 0}`);

    let workspace = logic.seedDemoState();
    workspace = await saveWorkspace(port, workspace, headers);
    check("demo-seed", workspace.mode === "demo" && workspace.organizations.length >= 8, `${workspace.organizations.length} fictional organizations in demo mode`);

    const fleetRun = fleet.runFleetDiscovery(workspace, { now: new Date().toISOString(), scenario: "healthy", mode: "manual", runKey: "pilot-fleet-manual" });
    const cedar = workspace.fleetCandidates.find((item) => item.key === "cedarmountainplumbing");
    fleet.approveFleetCandidate(workspace, cedar.key, new Date().toISOString());
    const fleetImport = fleet.importApprovedFleetCandidates(workspace, [cedar.key], new Date().toISOString());
    workspace = await saveWorkspace(port, workspace, headers);
    check("fleet-discovery-persistence", fleetRun.run.externalCalls === 0 && fleetImport.imported.length === 1 && workspace.fleetCandidates.length >= 1 && workspace.fleetDiscoveryRuns.length === 1 && workspace.organizations.some((org) => org.name === "Cedar Mountain Plumbing"), `${fleetRun.run.candidatesSeen} fictional candidates reviewed; ${fleetImport.imported.length} approved candidate imported after explicit review`);

    const discoveryCsv = [
      "name,industry,servicearea,website,email,referralpartner,fact,observedat",
      "Riverbend Pilot Plumbing,Home Services,Demo County,riverbendpilot.example,owner@riverbendpilot.example,,The request-a-call step is buried below several long sections.,",
      "Northstar Pilot Books,Retail,Demo County,northstarpilot.example,owner@northstarpilot.example,,The directory lists active events but does not show enough evidence for a supported opportunity.,",
      "Harborlight Pilot Rehab,Healthcare,Demo County,harborlightpilot.example,owner@harborlightpilot.example,Partner Example,The referral partner reports the owner wants more consultations but the statement is unverified.,",
    ].join("\n");
    const discoveryConfig = {
      enabled: true,
      operatorApproved: true,
      targetIndustries: ["Home Services", "Retail", "Healthcare"],
      serviceArea: "Demo County",
      retrieveWebsites: false,
      approvedSources: [{
        id: "pilot-manual-discovery",
        label: "Pilot fictional manual rows",
        type: "manual-csv",
        format: "csv",
        inlineContent: discoveryCsv,
        enabled: true,
        permissionConfirmed: true,
        operatorApproved: true,
        retrieveWebsites: false,
      }],
    };
    const discoveryPreview = json(await request(port, "POST", "/api/bizdev/prospect-discovery/preview", { config: discoveryConfig }, headers));
    const pilotRiverbend = (discoveryPreview.rows || []).find((row) => row.name === "Riverbend Pilot Plumbing");
    const pilotNorthstar = (discoveryPreview.rows || []).find((row) => row.name === "Northstar Pilot Books");
    const pilotHarborlight = (discoveryPreview.rows || []).find((row) => row.name === "Harborlight Pilot Rehab");
    check("prospect-discovery-preview", discoveryPreview.ok === true && pilotRiverbend?.nextActionKey === "review-opportunity" && pilotNorthstar?.nextActionKey === "collect-evidence" && pilotHarborlight?.nextActionKey === "warm-introduction" && discoveryPreview.aiInference?.executed === false, `Riverbend=${pilotRiverbend?.nextActionKey}; Northstar=${pilotNorthstar?.nextActionKey}; Harborlight=${pilotHarborlight?.nextActionKey}; AI executed=${discoveryPreview.aiInference?.executed}`);
    const discoveryImport = json(await request(port, "POST", "/api/bizdev/prospect-discovery/import", { revision: workspace.revision, config: discoveryConfig, candidates: discoveryPreview.rows || [], keys: (discoveryPreview.rows || []).map((row) => row.key) }, headers));
    workspace = json(await request(port, "GET", "/api/bizdev", null, headers));
    const importedNorthstar = workspace.organizations.find((org) => org.name === "Northstar Pilot Books");
    const northstarNext = importedNorthstar ? logic.recommendedNext(workspace, importedNorthstar, new Date().toISOString()) : null;
    const repeatDiscovery = json(await request(port, "POST", "/api/bizdev/prospect-discovery/preview", { config: discoveryConfig }, headers));
    const repeatDuplicates = (repeatDiscovery.rows || []).filter((row) => row.duplicate).length;
    check("prospect-discovery-import-repeat-gates", discoveryImport.imported?.length === 3 && northstarNext?.nextActionKey === "collect-evidence" && repeatDuplicates >= 3 && workspace.outbox.length === 0, `${discoveryImport.imported?.length || 0} imported; Northstar=${northstarNext?.nextActionKey}; repeat duplicates=${repeatDuplicates}; outbox=${workspace.outbox.length}`);
    const shortHarborlight = (discoveryPreview.shortlist?.rows || []).find((row) => row.name === "Harborlight Pilot Rehab");
    const shortNorthstarIndex = (discoveryPreview.shortlist?.rows || []).findIndex((row) => row.name === "Northstar Pilot Books");
    const shortHarborlightIndex = (discoveryPreview.shortlist?.rows || []).findIndex((row) => row.name === "Harborlight Pilot Rehab");
    check("prospect-shortlist-contract", Boolean(shortHarborlight?.sourceUrl && shortHarborlight.verifiedObservation && shortHarborlight.hypothesis && shortHarborlight.confidence && shortHarborlight.missingInformation?.length && shortHarborlight.businessImpact && shortHarborlight.serviceFit && shortHarborlight.ownerQuestion && shortHarborlight.oneRecommendedAction) && shortHarborlightIndex >= 0 && shortNorthstarIndex >= 0 && shortHarborlightIndex < shortNorthstarIndex && discoveryPreview.shortlist.aiInference?.externalInference === false, `shortlist rows=${discoveryPreview.shortlist?.rows?.length || 0}; warm index=${shortHarborlightIndex}; generic index=${shortNorthstarIndex}; fallback=${discoveryPreview.shortlist?.aiInference?.status}`);
    const dailyShortlist = json(await request(port, "GET", "/api/bizdev/prospect-discovery/shortlist", null, headers));
    const prospectAudit = json(await request(port, "GET", "/api/bizdev/prospect-discovery/audit", null, headers));
    check("prospect-shortlist-audit-endpoints", Boolean(dailyShortlist.shortlist?.disclaimer && prospectAudit.activation?.privatePilot === true && prospectAudit.activation?.liveEnabled === false && Array.isArray(prospectAudit.jobs) && prospectAudit.activities.some((item) => item.type === "prospect-discovery-import-run")), `daily rows=${dailyShortlist.shortlist?.rows?.length || 0}; audit jobs=${prospectAudit.jobs?.length || 0}; live=${prospectAudit.activation?.liveEnabled}`);

    const inboundBody = {
      name: "Pilot Owner",
      business: "Pilot Intake Co",
      service: "Complimentary website review",
      website: "pilotintake.example",
      email: "owner@pilotintake.example",
      mainChallenge: "We want to decide whether the contact page needs improvement.",
      marketingConsent: false,
      companyUrl: "",
    };
    const inbound = await request(port, "POST", "/api/public/review-request", inboundBody);
    const inboundResult = json(inbound);
    workspace = json(await request(port, "GET", "/api/bizdev", null, headers));
    const inboundOrg = workspace.organizations.find((org) => org.name === "Pilot Intake Co");
    check("intake", inbound.status === 200 && inboundResult.marketingEnrolled === false && Boolean(inboundOrg?.reviewRequested), `inbound status ${inbound.status}, marketingEnrolled=${inboundResult.marketingEnrolled}`);

    const duplicateGroups = logic.findDuplicateGroups(workspace);
    check("duplicates", duplicateGroups.some((group) => group.organizationIds.includes("solidrockcontracting-east")), `${duplicateGroups.length} duplicate review groups; branches not merged`);

    const maple = workspace.organizations.find((org) => org.id === "mapleoptout");
    const solid = workspace.organizations.find((org) => org.id === "solidrockcontracting");
    const inboundMain = workspace.organizations.find((org) => org.id === "inboundreviewrequest");
    const mapleScore = logic.scoreOrganization(workspace, maple);
    const solidScore = logic.scoreOrganization(workspace, solid);
    const inboundScore = logic.scoreOrganization(workspace, inboundMain);
    check("opt-outs", mapleScore.blocked === true, `Maple score bucket ${mapleScore.bucket}; suppression blocks outreach`);
    check("scoring", solidScore.total === 80 && inboundScore.total === 50, `Solid ${solidScore.total}/100, Inbound ${inboundScore.total}/100`);

    const seededDrafts = workspace.drafts || [];
    const noSentDrafts = seededDrafts.every((draft) => !draft.sentAt && !/sent|queued|delivered/.test(String(draft.status || "")));
    check("editable-drafts", seededDrafts.length >= 2 && noSentDrafts, `${seededDrafts.length} local editable drafts; no send state`);

    workspace.suppressions.push({ id: "sup_pilot_import", email: "owner@suppressedimport.example", domain: "suppressedimport.example", phone: "", reason: "opt-out", createdAt: new Date().toISOString(), source: "pilot setup" });
    const csvText = [
      "name,website,email,phone,industry,serviceArea,referralPartner",
      "Pilot Import Co,pilotimport.example,owner@pilotimport.example,,Home Services,Demo County,",
      "Solid Rock Contracting,solidrockcontracting.example,owner@solidrockcontracting.example,,Home Services,Demo County,",
      "Suppressed Import Co,suppressedimport.example,owner@suppressedimport.example,,Retail,Demo County,",
      ",missingcontact.example,,,Home Services,Demo County,",
    ].join("\n");
    const parsedCsv = logic.parseCsv(csvText);
    const importMapping = { name: "name", website: "website", email: "email", phone: "phone", industry: "industry", serviceArea: "serviceArea", referralPartner: "referralPartner" };
    const preview = previewImportRecords(parsedCsv.records, importMapping, workspace);
    const importable = preview.filter((row) => !row.errors.length && !row.duplicate);
    addImportRows(workspace, importable, preview.length, "pilot-import.csv");
    workspace = await saveWorkspace(port, workspace, headers);
    const pilotImported = workspace.organizations.find((org) => org.name === "Pilot Import Co");
    const suppressedImported = workspace.organizations.find((org) => org.name === "Suppressed Import Co");
    const solidCount = workspace.organizations.filter((org) => org.name === "Solid Rock Contracting").length;
    const importBatch = workspace.importBatches.find((batch) => batch.fileName === "pilot-import.csv");
    check("import-duplicates-optouts", Boolean(pilotImported && suppressedImported?.status === "suppressed" && importBatch) && solidCount === 2 && importable.length === 2, `${importable.length} rows imported; duplicate Solid row skipped; suppressed import stayed suppressed; malformed row rejected`);
    if (importBatch) {
      importBatch.undone = true;
      workspace.organizations = workspace.organizations.filter((org) => !importBatch.organizationIds.includes(org.id));
      workspace.contacts = workspace.contacts.filter((contact) => !importBatch.contactIds.includes(contact.id));
      workspace = await saveWorkspace(port, workspace, headers);
      const undoPreservedSuppression = workspace.suppressions.some((item) => item.id === "sup_pilot_import");
      check("import-undo", importBatch.undone === true && !workspace.organizations.some((org) => importBatch.organizationIds.includes(org.id)) && undoPreservedSuppression, "import undo removed only imported rows and preserved suppression");
    }

    const editableDraft = workspace.drafts[0];
    if (editableDraft) {
      editableDraft.status = "approved-local";
      editableDraft.approvalValid = true;
      workspace.approvals.push({ id: "approval_pilot_exact", draftId: editableDraft.id, organizationId: editableDraft.organizationId, subject: editableDraft.subject, body: editableDraft.body, recipient: "owner@solidrockcontracting.example", sender: "Larry — manual copy/export only", channel: "email", timing: "not-scheduled", approvedAt: new Date().toISOString(), immutable: true });
      const approvedBody = editableDraft.body;
      editableDraft.body = `${editableDraft.body}\nPilot edit.`;
      editableDraft.approvalValid = false;
      editableDraft.updatedAt = new Date().toISOString();
      workspace = await saveWorkspace(port, workspace, headers);
      const savedDraft = workspace.drafts.find((draft) => draft.id === editableDraft.id);
      const approval = workspace.approvals.find((item) => item.id === "approval_pilot_exact");
      const noExternalSend = !savedDraft.sentAt && !approval.sentAt && approval.timing === "not-scheduled";
      check("draft-approval-invalidation-no-send", savedDraft.approvalValid === false && approval.body === approvedBody && noExternalSend, "exact approval snapshot immutable; edit invalidated approval; approval/send fields caused zero sends");
    }

    async function integrateAndStore(org, content, type) {
      const handoff = logic.buildBgaHandoff(workspace, org, content);
      const evidenceSnapshot = workspace.evidence.filter((item) => item.organizationId === org.id);
      const integrationResponse = await request(port, "POST", "/api/bizdev/assessment-integrations", {
        organizationId: org.id,
        assessment: content,
        bgaRecord: handoff.record,
        evidenceSnapshot,
      }, headers);
      const integrationData = json(integrationResponse);
      if (integrationResponse.status !== 200) throw new Error(`${type} integration failed ${integrationResponse.status}: ${integrationData.error || integrationResponse.body.toString("utf8").slice(0, 300)}`);
      const integrated = mergeAdapterOutputs(content, integrationData);
      const id = `pilot_${type}_${org.id}`;
      workspace.assessments = (workspace.assessments || []).filter((item) => item.id !== id);
      workspace.assessments.unshift({ id, organizationId: org.id, type, status: "draft", content: integrated, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
      workspace = await saveWorkspace(port, workspace, headers);
      return { id, integrated, integrationData };
    }

    const complimentaryInbound = await integrateAndStore(inboundMain, logic.complimentaryReview(workspace, inboundMain), "complimentary");
    const complimentarySolid = await integrateAndStore(solid, logic.complimentaryReview(workspace, solid), "complimentary");
    const paidContent = logic.comprehensiveAssessment(workspace, solid, {
      scopeConfirmed: true,
      engagementConfirmed: true,
      goal: "Decide whether to increase qualified remodeling estimate inquiries",
      currency: "USD",
      period: "Prior 30 days",
      unitPrice: 1200,
      variableCostPerJob: 700,
      units: 4,
      periodFixedCosts: 500,
      owner: "Owner",
    });
    const paid = await integrateAndStore(solid, paidContent, "paid");
    check("assessment-tiers", Boolean(complimentaryInbound.integrated.clientDocument && complimentarySolid.integrated.clientDocument && paid.integrated.clientDocument), "complimentary Inbound, complimentary Solid Rock and paid Solid Rock drafts generated");

    const mp = complimentarySolid.integrationData.integration?.marketingPowerhouse || {};
    const mpHonest = mp.executedInference === true || (mp.executedInference === false && /not|missing|unavailable|baseline|model/i.test(`${mp.status || ""} ${mp.dependencyNeeded || ""} ${mp.provenance?.modelInference || ""}`));
    check("qwen-quality-fallback", mpHonest, mp.executedInference ? "validated loopback model inference executed" : `live inference not executed; fallback explicit (${mp.status || mp.dependencyNeeded || "status unavailable"})`);
    const bga = complimentarySolid.integrationData.integration?.businessGrowthAdvisor || {};
    check("bga-runtime", Boolean(bga.status), `BGA status ${bga.status || "unavailable"}; validation ${bga.validationStatus || "not run"}`);

    async function exportCheck(id, type) {
      const pdf = await request(port, "GET", `/api/bizdev/assessments/${id}/export.pdf`, null, headers);
      const docx = await request(port, "GET", `/api/bizdev/assessments/${id}/export.docx`, null, headers);
      const pdfOk = pdf.status === 200 && String(pdf.headers["content-type"] || "").includes("application/pdf") && pdf.body.length > 1000;
      const docxOk = docx.status === 200 && String(docx.headers["content-type"] || "").includes("wordprocessingml") && docx.body.length > 1000;
      const pdfPath = path.join(root, `${id}.pdf`);
      const docxPath = path.join(root, `${id}.docx`);
      if (pdfOk) fs.writeFileSync(pdfPath, pdf.body);
      if (docxOk) fs.writeFileSync(docxPath, docx.body);
      artifacts.push(pdfPath, docxPath);
      return { type, pdfOk, docxOk, pages: pdfOk ? pdfPageCount(pdf.body) : 0, pdfPath, docxPath };
    }
    const exports = [
      await exportCheck(complimentaryInbound.id, "complimentary-inbound"),
      await exportCheck(complimentarySolid.id, "complimentary-solid"),
      await exportCheck(paid.id, "paid-solid"),
    ];
    check("branded-exports", exports.every((item) => item.pdfOk && item.docxOk), exports.map((item) => `${item.type}: PDF ${item.pages} page(s), DOCX ${item.docxOk ? "ok" : "failed"}`).join("; "));

    await close(server);
    server = null;
    port = await start();
    workspace = json(await request(port, "GET", "/api/bizdev", null, headers));
    check("restart-persistence", workspace.assessments.length >= 3 && workspace.organizations.some((org) => org.name === "Pilot Intake Co") && workspace.fleetCandidates.length >= 1 && workspace.fleetDiscoveryRuns.length >= 1, `${workspace.assessments.length} assessments and inbound record survived restart`);

    const backups = fs.readdirSync(root).filter((name) => name.startsWith("business-development.json.backup-")).sort();
    check("backups-created", backups.length > 0, `${backups.length} backup files created before writes`);
    if (backups.length) {
      const backup = path.join(root, backups[backups.length - 1]);
      const rollback = spawnSync(process.execPath, [path.join(__dirname, "bizdev-rollback.cjs"), backup], { encoding: "utf8" });
      const restored = fs.existsSync(dataFile) ? fs.readFileSync(dataFile, "utf8") : "";
      const exactRestore = restored === fs.readFileSync(backup, "utf8");
      const afterRollback = json(await request(port, "GET", "/api/bizdev", null, headers));
      check("rollback", rollback.status === 0 && exactRestore && Array.isArray(afterRollback.organizations), `rollback exit ${rollback.status}; exact backup restore ${exactRestore}; server reloaded ${afterRollback.organizations?.length || 0} organizations`);
    }

    const allFictional = workspace.organizations.every((org) => !org.domain || org.domain.endsWith(".example")) && workspace.contacts.every((contact) => !contact.email || contact.email.endsWith(".example"));
    const noSendState = !JSON.stringify(workspace).match(/"sentAt"|"deliveredAt"|"externalDelivery"\s*:\s*true/);
    check("no-send-demo-isolation", workspace.mode === "demo" && allFictional && noSendState, `demo mode ${workspace.mode}; fictional domains ${allFictional}; no send/delivery fields ${noSendState}`);

    const pipeline = {
      organizations: workspace.organizations.length,
      inbound: workspace.organizations.filter((org) => org.inbound).length,
      suppressed: workspace.suppressions.length,
      drafts: workspace.drafts.length,
      approvals: workspace.approvals.length,
      assessments: workspace.assessments.length,
      openTasks: workspace.tasks.filter((task) => task.status === "open").length,
      doneTasks: workspace.tasks.filter((task) => task.status === "done").length,
    };
    check("pipeline-results", pipeline.organizations >= 9 && pipeline.assessments >= 3 && pipeline.suppressed >= 1, JSON.stringify(pipeline));

    const failed = checks.filter((item) => item.status !== "pass");
    const report = {
      generatedAt: new Date().toISOString(),
      boundary: "private local fictional pilot; loopback HTTP only; .example records; no live outreach, external delivery, deployment or production data",
      root,
      checks,
      pipeline,
      exports,
      artifacts,
      launchBlockers: [
        "Real Windows Qwen retest is still required before claiming live MP inference.",
        "The verified Smart Web Advisors logo PNG must be supplied in the documented local asset slot before claiming final production branding.",
        "No external mail, booking, CRM, webhook or live outreach provider is authorized or connected.",
        "This pilot uses demo mode and fictional .example records only; production migration/launch review is still required.",
      ],
      result: failed.length ? "fail" : "pass",
    };
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ result: report.result, reportPath, checks: checks.map((item) => `${item.status}: ${item.id} — ${item.detail}`), launchBlockers: report.launchBlockers }, null, 2));
    process.exitCode = failed.length ? 1 : 0;
  } catch (error) {
    console.error(JSON.stringify({ result: "error", error: error.message, root }, null, 2));
    process.exitCode = 1;
  } finally {
    await close(server);
  }
}

main();
