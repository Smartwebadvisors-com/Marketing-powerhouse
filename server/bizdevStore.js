const fs = require("fs");
const path = require("path");
const express = require("express");
const { verifySession, COOKIE } = require("./studio");

const VERSION = 1;

function dataPath() {
  return process.env.BIZDEV_DATA_PATH || path.join(__dirname, "..", "data", "business-development.json");
}

function emptyState() {
  return {
    version: VERSION,
    mode: "demo",
    paused: false,
    pausedAt: "",
    setupComplete: false,
    setupUpdatedAt: "",
    updatedAt: "",
    setup: {
      brand: "Smart Web Advisors",
      territory: "",
      industries: [],
      desiredCustomer: "",
      service: "",
      timeZone: "America/New_York",
      researchCap: 5,
      excludedCompanies: "",
      connectionStatus: "Unconfigured",
    },
    organizations: [],
    contacts: [],
    evidence: [],
    activities: [],
    drafts: [],
    approvals: [],
    tasks: [],
    suppressions: [],
    assessments: [],
    outcomes: [],
    importBatches: [],
  };
}

function arr(value) {
  return Array.isArray(value) ? value : [];
}

function str(value, fallback = "") {
  return typeof value === "string" ? value : fallback;
}

function bool(value) {
  return value === true;
}

function sanitizeState(input) {
  const base = emptyState();
  const src = input && typeof input === "object" ? input : {};
  const setup = src.setup && typeof src.setup === "object" ? src.setup : {};
  return {
    version: VERSION,
    mode: ["demo", "manual"].includes(src.mode) ? src.mode : base.mode,
    paused: bool(src.paused),
    pausedAt: str(src.pausedAt),
    setupComplete: bool(src.setupComplete),
    setupUpdatedAt: str(src.setupUpdatedAt),
    updatedAt: str(src.updatedAt),
    setup: {
      brand: str(setup.brand, base.setup.brand),
      territory: str(setup.territory),
      industries: arr(setup.industries).map((x) => String(x)).slice(0, 30),
      desiredCustomer: str(setup.desiredCustomer),
      service: str(setup.service),
      timeZone: str(setup.timeZone, base.setup.timeZone),
      researchCap: Math.max(1, Math.min(10, Number(setup.researchCap) || 5)),
      excludedCompanies: str(setup.excludedCompanies),
      connectionStatus: ["Unconfigured", "Demo", "Manual", "Connected", "Needs attention"].includes(setup.connectionStatus) ? setup.connectionStatus : "Unconfigured",
    },
    organizations: arr(src.organizations),
    contacts: arr(src.contacts),
    evidence: arr(src.evidence),
    activities: arr(src.activities),
    drafts: arr(src.drafts),
    approvals: arr(src.approvals),
    tasks: arr(src.tasks),
    suppressions: arr(src.suppressions),
    assessments: arr(src.assessments),
    outcomes: arr(src.outcomes),
    importBatches: arr(src.importBatches),
  };
}

function emptyStore() {
  return { version: VERSION, workspaces: { operator: emptyState() } };
}

function migrateStore(raw) {
  if (!raw || typeof raw !== "object") return emptyStore();
  if (!raw.version) {
    return { version: VERSION, workspaces: { operator: sanitizeState(raw) } };
  }
  const workspaces = raw.workspaces && typeof raw.workspaces === "object" ? raw.workspaces : {};
  return {
    version: VERSION,
    workspaces: {
      operator: sanitizeState(workspaces.operator),
    },
  };
}

function readStore() {
  try {
    return migrateStore(JSON.parse(fs.readFileSync(dataPath(), "utf8")));
  } catch {
    return emptyStore();
  }
}

function writeStore(store) {
  const file = dataPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const clean = migrateStore(store);
  if (fs.existsSync(file)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    fs.copyFileSync(file, `${file}.backup-${stamp}`);
  }
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(clean, null, 2));
  fs.renameSync(tmp, file);
  return clean;
}


function readCookie(req, name) {
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    if (trimmed.slice(0, eq) === name) return decodeURIComponent(trimmed.slice(eq + 1));
  }
  return "";
}

function requireBizdevAuth(req, res, next) {
  if (!verifySession(readCookie(req, COOKIE))) {
    res.status(401).json({ error: "Sign in required for business development records." });
    return;
  }
  next();
}

function mountBizdev(app) {
  app.use("/api/bizdev", requireBizdevAuth);

  app.get("/api/bizdev", (req, res) => {
    res.json(readStore().workspaces.operator);
  });

  app.put("/api/bizdev", express.json({ limit: "25mb" }), (req, res) => {
    const store = readStore();
    store.workspaces.operator = sanitizeState(req.body);
    res.json(writeStore(store).workspaces.operator);
  });
}

module.exports = {
  mountBizdev,
  emptyState,
  sanitizeState,
  migrateStore,
  VERSION,
};
