const US_STATES = [
  ["AL", "Alabama"], ["AK", "Alaska"], ["AZ", "Arizona"], ["AR", "Arkansas"], ["CA", "California"], ["CO", "Colorado"], ["CT", "Connecticut"], ["DE", "Delaware"], ["FL", "Florida"], ["GA", "Georgia"],
  ["HI", "Hawaii"], ["ID", "Idaho"], ["IL", "Illinois"], ["IN", "Indiana"], ["IA", "Iowa"], ["KS", "Kansas"], ["KY", "Kentucky"], ["LA", "Louisiana"], ["ME", "Maine"], ["MD", "Maryland"],
  ["MA", "Massachusetts"], ["MI", "Michigan"], ["MN", "Minnesota"], ["MS", "Mississippi"], ["MO", "Missouri"], ["MT", "Montana"], ["NE", "Nebraska"], ["NV", "Nevada"], ["NH", "New Hampshire"],
  ["NJ", "New Jersey"], ["NM", "New Mexico"], ["NY", "New York"], ["NC", "North Carolina"], ["ND", "North Dakota"], ["OH", "Ohio"], ["OK", "Oklahoma"], ["OR", "Oregon"], ["PA", "Pennsylvania"],
  ["RI", "Rhode Island"], ["SC", "South Carolina"], ["SD", "South Dakota"], ["TN", "Tennessee"], ["TX", "Texas"], ["UT", "Utah"], ["VT", "Vermont"], ["VA", "Virginia"], ["WA", "Washington"],
  ["WV", "West Virginia"], ["WI", "Wisconsin"], ["WY", "Wyoming"], ["DC", "District of Columbia"],
];

const STATE_BY_ALIAS = new Map();
for (const [code, name] of US_STATES) {
  STATE_BY_ALIAS.set(code.toLowerCase(), { code, name });
  STATE_BY_ALIAS.set(name.toLowerCase(), { code, name });
}

function compact(value, limit = 300) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, limit);
}

function escapeRegExp(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stateFromText(value) {
  return STATE_BY_ALIAS.get(compact(value, 80).toLowerCase().replace(/\./g, "")) || null;
}

function parseUsLocationScope(input) {
  const raw = compact(input, 180);
  const normalized = raw.toLowerCase().replace(/\./g, "").replace(/\s+/g, " ").trim();
  const base = {
    raw,
    normalized,
    kind: "custom",
    recognized: false,
    nationwide: false,
    city: "",
    county: "",
    stateCode: "",
    stateName: "",
    zip: "",
    label: raw,
  };
  if (!raw) return { ...base, kind: "missing", label: "" };
  if (/^(?:nationwide|national|united states|u s a|usa|u s|us|all states|50 states|united states of america)$/.test(normalized)) {
    return { ...base, kind: "nationwide", recognized: true, nationwide: true, label: "Nationwide United States" };
  }
  const zipMatch = normalized.match(/^(\d{5})(?:-(\d{4}))?$/);
  if (zipMatch) return { ...base, kind: "zip", recognized: true, zip: zipMatch[1], label: zipMatch[1] };
  const directState = stateFromText(normalized.replace(/\s+statewide$/, "").replace(/\s+state$/, ""));
  if (directState && (/^(?:[a-z ]+)$/.test(normalized))) {
    return { ...base, kind: "statewide", recognized: true, stateCode: directState.code, stateName: directState.name, label: `${directState.name} statewide` };
  }
  const parts = raw.split(",").map((part) => compact(part, 100)).filter(Boolean);
  if (parts.length >= 2) {
    const state = stateFromText(parts[parts.length - 1]);
    if (state) {
      const place = parts.slice(0, -1).join(", ");
      const placeNormalized = compact(place, 140).toLowerCase();
      if (!place || /^(?:statewide|entire state|all)$/.test(placeNormalized)) {
        return { ...base, kind: "statewide", recognized: true, stateCode: state.code, stateName: state.name, label: `${state.name} statewide` };
      }
      const countyMatch = placeNormalized.match(/^(.+?)\s+county$/);
      if (countyMatch) {
        return { ...base, kind: "county-state", recognized: true, county: compact(place, 120), stateCode: state.code, stateName: state.name, label: `${place}, ${state.code}` };
      }
      return { ...base, kind: "city-state", recognized: true, city: compact(place, 120), stateCode: state.code, stateName: state.name, label: `${place}, ${state.code}` };
    }
  }
  return base;
}

function textHasState(text, scope) {
  const value = String(text || "").toLowerCase();
  if (!scope.stateCode) return false;
  const code = scope.stateCode.toLowerCase();
  const name = scope.stateName.toLowerCase();
  return new RegExp(`(?:^|[^a-z])${escapeRegExp(code)}(?:[^a-z]|$)`).test(value) || value.includes(name);
}

function locationMatchesScope(text, scopeInput) {
  const scope = typeof scopeInput === "string" ? parseUsLocationScope(scopeInput) : scopeInput;
  const value = compact(text, 1000).toLowerCase();
  if (!scope || scope.kind === "missing") return { match: true, precision: "unscoped", reason: "no location scope supplied" };
  if (scope.nationwide) return { match: true, precision: "nationwide", reason: "nationwide scope includes every United States location" };
  if (!scope.recognized) {
    const legacyArea = compact(scope.raw, 160).toLowerCase().split(/\s+/)[0];
    const match = legacyArea ? value.includes(legacyArea) : true;
    return { match, precision: "custom-text", reason: match ? "custom/fixture location text matched" : "custom/fixture location text did not match" };
  }
  if (scope.kind === "statewide") {
    const match = textHasState(value, scope);
    return { match, precision: "statewide", reason: match ? `${scope.stateName} evidence matched` : `no ${scope.stateName} evidence matched` };
  }
  if (scope.kind === "city-state") {
    const city = scope.city.toLowerCase();
    const match = value.includes(city) && textHasState(value, scope);
    return { match, precision: "city-state", reason: match ? `${scope.city}, ${scope.stateCode} evidence matched` : `${scope.city}, ${scope.stateCode} was not shown in the row evidence` };
  }
  if (scope.kind === "county-state") {
    const county = scope.county.toLowerCase();
    const match = value.includes(county) && textHasState(value, scope);
    return { match, precision: match ? "county-exact" : "county-unproven", reason: match ? `${scope.county}, ${scope.stateCode} evidence matched` : "the row did not prove the requested county; city/county mapping is not invented" };
  }
  if (scope.kind === "zip") {
    const match = value.includes(scope.zip);
    return { match, precision: match ? "zip-exact" : "zip-unproven", reason: match ? `${scope.zip} evidence matched` : "the row did not show the requested ZIP; city/ZIP mapping is not invented" };
  }
  return { match: false, precision: "unknown", reason: "unsupported location scope" };
}

function industryScope(targetIndustries = []) {
  const raw = (Array.isArray(targetIndustries) ? targetIndustries : [targetIndustries]).map((item) => compact(item, 120)).filter(Boolean);
  const allIndustries = raw.some((item) => /^(?:all industries|all|any industry|any industries|all categories|all businesses|\*)$/i.test(item));
  const terms = allIndustries ? [] : raw.map((item) => {
    const phrase = item.toLowerCase();
    const tokens = phrase.split(/[^a-z0-9]+/).filter((token) => token.length > 2 && !["services", "service", "business", "businesses", "company", "companies", "and", "the"].includes(token));
    return { label: item, phrase, tokens };
  });
  return { raw, allIndustries, terms, label: allIndustries ? "All Industries" : raw.join(", ") };
}

function industryMatches(targetIndustries, textInput) {
  const scope = industryScope(targetIndustries);
  const text = compact(textInput, 2500).toLowerCase();
  if (scope.allIndustries) return { match: true, allIndustries: true, matched: "all-industries", reason: "all-industry scope does not require a category match" };
  if (!scope.terms.length) return { match: true, allIndustries: false, matched: "", reason: "no industry filter supplied" };
  for (const term of scope.terms) {
    if (text.includes(term.phrase)) return { match: true, allIndustries: false, matched: term.label, reason: `category keyword '${term.label}' matched` };
    if (term.tokens.length && term.tokens.every((token) => text.includes(token))) return { match: true, allIndustries: false, matched: term.label, reason: `category keyword tokens for '${term.label}' matched` };
  }
  return { match: false, allIndustries: false, matched: "", reason: "no requested category/keyword matched the row evidence" };
}

function firstIndustryKeyword(targetIndustries = []) {
  const scope = industryScope(targetIndustries);
  return scope.allIndustries ? "" : (scope.terms[0]?.label || "");
}

function slugifyScopePart(value) {
  return compact(value, 120).toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

module.exports = {
  US_STATES,
  parseUsLocationScope,
  locationMatchesScope,
  industryScope,
  industryMatches,
  firstIndustryKeyword,
  slugifyScopePart,
};
