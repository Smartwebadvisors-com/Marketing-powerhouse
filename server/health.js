function mountHealth(app) {
  app.get("/api/health", (req, res) => {
    res.json({
      ok: true,
      status: "up",
      service: "marketing-powerhouse",
      time: new Date().toISOString(),
    });
  });
}

module.exports = { mountHealth };
