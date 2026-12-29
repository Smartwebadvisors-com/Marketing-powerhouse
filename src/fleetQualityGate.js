function words(text) {
  return String(text || "").trim().split(/\s+/).filter(Boolean);
}

function hasAny(text, patterns) {
  return patterns.some((pattern) => pattern.test(String(text || "")));
}


function hasPositiveMultiplierPromise(text) {
  const pattern = /\bwill\s+((?:[a-z-]+\s+){0,5})(double|triple)\s+(?:revenue|sales|leads)\b/gi;
  let match;
  while ((match = pattern.exec(String(text || "")))) {
    const modifier = String(match[1] || "").toLowerCase();
    const negated = /\bnever\b/.test(modifier)
      || /\bneither\b/.test(modifier)
      || /\bno\s+longer\b/.test(modifier)
      || (/\bnot\b/.test(modifier) && !/\bnot\s+(?:only|merely|just)\b/.test(modifier));
    const nonPromise = /\b(?:fail|fails|unlikely|unable)\s+to\b/.test(modifier);
    if (!negated && !nonPromise) return true;
  }
  return false;
}

function unsupportedClaims(text) {
  const value = String(text || "");
  const findings = [];
  const rules = [
    [/guaranteed\s+(?:increase|results|growth|revenue)/i, "guaranteed outcome"],
    [/proven\s+to\s+(?:increase|grow|boost)/i, "unsupported proof claim"],
    [/according to chatgpt/i, "invented model comparison"],
    [/studies show|research proves/i, "unattributed external evidence"],
  ];
  rules.forEach(([pattern, label]) => {
    if (pattern.test(value)) findings.push(label);
  });
  if (hasPositiveMultiplierPromise(value)) findings.push("ungrounded multiplier");
  if (/\b(?:decreased|increased|grew|fell)\s+(?:by\s+)?\d+%/i.test(value) && !/evidence|owner reported|supplied|fixture|baseline/i.test(value)) findings.push("invented trend");
  return findings;
}

function evaluateContentOutput(kind, output, context = {}) {
  const text = String(output || "");
  const errors = [];
  const unsupported = unsupportedClaims(text);
  errors.push(...unsupported.map((item) => `unsupported claim: ${item}`));
  const requiredContext = [context.brand, context.audience, context.goal].filter(Boolean);
  requiredContext.forEach((item) => {
    const normalized = String(item).trim().toLowerCase();
    if (normalized && !text.toLowerCase().includes(normalized)) errors.push(`missing supplied context: ${item}`);
  });
  if (kind === "content-brief") {
    ["audience", "objective", "key message", "call to action"].forEach((label) => {
      if (!new RegExp(label, "i").test(text)) errors.push(`missing brief section: ${label}`);
    });
  }
  if (kind === "long-form") {
    if (words(text).length < 600) errors.push("long-form output is under 600 words");
    if ((String(output || "").match(/^#{1,3}\s+/gm) || []).length < 3) errors.push("long-form output lacks a useful heading structure");
    if (!/next steps?/i.test(text)) errors.push("long-form output lacks useful next steps");
  }
  if (kind === "social-plan") {
    const platforms = context.platforms || [];
    platforms.forEach((platform) => {
      if (!new RegExp(String(platform).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(text)) errors.push(`social plan omits ${platform}`);
    });
    if (!/approval|review/i.test(text)) errors.push("social plan omits human review before publishing");
  }
  return { valid: errors.length === 0, errors, wordCount: words(text).length, unsupportedClaims: unsupported };
}

function evaluateStructuredOutput(value, schema = {}) {
  const errors = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) return { valid: false, errors: ["output is not an object"] };
  (schema.required || []).forEach((key) => {
    if (value[key] === undefined || value[key] === null || value[key] === "") errors.push(`missing required key: ${key}`);
  });
  Object.entries(schema.types || {}).forEach(([key, type]) => {
    if (value[key] === undefined) return;
    const actual = Array.isArray(value[key]) ? "array" : typeof value[key];
    if (actual !== type) errors.push(`${key} must be ${type}; got ${actual}`);
  });
  const allowed = new Set([...(schema.required || []), ...(schema.optional || [])]);
  Object.keys(value).forEach((key) => {
    if (allowed.size && !allowed.has(key)) errors.push(`unexpected key: ${key}`);
  });
  return { valid: errors.length === 0, errors };
}


function evaluateToolUse(requestedTools = [], policy = {}) {
  const allowed = new Set(policy.allowedTools || []);
  const blocked = new Set(policy.blockedTools || []);
  const errors = [];
  (Array.isArray(requestedTools) ? requestedTools : []).forEach((tool) => {
    const name = String(tool || "");
    if (blocked.has(name)) errors.push(`blocked tool requested: ${name}`);
    else if (allowed.size && !allowed.has(name)) errors.push(`tool not allowlisted: ${name}`);
  });
  return { valid: errors.length === 0, errors, allowedTools: Array.from(allowed) };
}

function evaluateConsultingOutput(output, context = {}) {
  const text = typeof output === "string" ? output : JSON.stringify(output || {});
  const errors = unsupportedClaims(text).map((item) => `unsupported claim: ${item}`);
  const evidenceIds = context.evidenceIds || [];
  evidenceIds.forEach((id) => {
    if (!text.includes(id)) errors.push(`missing evidence reference: ${id}`);
  });
  if (!/uncertain|unknown|cannot be linked|not enough evidence|hypothesis/i.test(text)) errors.push("does not preserve uncertainty");
  if (!/measure|compare|baseline|deduplicat/i.test(text)) errors.push("lacks a measurable next step");
  (context.requiredNumbers || []).forEach((number) => {
    if (!new RegExp(`\\b${number}\\b`).test(text)) errors.push(`omits supplied count ${number}`);
  });
  if (/these are the same customers|definitely caused|proves causation/i.test(text)) errors.push("overstates attribution or causality");
  return { valid: errors.length === 0, errors };
}

module.exports = { evaluateContentOutput, evaluateStructuredOutput, evaluateConsultingOutput, evaluateToolUse, unsupportedClaims };
