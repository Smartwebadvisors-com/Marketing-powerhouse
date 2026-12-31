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
    const requestPath = String(req.path || "").replace(/\/+$/, "").toLowerCase();
    if (requestPath === "/api/public/review-request") return blocked(res, "Public intake");
    if (requestPath === "/api/bizdev/research") return blocked(res, "External website research");
    if (requestPath === "/api/prospects/hunt") return blocked(res, "Live prospect collection");
    if (requestPath === "/api/search") return blocked(res, "Live fleet search");
    if (requestPath === "/api/search/status") return blocked(res, "Live fleet search status probing");
    if (requestPath === "/api/ghl/status") return blocked(res, "Live GoHighLevel status probing");
    if (/^\/api\/clients\/[^/]+\/audit$/.test(requestPath)) return blocked(res, "Public website audit");
    if ((requestPath === "/api/ghl/publish" || requestPath === "/api/ghl/schedule") && req.method === "POST") {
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
