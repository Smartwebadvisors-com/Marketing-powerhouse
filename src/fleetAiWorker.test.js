/**
 * @jest-environment node
 */
const { config, detectCapabilities, executeLocal, pollOnce } = require("../scripts/fleet-ai-worker.cjs");

function json(data, ok = true, status = 200) {
  return Promise.resolve({ ok, status, text: async () => JSON.stringify(data) });
}

describe("private fleet AI worker", () => {
  test("accepts authenticated HTTPS control but rejects insecure control and public model endpoints", () => {
    expect(config({ MP_SERVER_URL: "https://larry-powerhouse.p2psites.com", MP_MODEL_ENDPOINT: "http://127.0.0.1:11434/api/generate", FLEET_AI_WORKER_TOKEN: "token" }).serverUrl).toMatch(/^https:\/\/larry-powerhouse\.p2psites\.com/);
    expect(config({ MP_SERVER_URL: "http://public.example", MP_MODEL_ENDPOINT: "http://127.0.0.1:11434/api/generate", FLEET_AI_WORKER_TOKEN: "token" }).serverUrl).toBeNull();
    expect(config({ MP_SERVER_URL: "http://127.0.0.1:3003", MP_MODEL_ENDPOINT: "https://public.example/api/generate", FLEET_AI_WORKER_TOKEN: "token" }).endpoint).toBeNull();
  });

  test("blocks cloud-backed model selection", () => {
    expect(config({ MP_SERVER_URL: "http://127.0.0.1:3003", MP_MODEL_ENDPOINT: "http://127.0.0.1:11434/api/generate", MP_MODEL_NAME: "qwen-cloud", FLEET_AI_WORKER_TOKEN: "token" }).model).toBe("qwen-cloud");
    return pollOnce({ MP_SERVER_URL: "http://127.0.0.1:3003", MP_MODEL_ENDPOINT: "http://127.0.0.1:11434/api/generate", MP_MODEL_NAME: "qwen-cloud", FLEET_AI_WORKER_TOKEN: "token" }, jest.fn()).then((result) => {
      expect(result.error).toMatch(/cloud-backed/i);
    });
  });

  test("detects Ollama models without downloading or changing anything", async () => {
    const fetchImpl = jest.fn(() => json({ models: [{ name: "qwen2.5:7b-instruct" }, { name: "qwen2.5:14b-instruct" }] }));
    const detected = await detectCapabilities({ endpoint: "http://127.0.0.1:11434/api/generate", model: "qwen2.5:7b-instruct" }, fetchImpl);
    expect(detected).toMatchObject({ ok: true, interface: "ollama-generate" });
    expect(detected.models).toContain("qwen2.5:14b-instruct");
    expect(String(fetchImpl.mock.calls[0][0])).toBe("http://127.0.0.1:11434/api/tags");
    expect(fetchImpl.mock.calls[0][1].redirect).toBe("manual");
  });

  test("treats missing OpenAI model discovery as configured-model-only but network failure as unavailable", async () => {
    const missingList = await detectCapabilities({ endpoint: "http://127.0.0.1:9000/v1/chat/completions", model: "fictional-local" }, jest.fn(() => json({ error: "missing" }, false, 404)));
    expect(missingList).toMatchObject({ ok: true, modelDiscovery: "configured-model-only", models: ["fictional-local"] });
    const offline = await detectCapabilities({ endpoint: "http://127.0.0.1:9000/v1/chat/completions", model: "fictional-local" }, jest.fn(() => Promise.reject(new Error("offline"))));
    expect(offline.ok).toBe(false);
  });

  test("executes a fictional Ollama chat job locally", async () => {
    const fetchImpl = jest.fn(() => json({ response: "grounded fictional answer" }));
    const result = await executeLocal({ payload: { system: "Use only supplied facts.", messages: [{ role: "user", content: "Assess example.test" }] } }, { endpoint: "http://127.0.0.1:11434/api/generate", model: "qwen2.5:7b-instruct", timeoutMs: 1000 }, fetchImpl);
    expect(result).toMatchObject({ text: "grounded fictional answer", interface: "ollama-generate", model: "qwen2.5:7b-instruct" });
    const sent = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(sent.model).toBe("qwen2.5:7b-instruct");
    expect(sent.prompt).toContain("example.test");
  });

  test("exact model jobs reject mismatched workers before any substitution", async () => {
    const fetchImpl = jest.fn(() => json({ response: "wrong model" }));
    await expect(executeLocal({ requiredModel: "qwen2.5:14b-instruct", payload: { messages: [{ role: "user", content: "fictional exact model test" }] } }, { endpoint: "http://127.0.0.1:11434/api/generate", model: "qwen2.5:0.5b", timeoutMs: 1000 }, fetchImpl)).rejects.toThrow(/exact model mismatch/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test("falls back to a verified local model when the preferred self-hosted model times out or returns empty", async () => {
    let calls = 0;
    const fetchImpl = jest.fn((url, options = {}) => {
      calls += 1;
      const model = JSON.parse(options.body || "{}").model;
      if (model === "qwen2.5-coder:14b") return json({ response: "" });
      return json({ response: "fallback constrained answer" });
    });
    const result = await executeLocal({ payload: { messages: [{ role: "user", content: "fictional timeout regression" }] } }, { endpoint: "http://127.0.0.1:11434/api/generate", model: "qwen2.5-coder:14b", fallbackModel: "qwen2.5:0.5b", timeoutMs: 1000 }, fetchImpl);
    expect(result).toMatchObject({ text: "fallback constrained answer", model: "qwen2.5:0.5b", requestedModel: "qwen2.5-coder:14b", fallbackUsed: true });
    expect(calls).toBe(2);
  });

  test("polls outbound, completes a leased job and does not lease when the worker is unavailable", async () => {
    const env = {
      MP_SERVER_URL: "http://127.0.0.1:3003",
      MP_MODEL_ENDPOINT: "http://127.0.0.1:11434/api/generate",
      MP_MODEL_NAME: "qwen2.5:7b-instruct",
      FLEET_AI_WORKER_TOKEN: "worker-token",
      FLEET_AI_WORKER_ID: "windows-test",
    };
    const offline = await pollOnce(env, jest.fn(() => Promise.reject(new Error("offline"))));
    expect(offline.ok).toBe(false);
    expect(offline.error).toMatch(/endpoint unavailable|capability detection failed/);

    const calls = [];
    const fetchImpl = jest.fn((url, options = {}) => {
      calls.push([String(url), options.method || "GET"]);
      if (String(url).endsWith("/api/tags")) return json({ models: [{ name: "qwen2.5:7b-instruct" }] });
      if (String(url).endsWith("/api/fleet-ai/worker/heartbeat")) return json({ ok: true, workerId: "windows-test" });
      if (String(url).endsWith("/api/fleet-ai/worker/poll")) return json({ job: { id: "job1", leaseToken: "lease", payload: { messages: [{ role: "user", content: "fictional example.test" }] } } });
      if (String(url).endsWith("/api/generate")) return json({ response: "local fictional output" });
      if (String(url).endsWith("/api/fleet-ai/worker/complete")) return json({ ok: true });
      return json({}, false, 404);
    });
    const result = await pollOnce(env, fetchImpl);
    expect(result).toMatchObject({ ok: true, leased: true, jobId: "job1", completed: true });
    expect(calls.filter(([url]) => url.endsWith("/api/fleet-ai/worker/heartbeat"))).toHaveLength(1);
    expect(calls.filter(([url]) => url.endsWith("/api/fleet-ai/worker/poll"))).toHaveLength(1);
    expect(calls.filter(([url]) => url.endsWith("/api/fleet-ai/worker/complete"))).toHaveLength(1);
    const completion = JSON.parse(fetchImpl.mock.calls.find(([url]) => String(url).endsWith("/api/fleet-ai/worker/complete"))[1].body);
    expect(completion.route).toMatchObject({ provider: "fleet-worker-self-hosted", externalInference: false, paid: false });
  });

  test("deterministic retrieval still leases and fails safely when the local model endpoint is offline", async () => {
    const env = {
      MP_SERVER_URL: "http://127.0.0.1:3003",
      MP_MODEL_ENDPOINT: "http://127.0.0.1:11434/api/generate",
      MP_MODEL_NAME: "qwen2.5:7b-instruct",
      FLEET_AI_WORKER_TOKEN: "worker-token",
      FLEET_AI_WORKER_ID: "windows-test",
      MP_PRIVATE_PILOT: "1",
    };
    const response = (status, text = "", type = "text/plain") => Promise.resolve({
      ok: status < 400,
      status,
      headers: { get: (name) => String(name).toLowerCase() === "content-type" ? type : null },
      text: async () => text,
    });
    const fetchImpl = jest.fn((url) => {
      const target = String(url);
      if (target.endsWith("/api/tags")) return Promise.reject(new Error("fictional offline model endpoint"));
      if (target.endsWith("/api/fleet-ai/worker/heartbeat")) return json({ ok: true, workerId: "windows-test" });
      if (target.endsWith("/api/fleet-ai/worker/poll")) return json({ job: { id: "retrievaljob", leaseToken: "lease", capability: "prospect-evidence-retrieval", payload: { jobKind: "prospect-source", source: { id: "source", url: "http://127.0.0.1:43981/directory.csv", format: "csv" } } } });
      if (target.endsWith("/robots.txt")) return response(404, "not found", "text/plain");
      if (target.endsWith("/directory.csv")) return response(500, "fictional source failure", "text/csv");
      if (target.endsWith("/api/fleet-ai/worker/complete")) return json({ ok: true });
      return json({}, false, 404);
    });
    const result = await pollOnce(env, fetchImpl);
    expect(result.leased).toBe(true);
    const pollBody = JSON.parse(fetchImpl.mock.calls.find(([url]) => String(url).endsWith("/api/fleet-ai/worker/poll"))[1].body);
    expect(pollBody.capabilities).toEqual(["prospect-evidence-retrieval"]);
    const completion = JSON.parse(fetchImpl.mock.calls.find(([url]) => String(url).endsWith("/api/fleet-ai/worker/complete"))[1].body);
    expect(completion.ok).toBe(false);
    expect(completion.error).toMatch(/HTTP 500/);
  });

});
