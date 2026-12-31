/**
 * @jest-environment node
 */
const { spawn } = require("node:child_process");
const path = require("node:path");

describe("production server entry", () => {
  test("starts with pilot safety and Fleet AI mounts wired", async () => {
    const port = 39000 + Math.floor(Math.random() * 1000);
    const child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
      env: {
        ...process.env,
        PORT: String(port),
        MP_PRIVATE_PILOT: "1",
        STUDIO_AUTH_REQUIRED: "1",
        STUDIO_PASSWORD: "test-start-password",
        FLEET_AI_WORKER_TOKEN: "test-worker-token",
        BIZDEV_DATA_PATH: `/tmp/m42-start-${port}-bizdev.json`,
        STUDIO_DATA_PATH: `/tmp/m42-start-${port}-studio.json`,
        FLEET_AI_QUEUE_PATH: `/tmp/m42-start-${port}-queue.json`,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    const started = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), 5000);
      child.stdout.on("data", () => {
        if (stdout.includes(`port ${port}`)) {
          clearTimeout(timer);
          resolve(true);
        }
      });
      child.on("exit", () => {
        clearTimeout(timer);
        resolve(false);
      });
    });
    child.kill("SIGTERM");
    if (child.exitCode == null) await new Promise((resolve) => child.once("exit", resolve));
    expect(started).toBe(true);
    expect(stderr).not.toMatch(/ReferenceError|mountPilotSafety|mountFleetAi/);
  }, 10000);
});
