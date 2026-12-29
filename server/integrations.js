const { getTextLaneStatus } = require("./claudeProxy");
const { getImageFleetStatus } = require("./imageFleet");
const { getSearchStatus } = require("./fleetSearch");
const { probeGhlStatus } = require("./ghl");
const { privatePilotEnabled, zeroAiPublicStatus } = require("./zeroAiPolicy");
const { createQueueAccess, publicQueueStatus } = require("./fleetAiQueue");

const BUILD_LANE_MARKER = "marketing_powerhouse_image_enhance_20261210";

function mountIntegrations(app) {
  app.get("/api/integrations/status", async (req, res) => {
    const forceRefresh = req.query.refresh === "1" || req.query.refresh === "true";
    const pilot = privatePilotEnabled();
    const text = await getTextLaneStatus();
    const fleetAi = publicQueueStatus(createQueueAccess().read(), zeroAiPublicStatus());
    if (pilot) {
      res.json({
        buildLane: BUILD_LANE_MARKER,
        checkedAt: new Date().toISOString(),
        pilotSafety: zeroAiPublicStatus({ externalResearchBlocked: true, providerWritesBlocked: true, networkProbingLimited: true }),
        text,
        fleetAi,
        image: { status: "configured-self-hosted-fleet", healthy: "unprobed-in-private-pilot", pilotSafety: true },
        enhancement: { status: "configured-self-hosted-fleet", healthy: "unprobed-in-private-pilot", pilotSafety: true, upscaleAvailable: true, img2imgAvailable: true, capabilityAdvertised: true, verified: false, reason: "Enhancement capability is preserved but worker health is not probed in the private pilot." },
        search: { status: "pilot-disabled", connected: false, reason: "Live search is disabled in the fictional private pilot." },
        ghl: { status: "pilot-dry-run-only", connected: false, writesEnabled: false, reason: "Provider writes are disabled; explicit dry-run validation remains available with mocks." },
      });
      return;
    }
    const [imageRaw, search, ghl] = await Promise.all([
      getImageFleetStatus({ forceRefresh }),
      getSearchStatus(),
      probeGhlStatus({ forceRefresh }),
    ]);
    const { _rankedHealthy, _rankedUpscale, _rankedImg2Img, ...image } = imageRaw || {};
    res.json({
      buildLane: BUILD_LANE_MARKER,
      checkedAt: new Date().toISOString(),
      text,
      fleetAi,
      image,
      enhancement: image.enhancement || null,
      search,
      ghl,
    });
  });
}

module.exports = { mountIntegrations, BUILD_LANE_MARKER };
