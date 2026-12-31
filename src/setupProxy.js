const { mountClaude } = require("../server/claudeProxy");
const { mountStudio } = require("../server/studio");
const { mountBizdev, mountPublicBizdev } = require("../server/bizdevStore");
const { mountImageFleet } = require("../server/imageFleet");
const { mountFleetSearch } = require("../server/fleetSearch");
const { mountGhl } = require("../server/ghl");
const { mountIntegrations } = require("../server/integrations");
const { mountProspectHunter } = require("../server/prospectHunter");
const { mountDemoFixtures } = require("../server/demoFixtures");

module.exports = function setupProxy(app) {
  app.set("trust proxy", 1);
  mountStudio(app);
  mountDemoFixtures(app);
  mountBizdev(app);
  mountPublicBizdev(app);
  mountClaude(app);
  mountImageFleet(app);
  mountFleetSearch(app);
  mountGhl(app);
  mountIntegrations(app);
  mountProspectHunter(app);
};
