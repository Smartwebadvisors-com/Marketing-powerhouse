const express = require("express");
const { privatePilotEnabled } = require("./zeroAiPolicy");

function blocked(res, feature) {
  res.status(403).json({
    error: `${feature} is disabled in the private fictional pilot.`,
    privatePilot: true,
    liveExternalAccess: false,
    providerWrite: false,
  });
}

function mountPilotSafety(app) {
  app.use((req, res, next) => {
    if (!privatePilotEnabled()) return next();
    if (req.path === "/api/public/review-request" && req.method === "POST") return blocked(res, "Public intake");
    if (req.path === "/api/bizdev/research" && req.method === "POST") return blocked(res, "External website research");
    if (req.path === "/api/search" && req.method === "GET") return blocked(res, "Live fleet search");
    if (req.path === "/api/search/status" && req.method === "GET") return blocked(res, "Live fleet search status probing");
    if (req.path === "/api/ghl/status" && req.method === "GET") return blocked(res, "Live GoHighLevel status probing");
    if (/^\/api\/clients\/[^/]+\/audit$/.test(req.path) && req.method === "POST") return blocked(res, "Public website audit");
    if ((req.path === "/api/ghl/publish" || req.path === "/api/ghl/schedule") && req.method === "POST") {
      express.json({ limit: "1mb" })(req, res, () => {
        if (req.body && req.body.dryRun === true) return next();
        return blocked(res, "Live GoHighLevel publishing or scheduling");
      });
      return undefined;
    }
    return next();
  });
}

module.exports = { mountPilotSafety };
