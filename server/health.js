const fs = require("fs");
const path = require("path");

function buildMeta() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, "..", "build", "build-meta.json"), "utf8"));
  } catch {
    return {};
  }
}

function mountHealth(app) {
  app.get("/api/health", (req, res) => {
    res.json({
      ok: true,
      status: "up",
      service: "marketing-powerhouse",
      time: new Date().toISOString(),
    });
  });
  app.get("/api/version", (req, res) => {
    const meta = buildMeta();
    res.json({
      ok: true,
      service: "marketing-powerhouse",
      version: meta.version || "0.1.0",
      commit: meta.commit || "unknown",
      fullCommit: meta.fullCommit || meta.commit || "unknown",
      environment: meta.environment || "unknown",
      releaseTargetMode: meta.releaseTargetMode || meta.releaseTargetCheck?.mode || "unknown",
      expectedReleaseUrl: meta.expectedReleaseUrl || "",
    });
  });
}

module.exports = { mountHealth };
