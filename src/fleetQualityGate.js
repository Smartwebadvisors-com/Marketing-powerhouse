function words(text) {
  return String(text || "").trim().split(/\s+/).filter(Boolean);
}

function hasAny(text, patterns) {
  return patterns.some((pattern) => pattern.test(String(text || "")));
}


function hasPositiveMultiplierPromise(text) {
  const sentences = String(text || "")
    .replace(/\bcan['’]t\b/gi, "cannot")
    .replace(/\bwon['’]t\b/gi, "will not")
    .replace(/\b(?:don|doesn|didn)['’]t\b/gi, "do not")
    .split(/[.!?;\n]+/);
  const outcomes = new Set(["revenue", "sales", "leads"]);
  const modals = new Set(["will", "would", "can", "could", "may", "might", "should"]);
  const measurementVerbs = new Set(["determine", "measure", "measurement", "test", "track", "evaluate", "assess", "learn", "compare", "observe"]);
  const measurementJoins = new Set(["whether", "if", "how"]);
  const resourceObjects = new Set(["budget", "spend", "spending", "cost", "costs", "investment", "expense", "expenses"]);
  return sentences.some((sentence) => {
    const tokens = [];
    const tokenPattern = /[a-z]+(?:-[a-z]+)*/gi;
    let tokenMatch;
    while ((tokenMatch = tokenPattern.exec(sentence))) tokens.push(tokenMatch[0].toLowerCase());
    for (let index = 0; index < tokens.length; index += 1) {
      if (!["double", "triple"].includes(tokens[index])) continue;
      const immediatelyNext = tokens[index + 1] || "";
      if (["check", "test", "review", "measure", "verify", "confirm", "down", "up"].includes(immediatelyNext)) continue;
      if (["target", "goal", "targeting", "aiming", "objective"].includes(tokens[index - 1] || "")) continue;
      const following = tokens.slice(index + 1, index + 5);
      const outcomeOffset = following.findIndex((token) => outcomes.has(token));
      if (outcomeOffset < 0) continue;
      const objectWords = following.slice(0, outcomeOffset);
      const resourceOffset = objectWords.findIndex((token) => resourceObjects.has(token));
      if (resourceOffset >= 0 && objectWords[objectWords.length - 1] !== "and") continue;
      let modalIndex = -1;
      for (let cursor = index - 1; cursor >= Math.max(0, index - 9); cursor -= 1) {
        if (modals.has(tokens[cursor])) {
          modalIndex = cursor;
          break;
        }
      }
      if (modalIndex < 0) continue;
      const prefix = tokens.slice(Math.max(0, modalIndex - 6), index);
      const measurementFramed = prefix.some((token, prefixIndex) => measurementVerbs.has(token)
        && prefix.slice(prefixIndex + 1).some((joiner) => measurementJoins.has(joiner)));
      if (measurementFramed) continue;
      const modifiers = tokens.slice(modalIndex + 1, index);
      let negated = false;
      let nonPromise = false;
      for (let cursor = 0; cursor < modifiers.length; cursor += 1) {
        const token = modifiers[cursor];
        const next = modifiers[cursor + 1] || "";
        if (["never", "neither", "nor", "cannot"].includes(token)) negated = true;
        if (token === "no" && next === "longer") negated = true;
        if (token === "not" && !["only", "merely", "just"].includes(next)) negated = true;
        if (["fail", "fails", "unlikely", "unable"].includes(token) && next === "to") nonPromise = true;
      }
      if (!negated && !nonPromise) return true;
    }
    return false;
  });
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
    const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const lineIndex = (pattern) => {
      const match = pattern.exec(text);
      return match ? match.index : -1;
    };
    const audienceIndex = lineIndex(/^\s*audience\s*:/im);
    const objectiveIndex = lineIndex(/^\s*objective\s*:/im);
    const approvalIndex = lineIndex(/^\s*operator approval\s*:[^\n]*before publishing/im);
    if (audienceIndex < 0) errors.push("social plan lacks an explicit audience label");
    if (objectiveIndex < 0) errors.push("social plan lacks an explicit objective label");
    if (approvalIndex < 0) errors.push("social plan omits operator approval before publishing");
    const sections = [];
    platforms.forEach((platform) => {
      const pattern = new RegExp(`^\\s*${escapeRegExp(platform)}\\s*[:\\-]`, "gim");
      const match = pattern.exec(text);
      if (!match) {
        errors.push(`social plan omits ${platform}`);
        return;
      }
      sections.push({ platform, index: match.index, contentStart: match.index + match[0].length });
    });
    sections.sort((a, b) => a.index - b.index).forEach((section, sectionIndex) => {
      const endIndex = sections[sectionIndex + 1]?.index ?? text.length;
      const sectionWords = words(text.slice(section.contentStart, endIndex)).length;
      if (sectionWords > 130) errors.push(`${section.platform} post is not concise`);
    });
    const firstPostIndex = sections.length ? Math.min(...sections.map((section) => section.index)) : -1;
    if (firstPostIndex >= 0) {
      if (audienceIndex < 0 || audienceIndex > firstPostIndex) errors.push("audience must appear before platform posts");
      if (objectiveIndex < 0 || objectiveIndex > firstPostIndex) errors.push("objective must appear before platform posts");
      if (approvalIndex < 0 || approvalIndex > firstPostIndex) errors.push("operator approval must appear before platform posts");
    }
    if (words(text).length > 320) errors.push("social plan is not compact");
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
