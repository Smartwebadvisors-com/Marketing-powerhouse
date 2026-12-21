const { getTextLaneStatus } = require("./claudeProxy");
const { getImageFleetStatus } = require("./imageFleet");
const { getSearchStatus } = require("./fleetSearch");
const { probeGhlStatus } = require("./ghl");

const BUILD_LANE_MARKER = "marketing_powerhouse_image_enhance_20261210";

function mountIntegrations(app) {
  app.get("/api/integrations/status", async (req, res) => {
    const forceRefresh = req.query.refresh === "1" || req.query.refresh === "true";
    const [text, imageRaw, search, ghl] = await Promise.all([
      getTextLaneStatus(),
      getImageFleetStatus({ forceRefresh }),
      getSearchStatus(),
      probeGhlStatus({ forceRefresh }),
    ]);
    const { _rankedHealthy, _rankedUpscale, _rankedImg2Img, ...image } = imageRaw || {};
    res.json({
      buildLane: BUILD_LANE_MARKER,
      checkedAt: new Date().toISOString(),
      text,
      image,
      enhancement: image.enhancement || null,
      search,
      ghl,
    });
  });
}

module.exports = { mountIntegrations, BUILD_LANE_MARKER };
