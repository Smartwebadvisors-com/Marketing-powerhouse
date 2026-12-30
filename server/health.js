function mountHealth(app) {
  app.get("/api/health", (req, res) => {
    res.json({
      ok: true,
      status: "up",
      service: "marketing-powerhouse",
      time: new Date().toISOString(),
      public: true,
      detail: "Minimal liveness response only; detailed readiness requires operator authentication.",
    });
  });
}

module.exports = { mountHealth };
