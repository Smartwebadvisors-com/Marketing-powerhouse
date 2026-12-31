const { privatePilotEnabled } = require("./zeroAiPolicy");

function htmlPage(title, body) {
  return `<!doctype html><html><head><title>${title}</title></head><body><main>${body}</main></body></html>`;
}

function fixtureSites(base) {
  const padding = "Reliable local help for repairs, maintenance and small projects. ".repeat(5);
  return {
    keystone: htmlPage("Keystone Detail Services — fictional fixture", `<h1>Keystone Detail Services</h1><p>${padding}</p><p>Handyman repairs, punch-list work, painting, drywall and small maintenance projects.</p><a href="${base}/api/bizdev-fixtures/allentown/sites/keystone/contact">Contact us</a>`),
    "keystone/contact": htmlPage("Contact Keystone Detail Services — fictional fixture", `<h1>Contact Keystone Detail Services</h1><p>Tell us what you need and we will reply.</p><form action="/not-used"><label>Name <input name="name"></label><label>Email <input name="email" type="email"></label><label>Message <textarea name="message"></textarea></label><button type="submit">Request a call</button></form>`),
    steady: htmlPage("Steady Home Maintenance — fictional fixture", `<h1>Steady Home Maintenance</h1><p>${padding}</p><p>Home repairs, seasonal maintenance, small installations and punch-list help.</p><p>For an estimate, call during normal business hours so the team can discuss the job.</p><a href="${base}/api/bizdev-fixtures/allentown/sites/steady/contact">Contact us</a>`),
    "steady/contact": htmlPage("Contact Steady Home Maintenance — fictional fixture", `<h1>Contact Steady Home Maintenance</h1><p>Call during normal business hours to describe the repair and request an estimate.</p><p>Phone-led estimates are the primary path.</p><p>Request a call for repair help.</p>`),
    smallfix: htmlPage("Small Fix Remodeling — fictional fixture", `<h1>Small Fix Remodeling</h1><p>${padding}</p><p>Small repairs, maintenance projects, kitchen updates, bathroom remodeling and interior improvements.</p><p>Use the general quote form for repair or remodeling work.</p><a href="${base}/api/bizdev-fixtures/allentown/sites/smallfix/contact">Get a quote</a>`),
    "smallfix/contact": htmlPage("Contact Small Fix Remodeling — fictional fixture", `<h1>Request a quote</h1><p>Describe your repair or remodel in one general message.</p><form action="/not-used"><label>Name <input name="name"></label><label>Email <input name="email" type="email"></label><label>Project type <select name="project-type"><option>Repair or remodel</option></select></label><label>Message <textarea name="message"></textarea></label><button type="submit">Get a quote</button></form>`),
  };
}

function directoryCsv(base) {
  const rows = [
    ["Keystone Detail Services", "Handyman", "Allentown PA", `${base}/api/bizdev-fixtures/allentown/sites/keystone`, "owner@keystone-detail.example", "Directory listing only; website evidence must be retrieved.", "Service mix and qualification needs are unverified.", "Which jobs do you want most?", "2026-12-30"],
    ["Steady Home Maintenance", "Handyman", "Allentown PA", `${base}/api/bizdev-fixtures/allentown/sites/steady`, "owner@steady-home.example", "Directory listing only; website evidence must be retrieved.", "After-hours demand is unverified.", "Would after-hours intake be useful?", "2026-12-30"],
    ["Small Fix Remodeling", "Handyman", "Allentown PA", `${base}/api/bizdev-fixtures/allentown/sites/smallfix`, "owner@small-fix.example", "Directory listing only; website evidence must be retrieved.", "Repair versus remodel path clarity is unverified.", "Would separate quote paths help?", "2026-12-30"],
  ];
  const escape = (value) => `"${String(value).replace(/"/g, '""')}"`;
  return ["name,industry,servicearea,website,email,fact,implication,ownerquestion,observedat", ...rows.map((row) => row.map(escape).join(","))].join("\n");
}

function fixturesEnabled() {
  return privatePilotEnabled() && process.env.MP_BIZDEV_FIXTURES_ENABLED === "1";
}

function mountDemoFixtures(app) {
  app.use("/api/bizdev-fixtures", (req, res, next) => {
    if (!fixturesEnabled()) {
      res.status(404).json({ error: "Fictional fixtures are disabled. Set MP_BIZDEV_FIXTURES_ENABLED=1 only for isolated private verification." });
      return;
    }
    next();
  });
  app.get("/robots.txt", (req, res, next) => {
    if (!fixturesEnabled()) return next();
    res.type("text/plain").send("User-agent: *\nDisallow:\n");
  });
  app.get("/api/bizdev-fixtures/allentown/directory.csv", (req, res) => {
    const base = `${req.protocol}://${req.get("host")}`;
    res.type("text/csv").send(directoryCsv(base));
  });
  const sendFixtureSite = (req, res) => {
    const base = `${req.protocol}://${req.get("host")}`;
    const key = req.params.page ? `${req.params.business}/${req.params.page}` : req.params.business;
    const page = fixtureSites(base)[key];
    if (!page) {
      res.status(404).type("text/plain").send("fictional fixture page not found");
      return;
    }
    res.type("html").send(page);
  };
  app.get("/api/bizdev-fixtures/allentown/sites/:business", sendFixtureSite);
  app.get("/api/bizdev-fixtures/allentown/sites/:business/:page", sendFixtureSite);
}

module.exports = { mountDemoFixtures, directoryCsv, fixtureSites };
