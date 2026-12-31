const { unsupportedClaims } = require("../src/fleetQualityGate");

function outputText(result) {
  if (!result || typeof result !== "object") return "";
  if (typeof result.text === "string") return result.text;
  if (Array.isArray(result.content)) return result.content.map((part) => part && typeof part.text === "string" ? part.text : "").filter(Boolean).join("\n");
  return "";
}

function reviewAiOutput(result, capability = "text-generation") {
  const text = outputText(result);
  const findings = [];
  if (!text.trim()) findings.push("output contained no readable text");
  findings.push(...unsupportedClaims(text));
  if (capability === "consulting") {
    if (!/\b(?:evidence|source|supplied|observed|owner-reported)\b/i.test(text)) findings.push("consulting output lacks evidence grounding");
    if (!/\b(?:uncertain|unknown|cannot determine|not proven|confidence)\b/i.test(text)) findings.push("consulting output lacks uncertainty calibration");
    if (!/\b(?:next step|measure|test|before changing|do not change yet)\b/i.test(text)) findings.push("consulting output lacks a measurable next step");
  }
  return {
    status: findings.length ? "review-required" : "passed",
    findings,
    checkedAt: new Date().toISOString(),
    gate: "unsupported-claims-grounding-v1",
  };
}

module.exports = { reviewAiOutput, outputText };
