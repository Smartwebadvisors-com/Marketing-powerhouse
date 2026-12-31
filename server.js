const express = require('express');
const path = require('path');
const { mountClaude } = require('./server/claudeProxy');
const { mountStudio } = require('./server/studio');
const { mountHealth } = require('./server/health');
const { mountBizdev, mountPublicBizdev } = require('./server/bizdevStore');
const { mountPilotSafety } = require('./server/pilotSafety');
const { mountFleetAi } = require('./server/fleetAiQueue');
const { mountImageFleet } = require('./server/imageFleet');
const { mountFleetSearch } = require('./server/fleetSearch');
const { mountGhl } = require('./server/ghl');
const { mountIntegrations } = require('./server/integrations');
const { mountVideoFleet } = require('./server/videoFleet');
const { mountCampaigns } = require('./server/campaigns');
const { mountUploads, mountUploadsDelete } = require('./server/uploads');
const { mountBrandAudit } = require('./server/brandAudit');
const { mountCreativeStudio } = require('./server/creativeStudio');
const { mountProspectHunter } = require('./server/prospectHunter');
const { mountDemoFixtures } = require('./server/demoFixtures');
const app = express();
const PORT = process.env.PORT || 3001;
const HOST = process.env.HOST || "0.0.0.0";

app.set('trust proxy', 1);
mountHealth(app);
mountStudio(app);
mountPilotSafety(app);
mountDemoFixtures(app);
mountBizdev(app);
mountFleetAi(app);
mountPublicBizdev(app);
mountClaude(app);
mountImageFleet(app);
mountFleetSearch(app);
mountGhl(app);
mountIntegrations(app);
mountVideoFleet(app);
mountCampaigns(app);
mountUploads(app);
mountUploadsDelete(app);
mountBrandAudit(app);
mountCreativeStudio(app);
mountProspectHunter(app);

app.use(express.static(path.join(__dirname, 'build')));

app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'build', 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`Marketing Powerhouse running on port ${PORT} (${HOST})`);
});
