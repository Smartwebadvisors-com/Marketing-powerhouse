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
const { mergeAdapterOutputs } = loadEsModule(path.join(SRC, "BusinessDevelopment.js"));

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

    let workspace = logic.seedDemoState();
    workspace = await saveWorkspace(port, workspace, headers);
    check("demo-seed", workspace.mode === "demo" && workspace.organizations.length >= 8, `${workspace.organizations.length} fictional organizations in demo mode`);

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
    check("restart-persistence", workspace.assessments.length >= 3 && workspace.organizations.some((org) => org.name === "Pilot Intake Co"), `${workspace.assessments.length} assessments and inbound record survived restart`);

    const backups = fs.readdirSync(root).filter((name) => name.startsWith("business-development.json.backup-")).sort();
    check("backups-created", backups.length > 0, `${backups.length} backup files created before writes`);
    if (backups.length) {
      const backup = path.join(root, backups[backups.length - 1]);
      const rollback = spawnSync(process.execPath, [path.join(__dirname, "bizdev-rollback.cjs"), backup], { encoding: "utf8" });
      const restored = fs.existsSync(dataFile) ? fs.readFileSync(dataFile, "utf8") : "";
      check("rollback", rollback.status === 0 && restored.includes("workspaces"), `rollback exit ${rollback.status}; ${path.basename(backup)} restored in isolated pilot data`);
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
