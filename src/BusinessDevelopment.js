import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildBgaHandoff,
  validateBgaClientRecord,
  complimentaryReview,
  comprehensiveAssessment,
  exportCsv,
  findDuplicateGroups,
  makeDraft,
  mergeWorkspaceStates,
  normalizeDomain,
  normalizeEmail,
  normalizePhone,
  parseCsv,
  recommendedNext,
  scoreOrganization,
  seedDemoState,
  workspaceFitsServerLimit,
  workspaceSizeBytes,
  uid,
  isoNow,
  normalizeClientDocument,
  flattenClientDocument,
  clientDocumentReplaceSectionByKey,
  clientDocumentAppendToSectionByKey,
  filterNovelClientBlocks,
  dedupeGeneratedClientDocument,
  estimateComplimentaryCapacity,
} from "./bizdevLogic";
import {
  fictionalDiscoverySources,
  previewDiscoveryCandidates,
  runFictionalDiscovery,
  pipelineSnapshot,
  availableConsultationSlots,
  utcToZoneParts,
  bookConsultation,
  rescheduleConsultation,
  cancelConsultation,
  completeConsultation,
  createMockCheckoutOrder,
  processMockCheckoutEvent,
  buildAggregatePaidIntake,
  dailyPriorities,
  operatorOnboarding,
  releaseReadinessAudit,
  reconcileObsoleteTasks,
} from "./bizdevWorkflow";
import {
  approveFleetCandidate,
  fictionalFleetStatusFixture,
  fleetAutomationDefaults,
  fleetDailyDashboard,
  fleetRoutingView,
  importApprovedFleetCandidates,
  previewFleetCandidates,
  runDueRecurringFleetDiscovery,
  runFleetDiscovery,
  skipFleetCandidate,
  updateFleetDiscoveryAutomation,
} from "./fleetIntelligence";
import { claimFleetAutoCheckLock, shouldRunFleetAutoCheck, workspacesMateriallyEqual } from "./fleetAutoCheck";
import {
  approveOutreachMessage,
  createOutreachSequence,
  createSimulatedOutreachAdapters,
  dispatchOutreach,
  editOutreachMessage,
  outreachConsentBlockedOrganizations,
  outreachEligibleOrganizations,
  outreachFunnelMetrics,
  overrideOutreachMessage,
  queueOutreachMessage,
  reconcileOutreach,
  recordOutreachEvent,
} from "./bizdevOutreach";
import "./BusinessDevelopment.css";

const numberInputWheelProps = { onWheel: (event) => event.currentTarget.blur() };

const EMPTY_PAID_FORM = { organizationId: "", goal: "", owner: "Owner", scopeConfirmed: false, engagementConfirmed: false, currency: "", period: "", unitPrice: "", variableCostPerJob: "", units: "", periodFixedCosts: "", inquiriesTotal: "", qualifiedInquiries: "", estimatesIssued: "", openEstimates: "", wonEstimates: "", lostEstimates: "", capacity: "", cashTiming: "" };

function resetScopedApprovalControlsForScopeChange(event) {
  const form = event.currentTarget?.form;
  if (!form) return;
  ["liveActivationEnabled", "liveActivationTerritoryApproved", "permissionConfirmed", "sourcesApproved"].forEach((name) => {
    if (form.elements[name]) form.elements[name].checked = false;
  });
}

function prospectDiscoveryConfigFromForm(form, prior = {}) {
  const targetIndustries = String(form.get("targetIndustries") || "").split(",").map((item) => item.trim()).filter(Boolean);
  const serviceArea = String(form.get("serviceArea") || "").trim();
  const urls = String(form.get("sourceUrls") || "").split(/\n+/).map((item) => item.trim()).filter(Boolean);
  const permissionConfirmed = form.get("permissionConfirmed") === "on";
  const sourcesApproved = form.get("sourcesApproved") === "on";
  const format = String(form.get("sourceFormat") || "csv");
  const type = String(form.get("sourceType") || "directory-feed");
  const retrieveWebsites = form.get("retrieveWebsites") === "on";
  const priorActivation = prior.liveActivation || { enabled: false, attestation: "", territoryApproved: false };
  const activationRequested = form.get("liveActivationEnabled") === "on";
  const activationAttestation = String(form.get("liveActivationAttestation") || "").trim();
  const activationTerritoryApproved = form.get("liveActivationTerritoryApproved") === "on";
  const scopeKey = `${targetIndustries.join(", ").toLowerCase()}|${serviceArea.toLowerCase()}`;
  const scopedLiveActivation = activationRequested && activationAttestation === "I authorize live permitted source retrieval" && activationTerritoryApproved;
  const maxRows = Number(form.get("maxRowsPerSource") || 10);
  const desiredResultCount = Number(form.get("desiredResultCount") || 3);
  const sourceTypes = ["directory-feed", "weblink-atlas-directory", "originalyp-directory", "servicejan-directory", "referral-inbox", "manual-csv", "manual-url", "inbound-export"];
  const priorByUrl = new Map((Array.isArray(prior.approvedSources) ? prior.approvedSources : []).filter((source) => source.url).map((source) => [source.url, source]));
  const approvedSources = urls.map((line, index) => {
    const parts = line.split("|").map((part) => part.trim()).filter(Boolean);
    const typed = parts.length > 1 && sourceTypes.includes(parts[0]) && /^https?:\/\//i.test(parts[1]);
    const url = typed ? parts[1] : line;
    const priorSource = priorByUrl.get(url) || {};
    const rowType = typed ? parts[0] : (priorSource.type || type);
    const rowLabel = typed && parts[2] ? parts[2] : priorSource.label;
    return {
      id: priorSource.id || `approved-source-${index + 1}`,
      label: rowLabel || `Approved ${rowType === "referral-inbox" ? "referral inbox" : rowType === "weblink-atlas-directory" ? "Weblink/Atlas directory" : rowType === "originalyp-directory" ? "OriginalYP directory" : rowType === "servicejan-directory" ? "ServiceJan directory" : "directory feed"} ${index + 1}`,
      type: rowType,
      url,
      format: priorSource.format || format,
      tenant: priorSource.tenant || (typed ? parts[3] || "" : ""),
      enabled: true,
      permissionConfirmed,
      operatorApproved: sourcesApproved,
      maxRows,
      retrieveWebsites,
    };
  });
  const manualContent = String(form.get("manualCsv") || "").trim();
  if (manualContent) approvedSources.push({
    id: "manual-csv-or-referral-rows",
    label: "Manual CSV / referral rows",
    type: type === "referral-inbox" ? "referral-inbox" : "manual-csv",
    format: "csv",
    inlineContent: manualContent,
    enabled: true,
    permissionConfirmed,
    operatorApproved: sourcesApproved,
    maxRows,
    retrieveWebsites,
  });
  return {
    enabled: form.get("enabled") === "on",
    operatorApproved: form.get("operatorApproved") === "on",
    targetIndustries,
    serviceArea,
    exclusions: String(form.get("exclusions") || ""),
    approvedSources,
    maxRowsPerSource: maxRows,
    desiredResultCount,
    autoGenerateSources: form.get("autoGenerateSources") === "on",
    sourcePermissionConfirmed: permissionConfirmed,
    sourcesOperatorApproved: sourcesApproved,
    nationwideBatchIndex: Number(form.get("nationwideBatchIndex") || prior.nationwideBatchIndex || 0),
    maxPagesPerSite: Number(form.get("maxPagesPerSite") || 3),
    maxRetrievalSeconds: Number(form.get("maxRetrievalSeconds") || 20),
    minRequestIntervalMs: Number(form.get("minRequestIntervalMs") || 10000),
    retrieveWebsites,
    displayFilters: {
      showNewOnly: form.get("showNewOnly") === "on",
      excludeReviewed: form.get("excludeReviewed") === "on",
    },
    schedule: {
      enabled: !scopedLiveActivation && form.get("scheduleEnabled") === "on",
      intervalMinutes: Number(form.get("intervalMinutes") || 1440),
      paused: form.get("schedulePaused") === "on",
      lastRunAt: prior.schedule?.lastRunAt || "",
    },
    liveActivation: scopedLiveActivation ? {
      ...(priorActivation || {}),
      enabled: true,
      attestation: activationAttestation,
      territoryApproved: true,
      approvedScopeKey: scopeKey,
      operatorRevokedAt: "",
    } : {
      ...(priorActivation || {}),
      enabled: false,
      attestation: "",
      territoryApproved: false,
      approvedScopeKey: "",
      ...(priorActivation?.enabled === true ? { operatorRevokedAt: isoNow() } : {}),
    },
    updatedAt: isoNow(),
  };
}

function OutreachEditorFields({ item, editable, onPatch }) {
  const serverValues = {
    recipient: item.recipient || "",
    sender: item.sender || "",
    timing: item.timing || "",
    scheduledFor: String(item.scheduledFor || "").slice(0, 10),
    subject: item.subject || "",
    body: item.body || "",
  };
  const [values, setValues] = useState(serverValues);
  const timersRef = useRef({});
  const dirtyRef = useRef({});

  useEffect(() => {
    setValues((current) => Object.fromEntries(Object.entries(serverValues).map(([key, serverValue]) => [key, dirtyRef.current[key] ? current[key] : serverValue])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, item.updatedAt, item.recipient, item.sender, item.timing, item.scheduledFor, item.subject, item.body]);

  useEffect(() => () => Object.values(timersRef.current).forEach((timer) => clearTimeout(timer)), []);

  const patchField = (key, value, delay = 250) => {
    dirtyRef.current[key] = true;
    setValues((current) => ({ ...current, [key]: value }));
    clearTimeout(timersRef.current[key]);
    timersRef.current[key] = setTimeout(() => {
      dirtyRef.current[key] = false;
      onPatch({ [key]: key === "scheduledFor" ? `${value}T09:00:00.000Z` : value });
    }, delay);
  };

  const flushField = (key) => {
    clearTimeout(timersRef.current[key]);
    if (!dirtyRef.current[key]) return;
    dirtyRef.current[key] = false;
    const value = values[key];
    onPatch({ [key]: key === "scheduledFor" ? `${value}T09:00:00.000Z` : value });
  };

  return <>
    <div className="bd-grid">
      <Field label="Recipient"><input type="email" value={values.recipient} readOnly={!editable} onBlur={() => flushField("recipient")} onChange={(e) => patchField("recipient", e.target.value)} /></Field>
      <Field label="Sender"><input value={values.sender} readOnly={!editable} onBlur={() => flushField("sender")} onChange={(e) => patchField("sender", e.target.value)} /></Field>
      <Field label="Timing"><input value={values.timing} readOnly={!editable} onBlur={() => flushField("timing")} onChange={(e) => patchField("timing", e.target.value)} /></Field>
      <Field label="Simulated send date"><input type="date" value={values.scheduledFor} readOnly={!editable} onBlur={() => flushField("scheduledFor")} onChange={(e) => patchField("scheduledFor", e.target.value, 0)} /></Field>
    </div>
    <Field label="Subject"><input value={values.subject} readOnly={!editable} onBlur={() => flushField("subject")} onChange={(e) => patchField("subject", e.target.value)} /></Field>
    <Field label="Email copy"><textarea rows={7} value={values.body} readOnly={!editable} onBlur={() => flushField("body")} onChange={(e) => patchField("body", e.target.value)} /></Field>
  </>;
}

function clientFacingEvidenceText(value) {
  return String(value || "")
    .replace(/\bthrough the demo inbound form\b/gi, "through the review request form")
    .replace(/\bdemo inbound form\b/gi, "review request form");
}

function splitAssessmentTitle(title) {
  const parts = String(title || "").split(" — ");
  if (parts.length < 2) return { report: String(title || "Untitled assessment"), client: "" };
  return { report: parts[0], client: parts.slice(1).join(" — ") };
}

function cleanSentence(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

function cleanDiagnosticWorkingText(value) {
  const text = String(value || "").replace(/^(?:a\s+)?working(?:[- ]route)?(?:\s+consequence)?\s*[:,]\s*/i, "");
  return cleanSentence(text.replace(/^([a-z])/u, (match) => match.toUpperCase()));
}

function stripEndingPunctuation(value) {
  return String(value || "").replace(/\s+/g, " ").trim().replace(/[.!\s]+$/, "");
}

function lowerInitial(value) {
  const text = stripEndingPunctuation(value);
  return text.replace(/^([A-Z])(?=[a-z])/u, (match) => match.toLowerCase());
}

function actionWithoutRepeatedCondition(value) {
  return lowerInitial(value).replace(/\s+(?:when|if|because)\s+.+$/i, "");
}

function intakeSupportClientBlocks(support) {
  if (!support) return [];
  const firstAction = actionWithoutRepeatedCondition(support.firstDecisionPath);
  const secondAction = actionWithoutRepeatedCondition(support.secondDecisionPath);
  return [
    { kind: "paragraph", text: `${cleanSentence(support.evidenceRequest)} Use it to see ${lowerInitial(support.decisionEvidenceClarifies)}.` },
    { kind: "bullet", text: `If the evidence points to the page or offer, ${firstAction}.` },
    { kind: "bullet", text: `If it points to the first reply or next step, ${secondAction}.` },
    { kind: "emphasis", text: cleanSentence(support.limitation) },
  ].filter((block) => block.text && !/\.\./.test(block.text));
}

function tokenizeInsightWords(text) {
  return Array.from(String(text || "").matchAll(/[\p{L}\p{N}'’-]+/gu)).map((match) => ({ word: match[0], start: match.index, end: match.index + match[0].length }));
}

function repeatedInsightContextReplacements(parts) {
  const tokenized = parts.map(tokenizeInsightWords);
  const replacements = parts.map(() => []);
  const overlaps = (list, start, end) => list.some((item) => start < item.end && end > item.start);
  for (let size = 8; size >= 4; size -= 1) {
    const locations = new Map();
    tokenized.forEach((tokens, fieldIndex) => {
      for (let index = 0; index + size <= tokens.length; index += 1) {
        const key = tokens.slice(index, index + size).map((token) => token.word.toLowerCase()).join(" ");
        if (!locations.has(key)) locations.set(key, []);
        locations.get(key).push({ fieldIndex, tokenIndex: index, start: tokens[index].start, end: tokens[index + size - 1].end, first: tokens[index].word.toLowerCase() });
      }
    });
    locations.forEach((list) => {
      if (new Set(list.map((item) => item.fieldIndex)).size < 2) return;
      const firstField = Math.min(...list.map((item) => item.fieldIndex));
      list.filter((item) => item.fieldIndex > firstField).forEach((item) => {
        if (overlaps(replacements[item.fieldIndex], item.start, item.end)) return;
        const fieldTokens = tokenized[item.fieldIndex];
        const endsField = item.tokenIndex + size === fieldTokens.length;
        if (firstField === 1 && /^(?:by|through|via|using)$/i.test(item.first)) replacements[item.fieldIndex].push({ ...item, replacement: "that way" });
        else if (endsField && /^(?:after|before|during)$/i.test(item.first)) replacements[item.fieldIndex].push({ ...item, replacement: "" });
      });
    });
  }
  return replacements;
}

function applyInsightReplacements(text, replacements) {
  return replacements
    .slice()
    .sort((a, b) => b.start - a.start)
    .reduce((result, item) => `${result.slice(0, item.start)}${item.replacement}${result.slice(item.end)}`, text)
    .replace(/\s+([,.;!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function compactDecisionInsightParts(insight) {
  const parts = [insight.hypothesis, insight.alternativeExplanation, insight.questionOrTest, insight.answerDependentChange].map(cleanSentence);
  const replacements = repeatedInsightContextReplacements(parts);
  return parts.map((part, index) => cleanSentence(applyInsightReplacements(part, replacements[index])));
}

function decisionInsightClientBlocks(insight) {
  if (!insight || insight.status !== "propose-insight") return [];
  const [hypothesis, alternative, questionOrTest, answerDependentChange] = compactDecisionInsightParts(insight);
  const text = `Hypothesis: ${hypothesis} ${alternative} ${questionOrTest} ${answerDependentChange}`;
  return [{ kind: "emphasis", text }];
}

export function mergeAdapterOutputs(content, data) {
  const readinessGaps = data.bgaReport?.readiness?.gaps || data.bgaValidation?.runtime?.readiness?.gaps || [];
  const adapterUnknowns = readinessGaps.slice(0, 3).map((gap) => `BGA schema-v2 readiness: ${gap.field} unknown — ${gap.reason}`);
  const calculation = data.bgaCalculation || null;
  const results = calculation?.output?.results || calculation?.output || null;
  let contributionScenario = null;
  let clientDocument = normalizeClientDocument(content);
  if (content.type === "paid" && results && results.contribution_per_unit !== undefined) {
    contributionScenario = {
      model: calculation.model || calculation.input?.model || "unit_economics",
      evidenceStatus: calculation.evidence_status || calculation.input?.evidence_status || "scenario",
      contributionPerUnit: String(results.contribution_per_unit),
      contributionMargin: results.contribution_margin == null ? null : String(results.contribution_margin),
      operatingResult: results.operating_result == null ? null : String(results.operating_result),
      limits: results.limits || calculation.limitations || "Arithmetic is not business validation.",
    };
    clientDocument = clientDocumentAppendToSectionByKey(clientDocument, "evidence-limits", "Evidence limits and unknowns", [{ kind: "paragraph", text: `Unit-economics scenario: at the operator-entered inputs, contribution per unit is ${contributionScenario.contributionPerUnit}${contributionScenario.contributionMargin ? ` and contribution margin is ${contributionScenario.contributionMargin}` : ""}. This is scenario arithmetic only, not verified actuals, demand, ROI or a profit claim.` }]);
  }
  const mpReview = data.mpModelReview || data.integration?.marketingPowerhouse?.qualityReview || data.mpOutput?.qualityReview || null;
  const preservedOperatorQuestions = content.type === "complimentary"
    ? (content.questions || []).filter((item) => /reply|profitable/i.test(String(item || ""))).map((item) => `Operator follow-up question preserved outside the one-page client report: ${item}`)
    : [];
  const mpInferenceUsed = data.integration?.marketingPowerhouse?.executedInference === true && mpReview?.actuallyUsed === true;
  if (mpInferenceUsed) {
    const insertion = [];
    const observationInsertion = [];
    const hypothesisInsertion = [];
    const insightBlocks = decisionInsightClientBlocks(data.mpOutput.decisionInsight);
    if (data.mpOutput.ownerSummary) observationInsertion.push({ kind: "paragraph", text: data.mpOutput.ownerSummary });
    (data.mpOutput.evidenceFindings || []).forEach((item) => observationInsertion.push({ kind: "bullet", text: clientFacingEvidenceText(item.text) }));
    const evidenceCorpus = JSON.stringify([...(content.sources || []).map((item) => item.excerpt || ""), ...(content.strengths || []).map((item) => item.text || ""), ...(content.opportunities || []).map((item) => `${item.observation || ""} ${item.implication || ""}`)]);
    const hasDiagnostic = content.type !== "paid" && Boolean(data.mpOutput.diagnosticStep);
    (data.mpOutput.recommendations || []).forEach((item) => {
      insertion.push({ kind: "paragraph", text: `${hasDiagnostic ? "If the route is hard to find: " : ""}${item.title} — ${item.description}` });
      insertion.push({ kind: "emphasis", text: `Measure: ${item.measure}` });
      (item.hypotheses || []).filter((hypothesis) => !/\bform\b/i.test(String(hypothesis || "")) || /\bform\b/i.test(evidenceCorpus)).forEach((hypothesis) => hypothesisInsertion.push({ kind: "bullet", text: `Hypothesis, not finding: ${hypothesis}` }));
    });
    if (hasDiagnostic) {
      const diagnostic = data.mpOutput.diagnosticStep;
      insertion.unshift({ kind: "emphasis", text: `Diagnostic: ${cleanSentence(diagnostic.step)} ${cleanSentence(diagnostic.decisionIfFails)} ${cleanDiagnosticWorkingText(diagnostic.decisionIfWorks)}${insightBlocks.length ? "" : ` This shows ${lowerInitial(diagnostic.learn)}.`}` });
    }
    if (content.type === "paid") {
      const decisionInsertion = [...observationInsertion, ...insertion, ...hypothesisInsertion];
      if (data.mpOutput.decisionSupport?.mainBottleneck) decisionInsertion.unshift({ kind: "emphasis", text: `Evidence-backed bottleneck or decision gap: ${data.mpOutput.decisionSupport.mainBottleneck}` });
      (data.mpOutput.tradeoffs || []).forEach((item) => decisionInsertion.push({ kind: "bullet", text: `Trade-off: ${item}` }));
      const ownerGoal = String(content.intake?.goal || "").trim();
      const normalizedGoal = ownerGoal.toLowerCase().replace(/\s+/g, " ").replace(/[.!?]+$/, "");
      const goalIncluded = ownerGoal && decisionInsertion.some((block) => String(block.text || "").toLowerCase().replace(/\s+/g, " ").includes(normalizedGoal));
      if (ownerGoal && !goalIncluded) decisionInsertion.unshift({ kind: "paragraph", text: `The decision facing you: ${ownerGoal}` });
      clientDocument = clientDocumentReplaceSectionByKey(clientDocument, "decision-recommendation", "Decision and recommendation", decisionInsertion);
      if ((data.mpOutput.planActions || []).length === 3) {
        clientDocument = clientDocumentReplaceSectionByKey(clientDocument, "plan", "30/60/90-day action plan", [
          { kind: "paragraph", text: "Each phase has owner, resources, measurement and an explicit decision rule." },
          ...data.mpOutput.planActions.map((item) => ({ kind: "bullet", text: `${item.phase}: ${item.action} Owner: ${item.owner}. Resources/cost: ${item.resources}. Measure: ${item.measure}. Decision rule: ${item.decisionRule}` })),
        ]);
      }
      if ((data.mpOutput.missingDecisionEvidence || []).length) {
        clientDocument = clientDocumentAppendToSectionByKey(clientDocument, "evidence-limits", "Evidence limits and unknowns", data.mpOutput.missingDecisionEvidence.map((item) => ({ kind: "bullet", text: `Decision-relevant missing evidence: ${item}` })));
      }
      if ((data.mpOutput.agenda || []).length >= 3) {
        clientDocument = clientDocumentReplaceSectionByKey(clientDocument, "agenda", "45-minute walkthrough agenda", data.mpOutput.agenda.map((item) => ({ kind: "bullet", text: item })));
      }
    } else {
      const intakeOnly = content.intakeOnly === true;
      const intakeBlocks = intakeOnly && data.mpOutput.intakeSupport ? intakeSupportClientBlocks(data.mpOutput.intakeSupport) : [];
      const actionBlocks = intakeOnly ? [...filterNovelClientBlocks(observationInsertion, []), ...(intakeBlocks.length ? intakeBlocks : insertion), ...insightBlocks, ...hypothesisInsertion] : [...insertion, ...insightBlocks];
      clientDocument = clientDocumentReplaceSectionByKey(clientDocument, "primary-action", "One improvement to try this week", actionBlocks);
      if (!intakeOnly) {
        const novelObservations = filterNovelClientBlocks(observationInsertion, clientDocument.blocks);
        if (novelObservations.length) clientDocument = clientDocumentAppendToSectionByKey(clientDocument, "opportunities", "What may be getting in the way", novelObservations);
        const novelHypotheses = filterNovelClientBlocks(hypothesisInsertion, clientDocument.blocks).map((block) => ({ ...block, text: String(block.text || "").replace(/^Hypothesis, not finding:\s*/i, "") }));
        if (novelHypotheses.length) clientDocument = clientDocumentAppendToSectionByKey(clientDocument, "hypotheses", "Hypotheses to verify — not findings", novelHypotheses);
      }
    }
  }
  clientDocument = dedupeGeneratedClientDocument(clientDocument);
  const capacity = estimateComplimentaryCapacity(clientDocument);
  const sections = flattenClientDocument(clientDocument);
  return {
    ...content,
    clientDocument,
    sections,
    contributionScenario,
    complimentaryCapacity: capacity,
    unknowns: [...new Set([...(content.unknowns || [])])],
    operatorNotes: [...adapterUnknowns, ...preservedOperatorQuestions],
    integration: data.integration,
    adapterSynthesis: {
      marketingPowerhouse: data.mpOutput || null,
      marketingPowerhouseModelReview: mpReview,
      businessGrowthAdvisorIntake: data.bgaIntake || null,
      businessGrowthAdvisorCalculation: data.bgaCalculation || null,
      businessGrowthAdvisorReport: data.bgaReport || null,
    },
  };
}

const TABS = [
  ["today", "Today"],
  ["discovery", "Discovery"],
  ["fleet", "Fleet intelligence"],
  ["prospects", "Prospects"],
  ["drafts", "Drafts"],
  ["outreach", "Outreach"],
  ["assessments", "Assessments"],
  ["pipeline", "Pipeline"],
  ["results", "Results"],
  ["setup", "Setup"],
  ["import", "Import"],
  ["inbound", "Inbound"],
  ["release", "Release"],
];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function downloadText(filename, text, type = "text/plain") {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Field({ label, children, hint }) {
  return <label className="bd-field"><span>{label}</span>{children}{hint ? <small>{hint}</small> : null}</label>;
}

function ResearchShortlist({ shortlist, keyPrefix = "shortlist" }) {
  if (!shortlist) return null;
  return <div><h4>Daily ranked research shortlist — {shortlist.date}</h4>
    <p className="bd-muted">{shortlist.disclaimer} Fallback: deterministic evidence rules; local Qwen selection is optional, constrained to supplied evidence/action IDs and never creates outreach.</p>
    <p className="bd-muted"><strong>AI status:</strong> {shortlist.aiInference?.status?.trim() || "not-requested"}{shortlist.aiInference?.model ? ` · actual model ${shortlist.aiInference.model}` : ""}{shortlist.aiInference?.requestedModel && shortlist.aiInference.requestedModel !== shortlist.aiInference.model ? ` · requested ${shortlist.aiInference.requestedModel}` : ""}{shortlist.aiInference?.latencyMs != null ? ` · ${Math.round(shortlist.aiInference.latencyMs / 100) / 10}s` : ""}{shortlist.aiInference?.fallbackUsed ? " · fallback model used" : ""}{shortlist.aiInference?.rejectionReason ? ` · ${shortlist.aiInference.rejectionReason}` : ""}</p>
    {shortlist.rows?.length ? shortlist.rows.map((item) => <div className="bd-next" key={`${keyPrefix}-${item.key}`}>
      <strong>#{item.rank} {item.name} — {item.researchPriorityScore}/100 research priority</strong>
      <span>{item.observationType}: {item.verifiedObservation}</span>
      <span>Hypothesis: {String(item.hypothesis).replace(/^Hypothesis: /, "")}</span>
      <span>Source: {item.sourceUrl || "manual evidence"} · {item.sourceDate ? new Date(item.sourceDate).toLocaleDateString() : "date missing"}</span>
      {item.supportingExcerpt ? <span>Supporting excerpt: {item.supportingExcerpt}</span> : null}
      <span>Confidence: {item.confidence} · Missing: {(item.missingInformation || []).join("; ")}</span>
      <span>Impact: {item.businessImpact}</span>
      <span>Service fit: {item.serviceFit}</span>
      <span>Owner question: {item.ownerQuestion}</span>
      <span><strong>One recommended action:</strong> {item.oneRecommendedAction}</span>
      {item.modelContribution?.used ? <span>Local model contribution: selected this row from supplied evidence/action IDs only. {item.modelContribution.note}</span> : <span>Deterministic fallback: {item.modelContribution?.reason || "evidence rules used"}.</span>}
    </div>) : <p className="bd-empty">Shortlist is empty. Empty discovery is safe; no weak prospects are added.</p>}
  </div>;
}

function shortlistContribution(shortlist, key) {
  const contribution = (shortlist?.rows || []).find((item) => item.key === key)?.modelContribution || null;
  return contribution ? { ...contribution, model: shortlist?.aiInference?.model, jobId: shortlist?.aiInference?.jobId, latencyMs: shortlist?.aiInference?.latencyMs, fallbackUsed: shortlist?.aiInference?.fallbackUsed } : null;
}

export function savedRunViewRows(run, view = {}) {
  const cappedRows = Array.isArray(run?.rows) ? run.rows : [];
  const storedAllRows = Array.isArray(run?.allRows) && run.allRows.length ? run.allRows : null;
  const filters = run?.filters || {};
  const expanded = view.expanded === true;
  const includeRepeats = view.includeRepeats === true;
  if (!expanded) {
    return {
      rows: cappedRows,
      expanded: false,
      includeRepeats,
      storedAllRows,
      availableFilteredCount: null,
      legacyIncomplete: !storedAllRows,
      filterExplanation: "capped original visible rows",
    };
  }
  if (!storedAllRows) {
    return {
      rows: cappedRows,
      expanded: true,
      includeRepeats,
      storedAllRows,
      availableFilteredCount: cappedRows.length,
      legacyIncomplete: true,
      filterExplanation: "legacy snapshot only retained capped visible rows",
    };
  }
  const rows = storedAllRows.filter((row) => {
    if (!includeRepeats && filters.showNewOnly === true && row.historyStatus === "seen") return false;
    if (filters.excludeReviewed === true && row.historyStatus === "human-reviewed") return false;
    return true;
  });
  return {
    rows,
    expanded: true,
    includeRepeats,
    storedAllRows,
    availableFilteredCount: rows.length,
    legacyIncomplete: false,
    filterExplanation: `${rows.length} of ${storedAllRows.length} stored eligible row(s)`,
  };
}

function SourceCoverageDetails({ reports }) {
  if (!Array.isArray(reports) || !reports.length) return null;
  return <details className="bd-muted"><summary>Source coverage, freshness and errors ({reports.length})</summary>
    {reports.map((report) => <p key={`${report.sourceId}-${report.retrievedAt || report.retrievalStatus}`}><strong>{report.sourceLabel || report.sourceId}:</strong> {report.evidenceClass || "unclassified"}; {report.accessMode || "access mode unknown"}; {report.rowsReturned ?? 0}/{report.rowsRequested ?? "?"} row(s){report.totalCount != null ? `; source-reported total ${report.totalCount}` : ""}; {report.pagesFetched || 0} page(s), {report.apiRequests || 0} API request(s), {report.profileRequests || 0} profile request(s); {report.retrievedAt ? `retrieved ${new Date(report.retrievedAt).toLocaleString()}` : "not retrieved yet"}. {report.pagination || "Pagination unavailable."} {report.errors?.length ? `Errors: ${report.errors.join("; ")}. ` : ""}{report.coverageNote || "Bounded batch; not exhaustive coverage."}</p>)}
    <p>Fresh means the worker retrieved the source evidence at the stated timestamp. Cached means this preview action collected or reused an already-created idempotent job without triggering another fetch. Test/manual/fixture rows are labeled separately. No coverage claim is exhaustive.</p>
  </details>;
}

function DiscoveryResultCard({ row, rank = 0, runId = "", selectionControl = null, modelContribution = null }) {
  const evidence = Array.isArray(row.evidence) ? row.evidence.filter((item) => item?.fact).slice(0, 3) : [];
  const breakdown = Array.isArray(row.scoreBreakdown) && row.scoreBreakdown.length ? row.scoreBreakdown : (row.rankingReasons || []).map((reason) => ({ explanation: reason }));
  const previous = row.previousPreview;
  const sourceLabels = Array.isArray(row.sourceLabels) && row.sourceLabels.length ? row.sourceLabels : [row.sourceAdapterLabel].filter(Boolean);
  const unknowns = [...new Set([...(row.missingInfo || []), ...(row.evidenceLimits?.missingInfo || [])])].filter(Boolean).slice(0, 6);
  return <article className="bd-discovery-card" key={`${runId}-${row.key}`}>
    <div className="bd-discovery-head">
      <div>
        <p className="bd-discovery-rank">#{rank || "—"} · {row.historyStatus === "human-reviewed" ? "Previously human-reviewed" : row.historyStatus === "seen" || row.resultFreshness === "repeated" || row.seenInPreviousPreview ? `Seen before${row.previousBelowCutoff ? " below cutoff" : " in a prior preview"}` : "New in this preview"}</p>
        <h3>{row.name}</h3>
        <p>{row.industry || "industry unknown"} · {row.serviceArea || "service area unknown"}</p>
      </div>
      <div className="bd-discovery-score"><strong>{row.researchPriorityScore ?? "?"}/100</strong><span>research priority</span></div>
    </div>
    {selectionControl ? <div className="bd-discovery-select">{selectionControl}</div> : null}
    <div className="bd-score-grid" aria-label="Score separation">
      <div><strong>{row.fitScore ?? "—"}</strong><span>fit /60</span></div>
      <div><strong>{row.evidenceConfidenceScore ?? "—"}</strong><span>evidence /25</span></div>
      <div><strong>{row.opportunityScore ?? "—"}</strong><span>opportunity /15</span></div>
      <div><strong>0</strong><span>intent — unknown</span></div>
    </div>
    <section><h4>Why this ranked here</h4><ul className="bd-clean-list">{breakdown.slice(0, 10).map((item, index) => <li key={index}>{item.explanation || item}</li>)}</ul></section>
    <section><h4>Retrieved facts</h4>
      {evidence.length ? evidence.map((item, index) => <div className="bd-evidence" key={index}>
        <p>{item.fact}</p>
        <small>{item.observedAt ? new Date(item.observedAt).toLocaleDateString() : "date missing"} · {item.sourceUrl ? <a href={item.sourceUrl} target="_blank" rel="noreferrer">{item.sourceUrl}</a> : "source URL missing"}</small>
        {item.implication ? <p><em>{item.implication}</em></p> : null}
      </div>) : <p className="bd-empty">No retrieved fact is available; this is an evidence gap, not a negative claim.</p>}
    </section>
    <section><h4>Unknowns and hypotheses</h4>
      {unknowns.length ? <ul className="bd-clean-list">{unknowns.map((item) => <li key={item}>{item}</li>)}</ul> : <p className="bd-muted">No explicit missing-evidence items recorded.</p>}
      {row.uncertainty ? <p><strong>Uncertainty:</strong> {row.uncertainty}</p> : null}
      {row.ownerQuestion || evidence[0]?.ownerQuestion ? <p><strong>Owner question for later review only:</strong> {row.ownerQuestion || evidence[0]?.ownerQuestion}</p> : null}
    </section>
    <section><h4>30-day passive experiment</h4>
      {row.lowEffortExperiment ? <><p>{row.lowEffortExperiment}</p><p><strong>Measure:</strong> {row.thirtyDayMetric}</p><p><strong>Decision rule:</strong> {row.decisionRule}</p></> : <p className="bd-muted">No experiment is justified until enough evidence exists.</p>}
    </section>
    <section><h4>Current vs previous</h4>
      <p>{previous ? `Current ${row.researchPriorityScore}/100 vs previous ${previous.score ?? "unknown"}/100 in run ${previous.runId} (${previous.at ? new Date(previous.at).toLocaleDateString() : "date unknown"}). It was ${previous.visibility === "below-cutoff" ? "evaluated but below the visible cutoff" : previous.visibility === "filtered-out" ? "evaluated but hidden by that run's filters" : "displayed"} previously. Counted once as a repeat.` : `Current ${row.researchPriorityScore}/100; no matching earlier saved preview row, including archived or trash history. Counted as new.`}</p>
      {row.crossSourceDedupe ? <p>{row.crossSourceDedupe}</p> : null}
      <p><strong>Sources:</strong> {sourceLabels.length ? sourceLabels.join(" + ") : "source missing"}{row.sourceCount > 1 ? ` · corroborated by ${row.sourceCount} sources` : ""}</p>
    </section>
    <p className="bd-muted"><strong>AI contribution:</strong> {modelContribution?.used ? `local self-hosted model ${modelContribution.model || "unknown model"} selected constrained evidence/action IDs in job ${modelContribution.jobId || "unknown"}${modelContribution.latencyMs != null ? ` (${Math.round(modelContribution.latencyMs / 100) / 10}s)` : ""}; server validation accepted the selection. ${modelContribution.note || ""}` : `deterministic fallback or no validated model contribution${modelContribution?.reason ? `: ${modelContribution.reason}` : ""}`}</p>
    <p className="bd-muted"><strong>Next safe step:</strong> {row.nextStep || "Review evidence"} · Buyer intent: {row.buyerIntent || "unknown"} · Marketing consent: not established.</p>
  </article>;
}

function describeReviewValue(value) {
  if (value == null || value === "") return "unavailable";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(describeReviewValue).join("; ");
  if (typeof value === "object") return Object.entries(value).filter(([, item]) => item != null && item !== "").map(([key, item]) => `${key}: ${describeReviewValue(item)}`).join(" · ");
  return String(value);
}




export function addImportRows(draft, valid, totalRows, fileName) {
  const batch = { id: uid("batch"), fileName, createdAt: isoNow(), organizationIds: [], contactIds: [], skipped: totalRows - valid.length, undone: false };
  valid.forEach((row) => {
    const id = uid("org");
    batch.organizationIds.push(id);
    draft.organizations.unshift({
      id, name: row.name, alternateNames: [], industry: row.industry, branch: "Main", serviceArea: row.serviceArea,
      website: row.domain ? `https://${row.domain}` : "", domain: row.domain, source: "csv-import", firstSource: "csv-import", referralPartner: row.referralPartner,
      status: row.suppressed ? "suppressed" : "new", inbound: false, interested: false, reviewRequested: false, createdAt: isoNow(), updatedAt: isoNow(), importBatchId: batch.id,
    });
    if (row.email || row.phone) {
      const cid = uid("ct");
      batch.contactIds.push(cid);
      draft.contacts.push({ id: cid, organizationId: id, name: "Imported contact", email: row.email, phone: row.phone, role: "unknown", createdAt: isoNow(), importBatchId: batch.id });
    }
  });
  draft.importBatches.unshift(batch);
  draft.activities.unshift({ id: uid("act"), organizationId: "", type: "csv-import", note: `${batch.organizationIds.length} rows imported; ${batch.skipped} skipped for review`, at: isoNow() });
}

export function previewImportRecords(records, mapping, workspace) {
  return (Array.isArray(records) ? records : []).map((record) => {
    const get = (key) => mapping[key] ? String(record.raw[mapping[key]] || "").trim() : "";
    const row = {
      rowNumber: record.rowNumber,
      name: get("name"),
      domain: normalizeDomain(get("website")),
      email: normalizeEmail(get("email")),
      phone: normalizePhone(get("phone")),
      industry: get("industry") || "Unknown",
      serviceArea: get("serviceArea") || workspace.setup.territory || "Unknown",
      referralPartner: get("referralPartner"),
    };
    row.errors = [];
    if (!row.name) row.errors.push("missing business name");
    if (!row.domain && !row.email && !row.phone) row.errors.push("needs website, email or phone");
    row.duplicate = workspace.organizations.some((org) => normalizeDomain(org.domain) && normalizeDomain(org.domain) === row.domain)
      || workspace.contacts.some((ct) => row.email && normalizeEmail(ct.email) === row.email);
    row.suppressed = workspace.suppressions.some((s) => (row.email && normalizeEmail(s.email) === row.email) || (row.domain && normalizeDomain(s.domain) === row.domain));
    return row;
  });
}

export default function BusinessDevelopment() {
  const [state, setState] = useState(null);
  const [tab, setTab] = useState("today");
  const [serverStatus, setServerStatus] = useState("Manual");
  const [notice, setNotice] = useState("");
  const [manual, setManual] = useState({ type: "manual-url", name: "", website: "", industry: "", email: "", phone: "", referralPartner: "", serviceArea: "" });
  const [csv, setCsv] = useState(null);
  const [mapping, setMapping] = useState({ name: "name", website: "website", email: "email", phone: "phone", industry: "industry", serviceArea: "serviceArea", referralPartner: "referralPartner" });
  const [selectedAssessmentId, setSelectedAssessmentId] = useState("");
  const [integrations, setIntegrations] = useState(null);
  const [serverLaunchReadiness, setServerLaunchReadiness] = useState(null);
  const [deliveryReadiness, setDeliveryReadiness] = useState(null);
  const [mpModelCheck, setMpModelCheck] = useState(null);
  const [mpDiscovery, setMpDiscovery] = useState(null);
  const [mpSelectionKey, setMpSelectionKey] = useState("");
  const [paidForm, setPaidForm] = useState(EMPTY_PAID_FORM);
  const [outreachOrgId, setOutreachOrgId] = useState("");
  const [outreachEventTypes, setOutreachEventTypes] = useState({});
  const [manualEvidence, setManualEvidence] = useState({ organizationId: "", evidenceType: "owner-reported", fact: "", implication: "", ownerQuestion: "", confidence: "medium" });
  const [inboundForm, setInboundForm] = useState({ name: "", business: "", service: "", website: "", email: "", mainChallenge: "", marketingConsent: false, companyUrl: "" });
  const [serverSynced, setServerSynced] = useState(false);
  const [saveVersion, setSaveVersion] = useState(0);
  const [discoveryPreview, setDiscoveryPreview] = useState([]);
  const [discoverySelected, setDiscoverySelected] = useState({});
  const [prospectPreview, setProspectPreview] = useState(null);
  const [prospectSelected, setProspectSelected] = useState({});
  const [prospectImportFeedback, setProspectImportFeedback] = useState("");
  const [showAllPreviewResults, setShowAllPreviewResults] = useState(false);
  const [savedRunViews, setSavedRunViews] = useState({});
  const [clearHistoryInput, setClearHistoryInput] = useState("");
  const [prospectAudit, setProspectAudit] = useState(null);
  const [nationwideBatchIndexControl, setNationwideBatchIndexControl] = useState(null);
  const [prospectPreflight, setProspectPreflight] = useState(null);
  const [dailyShortlist, setDailyShortlist] = useState(null);
  const [prospectFilter, setProspectFilter] = useState({ text: "", source: "", stage: "" });
  const [consultForm, setConsultForm] = useState({ organizationId: "", date: "", slot: "", notes: "" });
  const [consultOutcome, setConsultOutcome] = useState({});
  const [checkoutForm, setCheckoutForm] = useState({ assessmentId: "", amount: "149", currency: "USD" });
  const [fleetScenario, setFleetScenario] = useState("healthy");
  const [fleetServerStatus, setFleetServerStatus] = useState(null);
  const stateRef = useRef(null);
  const syncRef = useRef(false);
  const serverRevisionRef = useRef(0);
  const fleetAutoOwnerRef = useRef(`fleet-auto-${Math.random().toString(36).slice(2)}-${Date.now()}`);
  const fleetAutoInFlightRef = useRef(false);
  const prospectPreviewInFlightRef = useRef(false);
  const prospectPreviewHandlerRef = useRef(null);
  const activeDiscoveryConfigRef = useRef(null);
  const collectProspectResultsRef = useRef(null);
  const workspaceMutationRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let next = null;
      let status = "Manual";
      let synced = false;
      let cached = null;
      let serverRevision = 0;
      try {
        const rawLocal = localStorage.getItem("mp.bizdev.demo");
        cached = rawLocal ? JSON.parse(rawLocal) : null;
      } catch {
        cached = null;
      }
      try {
        const res = await fetch("/api/bizdev");
        if (res.ok) {
          next = await res.json();
          serverRevision = Math.max(1, Number(next.revision) || 1);
          status = "Connected";
          synced = true;
          const cacheMayMerge = cached && Array.isArray(cached.organizations) && (next.storageMode !== "live" || cached.mode !== "demo");
          if (cacheMayMerge) next = mergeWorkspaceStates(next, cached);
        }
      } catch {
        next = null;
      }
      if (!next || !Array.isArray(next.organizations)) {
        next = cached || seedDemoState();
        status = next.mode === "demo" ? "Demo" : "Manual";
      }
      if (!next.organizations.length && (!synced || next.storageMode === "demo" || next.storageMode === undefined)) next = seedDemoState();
      if (!cancelled) {
        setServerSynced(synced);
        syncRef.current = synced;
        serverRevisionRef.current = serverRevision;
        setState(next);
        stateRef.current = next;
        setServerStatus(status);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/bizdev/integrations").then(async (res) => {
      if (!res.ok) throw new Error("integration status unavailable");
      const data = await res.json();
      if (!cancelled) setIntegrations(data);
    }).catch(() => {
      if (!cancelled) setIntegrations({
        marketingPowerhouse: { mode: "internal-instructions", status: "manual/fixture" },
        businessGrowthAdvisor: { adapter: { mode: "manual-handoff", status: "unconfigured" } },
        recurringResearch: { enabled: false, status: "disabled" },
      });
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!serverSynced) return undefined;
    let cancelled = false;
    fetch("/api/bizdev/prospect-discovery/shortlist").then(async (res) => {
      if (!res.ok) throw new Error("shortlist unavailable");
      const data = await res.json();
      if (!cancelled) setDailyShortlist(data.shortlist || null);
    }).catch(() => {
      if (!cancelled) setDailyShortlist(null);
    });
    fetch("/api/bizdev/prospect-discovery/audit").then(async (res) => {
      if (!res.ok) throw new Error("audit unavailable");
      const data = await res.json();
      if (!cancelled) setProspectAudit(data);
    }).catch(() => {
      if (!cancelled) setProspectAudit(null);
    });
    fetch("/api/bizdev/prospect-discovery/preflight").then(async (res) => {
      if (!res.ok) throw new Error("preflight unavailable");
      const data = await res.json();
      if (!cancelled) setProspectPreflight(data.preflight || null);
    }).catch(() => {
      if (!cancelled) setProspectPreflight(null);
    });
    fetch("/api/bizdev/launch-readiness").then(async (res) => {
      if (!res.ok) throw new Error("launch readiness unavailable");
      const data = await res.json();
      if (!cancelled) setServerLaunchReadiness(data);
    }).catch(() => {
      if (!cancelled) setServerLaunchReadiness(null);
    });
    fetch("/api/bizdev/outreach-delivery-status").then(async (res) => {
      if (!res.ok) throw new Error("delivery readiness unavailable");
      const data = await res.json();
      if (!cancelled) setDeliveryReadiness(data);
    }).catch(() => {
      if (!cancelled) setDeliveryReadiness(null);
    });
    return () => { cancelled = true; };
  }, [serverSynced, saveVersion]);

  useEffect(() => {
    stateRef.current = state;
    syncRef.current = serverSynced;
  }, [state, serverSynced]);

  const persistState = (snapshot, synced) => {
    if (!snapshot) return Promise.resolve(false);
    if (!synced) {
      const localSnapshot = clone(snapshot);
      if (localSnapshot.prospectDiscoveryConfig?.approvedSources) localSnapshot.prospectDiscoveryConfig.approvedSources = localSnapshot.prospectDiscoveryConfig.approvedSources.map((source) => ({ ...source, inlineContent: "" }));
      localStorage.setItem("mp.bizdev.demo", JSON.stringify(localSnapshot));
      setSaveVersion((value) => value + 1);
      return Promise.resolve(true);
    }
    const baseRevision = Math.max(1, Number(serverRevisionRef.current) || 1);
    return fetch("/api/bizdev", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...snapshot, revision: baseRevision }),
    }).then(async (res) => {
      if (res.ok) {
        const saved = await res.json().catch(() => null);
        serverRevisionRef.current = Math.max(baseRevision + 1, Number(saved?.revision) || baseRevision + 1);
        localStorage.removeItem("mp.bizdev.demo");
        setServerStatus("Connected");
        setSaveVersion((value) => value + 1);
        return true;
      }
      if (res.status === 409) {
        const data = await res.json().catch(() => ({}));
        if (data.workspace && Array.isArray(data.workspace.organizations)) {
          serverRevisionRef.current = Math.max(1, Number(data.workspace.revision) || 1);
          const latestLocal = stateRef.current && Array.isArray(stateRef.current.organizations) ? stateRef.current : snapshot;
          const merged = mergeWorkspaceStates(data.workspace, latestLocal);
          merged.revision = serverRevisionRef.current;
          setState(merged);
          setServerStatus("Connected");
          setSaveVersion((value) => value + 1);
          return true;
        }
        setServerStatus("Needs attention");
      } else if (res.status === 401) setServerStatus("Manual");
      else setServerStatus("Needs attention");
      return false;
    }).catch(() => {
      setServerStatus("Needs attention");
      return false;
    });
  };

  const flushWorkspaceSave = async () => persistState(stateRef.current, syncRef.current);

  useEffect(() => {
    if (!state) return undefined;
    const handle = setTimeout(() => persistState(state, serverSynced), 250);
    return () => clearTimeout(handle);
  }, [state, serverSynced]);

  useEffect(() => () => {
    persistState(stateRef.current, syncRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const latestFleetScenario = state?.fleetRoutingSnapshots?.[0]?.scenario;
  useEffect(() => {
    if (latestFleetScenario && latestFleetScenario !== fleetScenario) setFleetScenario(latestFleetScenario);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latestFleetScenario]);

  const fleetAutoWanted = Boolean(state?.fleetDiscoveryAutomation?.enabled && state?.fleetDiscoveryAutomation?.autoCheck && !state?.fleetDiscoveryAutomation?.paused && !state?.paused);

  const synchronizeWorkspaceForAutoCheck = async () => {
    const current = stateRef.current;
    if (!current) return null;
    let latest = null;
    if (syncRef.current) {
      try {
        const res = await fetch("/api/bizdev");
        if (res.ok) latest = await res.json();
      } catch {
        latest = null;
      }
      if (!latest || !Array.isArray(latest.organizations)) return null;
    } else {
      try {
        const rawLocal = localStorage.getItem("mp.bizdev.demo");
        latest = rawLocal ? JSON.parse(rawLocal) : null;
      } catch {
        latest = null;
      }
      if (!latest || !Array.isArray(latest.organizations)) return current;
    }
    if (syncRef.current) serverRevisionRef.current = Math.max(serverRevisionRef.current, Number(latest.revision) || serverRevisionRef.current);
    if (!workspacesMateriallyEqual(latest, current)) return null;
    return current;
  };

  useEffect(() => {
    if (!fleetAutoWanted) return undefined;
    const attempt = async () => {
      if (fleetAutoInFlightRef.current) return;
      const mutationToken = workspaceMutationRef.current;
      fleetAutoInFlightRef.current = true;
      try {
        let current = await synchronizeWorkspaceForAutoCheck();
        if (!current) return;
        let automation = { ...fleetAutomationDefaults(), ...(current.fleetDiscoveryAutomation || {}) };
        let now = isoNow();
        if (!shouldRunFleetAutoCheck(automation, now)) return;
        if (!claimFleetAutoCheckLock(window.localStorage, { owner: fleetAutoOwnerRef.current, now: Date.now() })) return;
        current = await synchronizeWorkspaceForAutoCheck();
        if (!current) return;
        automation = { ...fleetAutomationDefaults(), ...(current.fleetDiscoveryAutomation || {}) };
        now = isoNow();
        if (!shouldRunFleetAutoCheck(automation, now)) return;
        if (workspaceMutationRef.current !== mutationToken) return;
        const next = clone(current);
        const result = runDueRecurringFleetDiscovery(next, { now, scenario: fleetScenario });
        if (result && !result.skipped) {
          next.updatedAt = isoNow();
          setState(next);
          stateRef.current = next;
          setNotice(`Automatic open-app fictional discovery analyzed ${result.run.candidatesSeen} capped candidates (${result.run.candidatesEvaluated} evaluated). No external routing or live discovery occurred.`);
        }
      } catch (error) {
        setNotice(`Automatic open-app fictional discovery did not run. ${error.message}`);
      } finally {
        fleetAutoInFlightRef.current = false;
      }
    };
    const startup = setTimeout(attempt, 1000);
    const interval = setInterval(attempt, 30000);
    return () => {
      clearTimeout(startup);
      clearInterval(interval);
    };
  }, [fleetAutoWanted, fleetScenario]);


  const activeProspectPreviewPending = prospectPreview?.offline === true;
  const pendingSavedDiscoveryRun = (state?.prospectDiscoveryPreviewRuns || []).find((run) => !run.archivedAt && !run.trashedAt && (run.retrievalState === "pending" || run.offline === true));
  useEffect(() => {
    if (!serverSynced) return undefined;
    if (!activeProspectPreviewPending && !pendingSavedDiscoveryRun) return undefined;
    let cancelled = false;
    const attempt = () => {
      if (!cancelled && !prospectPreviewInFlightRef.current) collectProspectResultsRef.current?.(activeProspectPreviewPending ? "" : pendingSavedDiscoveryRun.id);
    };
    const firstTimer = setTimeout(attempt, activeProspectPreviewPending ? 1500 : 800);
    const interval = setInterval(attempt, 5000);
    return () => {
      cancelled = true;
      clearTimeout(firstTimer);
      clearInterval(interval);
    };
  }, [serverSynced, activeProspectPreviewPending, pendingSavedDiscoveryRun, saveVersion]);

  const duplicates = useMemo(() => (state ? findDuplicateGroups(state) : []), [state]);
  const ranked = useMemo(() => {
    if (!state) return [];
    return state.organizations.map((org) => ({ org, score: scoreOrganization(state, org), next: recommendedNext(state, org) }))
      .sort((a, b) => Number(b.org.reviewRequested || b.org.interested) - Number(a.org.reviewRequested || a.org.interested) || b.score.total - a.score.total);
  }, [state]);

  const update = (fn, message = "") => {
    workspaceMutationRef.current += 1;
    setState((current) => {
      const next = clone(current);
      fn(next);
      next.updatedAt = isoNow();
      return next;
    });
    if (message) setNotice(message);
  };

  const mutateWorkspace = (producer, message = "") => {
    try {
      const next = clone(stateRef.current || state);
      const result = producer(next);
      next.updatedAt = isoNow();
      setState(next);
      if (message) setNotice(message);
      return result;
    } catch (error) {
      setNotice(error.message);
      return null;
    }
  };

  const addActivity = (draft, organizationId, type, note) => {
    draft.activities.unshift({ id: uid("act"), organizationId, type, note, at: isoNow() });
  };

  const pauseAll = () => update((draft) => {
    draft.paused = !draft.paused;
    draft.pausedAt = isoNow();
    draft.activities.unshift({ id: uid("act"), organizationId: "", type: draft.paused ? "paused" : "resumed", note: draft.paused ? "Pause all enabled" : "Pause all cleared", at: isoNow() });
  }, state.paused ? "Business development resumed." : "All business development work is paused.");

  const saveSetup = (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    update((draft) => {
      draft.setup = {
        brand: String(form.get("brand") || ""),
        territory: String(form.get("territory") || ""),
        industries: String(form.get("industries") || "").split(",").map((x) => x.trim()).filter(Boolean),
        desiredCustomer: String(form.get("desiredCustomer") || ""),
        service: String(form.get("service") || ""),
        timeZone: String(form.get("timeZone") || "America/New_York"),
        researchCap: Number(form.get("researchCap") || 5),
        excludedCompanies: String(form.get("excludedCompanies") || ""),
        connectionStatus: serverStatus,
      };
      draft.setupComplete = Boolean(String(form.get("territory") || "").trim());
      draft.setupUpdatedAt = isoNow();
      draft.mode = draft.setupComplete ? "manual" : "demo";
      draft.activities.unshift({ id: uid("act"), organizationId: "", type: "setup", note: "Setup wizard saved; live discovery remains off.", at: isoNow() });
    }, "Setup saved. Live discovery remains off.");
  };

  const addManual = (event) => {
    event.preventDefault();
    if (!manual.name.trim()) {
      setNotice("Enter a business name first.");
      return;
    }
    update((draft) => {
      const id = uid("org");
      const domain = normalizeDomain(manual.website);
      const org = {
        id,
        name: manual.name.trim(),
        alternateNames: [],
        industry: manual.industry || "Unknown",
        branch: "Main",
        serviceArea: manual.serviceArea || draft.setup.territory || "Unknown",
        website: manual.website ? `https://${domain}` : "",
        domain,
        source: manual.type,
        firstSource: manual.type,
        referralPartner: manual.referralPartner,
        status: manual.type === "inbound" ? "interested" : "new",
        inbound: manual.type === "inbound",
        interested: manual.type === "inbound",
        reviewRequested: manual.type === "inbound",
        createdAt: isoNow(),
        updatedAt: isoNow(),
      };
      draft.organizations.unshift(org);
      if (manual.email || manual.phone) {
        draft.contacts.push({ id: uid("ct"), organizationId: id, name: "Primary contact", email: normalizeEmail(manual.email), phone: normalizePhone(manual.phone), role: "unknown", createdAt: isoNow() });
      }
      draft.evidence.push({
        id: uid("ev"), organizationId: id, sourceUrl: org.website || "manual entry", retrievedAt: isoNow(), observedAt: isoNow(),
        fact: manual.type === "inbound" ? "The owner requested a review through the manual inbound route." : "The record was entered manually; no public claim has been verified.",
        implication: manual.type === "inbound" ? "Prepare the requested review before any outreach." : "Collect evidence before treating this as qualified.",
        ownerQuestion: "What decision should this review help you make?", extractionStatus: manual.type === "inbound" ? "owner-reported" : "unavailable", confidence: manual.type === "inbound" ? "medium" : "low", gaps: "Manual entry", retrievalStatus: manual.type === "inbound" ? "owner-statement" : "not-retrieved", evidenceOrigin: "manual-entry", dateKind: "operator-entered date",
      });
      addActivity(draft, id, "created", `${manual.type} record added manually`);
    }, "Record added. No outreach was sent.");
    setManual({ type: "manual-url", name: "", website: "", industry: "", email: "", phone: "", referralPartner: "", serviceArea: "" });
  };

  const readCsv = async (file) => {
    const parsed = parseCsv(await file.text());
    setCsv({ fileName: file.name, ...parsed });
    const lower = parsed.headers.map((h) => h.toLowerCase());
    const guess = (names, fallback) => parsed.headers[names.map((n) => lower.indexOf(n)).find((i) => i >= 0)] || fallback;
    setMapping({
      name: guess(["name", "business", "company"], parsed.headers[0] || ""),
      website: guess(["website", "url", "domain"], ""),
      email: guess(["email", "e-mail"], ""),
      phone: guess(["phone", "telephone"], ""),
      industry: guess(["industry", "category"], ""),
      serviceArea: guess(["servicearea", "city", "area", "location"], ""),
      referralPartner: guess(["referralpartner", "referrer", "partner"], ""),
    });
  };

  const csvPreview = useMemo(() => {
    if (!csv || !state) return [];
    return previewImportRecords(csv.records, mapping, state);
  }, [csv, mapping, state]);

  const consultationSlots = useMemo(() => {
    if (!state || !consultForm.date) return [];
    try {
      return availableConsultationSlots(state, consultForm.date);
    } catch {
      return [];
    }
  }, [state, consultForm.date]);

  const fleetRows = useMemo(() => (state ? previewFleetCandidates(state, state.fleetCandidates || []) : []), [state]);
  const fleetDashboard = useMemo(() => (state ? fleetDailyDashboard(state, isoNow()) : null), [state]);
  const fleetView = useMemo(() => {
    const snapshot = state?.fleetRoutingSnapshots?.[0]?.snapshot || fictionalFleetStatusFixture(fleetScenario, isoNow());
    return fleetRoutingView(snapshot, isoNow());
  }, [state, fleetScenario]);

  useEffect(() => {
    if (!serverSynced) return undefined;
    const dueCheck = () => {
      const config = stateRef.current?.prospectDiscoveryConfig;
      const schedule = config?.schedule || {};
      if (config?.liveActivation?.enabled || !config?.enabled || !config?.operatorApproved || !schedule.enabled || schedule.paused || stateRef.current?.paused) return;
      const intervalMs = Math.max(60, Number(schedule.intervalMinutes) || 1440) * 60000;
      const slot = Math.floor(Date.now() / intervalMs);
      const last = Date.parse(schedule.lastRunAt || "");
      const lastSlot = Number.isFinite(last) ? Math.floor(last / intervalMs) : null;
      if (lastSlot !== slot) prospectPreviewHandlerRef.current?.(true);
    };
    dueCheck();
    const handle = setInterval(dueCheck, 60000);
    return () => clearInterval(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverSynced]);

  if (!state) return <main className="bd-shell"><p>Loading business development demo…</p></main>;

  const applyImport = () => {
    const valid = csvPreview.filter((row) => !row.errors.length && !row.duplicate);
    if (!valid.length) {
      setNotice("No valid new rows to import.");
      return;
    }
    const prospective = clone(state);
    addImportRows(prospective, valid, csvPreview.length, csv.fileName);
    prospective.updatedAt = isoNow();
    if (!workspaceFitsServerLimit(prospective)) {
      setNotice(`This import would make the workspace ${Math.ceil(workspaceSizeBytes(prospective) / (1024 * 1024))} MB, above the 20 MB persistence limit. Split the CSV and import it in smaller parts; nothing was imported.`);
      return;
    }
    setState(prospective);
    setNotice(`${valid.length} rows imported. Duplicates and errors were skipped, not merged.`);
    setCsv(null);
  };

  const undoImport = (batchId) => update((draft) => {
    const batch = draft.importBatches.find((b) => b.id === batchId);
    if (!batch || batch.undone) return;
    batch.undone = true;
    draft.organizations = draft.organizations.filter((o) => !batch.organizationIds.includes(o.id));
    draft.contacts = draft.contacts.filter((c) => !batch.contactIds.includes(c.id));
    draft.activities.unshift({ id: uid("act"), organizationId: "", type: "csv-undo", note: `Import ${batch.fileName} undone; earlier history and suppressions preserved`, at: isoNow() });
  }, "Import undone. Earlier history and suppressions were preserved.");

  const createDraft = (org) => {
    const current = stateRef.current || state;
    if (current && scoreOrganization(current, org).blocked) {
      setNotice("Draft creation is blocked because this business is suppressed or excluded.");
      return;
    }
    const next = current ? recommendedNext(current, org) : null;
    if (!next || !["warm-introduction", "prepare-assessment"].includes(next.nextActionKey)) {
      setNotice(next?.nextActionKey === "review-opportunity" ? "Review the supported evidence explicitly before creating any draft." : "Draft creation is blocked: collect or refresh supported evidence first. A contact address or score alone never qualifies a buyer.");
      return;
    }
    update((draft) => {
    const ev = draft.evidence.find((e) => e.organizationId === org.id);
    const item = makeDraft(org, ev, next.nextActionKey === "warm-introduction" ? "warm" : "standard");
    item.id = uid("draft");
    draft.drafts.unshift(item);
    addActivity(draft, org.id, "draft-created", "Local draft created; it has not been sent");
    }, "Local draft created. Nothing was sent.");
  };

  const markEvidenceReviewed = (org) => update((draft) => {
    const target = draft.organizations.find((item) => item.id === org.id);
    if (!target) return;
    target.evidenceReviewedAt = isoNow();
    target.evidenceReviewedBy = "operator";
    target.updatedAt = isoNow();
    addActivity(draft, org.id, "evidence-reviewed", "Operator reviewed the supported evidence; no contact or send occurred");
  }, "Evidence review recorded. A complimentary assessment or draft-only invitation may now be prepared; nothing was sent.");

  const patchDraft = (draftId, patch, activityNote = "Draft edited") => update((stateDraft) => {
    const item = stateDraft.drafts.find((d) => d.id === draftId);
    if (!item) return;
    Object.assign(item, patch, { updatedAt: isoNow() });
    if (patch.subject !== undefined || patch.body !== undefined) {
      item.approvalValid = false;
      activityNote = "Draft edited; prior approval invalidated";
    }
    addActivity(stateDraft, item.organizationId, "draft-change", activityNote);
  });

  const approveDraft = (draftId) => update((stateDraft) => {
    const item = stateDraft.drafts.find((d) => d.id === draftId);
    if (!item) return;
    item.status = "approved-local";
    item.approvalValid = true;
    const contact = stateDraft.contacts.find((c) => c.organizationId === item.organizationId);
    const snapshot = { draftId, organizationId: item.organizationId, subject: item.subject, body: item.body, recipient: contact?.email || "", sender: "Larry — manual copy/export only", channel: "email", timing: "not-scheduled", approvedAt: isoNow(), immutable: true };
    stateDraft.approvals.push({ id: uid("approval"), ...snapshot });
    addActivity(stateDraft, item.organizationId, "draft-approved", "Draft approved locally; zero sends occurred");
  }, "Draft approved as copy only. Approval never sends email.");

  const rejectProspect = (org) => update((draft) => {
    const current = draft.organizations.find((item) => item.id === org.id);
    if (!current) return;
    current.status = "rejected";
    current.updatedAt = isoNow();
    addActivity(draft, org.id, "rejected", "Prospect rejected by operator");
  }, `${org.name} rejected.`);

  const neverContact = (org) => update((draft) => {
    const current = draft.organizations.find((item) => item.id === org.id);
    if (!current) return;
    const contacts = draft.contacts.filter((c) => c.organizationId === org.id);
    draft.suppressions.push({ id: uid("sup"), email: contacts[0]?.email || "", phone: contacts[0]?.phone || "", domain: normalizeDomain(org.domain), reason: "never-contact", createdAt: isoNow(), source: "operator action" });
    current.status = "suppressed";
    current.updatedAt = isoNow();
    addActivity(draft, org.id, "suppressed", "Never contact selected; minimal suppression retained");
  }, `${org.name} is suppressed and will remain opted out through reimport.`);

  const simulateInterested = (org) => update((draft) => {
    const current = draft.organizations.find((item) => item.id === org.id);
    if (!current) return;
    const replied = recordOutreachEvent(draft, { organizationId: org.id, type: "reply", detail: "Please send the complimentary review" }, isoNow());
    const reconciled = reconcileObsoleteTasks(replied, isoNow());
    Object.keys(reconciled).forEach((key) => { draft[key] = reconciled[key]; });
  }, "Interested reply simulated. It is now in the requested-review lane in Today; obsolete draft follow-up tasks were cancelled with audit preserved.");

  const applyOutreachState = (producer, message) => {
    try {
      producer(clone(stateRef.current || state));
      workspaceMutationRef.current += 1;
      setState((current) => {
        const next = producer(clone(current));
        next.updatedAt = isoNow();
        return next;
      });
      if (message) setNotice(message);
    } catch (error) {
      setNotice(error.message);
    }
  };

  const createSupervisedSequence = () => {
    if (!outreachOrgId) {
      setNotice("Choose a fictional business before creating supervised outreach tasks.");
      return;
    }
    const senderOptions = { configuredSender: deliveryReadiness?.sender?.configured ? deliveryReadiness.sender.email : "" };
    applyOutreachState((draft) => createOutreachSequence(draft, outreachOrgId, isoNow(), senderOptions), "Editable day 1/5/12 tasks created. Nothing was approved, queued or sent.");
    setOutreachOrgId("");
  };

  const dispatchSimulatedOutreach = () => applyOutreachState((draft) => dispatchOutreach(draft, { now: isoNow(), adapters: createSimulatedOutreachAdapters() }).state, "Simulated outbox dispatch rechecked eligibility and recorded local outcomes only.");
  const reconcileSimulatedOutreach = () => applyOutreachState((draft) => reconcileOutreach(draft, { now: isoNow(), adapters: createSimulatedOutreachAdapters() }).state, "Unknown simulated outcomes reconciled without guessing.");

  const loadDiscoveryPreview = () => {
    const rows = previewDiscoveryCandidates(state, fictionalDiscoverySources().flatMap((source) => source.candidates.map((candidate) => ({ ...candidate, sourceAdapter: source.id, sourceAdapterLabel: source.label }))));
    setDiscoveryPreview(rows);
    setDiscoverySelected({});
    setNotice("Fictional discovery preview loaded. Rows start unselected; choose rows deliberately. Nothing was imported or retrieved live.");
  };

  const importSelectedDiscoveryRows = () => {
    const keys = discoveryPreview.filter((row) => discoverySelected[row.key] && row.importable).map((row) => row.key);
    if (!keys.length) {
      setNotice("Select at least one valid fictional discovery row first.");
      return;
    }
    const working = clone(state);
    const result = runFictionalDiscovery(working, fictionalDiscoverySources().map((source) => source.id), isoNow(), keys);
    working.updatedAt = isoNow();
    setState(working);
    setDiscoveryPreview(previewDiscoveryCandidates(working, fictionalDiscoverySources().flatMap((source) => source.candidates.map((candidate) => ({ ...candidate, sourceAdapter: source.id, sourceAdapterLabel: source.label })))));
    setDiscoverySelected({});
    setNotice(`${result.run.imported} fictional candidates imported with source tracking; ${result.run.skippedDuplicates} duplicates, ${result.run.skippedSuppressed} suppressed and ${result.run.skippedInvalid} invalid rows were not imported.`);
  };


  const loadAllentownPilotExample = () => {
    if (stateRef.current?.storageMode === "live" || (syncRef.current && stateRef.current?.mode !== "demo")) {
      setNotice("Fictional Allentown fixtures are disabled in the live workspace. Live and demo discovery remain separate; the production setup was not changed.");
      return;
    }
    const fixtureBase = window.location.origin;
    mutateWorkspace((draft) => {
      draft.prospectDiscoveryConfig = {
        enabled: true,
        operatorApproved: true,
        targetIndustries: ["Handyman"],
        serviceArea: "Allentown PA",
        exclusions: "",
        approvedSources: [{
          id: "local-allentown-fixture-directory",
          label: "Local fictional Allentown fixture directory",
          type: "directory-feed",
          url: `${fixtureBase}/api/bizdev-fixtures/allentown/directory.csv`,
          format: "csv",
          enabled: true,
          permissionConfirmed: true,
          operatorApproved: true,
          maxRows: 3,
          retrieveWebsites: true,
        }],
        maxRowsPerSource: 3,
        maxPagesPerSite: 3,
        maxRetrievalSeconds: 20,
        minRequestIntervalMs: 250,
        retrieveWebsites: true,
        schedule: { enabled: false, intervalMinutes: 1440, paused: true, lastRunAt: "" },
        liveActivation: { enabled: false, attestation: "", territoryApproved: false },
        updatedAt: isoNow(),
      };
    }, "Loaded the local fictional Allentown retrieval pilot: three rows, loopback fixture websites, no live sources and no sends. Save the setup, preview, then select rows to import.");
  };

  const insertOriginalypSourceForScope = (event) => {
    const formElement = event.currentTarget.closest("form");
    if (!formElement) return;
    const form = new FormData(formElement);
    const area = String(form.get("serviceArea") || "").trim();
    const industries = String(form.get("targetIndustries") || "").split(",").map((item) => item.trim()).filter(Boolean);
    if (!area || !industries.length) {
      setNotice("Enter a service area and at least one category/keyword (or All Industries) before inserting an OriginalYP source.");
      return;
    }
    const first = industries[0] || "BUSINESS";
    const allIndustries = /^(?:all industries|all|any industry|all categories|all businesses|\*)$/i.test(first);
    const classification = allIndustries ? "BUSINESS" : first.toUpperCase();
    const queryLocation = area.replace(/\s+statewide$/i, "");
    const plusEncode = (value) => encodeURIComponent(value).replace(/%20/g, "+");
    const url = `https://www.originalyp.com/results/records?classification=${plusEncode(classification)}&location=${plusEncode(queryLocation)}`;
    const line = `originalyp-directory|${url}|OriginalYP ${classification.toLowerCase()} ${queryLocation} bounded public directory`;
    const textarea = formElement.querySelector('textarea[name="sourceUrls"]');
    if (!textarea) return;
    const existing = textarea.value.trim();
    if (existing.includes(url)) {
      setNotice("That OriginalYP source URL is already listed. It is not approved until the permission and approval boxes are checked and the setup is saved.");
      return;
    }
    textarea.value = `${existing ? `${existing}\n` : ""}${line}`;
    setNotice(`Inserted a bounded OriginalYP ${allIndustries ? "limited broad-business sample" : classification.toLowerCase()} source for ${queryLocation}. It is not approved until the permission and approval boxes are checked and the setup is saved; nationwide broad samples are not exhaustive coverage.`);
  };

  const saveProspectDiscoverySetup = (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    mutateWorkspace((draft) => {
      draft.prospectDiscoveryConfig = prospectDiscoveryConfigFromForm(form, draft.prospectDiscoveryConfig || {});
    }, form.get("enabled") === "on" ? "Prospect discovery setup saved. Approved-source discovery is enabled for preview; public retrieval remains controlled by the separate scoped activation and server safeguards." : "Prospect discovery setup saved. It remains default-off; live public retrieval requires separate scoped activation and is not enabled here.");
  };

  const loadProspectAudit = async () => {
    if (!serverSynced) return;
    try {
      const [auditRes, preflightRes] = await Promise.all([fetch("/api/bizdev/prospect-discovery/audit"), fetch("/api/bizdev/prospect-discovery/preflight")]);
      if (auditRes.ok) setProspectAudit(await auditRes.json());
      if (preflightRes.ok) setProspectPreflight((await preflightRes.json()).preflight || null);
    } catch {
      setProspectAudit(null);
      setProspectPreflight(null);
    }
  };

  const previewApprovedProspects = async (scheduled = false, sourceEvent = null) => {
    if (!serverSynced) {
      setNotice("Approved-source preview uses the authenticated server queue and worker controls; offline local mode cannot run it.");
      return;
    }
    if (prospectPreviewInFlightRef.current) return;
    prospectPreviewInFlightRef.current = true;
    let configSnapshot = JSON.parse(JSON.stringify(activeDiscoveryConfigRef.current || stateRef.current?.prospectDiscoveryConfig || {}));
    const formElement = sourceEvent?.currentTarget?.closest?.("form");
    if (formElement) {
      const captured = prospectDiscoveryConfigFromForm(new FormData(formElement), stateRef.current?.prospectDiscoveryConfig || {});
      configSnapshot = JSON.parse(JSON.stringify(captured));
    }
    activeDiscoveryConfigRef.current = JSON.parse(JSON.stringify(configSnapshot));
    try {
      const res = await fetch("/api/bizdev/prospect-discovery/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config: configSnapshot, persistPreview: true }),
      });
      const data = await res.json();
      if (!res.ok || data.ok === false) throw new Error((data.errors || [data.error || "Preview failed safely."]).join("; "));
      setProspectPreview(data);
      setProspectSelected({});
      setShowAllPreviewResults(false);
      setProspectImportFeedback(`${data.rows.length} row(s) ready for review; none selected yet.`);
      loadProspectAudit();
      if (!data.offline && data.nationwideCoverage) {
        activeDiscoveryConfigRef.current = null;
        setNationwideBatchIndexControl(data.nationwideCoverage.nextBatchIndex);
      } else if (!data.offline) activeDiscoveryConfigRef.current = null;
      if (data.persistedPreviewRunId) refreshServerWorkspace().catch(() => {});
      if (data.offline) setNotice(`Discovery evidence retrieval is queued for an available local Fleet worker. ${data.progress?.queued ?? data.queuedJobs.length} queued and ${data.progress?.leased || 0} running of ${data.progress?.totalJobs || data.queuedJobs.length}; this page will collect the same jobs while it remains open without duplicating retrieval.`);
      else if (data.empty) setNotice("Approved discovery returned an honest empty result. No quota was filled with weak prospects.");
      else setNotice(`${data.rows.length} prospect(s) analyzed from approved ${configSnapshot.liveActivation?.enabled ? "scoped live" : "fictional/isolated"} sources. Select rows explicitly before import; research priority is not sales qualification.`);
      if (scheduled) mutateWorkspace((draft) => {
        draft.prospectDiscoveryConfig = { ...(draft.prospectDiscoveryConfig || {}), schedule: { ...(draft.prospectDiscoveryConfig?.schedule || {}), lastRunAt: isoNow() } };
      });
    } catch (error) {
      setProspectPreview(null);
      setNotice(error.message);
    } finally {
      prospectPreviewInFlightRef.current = false;
    }
  };


  const collectApprovedProspectResults = async (requestedRunId = "") => {
    if (!serverSynced || prospectPreviewInFlightRef.current) return;
    let runId = requestedRunId;
    if (!runId && !activeDiscoveryConfigRef.current) {
      const pendingRun = (stateRef.current?.prospectDiscoveryPreviewRuns || []).find((run) => !run.archivedAt && !run.trashedAt && (run.retrievalState === "pending" || run.offline === true));
      if (pendingRun) runId = pendingRun.id;
    }
    if (!runId && !activeDiscoveryConfigRef.current) {
      setNotice("No pending retrieval is available to collect. Use Find Prospects for the exact scope first; an empty collect was not persisted.");
      return;
    }
    prospectPreviewInFlightRef.current = true;
    try {
      const savedRun = runId ? (stateRef.current?.prospectDiscoveryPreviewRuns || []).find((run) => run.id === runId) : null;
      const configSnapshot = JSON.parse(JSON.stringify(savedRun?.configSnapshot || activeDiscoveryConfigRef.current || stateRef.current?.prospectDiscoveryConfig || {}));
      const res = await fetch("/api/bizdev/prospect-discovery/collect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config: configSnapshot, persistPreview: true, ...(runId ? { runId } : {}) }),
      });
      const data = await res.json();
      if (!res.ok || data.ok === false) throw new Error((data.errors || [data.error || "Collection failed safely."]).join("; "));
      setProspectPreview(data);
      setProspectSelected({});
      setShowAllPreviewResults(false);
      if (data.persistenceSkipped) setNotice("Collection was not persisted because no existing retrieval job exists for every approved source. Use Find Prospects for that exact scope instead of Collect.");
      loadProspectAudit();
      if (data.persistedPreviewRunId) refreshServerWorkspace().catch(() => {});
      if (!data.offline && data.nationwideCoverage) {
        activeDiscoveryConfigRef.current = null;
        setNationwideBatchIndexControl(data.nationwideCoverage.nextBatchIndex);
      } else if (!data.offline) activeDiscoveryConfigRef.current = null;
      if (data.offline) setNotice(`Retrieval is still pending: ${data.progress?.queued || 0} queued and ${data.progress?.leased || 0} running of ${data.progress?.totalJobs || 0}. Existing jobs were reused; none were duplicated.`);
      else if (data.empty) setNotice(`Completed retrieval collected honestly empty results. ${data.emptyReason || "No qualifying rows matched the selected filters."}`);
      else setNotice(`Collected completed retrieval without duplicate jobs: ${data.rows.length} displayed of ${data.allRows?.length || data.rows.length} eligible filtered row(s).`);
    } catch (error) {
      setNotice(error.message);
    } finally {
      prospectPreviewInFlightRef.current = false;
    }
  };
  collectProspectResultsRef.current = collectApprovedProspectResults;


  const applyHistoryRecordAction = async (kind, id, action) => {
    if (!serverSynced) {
      setNotice("History actions use authenticated server persistence; reconnect before changing saved history.");
      return;
    }
    try {
      const res = await fetch(`/api/bizdev/history/${kind}/${encodeURIComponent(id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok || data.ok === false) throw new Error(data.error || "History action failed safely.");
      if (data.workspace) {
        serverRevisionRef.current = Math.max(serverRevisionRef.current, Number(data.workspace.revision) || serverRevisionRef.current);
        stateRef.current = data.workspace;
        setState(data.workspace);
      }
      setNotice(`${kind === "assessments" ? "Assessment" : "Saved search"} ${action === "trash" ? "moved to recoverable trash" : action === "archive" ? "archived" : "restored"}. Linked records, consent, opt-outs, suppression and audit evidence were preserved.`);
    } catch (error) {
      setNotice(error.message);
    }
  };

  const clearSearchHistory = async () => {
    if (!serverSynced) {
      setNotice("Clearing search history uses authenticated server persistence; reconnect first.");
      return;
    }
    const activeCount = (stateRef.current?.prospectDiscoveryPreviewRuns || []).filter((run) => !run.archivedAt && !run.trashedAt).length;
    try {
      const res = await fetch("/api/bizdev/history/preview-runs/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation: clearHistoryInput, expectedActiveCount: activeCount }),
      });
      const data = await res.json();
      if (!res.ok || data.ok === false) throw new Error(data.error || "Clear search history failed safely.");
      if (data.workspace) {
        serverRevisionRef.current = Math.max(serverRevisionRef.current, Number(data.workspace.revision) || serverRevisionRef.current);
        stateRef.current = data.workspace;
        setState(data.workspace);
      }
      setClearHistoryInput("");
      setNotice(`${data.affected} active saved search(es) moved to recoverable trash. No data was physically deleted; linked records and safety controls were preserved.`);
    } catch (error) {
      setNotice(error.message);
    }
  };

  prospectPreviewHandlerRef.current = previewApprovedProspects;

  const importApprovedProspectRows = async () => {
    const keys = Object.keys(prospectSelected).filter((key) => prospectSelected[key]);
    if (!prospectPreview?.rows?.length || !keys.length) {
      setProspectImportFeedback("No rows selected. Use the Approve import checkboxes beside the preview results first.");
      setNotice("Select at least one previewed prospect explicitly before import.");
      return;
    }
    const runtimeConfig = JSON.parse(JSON.stringify(stateRef.current?.prospectDiscoveryConfig || {}));
    try {
      const res = await fetch("/api/bizdev/prospect-discovery/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision: serverRevisionRef.current, config: stateRef.current?.prospectDiscoveryConfig || {}, candidates: prospectPreview.rows, keys }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Import failed safely.");
      const runtimeSources = new Map((runtimeConfig.approvedSources || []).map((source) => [source.id, source]));
      const workspace = {
        ...data.workspace,
        prospectDiscoveryConfig: {
          ...(data.workspace.prospectDiscoveryConfig || {}),
          approvedSources: (data.workspace.prospectDiscoveryConfig?.approvedSources || []).map((source) => ({ ...source, ...(runtimeSources.get(source.id) || {}), inlineContent: runtimeSources.get(source.id)?.inlineContent || "" })),
        },
      };
      serverRevisionRef.current = Math.max(1, Number(data.workspace.revision) || serverRevisionRef.current + 1);
      setState(workspace);
      stateRef.current = workspace;
      setProspectPreview(null);
      setProspectSelected({});
      setProspectImportFeedback(`${data.imported.length} imported; ${data.skipped.length} skipped. Review the new records before any draft or outreach.`);
      loadProspectAudit();
      setNotice(`${data.imported.length} approved prospects imported server-side; ${data.skipped.length} skipped. No outreach, booking or send occurred.`);
    } catch (error) {
      setProspectImportFeedback(`Import blocked safely: ${error.message}`);
      setNotice(error.message);
    }
  };

  const loadFleetStatus = async () => {
    if (!serverSynced) {
      setNotice("Fleet status uses the authenticated server adapter; no probe was attempted in offline mode.");
      return;
    }
    setFleetServerStatus({ status: "loading", source: { label: "Checking server adapter configuration" }, capabilities: {} });
    try {
      const res = await fetch("/api/bizdev/fleet-status");
      const data = await res.json();
      setFleetServerStatus(data);
      setNotice(data.enabled ? `Server fleet status adapter is ${data.status}; read-only status only, no routing occurred.` : "Fleet status adapter is disabled by default. No network probe or external routing occurred.");
    } catch (error) {
      setFleetServerStatus({ status: "unknown", source: { label: "Server adapter unavailable", adapter: "error" }, capabilities: {}, errors: [error.message] });
      setNotice(`Fleet status could not be read safely. ${error.message}`);
    }
  };

  const saveFleetAutomation = (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    mutateWorkspace((draft) => updateFleetDiscoveryAutomation(draft, {
      enabled: form.get("enabled") === "on",
      autoCheck: form.get("autoCheck") === "on",
      industry: form.get("industry"),
      geography: form.get("geography"),
      timeZone: form.get("timeZone"),
      dailyCap: form.get("dailyCap"),
      intervalMinutes: form.get("intervalMinutes"),
      parallelism: form.get("parallelism"),
      retryLimit: form.get("retryLimit"),
      timeoutMs: form.get("timeoutMs"),
    }), "Fictional fleet discovery settings saved. Recurrence is simulated and never runs externally or in the background.");
  };

  const setFleetPaused = (paused) => mutateWorkspace((draft) => updateFleetDiscoveryAutomation(draft, { paused }), paused ? "Fictional recurring discovery paused; manual review remains available." : "Fictional recurring discovery resumed for operator-run simulations only.");

  const runFleetManual = () => {
    const result = mutateWorkspace((draft) => runFleetDiscovery(draft, { now: isoNow(), scenario: fleetScenario, mode: "manual" }));
    if (!result) return;
    if (result.skipped) setNotice(`Fictional fleet discovery skipped: ${result.reason}. No external routing occurred.`);
    else setNotice(`${result.run.candidatesSeen} fictional fleet candidates analyzed for review. Routing ${result.run.routingStatus}; no external calls or import occurred.`);
  };

  const runFleetRecurring = () => {
    const result = mutateWorkspace((draft) => runDueRecurringFleetDiscovery(draft, { now: isoNow(), scenario: fleetScenario }));
    if (!result) return;
    if (result.skipped) setNotice(`Recurring fictional discovery did not run: ${result.reason}. This recurrence is operator-run simulation only.`);
    else setNotice(`Recurring fictional discovery simulation analyzed ${result.run.candidatesSeen} candidates for explicit review.`);
  };

  const approveFleetRow = (key) => mutateWorkspace((draft) => approveFleetCandidate(draft, key, isoNow()), "Fictional candidate approved for import review. Nothing was imported, sent or routed externally.");

  const skipFleetRow = (key) => mutateWorkspace((draft) => skipFleetCandidate(draft, key, "operator skipped in fleet review", isoNow()), "Fictional candidate skipped. It will not be imported.");

  const importFleetRows = () => {
    const result = mutateWorkspace((draft) => importApprovedFleetCandidates(draft, [], isoNow()));
    if (!result) return;
    setNotice(`${result.imported.length} approved fictional candidates imported; ${result.skipped.length} rows stayed unimported. Existing pipeline, dedupe and suppression rules were enforced.`);
  };

  const saveAvailabilitySettings = (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    update((draft) => {
      draft.availability = {
        timeZone: String(form.get("timeZone") || draft.setup.timeZone || "America/New_York"),
        slotMinutes: Number(form.get("slotMinutes") || 30),
        bufferMinutes: Number(form.get("bufferMinutes") || 0),
        windows: [1, 2, 3, 4, 5].map((day) => ({ day, start: String(form.get("start") || "09:00"), end: String(form.get("end") || "15:00") })),
      };
      draft.activities.unshift({ id: uid("act"), organizationId: "", type: "availability", note: "Simulated availability settings saved; no external calendar was written", at: isoNow() });
    }, "Simulated availability saved. No external calendar was written.");
  };

  const bookSelectedConsultation = () => {
    if (!consultForm.organizationId || !consultForm.slot) {
      setNotice("Choose a business and an available simulated slot first.");
      return;
    }
    const slot = consultationSlots.find((item) => item.start === consultForm.slot);
    if (!slot) {
      setNotice("Choose an available slot; conflicting or unavailable times are not booked.");
      return;
    }
    const booked = mutateWorkspace((draft) => bookConsultation(draft, { organizationId: consultForm.organizationId, start: slot.start, end: slot.end, notes: consultForm.notes }, isoNow()), "Consultation scheduled in the simulated calendar only.");
    if (booked) setConsultForm({ ...consultForm, slot: "", notes: "" });
  };

  const moveConsultationToNextSlot = (item) => {
    try {
      const local = utcToZoneParts(item.start, item.timeZone || state.setup.timeZone);
      const slots = availableConsultationSlots(state, local.date).filter((slot) => slot.start !== item.start && Date.parse(slot.start) > Date.parse(item.start));
      const next = slots.find((slot) => !state.consultations.some((other) => other.id !== item.id && other.status === "scheduled" && Date.parse(other.start) < Date.parse(slot.end) && Date.parse(other.end) > Date.parse(slot.start)));
      if (!next) {
        setNotice("No later conflict-free slot is available on that date.");
        return;
      }
      mutateWorkspace((draft) => rescheduleConsultation(draft, item.id, next.start, next.end, isoNow()), "Consultation moved inside the simulated calendar only.");
    } catch (error) {
      setNotice(error.message);
    }
  };

  const cancelConsultationItem = (item) => mutateWorkspace((draft) => cancelConsultation(draft, item.id, "operator cancelled in simulation", isoNow()), "Consultation cancelled in the simulated calendar only.");

  const completeConsultationItem = (item) => {
    const entry = consultOutcome[item.id] || {};
    mutateWorkspace((draft) => completeConsultation(draft, item.id, entry.outcome || "open", entry.notes || item.notes || "", isoNow()), "Consultation completed locally. Notes, tasks and outcome dashboard updated.");
  };

  const createCheckoutForAssessment = () => {
    const assessment = state.assessments.find((item) => item.id === checkoutForm.assessmentId && item.type === "paid");
    if (!assessment) {
      setNotice("Choose a paid assessment before mock checkout.");
      return;
    }
    mutateWorkspace((draft) => createMockCheckoutOrder(draft, {
      organizationId: assessment.organizationId,
      assessmentId: assessment.id,
      amount: checkoutForm.amount,
      currency: checkoutForm.currency,
      scopeConfirmed: assessment.content?.intake?.scopeConfirmed === true,
      engagementConfirmed: assessment.content?.intake?.engagementConfirmed === true,
      goal: assessment.content?.intake?.goal || "",
    }, isoNow()), "Mock checkout order created. No real card, payment or pricing commitment exists.");
  };

  const recordCheckoutEvent = (order, type) => mutateWorkspace((draft) => {
    const result = processMockCheckoutEvent(draft, { orderId: order.id, type }, isoNow());
    draft.activities.unshift({ id: uid("act"), organizationId: order.organizationId, type: "mock-checkout-ui", note: result.duplicate ? "Duplicate mock checkout event ignored idempotently" : `Mock checkout ${type} processed locally`, at: isoNow() });
    return result;
  }, `Mock checkout ${type} processed locally. Duplicate events are ignored idempotently.`);

  const integrateAssessmentContent = async (workspace, org, content) => {
    const handoff = buildBgaHandoff(workspace, org, content);
    const localFallback = (detail) => ({
      ...content,
      integration: {
        ...(content.integration || {}),
        marketingPowerhouse: { mode: "unavailable", status: "server-integration-unavailable", executedInference: false, plainEnglish: detail },
        businessGrowthAdvisor: { mode: "manual-handoff", status: "server-integration-unavailable", plainEnglish: detail },
        synthesis: "local deterministic synthesis only; server-side adapters were not proven for this assessment",
      },
    });
    if (!serverSynced) return localFallback("The authenticated server is unavailable, so this assessment used local deterministic synthesis and manual handoff labels.");
    try {
      const res = await fetch("/api/bizdev/assessment-integrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId: org.id, assessment: content, bgaRecord: handoff.record, evidenceSnapshot: (workspace.evidence || []).filter((item) => item.organizationId === org.id) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.integration) throw new Error(data.error || "server adapter validation failed");
      return mergeAdapterOutputs(content, data);
    } catch (error) {
      return localFallback(`The server-side adapter check did not complete: ${error.message}`);
    }
  };

  const generateReview = async (org) => {
    const next = recommendedNext(state, org);
    const eligibleExistingDraft = Boolean(org.evidenceReviewedAt) && !org.referralPartner && ["review-draft", "review-warm-draft"].includes(next.nextActionKey);
    if (!["prepare-assessment", "prepare-requested-review"].includes(next.nextActionKey) && !eligibleExistingDraft) {
      setNotice(`Cannot prepare a complimentary assessment: ${next.step}. Evidence review or an explicit review request is required.`);
      return;
    }
    const working = clone(state);
    const review = complimentaryReview(working, org);
    const integrated = await integrateAssessmentContent(working, org, review);
    const assessmentId = uid("assess");
    update((draft) => {
      draft.assessments.unshift({ id: assessmentId, organizationId: org.id, type: "complimentary", status: "draft", content: integrated, createdAt: isoNow(), updatedAt: isoNow() });
      draft.tasks = draft.tasks.map((t) => t.organizationId === org.id && t.kind === "requested-review" ? { ...t, status: "done" } : t);
      addActivity(draft, org.id, "review-generated", integrated.integration?.synthesis || "Complimentary review generated locally");
    }, "Complimentary review generated. View assessment opened; nothing was sent.");
    setSelectedAssessmentId(assessmentId);
    setTab("assessments");
  };

  const viewLatestAssessment = (org) => {
    const latest = latestAssessmentFor(org);
    if (!latest) {
      setNotice("No assessment exists for this business yet.");
      return;
    }
    setSelectedAssessmentId(latest.id);
    setTab("assessments");
  };

  const patchAssessmentBlock = (assessmentId, index, value) => update((draft) => {
    const item = draft.assessments.find((entry) => entry.id === assessmentId);
    if (!item) return;
    const document = normalizeClientDocument(item.content);
    const block = document.blocks[index];
    if (!block || block.locked) return;
    block.text = value;
    item.content.clientDocument = document;
    item.content.sections = flattenClientDocument(document);
    item.content.previewEdited = true;
    item.updatedAt = isoNow();
    addActivity(draft, item.organizationId, "assessment-edited", "Editable client document changed; private briefing unchanged");
  });

  const deleteAssessmentBlock = (assessmentId, index) => update((draft) => {
    const item = draft.assessments.find((entry) => entry.id === assessmentId);
    if (!item) return;
    const document = normalizeClientDocument(item.content);
    const block = document.blocks[index];
    if (!block || block.locked) return;
    document.blocks.splice(index, 1);
    item.content.clientDocument = document;
    item.content.sections = flattenClientDocument(document);
    item.content.previewEdited = true;
    item.updatedAt = isoNow();
    addActivity(draft, item.organizationId, "assessment-edited", "A client document block was deleted; private briefing unchanged");
  });

  const downloadAssessmentExport = async (assessment, format) => {
    const saved = await flushWorkspaceSave();
    if (!saved && serverSynced) {
      setNotice("The client document could not be saved, so export was not started.");
      return;
    }
    const response = await fetch(`/api/bizdev/assessments/${assessment.id}/export.${format}`);
    if (!response.ok) {
      setNotice("Branded export is unavailable until the workspace is connected and saved.");
      return;
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${assessment.content?.preparedFor || "assessment"}-${format}.${format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const downloadBgaPrompt = (org, assessment) => {
    const handoff = buildBgaHandoff(state, org, assessment?.content || null);
    downloadText(`${org.name}-bga-manual-handoff.prompt.txt`, handoff.prompt, "text/plain;charset=utf-8");
    setNotice(`Business Growth Advisor handoff downloaded. Status: ${handoff.status}; this is manual, not a hosted API call.`);
  };

  const importBgaResult = async (assessment, org, file) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const record = parsed.record || parsed;
      const validation = validateBgaClientRecord(record);
      if (!validation.valid) throw new Error(`Invalid schema-v2 client record: ${validation.errors.join("; ")}`);
      const expected = buildBgaHandoff(state, org, assessment.content).record.client_id;
      if (record.client_id !== expected) throw new Error(`Client identity mismatch: expected ${expected}, received ${record.client_id}. Nothing was merged.`);
      update((draft) => {
        const item = draft.assessments.find((entry) => entry.id === assessment.id);
        if (!item) return;
        item.content.integration = item.content.integration || {};
        item.content.integration.businessGrowthAdvisor = {
          ...(item.content.integration.businessGrowthAdvisor || {}),
          mode: "manual-handoff",
          status: "validated-manual-import",
          importedAt: isoNow(),
          readiness: parsed.readiness || null,
          reportExcerpt: typeof parsed.report_markdown === "string" ? parsed.report_markdown.slice(0, 1200) : "",
          provenance: "Operator-selected local JSON file; validated schema/client identity before import. Not a hosted API response.",
        };
        item.updatedAt = isoNow();
        addActivity(draft, org.id, "bga-manual-import", "Validated manual Business Growth Advisor result imported");
      }, "Validated manual BGA result imported. It is labeled manual, not a live adapter call.");
    } catch (error) {
      setNotice(`BGA import rejected. ${error.message}`);
    }
  };

  const runResearch = async (org) => {
    if (!serverSynced) {
      setNotice("Public research needs the authenticated server. Use manual evidence while offline; no retrieval was attempted.");
      return;
    }
    try {
      const res = await fetch("/api/bizdev/research", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ organizationId: org.id }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Research failed");
      setState(data.workspace);
      setNotice(data.status === "completed" ? "Public page research added with dated source evidence." : `Research unavailable; manual evidence fallback recorded. ${data.error || ""}`);
    } catch (error) {
      setNotice(`Research unavailable. Use manual evidence; no finding was created. ${error.message}`);
    }
  };

  const toggleResearchHold = (org) => {
    update((draft) => {
      const target = draft.organizations.find((item) => item.id === org.id);
      if (!target) return;
      if (target.researchHold) delete target.researchHold;
      else target.researchHold = { at: isoNow(), reason: "operator placed research on hold" };
      target.updatedAt = isoNow();
      addActivity(draft, org.id, target.researchHold ? "research-hold" : "research-hold-released", target.researchHold ? "Research placed on hold; no draft, outreach or automatic contact is permitted" : "Research hold released for explicit operator review");
    }, org.researchHold ? "Research hold released. Review the evidence before any next action." : "Research placed on hold. No draft, outreach or automatic contact is permitted.");
  };

  const addManualEvidence = async (event) => {
    event.preventDefault();
    if (!manualEvidence.organizationId || !manualEvidence.fact.trim()) {
      setNotice("Choose a business and enter manual evidence first.");
      return;
    }
    if (!serverSynced) {
      const org = state.organizations.find((item) => item.id === manualEvidence.organizationId);
      update((draft) => {
        draft.evidence.unshift({
          id: uid("ev"), organizationId: manualEvidence.organizationId, sourceUrl: org?.website || "manual-entry", retrievedAt: isoNow(), observedAt: isoNow(),
          fact: manualEvidence.fact, implication: manualEvidence.implication, ownerQuestion: manualEvidence.ownerQuestion,
          extractionStatus: manualEvidence.evidenceType, confidence: manualEvidence.confidence, gaps: "Manual offline evidence entry; operator verification required.", retrievalStatus: manualEvidence.evidenceType === "owner-reported" ? "owner-statement" : manualEvidence.evidenceType === "observed" ? "recorded-manual" : "not-retrieved", evidenceOrigin: "manual-entry", dateKind: "operator-entered date",
        });
        addActivity(draft, manualEvidence.organizationId, "manual-evidence", "Manual evidence added offline; no retrieval claimed");
      }, "Manual evidence added offline.");
    } else {
      try {
        const res = await fetch("/api/bizdev/manual-evidence", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(manualEvidence) });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Manual evidence failed");
        setState(data.workspace);
        setNotice("Manual evidence added with owner/operator provenance.");
      } catch (error) {
        setNotice(`Manual evidence was not saved. ${error.message}`);
        return;
      }
    }
    setManualEvidence({ ...manualEvidence, fact: "", implication: "", ownerQuestion: "" });
  };

  const checkMpModelConnection = async () => {
    if (!serverSynced) {
      setNotice("The MP connection check needs the authenticated server; no model request was attempted.");
      return;
    }
    setMpModelCheck({ status: "checking", detail: "Checking the loopback model with a benign JSON-only prompt. No client evidence is sent." });
    try {
      const res = await fetch("/api/bizdev/mp-model-check", { method: "POST" });
      const data = await res.json();
      setMpModelCheck(data);
      setNotice(data.ok ? "MP loopback model connection answered the safe check. Full assessment inference is still validated separately." : `MP local model is not ready: ${data.error || data.status}`);
    } catch (error) {
      setMpModelCheck({ ok: false, status: "check-request-failed", error: error.message });
      setNotice(`MP local model check could not run. ${error.message}`);
    }
  };

  const refreshIntegrationStatus = async () => {
    try {
      const res = await fetch("/api/bizdev/integrations");
      if (res.ok) setIntegrations(await res.json());
    } catch {}
  };

  const discoverMpModels = async () => {
    if (!serverSynced) {
      setNotice("Local model discovery needs the authenticated server; no probe was attempted.");
      return;
    }
    setMpDiscovery({ status: "scanning", candidates: [], availableModels: [] });
    try {
      const res = await fetch("/api/bizdev/mp-model-discovery");
      const data = await res.json();
      setMpDiscovery(data);
      const first = data.availableModels?.[0];
      if (first) setMpSelectionKey(`${first.inferenceEndpoint}|${first.name}`);
      setNotice(data.ok ? `Found ${data.availableModels.length} local model choice${data.availableModels.length === 1 ? "" : "s"} on loopback.` : `No usable local model server/model was found. ${data.setup?.proposedModel?.approvalNeeded || "No download was attempted."}`);
    } catch (error) {
      setMpDiscovery({ ok: false, status: "discovery-request-failed", error: error.message, candidates: [], availableModels: [] });
      setNotice(`Local model discovery could not run. ${error.message}`);
    }
  };

  const selectMpModel = async () => {
    const selected = (mpDiscovery?.availableModels || []).find((item) => `${item.inferenceEndpoint}|${item.name}` === mpSelectionKey);
    if (!selected) {
      setNotice("Choose a discovered loopback model first.");
      return;
    }
    try {
      const res = await fetch("/api/bizdev/mp-model-selection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: selected.inferenceEndpoint, model: selected.name }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || (data.errors || []).join("; ") || data.status || "selection failed");
      setMpModelCheck({ ok: true, status: "local-model-selected", detail: data.detail });
      setNotice("Loopback model selected locally. Run the benign connection check, then generate a fictional assessment; inference is verified only after validated output is used.");
      await refreshIntegrationStatus();
    } catch (error) {
      setNotice(`Local model was not selected. ${error.message}`);
    }
  };

  const generatePaidAssessment = async (event) => {
    event.preventDefault();
    const org = state.organizations.find((item) => item.id === paidForm.organizationId);
    if (!org) {
      setNotice("Choose a business for the paid assessment first.");
      return;
    }
    let aggregate;
    try {
      aggregate = buildAggregatePaidIntake(paidForm);
    } catch (error) {
      setNotice(`Paid intake is invalid: ${error.message} Nothing was generated.`);
      return;
    }
    if (aggregate.intakeErrors.length) {
      setNotice(`Paid intake is inconsistent: ${aggregate.intakeErrors.join("; ")}. Nothing was generated.`);
      return;
    }
    const working = clone(state);
    const content = comprehensiveAssessment(working, org, { ...paidForm, inquiries: aggregate.inquiries, jobs: aggregate.jobs });
    const integrated = content.status === "blocked" ? content : await integrateAssessmentContent(working, org, content);
    const assessmentId = uid("assess");
    update((draft) => {
      draft.assessments.unshift({ id: assessmentId, organizationId: org.id, type: "paid", status: integrated.status, content: integrated, createdAt: isoNow(), updatedAt: isoNow() });
      addActivity(draft, org.id, "paid-assessment", integrated.status === "blocked" ? "Paid assessment blocked until scope and engagement are confirmed" : integrated.integration?.synthesis || "Paid assessment draft generated locally");
    }, paidForm.scopeConfirmed && paidForm.engagementConfirmed ? "Paid assessment draft generated. No private inputs were processed beyond the demo records." : "Paid assessment correctly blocked: confirm scope and engagement first.");
    setSelectedAssessmentId(assessmentId);
    setTab("assessments");
  };

  const submitInbound = async (event) => {
    event.preventDefault();
    try {
      const res = await fetch("/api/public/review-request", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(inboundForm) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Inbound request failed");
      setNotice(`Inbound review request ${data.status}. Marketing enrollment: ${data.marketingEnrolled ? "yes" : "no"}.`);
      setInboundForm({ name: "", business: "", service: "", website: "", email: "", mainChallenge: "", marketingConsent: false, companyUrl: "" });
      if (serverSynced) {
        const workspace = await fetch("/api/bizdev");
        if (workspace.ok) {
          const nextWorkspace = await workspace.json();
          serverRevisionRef.current = Math.max(1, Number(nextWorkspace.revision) || 1);
          setState(nextWorkspace);
        }
      }
    } catch (error) {
      setNotice(`Inbound request was not saved. ${error.message}`);
    }
  };

  const exportAll = () => downloadText("business-development-export.csv", exportCsv(state), "text/csv;charset=utf-8");

  const latestAssessmentFor = (org) => state.assessments
    .filter((item) => item.organizationId === org.id)
    .sort((a, b) => Date.parse(b.updatedAt || b.createdAt || b.content?.preparedAt || 0) - Date.parse(a.updatedAt || a.createdAt || a.content?.preparedAt || 0))[0];

  const renderCard = ({ org, score, next }) => {
    const contact = state.contacts.find((c) => c.organizationId === org.id) || {};
    const ev = state.evidence.filter((e) => e.organizationId === org.id);
    const latestAssessment = latestAssessmentFor(org);
    const canGenerateReview = ["prepare-assessment", "prepare-requested-review"].includes(next.nextActionKey) || (Boolean(org.evidenceReviewedAt) && !org.referralPartner && ["review-draft", "review-warm-draft"].includes(next.nextActionKey));
    const shared = duplicates.filter((d) => d.organizationIds.includes(org.id));
    return <article className="bd-card" key={org.id}>
      <div className="bd-card-head">
        <div><h3>{org.name}</h3><p>{org.industry} · {org.branch} · first source: {org.firstSource}{org.referralPartner ? ` · referred by ${org.referralPartner}` : ""}</p></div>
        <strong className={`bd-score ${score.blocked ? "blocked" : ""}`}>{score.blocked ? "Blocked" : `${score.total}/100`}</strong>
      </div>
      {org.reviewRequested ? <div className="bd-priority">Requested review / interested reply</div> : null}
      {shared.map((d) => <div className="bd-warning" key={d.type + d.key}>{d.note}</div>)}
      <dl className="bd-facts">
        {org.requestedService ? <><dt>Requested service</dt><dd>{org.requestedService}</dd></> : null}
        <dt>Website</dt><dd>{org.website ? <a href={org.website} target="_blank" rel="noreferrer">{org.website}</a> : "Unavailable"}</dd>
        <dt>Evidence source</dt><dd>{ev[0]?.sourceUrl ? <a href={ev[0].sourceUrl} target="_blank" rel="noreferrer">{ev[0].sourceUrl}</a> : "Missing evidence source"}</dd>
        <dt>Observed fact</dt><dd>{ev[0]?.fact || "Missing evidence"}</dd>
        <dt>Evidence type/date</dt><dd>{ev[0] ? `${ev[0].extractionStatus || "unavailable"} · observed ${ev[0].observedAt ? new Date(ev[0].observedAt).toLocaleString() : "date unavailable"}` : "No evidence"}</dd>
        <dt>Access limits</dt><dd>{ev[0]?.gaps || "Not recorded"}</dd>
        <dt>Possible implication</dt><dd>{ev[0]?.implication || "Unknown"}</dd>
        <dt>Owner question</dt><dd>{ev[0]?.ownerQuestion || "Not enough evidence to ask a useful question."}</dd>
      </dl>
      <details><summary>Why this score?</summary>{score.components.map((c) => <p key={c.key}><strong>{c.key}</strong>: {c.points}/{c.weight} ({c.anchor}) — {c.reason}</p>)}<p>{score.note}</p></details>
      <div className="bd-next"><strong>Next:</strong> {next.step} <span>{next.reason} Owner: {next.owner}; date: {next.date}</span>{org.researchHold ? <><br /><em>Research hold since {new Date(org.researchHold.at).toLocaleString()}; no draft, outreach or automatic contact.</em></> : null}</div>
      <div className="bd-actions">
        <button type="button" onClick={() => createDraft(org)} disabled={state.paused || score.blocked || !["warm-introduction", "prepare-assessment"].includes(next.nextActionKey)}>Create draft</button>
        {next.nextActionKey === "review-opportunity" ? <button type="button" className="secondary" onClick={() => markEvidenceReviewed(org)} disabled={state.paused}>Mark evidence reviewed</button> : null}
        <button type="button" onClick={() => simulateInterested(org)} disabled={state.paused}>Simulate interested reply</button>
        <button type="button" onClick={() => generateReview(org)} disabled={state.paused || !canGenerateReview}>Generate review</button>
        {latestAssessment ? <button type="button" className="secondary" onClick={() => viewLatestAssessment(org)}>View assessment</button> : null}
        <button type="button" className="secondary" onClick={() => runResearch(org)} disabled={state.paused}>Research public page</button>
        <button type="button" className="secondary" onClick={() => toggleResearchHold(org)} disabled={state.paused}>{org.researchHold ? "Release research hold" : "Hold research"}</button>
        <button type="button" className="secondary" onClick={() => rejectProspect(org)} disabled={state.paused}>Skip</button>
        <button type="button" className="danger" onClick={() => neverContact(org)} disabled={state.paused}>Never contact</button>
      </div>
      {contact.email ? <small>Contact: {contact.email}</small> : <small>No direct contact recorded.</small>}
    </article>;
  };

  const refreshServerWorkspace = async () => {
    const res = await fetch("/api/bizdev");
    if (!res.ok) throw new Error("workspace refresh unavailable");
    const latest = await res.json();
    serverRevisionRef.current = Math.max(1, Number(latest.revision) || 1);
    setState(latest);
    stateRef.current = latest;
    setSaveVersion((value) => value + 1);
    return latest;
  };


  const verifyDeliveryTransport = async () => {
    if (!serverSynced) return;
    try {
      const res = await fetch("/api/bizdev/outreach-transport-verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || data.detail || "transport verification failed safely");
      setDeliveryReadiness(data.readiness || null);
      setNotice("SMTP sender envelope verified for the exact server-only configuration against the configured isolated/private sink. Credentials are never stored or exposed; live delivery remains off.");
    } catch (error) {
      setNotice(`Transport verification blocked safely: ${error.message}`);
      try {
        const status = await fetch("/api/bizdev/outreach-delivery-status");
        if (status.ok) setDeliveryReadiness(await status.json());
      } catch {}
    }
  };

  const deliverApprovedCopy = async (item) => {
    if (!serverSynced || !deliveryReadiness?.deliverable) return;
    const adapterLabel = deliveryReadiness?.adapter === "smtp" ? "configured SMTP transport" : "configured mock local delivery adapter";
    const confirmed = window.confirm(`Send exact approved message through the ${adapterLabel}? Approval alone does not send; this separate action is the only dispatch path. Live external delivery remains disabled unless separately authorized.`);
    if (!confirmed) return;
    try {
      const res = await fetch("/api/bizdev/outreach-deliver", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messageId: item.id,
          approvalHash: item.approvalHash,
          recipient: item.recipient,
          subject: item.subject,
          body: item.body,
          confirmation: "send exact approved message",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "delivery blocked");
      await refreshServerWorkspace();
      setNotice(data.externalDelivery ? "Deliberate delivery recorded after server-side rechecks." : "Deliberate supervised delivery recorded in the isolated/mock transport after server-side rechecks. No external delivery occurred.");
    } catch (error) {
      setNotice(`Delivery blocked safely: ${error.message}`);
    }
  };

  const outreachMetrics = outreachFunnelMetrics(state);
  const outreachMessages = [...(state.outreachMessages || [])].sort((a, b) => String(a.organizationId).localeCompare(String(b.organizationId)) || a.step - b.step);
  const outreachCandidates = outreachEligibleOrganizations(state, isoNow());
  const consentBlockedCandidates = outreachConsentBlockedOrganizations(state, isoNow());
  const pipeline = pipelineSnapshot(state);
  const workflowPriorities = dailyPriorities(state, isoNow());
  const onboarding = operatorOnboarding(state, serverSynced);
  const releaseAudit = releaseReadinessAudit(state, serverSynced);
  const pipelineByOrg = Object.fromEntries(pipeline.rows.map((row) => [row.organizationId, row.stage]));
  const filteredRanked = ranked.filter(({ org }) => {
    const haystack = `${org.name} ${org.industry} ${org.branch} ${org.firstSource}`.toLowerCase();
    const textOk = !prospectFilter.text || haystack.includes(prospectFilter.text.toLowerCase());
    const sourceOk = !prospectFilter.source || org.firstSource === prospectFilter.source;
    const stageOk = !prospectFilter.stage || pipelineByOrg[org.id] === prospectFilter.stage;
    return textOk && sourceOk && stageOk;
  });
  const today = ranked.filter(({ org }) => org.status !== "rejected").slice(0, state.setup.researchCap || 5);
  const paidAssessments = state.assessments.filter((item) => item.type === "paid");
  const uniqueSources = [...new Set(state.organizations.map((org) => org.firstSource).filter(Boolean))];
  const uniqueStages = [...new Set(pipeline.rows.map((row) => row.stage))];
  const fleetAutomation = { ...fleetAutomationDefaults(), ...(state.fleetDiscoveryAutomation || {}) };
  const prospectConfig = {
    enabled: false,
    operatorApproved: false,
    targetIndustries: state.setup.industries || [],
    serviceArea: state.setup.territory || "",
    exclusions: state.setup.excludedCompanies || "",
    approvedSources: [],
    maxRowsPerSource: 10,
    maxPagesPerSite: 3,
    maxRetrievalSeconds: 20,
    minRequestIntervalMs: 10000,
    retrieveWebsites: true,
    schedule: { enabled: false, intervalMinutes: 1440, paused: false, lastRunAt: "" },
    ...(state.prospectDiscoveryConfig || {}),
  };
  const prospectSourceUrls = (prospectConfig.approvedSources || []).filter((source) => source.url).map((source) => `${source.type || "directory-feed"}|${source.url}|${source.label || "Approved source"}${source.tenant ? `|${source.tenant}` : ""}`).join("\n");
  const prospectManualCsv = (prospectConfig.approvedSources || []).find((source) => source.inlineContent)?.inlineContent || "";
  const prospectPrimarySource = (prospectConfig.approvedSources || [])[0] || {};
  const previewRowsToShow = showAllPreviewResults && prospectPreview?.allRows?.length ? prospectPreview.allRows : (prospectPreview?.rows || []);
  const previewHistory = state.prospectDiscoveryPreviewRuns || [];
  const activePreviewHistory = previewHistory.filter((run) => !run.archivedAt && !run.trashedAt);
  const latestNationwideNextBatchIndex = previewHistory.find((run) => run.nationwideCoverage && !run.trashedAt)?.nationwideCoverage?.nextBatchIndex;
  const archivedPreviewHistory = previewHistory.filter((run) => run.archivedAt && !run.trashedAt);
  const trashedPreviewHistory = previewHistory.filter((run) => run.trashedAt);
  const liveWorkspaceMode = state.storageMode === "live" || (serverSynced && state.mode !== "demo");

  return <main className="bd-shell">
    <header className="bd-hero">
      <div><p className="bd-kicker">Business Development</p><h1>Review queue</h1><p>Research, drafts and assessments with no live outreach. Approving a draft never sends it.</p></div>
      <div className="bd-status"><span>Status: {serverStatus}</span><span>Mode: {state.mode === "demo" ? "Demo" : "Manual"}</span><button type="button" className={state.paused ? "danger" : "secondary"} onClick={pauseAll}>{state.paused ? "Paused — resume" : "Pause all"}</button></div>
    </header>
    {state.mode === "demo" ? <div className="bd-banner">Demo mode: every business uses fictional .example data. Nothing is sent and no live discovery is enabled.</div> : null}
    {state.paused ? <div className="bd-banner danger-banner">Paused: draft and research actions are disabled until Larry resumes.</div> : null}
    {notice ? <div role="status" className="bd-notice">{notice}</div> : null}
    {!state.setupComplete ? <div className="bd-banner">Setup is incomplete. {prospectConfig.liveActivation?.enabled ? "Scoped live activation is configured, but incomplete setup still blocks live use." : "You can use the demo now, but live discovery stays disabled until territory is approved."}</div> : null}
    <nav className="bd-tabs" aria-label="Business development views">{TABS.map(([id, label]) => <button key={id} type="button" className={tab === id ? "active" : ""} onClick={() => setTab(id)}>{label}</button>)}</nav>

    {tab === "today" ? <section><div className="bd-section-head"><h2>Today</h2><button type="button" onClick={exportAll}>Export CSV</button></div>
      <div className="bd-form"><h3>Daily priorities</h3><p className="bd-muted">Plain-English order for a nontechnical operator: commitments and interested replies first, uncertainty second, evidence gaps third, possible cold drafts last. No quota is filled with weak prospects.</p>
        {workflowPriorities.length ? workflowPriorities.map((item) => <div className="bd-next" key={item.id}><strong>{item.title}</strong> <span>{item.reason} {item.action}</span></div>) : <p className="bd-empty">No priorities are due. This is a safe empty state, not a reason to create weak outreach.</p>}
      </div>
      {dailyShortlist ? <div className="bd-form"><ResearchShortlist shortlist={dailyShortlist} keyPrefix="today-shortlist" /></div> : null}
      {today.length ? today.map(renderCard) : <p className="bd-empty">No candidates yet. Add a manual record, import a CSV or run fictional discovery.</p>}</section> : null}

    {tab === "discovery" ? <section><h2>Prospect discovery</h2>
      <div className="bd-banner">{prospectConfig.liveActivation?.enabled ? "Scoped live read-only discovery is configured for an approved United States scope. Jobs are operator-triggered, bounded, preview-only and separated from fictional/manual data; outreach, imports, schedules and provider writes stay disabled." : "Simulation only: adapters read built-in .example fixture rows or operator-approved isolated loopback sources. No live discovery, crawl, provider call or external write is enabled."}</div>
      <form className="bd-form" onSubmit={saveProspectDiscoverySetup} key={`prospect-${prospectConfig.updatedAt || "new"}-${prospectConfig.enabled}-${prospectConfig.approvedSources.length}`}>
        <h3>Approved-source discovery setup (default off)</h3>
        <p className="bd-muted">Plain English: choose the kinds of local businesses to research, where they operate, which approved directory or feed rows may be read, and how much work may be queued. Nothing imports until you preview and select rows. Live public retrieval stays disabled unless scoped live activation is explicitly configured through server-side setup; demo data and live data remain separate.</p>
        <div className="bd-grid">
          <Field label="Industry or All Industries"><input name="targetIndustries" defaultValue={(prospectConfig.targetIndustries || []).join(", ")} placeholder="All Industries, or coffee shops, dentists, handyman, custom keywords" onChange={resetScopedApprovalControlsForScopeChange} /></Field>
          <Field label="US location or Nationwide"><input name="serviceArea" defaultValue={prospectConfig.serviceArea} placeholder="City, ST; County, ST; ZIP; Pennsylvania statewide; or nationwide" onChange={resetScopedApprovalControlsForScopeChange} /></Field>
          <Field label="Desired prospect count"><input {...numberInputWheelProps} name="desiredResultCount" type="number" min="1" max="10" defaultValue={prospectConfig.desiredResultCount || 3} /></Field>
          <Field label="Exclusions"><input name="exclusions" defaultValue={prospectConfig.exclusions} placeholder="Names to never import" /></Field>
        </div>
        <input type="hidden" name="nationwideBatchIndex" value={nationwideBatchIndexControl ?? latestNationwideNextBatchIndex ?? prospectConfig.nationwideBatchIndex ?? 0} readOnly />
        <div className="bd-grid">
          <label className="bd-check"><input name="autoGenerateSources" type="checkbox" defaultChecked={prospectConfig.autoGenerateSources !== false} /> Automatically generate bounded approved-source candidates for this scope</label>
          <label className="bd-check"><input name="liveActivationEnabled" type="checkbox" defaultChecked={prospectConfig.liveActivation?.enabled === true && (!prospectConfig.liveActivation?.approvedScopeKey || prospectConfig.liveActivation.approvedScopeKey === `${(prospectConfig.targetIndustries || []).join(", ").toLowerCase()}|${String(prospectConfig.serviceArea || "").toLowerCase()}`)} /> Enable operator-triggered read-only live retrieval for this exact scope</label>
          <label className="bd-check"><input name="liveActivationTerritoryApproved" type="checkbox" defaultChecked={prospectConfig.liveActivation?.territoryApproved === true} /> I approve this territory for bounded public read-only retrieval</label>
          <Field label="Exact live activation phrase"><input name="liveActivationAttestation" defaultValue={prospectConfig.liveActivation?.attestation || ""} placeholder="I authorize live permitted source retrieval" autoComplete="off" /></Field>
        </div>
        <p className="bd-muted">Ordinary workflow: enter the industry or All Industries, a US location or Nationwide, and the desired count, review the permission boxes below, then choose <strong>Find Prospects</strong>. Generated sources remain bounded, permission-gated and preview-only. Nationwide uses rotating three-state batches rather than one unsupported nationwide request; each run shows the states covered and the next batch.</p>
        <details className="bd-muted"><summary>Advanced source and retrieval settings (optional)</summary>
          <div className="bd-grid">
            <Field label="Rows per source limit"><input {...numberInputWheelProps} name="maxRowsPerSource" type="number" min="1" max="25" defaultValue={prospectConfig.maxRowsPerSource} /></Field>
            <Field label="Website pages per business"><input {...numberInputWheelProps} name="maxPagesPerSite" type="number" min="1" max="5" defaultValue={prospectConfig.maxPagesPerSite} /></Field>
            <Field label="Seconds per website"><input {...numberInputWheelProps} name="maxRetrievalSeconds" type="number" min="5" max="60" defaultValue={prospectConfig.maxRetrievalSeconds} /></Field>
            <Field label="Delay between requests ms"><input {...numberInputWheelProps} name="minRequestIntervalMs" type="number" min="0" max="15000" step="50" defaultValue={prospectConfig.minRequestIntervalMs} /></Field>
            <Field label="Source type"><select name="sourceType" defaultValue={prospectPrimarySource.type || "directory-feed"}><option value="directory-feed">Directory/feed rows</option><option value="weblink-atlas-directory">Public Weblink/Atlas directory</option><option value="originalyp-directory">OriginalYP public directory</option><option value="servicejan-directory">ServiceJan public directory</option><option value="referral-inbox">Referral inbox rows</option><option value="manual-csv">Manual CSV rows</option><option value="manual-url">Manual business website URL</option><option value="inbound-export">Inbound request export rows</option></select></Field>
            <Field label="Feed format"><select name="sourceFormat" defaultValue={prospectPrimarySource.format || "csv"}><option value="csv">CSV</option><option value="json">JSON feed</option><option value="html">Simple HTML directory</option></select></Field>
          </div>
          <Field label="Approved source URLs, one per line; optional type|URL|label|tenant format"><textarea name="sourceUrls" rows="3" defaultValue={prospectSourceUrls} placeholder="servicejan-directory|https://www.servicejan.com/services/handyman/pa/allentown|ServiceJan Allentown handyman directory" /></Field>
          <p className="bd-muted"><strong>URL patterns:</strong> OriginalYP uses <code>classification=COFFEE+SHOPS&amp;location=Seattle%2C+WA</code>; statewide, county and ZIP locations use the same location field. ServiceJan uses <code>/services/category/state/city</code> where available. For All Industries, a broad OriginalYP <code>classification=BUSINESS</code> batch is only a limited sample, not all businesses. OriginalYP follows at most two enabled numeric result pages when needed; its letter-search facet is a separate search and is reported but not crawled. OriginalYP does not provide one honest nationwide query; nationwide runs use visible rotating state batches instead.</p>
          <Field label="Manual CSV or referral rows (optional; fictional .example data only)"><textarea name="manualCsv" rows="5" defaultValue={prospectManualCsv} placeholder="name,industry,servicearea,website,email,referralpartner,fact,observedat" /></Field>
          <p className="bd-muted"><strong>Manual rows are single-preview-only:</strong> pasted inline CSV/JSON is intentionally not saved to the workspace or server file. Preview captures the visible form one time; after reload or a later preview, paste it again. Use an approved URL for a repeatable source.</p>
        </details>
        <div className="bd-grid">
          <label className="bd-check"><input name="permissionConfirmed" type="checkbox" defaultChecked={Boolean(prospectPrimarySource.permissionConfirmed)} /> I confirmed each source permits read-only use and checked robots/limits</label>
          <label className="bd-check"><input name="sourcesApproved" type="checkbox" defaultChecked={Boolean(prospectPrimarySource.operatorApproved)} /> I explicitly approve these sources for preview</label>
          <label className="bd-check"><input name="retrieveWebsites" type="checkbox" defaultChecked={prospectConfig.retrieveWebsites !== false} /> Retrieve business website evidence through local Fleet workers</label>
          <label className="bd-check"><input name="showNewOnly" type="checkbox" defaultChecked={prospectConfig.displayFilters?.showNewOnly === true} /> Show new prospects only</label>
          <label className="bd-check"><input name="excludeReviewed" type="checkbox" defaultChecked={prospectConfig.displayFilters?.excludeReviewed === true} /> Exclude previously reviewed businesses</label>
          <label className="bd-check"><input name="enabled" type="checkbox" defaultChecked={prospectConfig.enabled} /> Enable approved-source discovery</label>
          <label className="bd-check"><input name="operatorApproved" type="checkbox" defaultChecked={prospectConfig.operatorApproved} /> I approve running previews after reviewing this setup</label>
          {prospectConfig.liveActivation?.enabled ? <p className="bd-muted"><strong>Operator-triggered only:</strong> scoped live discovery does not use schedules. The server forces scheduling off for this exact scope.</p> : <>
            <label className="bd-check"><input name="scheduleEnabled" type="checkbox" defaultChecked={prospectConfig.schedule?.enabled} /> Use the schedule below for due checks while the app is open</label>
            <Field label="Schedule interval minutes"><input {...numberInputWheelProps} name="intervalMinutes" type="number" min="60" max="10080" defaultValue={prospectConfig.schedule?.intervalMinutes || 1440} /></Field>
            <label className="bd-check"><input name="schedulePaused" type="checkbox" defaultChecked={prospectConfig.schedule?.paused} /> Pause scheduled discovery</label>
          </>}
        </div>
        <div className="bd-actions"><button type="submit">Save discovery setup</button><button type="button" className="secondary" onClick={insertOriginalypSourceForScope}>Insert OriginalYP source for this scope</button>{!liveWorkspaceMode ? <button type="button" className="secondary" onClick={loadAllentownPilotExample}>Load fictional Allentown pilot</button> : null}<button type="button" onClick={(event) => previewApprovedProspects(false, event)} disabled={state.paused || !serverSynced}>Find Prospects</button><button type="button" className="secondary" onClick={() => collectApprovedProspectResults()} disabled={state.paused || !serverSynced}>Collect completed results</button><button type="button" onClick={importApprovedProspectRows} disabled={state.paused || !prospectPreview?.rows?.length || !Object.keys(prospectSelected).some((key) => prospectSelected[key])}>{prospectConfig.liveActivation?.enabled ? "Import disabled in scoped live preview" : `Import approved rows (${Object.keys(prospectSelected).filter((key) => prospectSelected[key]).length} selected)`}</button></div>
        <p className="bd-muted">Empty, offline, stale or failed results are shown honestly. Retrieval jobs are bounded, read-only, deduplicated and queued for trusted local Fleet workers; no paid AI, external inference, outreach or send occurs. Live use is limited to recognized United States scopes, operator activation, approved public sources, source permission review, bounded batches, production safeguards and deployment prerequisites.</p>
        <p className="bd-muted"><strong>New / seen / reviewed:</strong> new means no stable match in saved preview history, including archived or trash history; seen means the same business appeared in an earlier saved preview even if it was below the visible cutoff or hidden by that run's filters; reviewed means matching pipeline evidence has operator review recorded. Stable identity uses website domain, normalized name/aliases, email and phone. Filters apply to the full eligible set before the visible-result cap.</p>
        <details className="bd-muted"><summary>Three-row pilot checklist</summary>
          <ol>
            <li>Use the fictional local fixture first. Confirm rows, websites and dates in the preview before importing.</li>
            <li>Start the authenticated Fleet worker, wait for queued retrieval, then preview again for retrieved facts.</li>
            <li>Select only rows you reviewed. Listings never imply buyer intent or marketing consent.</li>
            <li>For any future live source, write down permission, robots/terms, territory, caps and pause authority before activation.</li>
          </ol>
        </details>
      </form>
      {prospectImportFeedback ? <p className="bd-muted" data-testid="prospect-import-feedback">{prospectImportFeedback}</p> : null}
      {prospectPreview ? <div className="bd-form"><h3>Approved-source preview</h3>
        <p className="bd-muted">{prospectPreview.offline ? `Pending retrieval: ${prospectPreview.progress?.queued ?? prospectPreview.queuedJobs.length} queued, ${prospectPreview.progress?.leased || 0} running, ${prospectPreview.progress?.succeeded || 0} complete of ${prospectPreview.progress?.totalJobs || prospectPreview.queuedJobs.length}. ` : ""}{prospectPreview.empty ? `Honest empty result: ${prospectPreview.emptyReason || "no rows qualified"}. ` : `${prospectPreview.rows.length} displayed; ${prospectPreview.allRows?.length ?? prospectPreview.rows.length} filtered eligible row(s). `}{prospectPreview.staleCount ? `${prospectPreview.staleCount} row(s) have stale evidence. ` : ""}{prospectPreview.aiInference?.label || `Local AI enrichment: ${prospectPreview.aiInference?.status || "deterministic fallback"}; external inference 0; paid API 0.`}</p>
        {prospectPreview.filterSummary ? <p className="bd-muted"><strong>Result counts:</strong> {prospectPreview.filterSummary.evaluatedRows} evaluated, {prospectPreview.filterSummary.eligibleRows} eligible, {prospectPreview.filterSummary.newRows} new, {prospectPreview.filterSummary.repeatedRows} repeated, {prospectPreview.filterSummary.reviewedRows} human-reviewed, {prospectPreview.filterSummary.hiddenByFilters} hidden by filters, {prospectPreview.filterSummary.displayedRows} displayed{prospectPreview.filterSummary.hiddenBelowVisibleCap ? `, ${prospectPreview.filterSummary.hiddenBelowVisibleCap} below the visible cap` : ""}.</p> : null}
        {prospectPreview.comparison?.sameRetrieval ? <p className="bd-muted"><strong>Same-retrieval comparison:</strong> without filters {prospectPreview.comparison.allEligibleRows} eligible/{prospectPreview.comparison.allVisibleRows} visible; with current filters {prospectPreview.comparison.filteredEligibleRows} eligible/{prospectPreview.comparison.filteredVisibleRows} visible. Filtering happens before the visible-result cap, preserving ranking and evidence thresholds.</p> : null}
        {prospectPreview.nationwideCoverage ? <p className="bd-muted"><strong>Nationwide rotating batch:</strong> batch {prospectPreview.nationwideCoverage.batchNumber}/{prospectPreview.nationwideCoverage.batchCount} covers {prospectPreview.nationwideCoverage.states?.map((state) => state.name).join(", ")} ({prospectPreview.nationwideCoverage.states?.length || 0} of {prospectPreview.nationwideCoverage.totalStatesIncludingDc} states/DC), capped at {prospectPreview.nationwideCoverage.rowsPerStateCap} row(s) per state. Next batch is {prospectPreview.nationwideCoverage.nextBatchNumber}/{prospectPreview.nationwideCoverage.batchCount}; choose Find Prospects again to resume rotation. {prospectPreview.nationwideCoverage.coverageNote}</p> : null}
        {prospectPreview.warnings?.length ? <p className="bd-warning">{prospectPreview.warnings.join("; ")}</p> : null}
        {prospectPreview.dedupeSummary ? <p className="bd-muted"><strong>Deduplication:</strong> {prospectPreview.dedupeSummary.uniqueRows} unique of {prospectPreview.dedupeSummary.evaluatedRows} evaluated; {prospectPreview.dedupeSummary.crossSourceMergedRows} cross-source merge(s); {prospectPreview.dedupeSummary.newRowsInTopRows} new and {prospectPreview.dedupeSummary.repeatedRowsInTopRows} repeated in the visible ranked rows{prospectPreview.dedupeSummary.omittedRepeatedRows?.length ? `; repeated below the visible cut-off: ${prospectPreview.dedupeSummary.omittedRepeatedRows.map((row) => row.name).join(", ")}` : ""}.</p> : null}
        <SourceCoverageDetails reports={prospectPreview.coverageReports} />
        <div className="bd-section-head"><p className="bd-muted"><strong>{Object.keys(prospectSelected).filter((key) => prospectSelected[key]).length}</strong> of {previewRowsToShow.length} preview row(s) selected for import. Selection is separate from evidence review and never establishes consent or buyer intent.</p><div className="bd-actions"><button type="button" className="secondary" onClick={() => setProspectSelected(Object.fromEntries(prospectPreview.rows.filter((row) => row.importable).map((row) => [row.key, true])))} disabled={prospectPreview.liveMode === "scoped-live"}>Select all importable rows</button><button type="button" className="secondary" onClick={() => setProspectSelected({})}>Clear selection</button><button type="button" className="secondary" onClick={() => setShowAllPreviewResults(!showAllPreviewResults)} disabled={!prospectPreview.allRows?.length}>{showAllPreviewResults ? "Show capped view" : `Show all results (${prospectPreview.allRows?.length || 0})`}</button></div></div>
        {prospectPreview.shortlist ? <ResearchShortlist shortlist={prospectPreview.shortlist} keyPrefix="preview-shortlist" /> : null}
        {previewRowsToShow.length ? <div className="bd-discovery-grid">{previewRowsToShow.map((row, index) => <DiscoveryResultCard key={row.key} row={row} rank={index + 1} modelContribution={shortlistContribution(prospectPreview.shortlist, row.key)} selectionControl={prospectPreview.liveMode === "scoped-live" ? <span>Import disabled in scoped live preview</span> : <label className="bd-check"><input aria-label={`Approve import for ${row.name}`} type="checkbox" checked={Boolean(prospectSelected[row.key])} disabled={!row.importable} onChange={(event) => setProspectSelected({ ...prospectSelected, [row.key]: event.target.checked })} /> Approve import after review</label>} />)}</div> : <p className="bd-empty">No importable rows yet. If jobs are queued, start or recover a local worker and preview again; empty discovery is safe.</p>}
      </div> : null}
      <div className="bd-form"><h3>Saved preview-only runs</h3>
        <p className="bd-muted">History is server-persisted for this isolated operator workspace. Archive hides a run from the active review list without deleting it; Delete moves one run to recoverable trash; Restore returns either state. Linked business records, consent, opt-outs, suppression, audit entries and duplicate protection are never removed. {activePreviewHistory.length} active, {archivedPreviewHistory.length} archived, {trashedPreviewHistory.length} in trash.</p>
        {activePreviewHistory.length ? activePreviewHistory.slice(0, 5).map((run) => {
          const view = savedRunViews[run.id] || {};
          const savedRows = savedRunViewRows(run, view);
          const repeatsHiddenBySavedFilter = run.filters?.showNewOnly === true && (run.filterSummary?.repeatedRows || 0) > 0;
          return <section className="bd-preview-run" key={run.id}>
          <div className="bd-section-head"><div><h4>{new Date(run.at).toLocaleString()} · {run.liveMode}</h4><p className="bd-muted"><strong>Status:</strong> {run.retrievalState || (run.offline ? "pending" : "complete")}{run.retrievalState === "pending" || run.offline ? " — retrieval pending; collection reuses the same jobs" : run.retrievalState === "failed" ? " — retrieval failed without invented rows" : run.retrievalState === "empty" ? " — completed with an honest empty result" : " — completed"}. {savedRows.rows.length} shown{savedRows.storedAllRows ? ` of ${savedRows.storedAllRows.length} stored eligible` : ""}{run.empty ? " · empty" : ""}{run.warnings?.length ? ` · ${run.warnings.join("; ")}` : ""}</p></div><div><p className="bd-muted">Preview only: {run.imported} imports, {run.outreach} outreach.</p><div className="bd-actions">{run.retrievalState === "pending" || run.offline ? <button type="button" className="secondary" onClick={() => collectApprovedProspectResults(run.id)}>Resume collection</button> : null}<button type="button" className="secondary" onClick={() => applyHistoryRecordAction("preview-runs", run.id, "archive")}>Archive</button><button type="button" className="danger" onClick={() => applyHistoryRecordAction("preview-runs", run.id, "trash")}>Delete</button></div></div></div>
          {run.filterSummary ? <p className="bd-muted"><strong>Original counts:</strong> {run.filterSummary.evaluatedRows} evaluated, {run.filterSummary.eligibleRows} eligible, {run.filterSummary.newRows} new, {run.filterSummary.repeatedRows} repeated, {run.filterSummary.reviewedRows} reviewed, {run.filterSummary.hiddenByFilters} hidden by filters, {run.filterSummary.displayedRows} displayed. <strong>Current view:</strong> {savedRows.rows.length} shown{savedRows.expanded && savedRows.availableFilteredCount != null ? ` (${savedRows.filterExplanation})` : " (capped original view)"}.</p> : null}
          {run.nationwideCoverage ? <p className="bd-muted"><strong>Nationwide rotating batch:</strong> batch {run.nationwideCoverage.batchNumber}/{run.nationwideCoverage.batchCount} covered {run.nationwideCoverage.states?.map((state) => state.name).join(", ")}; next batch {run.nationwideCoverage.nextBatchNumber}/{run.nationwideCoverage.batchCount}. {run.nationwideCoverage.coverageNote}</p> : null}
          {run.dedupeSummary ? <p className="bd-muted"><strong>Deduplication:</strong> {run.dedupeSummary.uniqueRows} unique of {run.dedupeSummary.evaluatedRows}; {run.dedupeSummary.newRowsInTopRows} new and {run.dedupeSummary.repeatedRowsInTopRows} repeated visible{run.dedupeSummary.omittedRepeatedRows?.length ? `; repeated below cut-off: ${run.dedupeSummary.omittedRepeatedRows.map((row) => row.name).join(", ")}` : ""}.</p> : null}
          <SourceCoverageDetails reports={run.coverageReports} />
          <div className="bd-actions"><button type="button" className="secondary" onClick={() => setSavedRunViews({ ...savedRunViews, [run.id]: { ...view, expanded: !savedRows.expanded } })} disabled={!run.rows?.length && !savedRows.expanded}>{savedRows.expanded ? "Show capped view" : `Show all results${savedRows.storedAllRows ? ` (${savedRows.storedAllRows.length})` : ""}`}</button>{savedRows.expanded && repeatsHiddenBySavedFilter ? <button type="button" className="secondary" onClick={() => setSavedRunViews({ ...savedRunViews, [run.id]: { ...view, expanded: true, includeRepeats: !savedRows.includeRepeats } })}>{savedRows.includeRepeats ? "Hide repeated results" : `Include repeated results (${run.filterSummary?.repeatedRows || 0})`}</button> : null}</div>
          {savedRows.expanded && savedRows.legacyIncomplete ? <p className="bd-muted"><strong>Legacy snapshot:</strong> this saved search was recorded before full eligible-row retention. Only the originally visible capped rows are available; rows that were evaluated below the cutoff or hidden by filters were not retained and are not fabricated here.</p> : null}
          {savedRows.expanded && run.filters?.showNewOnly === true ? <p className="bd-muted">The saved search used Show new prospects only. Expanded rows preserve the original historical new/seen labels and sorting; including repeats is explicit and does not re-run search or mark anything reviewed.</p> : null}
          {savedRows.rows.length ? <div className="bd-discovery-grid">{savedRows.rows.map((row, index) => <DiscoveryResultCard key={`${run.id}-${row.key}`} row={row} rank={index + 1} runId={run.id} modelContribution={row.modelContribution} />)}</div> : <p className="bd-empty">No rows in this view; honest empty result.</p>}
          <p className="bd-muted">Listings do not establish buyer intent, consent or permission to contact.</p>
        </section>;
        }) : <p className="bd-empty">No active saved approved-source preview runs yet.</p>}
        {archivedPreviewHistory.length ? <details className="bd-muted"><summary>Archived saved searches ({archivedPreviewHistory.length})</summary>{archivedPreviewHistory.slice(0, 10).map((run) => <p key={run.id}>{new Date(run.at).toLocaleString()} · {run.liveMode} · {run.rows.length} row(s) <button type="button" className="secondary" onClick={() => applyHistoryRecordAction("preview-runs", run.id, "restore")}>Restore</button></p>)}</details> : null}
        {trashedPreviewHistory.length ? <details className="bd-muted"><summary>Recoverable trash ({trashedPreviewHistory.length})</summary>{trashedPreviewHistory.slice(0, 10).map((run) => <p key={run.id}>{new Date(run.at).toLocaleString()} · {run.liveMode} · {run.rows.length} row(s) <button type="button" className="secondary" onClick={() => applyHistoryRecordAction("preview-runs", run.id, "restore")}>Undo / restore</button></p>)}</details> : null}
        <details className="bd-muted"><summary>Clear active search history</summary>
          <p><strong>Scoped consequence:</strong> this moves exactly {activePreviewHistory.length} active saved search preview(s) into recoverable trash. It does not physically delete data; archived items and existing trash stay unchanged; linked business records, assessments, consent, opt-outs, suppression, audit history and duplicate protection remain untouched.</p>
          <label className="bd-field"><span>Type CLEAR SEARCH HISTORY to confirm</span><input value={clearHistoryInput} onChange={(event) => setClearHistoryInput(event.target.value)} placeholder="CLEAR SEARCH HISTORY" /></label>
          <div className="bd-actions"><button type="button" className="danger" onClick={clearSearchHistory} disabled={!activePreviewHistory.length || clearHistoryInput !== "CLEAR SEARCH HISTORY"}>Clear active search history</button></div>
        </details>
      </div>
      <div className="bd-form"><div className="bd-section-head"><h3>Prospecting Fleet preflight</h3><button type="button" className="secondary" onClick={loadProspectAudit} disabled={!serverSynced}>Refresh preflight</button></div>
        {prospectPreflight ? <>
          <p className="bd-muted"><strong>{prospectPreflight.status}:</strong> {prospectPreflight.plainEnglish} Fixture success does not verify real Fleet connectivity, real Qwen quality or public data.</p>
          <div className="bd-table-wrap"><table><thead><tr><th>Check</th><th>Status</th><th>Plain-English result</th><th>Next step</th></tr></thead><tbody>{prospectPreflight.checks.map((check) => <tr key={check.id}><td>{check.label}</td><td>{check.status}</td><td>{check.detail}</td><td>{check.nextStep}</td></tr>)}</tbody></table></div>
          <p className="bd-muted">Diagnostics: {prospectPreflight.diagnostics.retrievalWorkerCount} retrieval worker(s), {prospectPreflight.diagnostics.structuredWorkerCount} structured-output worker(s), models {prospectPreflight.diagnostics.modelNames.join(", ") || "unverified"}, active prospect jobs {prospectPreflight.diagnostics.activeProspectJobs}; queue {prospectPreflight.diagnostics.queueCounts?.queued || 0} queued/{prospectPreflight.diagnostics.queueCounts?.leased || 0} leased/{prospectPreflight.diagnostics.queueCounts?.failed || 0} failed. Duplicate active keys: {prospectPreflight.diagnostics.duplicateActiveIdempotencyKeys?.length || 0}. Secrets and endpoints are redacted.</p>
          {prospectPreflight.diagnostics.workers?.length ? <div className="bd-table-wrap"><table><thead><tr><th>Worker</th><th>Heartbeat</th><th>Capabilities</th><th>Model/timeout/retry</th><th>Last success/failure</th><th>Actual model used</th></tr></thead><tbody>{prospectPreflight.diagnostics.workers.map((worker) => <tr key={worker.workerId}><td>{worker.workerId}</td><td>{worker.heartbeatStatus}{worker.heartbeatAgeSeconds != null ? ` · ${worker.heartbeatAgeSeconds}s ago` : ""}</td><td>{worker.capabilities.join(", ")}</td><td>{worker.models.join(", ") || "unverified"}<br />{worker.timeoutMs}ms timeout · {worker.retryLimit} retries{worker.modelError ? <><br />Model issue: {worker.modelError}</> : null}</td><td>{worker.lastSuccessAt ? <>Success {new Date(worker.lastSuccessAt).toLocaleString()}<br /></> : "No success recorded"}{worker.lastFailureAt ? <><br />Failure {new Date(worker.lastFailureAt).toLocaleString()}: {worker.lastFailureReason}</> : null}{worker.actionableFailure ? <><br /><em>{worker.actionableFailure}</em></> : null}</td><td>{worker.actualModelUsed}</td></tr>)}</tbody></table></div> : null}
          <p className="bd-muted">Status separation: simulated — {prospectPreflight.diagnostics.simulatedLocalRemote?.simulated?.status}; local — {prospectPreflight.diagnostics.simulatedLocalRemote?.local?.status}; remote — {prospectPreflight.diagnostics.simulatedLocalRemote?.remote?.status}. {prospectPreflight.diagnostics.offlineFallback?.behavior}</p>
          <details className="bd-muted"><summary>Worker start/stop instructions</summary><p>{prospectPreflight.diagnostics.workerInstructions?.persistentWindows?.join(" ")}</p><p>Stop: {prospectPreflight.diagnostics.workerInstructions?.stopWindows?.join(" ")}</p><p>{prospectPreflight.diagnostics.workerInstructions?.restartNote}</p></details>
        </> : <p className="bd-empty">Preflight is available after connecting to the authenticated server. It checks setup, source permissions, limits, queue, worker health, model identity, pause state and zero-paid boundaries without exposing secrets.</p>}
      </div>
      <div className="bd-form"><div className="bd-section-head"><h3>Discovery audit</h3><button type="button" className="secondary" onClick={loadProspectAudit} disabled={!serverSynced}>Refresh audit</button></div>
        {prospectAudit ? <>
          <p className="bd-muted">Audit generated {new Date(prospectAudit.generatedAt).toLocaleString()}. Private pilot isolated: {prospectAudit.activation?.privatePilot ? "yes" : "no"}; live retrieval enabled: {prospectAudit.activation?.liveEnabled ? "yes" : "no"}; scoped pilot live: {prospectAudit.activation?.scopedPilotLive ? "yes" : "no"}; imports disabled: {prospectAudit.activation?.discoveryImportsDisabled ? "yes" : "no"}; operator-triggered only: {prospectAudit.activation?.operatorInitiatedOnly ? "yes" : "no"}; live transport: {prospectAudit.activation?.outreachLiveTransportEnabled ? "yes" : "no"}. Counts — preview runs {prospectAudit.counts?.previewOnlyRuns || 0}, discovery imports {prospectAudit.counts?.discoveryImports || 0}, outreach messages {prospectAudit.counts?.outreachMessages || 0}, external delivery attempts {prospectAudit.counts?.externalDeliveryAttempts || 0}, CRM writes {prospectAudit.counts?.crmWrites || 0}, payments {prospectAudit.counts?.paymentEvents || 0}, bookings {prospectAudit.counts?.bookingEvents || 0}.</p>
          {(prospectAudit.jobs || []).length ? <div className="bd-table-wrap"><table><thead><tr><th>Job</th><th>Status</th><th>Attempts</th><th>Created/completed</th><th>Error</th></tr></thead><tbody>{(prospectAudit.jobs || []).slice(0, 10).map((job) => <tr key={job.id}><td>{job.type}</td><td>{job.status}</td><td>{job.attempts}</td><td>{job.createdAt ? new Date(job.createdAt).toLocaleString() : "unknown"}<br />{job.completedAt ? new Date(job.completedAt).toLocaleString() : "not complete"}</td><td>{job.error || "none"}</td></tr>)}</tbody></table></div> : <p className="bd-empty">No approved-source discovery jobs yet.</p>}
          {(prospectAudit.activities || []).length ? (prospectAudit.activities || []).slice(0, 10).map((item) => <p className="bd-muted" key={item.id}>{new Date(item.at).toLocaleString()} · {item.type}: {item.note}</p>) : <p className="bd-empty">No discovery import or evidence-review audit entries yet.</p>}
        </> : <p className="bd-empty">Audit is available after connecting to the authenticated server. It shows source jobs, failures, imports, evidence reviews and holds without exposing secrets.</p>}
      </div>
      {!liveWorkspaceMode ? <>
        <div className="bd-form"><h3>Built-in fictional source adapters</h3>{fictionalDiscoverySources().map((source) => <p key={source.id}><strong>{source.label}</strong> — {source.description}</p>)}
          <div className="bd-actions"><button type="button" onClick={loadDiscoveryPreview} disabled={state.paused}>Preview fictional sources</button><button type="button" onClick={importSelectedDiscoveryRows} disabled={state.paused || !discoveryPreview.length}>Import selected valid rows</button></div>
        </div>
        {discoveryPreview.length ? <div className="bd-table-wrap"><table><thead><tr><th>Select</th><th>Business</th><th>Source</th><th>Status</th><th>Explainable ranking and next step</th></tr></thead><tbody>{discoveryPreview.map((row) => <tr key={row.key}>
          <td><input aria-label={`Select ${row.name}`} type="checkbox" checked={Boolean(discoverySelected[row.key])} disabled={!row.importable} onChange={(event) => setDiscoverySelected({ ...discoverySelected, [row.key]: event.target.checked })} /></td>
          <td><strong>{row.name}</strong><br />{row.industry} · {row.serviceArea}<br />{row.domain}</td>
          <td>{row.sourceAdapterLabel}<br />{row.sourceNote}{row.referralPartner ? <><br />Referral: {row.referralPartner}</> : null}</td>
          <td>{row.duplicate ? `Duplicate of existing record` : row.suppressed ? "Suppressed" : row.excluded ? "Excluded" : row.errors.length ? row.errors.join("; ") : "Ready to import"}</td>
          <td>{row.rankingReasons.join("; ")}<br /><strong>Next:</strong> {row.nextStep}</td>
        </tr>)}</tbody></table></div> : <p className="bd-empty">Preview sources before import. Empty discovery is safe; never fill quota with weak prospects.</p>}
        <h3>Discovery runs</h3>{(state.discoveryRuns || []).length ? state.discoveryRuns.slice(0, 10).map((run) => <p className="bd-muted" key={run.id}>{new Date(run.startedAt).toLocaleString()}: {run.imported}/{run.candidatesSeen} imported; {run.skippedDuplicates} duplicates, {run.skippedSuppressed} suppressed, {run.skippedInvalid} invalid. Live discovery: no.</p>) : <p className="bd-empty">No fictional discovery runs yet.</p>}
      </> : <p className="bd-muted">Built-in fictional discovery is hidden in the live workspace to prevent fixture/live contamination. Existing history is preserved and not altered.</p>}
    </section> : null}

    {tab === "fleet" ? <section><h2>Fleet-assisted prospecting and lead intelligence</h2>
      <div className="bd-banner">Simulation only: fleet routing, recurring discovery, prospect rows and competitor evidence use fictional .example fixtures or a disabled-by-default read-only status adapter. No external routing, Jina, OpenRouter, live discovery, crawl, inference, outreach or provider write occurs.</div>

      <div className="bd-grid">
        <div className="bd-form"><h3>Fleet health and routing</h3>
          <div className="bd-actions">
            <Field label="Simulation scenario"><select value={fleetScenario} onChange={(event) => setFleetScenario(event.target.value)}><option value="healthy">healthy</option><option value="degraded">degraded</option><option value="offline">offline</option></select></Field>
            <button type="button" className="secondary" onClick={loadFleetStatus} disabled={!serverSynced}>Read server status adapter</button>
          </div>
          <p className="bd-muted">Server adapter: {fleetServerStatus ? `${fleetServerStatus.status || "unknown"} — ${fleetServerStatus.source?.label || "unknown source"}; endpoints read ${fleetServerStatus.endpointsRead || 0}; rejected ${fleetServerStatus.endpointsRejected || 0}` : "not checked"}. It is server-only, read-only, allowlisted and disabled by default. Logical worker reports never establish physical computer availability.</p>
          {fleetServerStatus?.errors?.length ? <p className="bd-warning">Adapter issues: {fleetServerStatus.errors.join("; ")}</p> : null}
          <div className="bd-table-wrap"><table><thead><tr><th>Capability</th><th>Status</th><th>Capacity</th><th>Timestamp/source</th><th>Fallback reason</th></tr></thead><tbody>{fleetView.rows.map((row) => <tr key={row.key}>
            <td>{row.label}</td><td>{row.status}{row.stale ? " · stale" : ""}</td><td>{row.capacity} usable / {row.healthyNodes} healthy of {row.totalNodes}</td><td>{row.timestamp}<br />{row.source}</td><td>{row.fallbackReason}</td>
          </tr>)}</tbody></table></div>
          <p className="bd-muted">Simulation routes only across healthy simulated capacity, with bounded parallelism, retry limits and deterministic offline fallback. External calls in simulation: 0.</p>
        </div>

        <form className="bd-form" onSubmit={saveFleetAutomation} key={`${fleetAutomation.enabled}-${fleetAutomation.autoCheck}-${fleetAutomation.paused}-${fleetAutomation.industry}-${fleetAutomation.geography}-${fleetAutomation.dailyCap}`}>
          <h3>Manual and recurring fictional discovery</h3>
          <label className="bd-check"><input name="enabled" type="checkbox" defaultChecked={fleetAutomation.enabled} /> Enable recurring simulation</label>
          <label className="bd-check"><input name="autoCheck" type="checkbox" defaultChecked={fleetAutomation.autoCheck} /> Automatically run due checks only while this app is open</label>
          <div className="bd-grid">
            <Field label="Industry"><input name="industry" defaultValue={fleetAutomation.industry} /></Field>
            <Field label="Geography"><input name="geography" defaultValue={fleetAutomation.geography} /></Field>
            <Field label="Time zone"><input name="timeZone" defaultValue={fleetAutomation.timeZone} /></Field>
            <Field label="Candidates per day cap"><input {...numberInputWheelProps} name="dailyCap" type="number" min="1" max="10" defaultValue={fleetAutomation.dailyCap} /></Field>
            <Field label="Recurring interval minutes"><input {...numberInputWheelProps} name="intervalMinutes" type="number" min="60" max="10080" defaultValue={fleetAutomation.intervalMinutes} /></Field>
            <Field label="Parallel workers"><input {...numberInputWheelProps} name="parallelism" type="number" min="1" max="4" defaultValue={fleetAutomation.parallelism} /></Field>
            <Field label="Retry limit"><input {...numberInputWheelProps} name="retryLimit" type="number" min="0" max="3" defaultValue={fleetAutomation.retryLimit} /></Field>
            <Field label="Timeout ms"><input {...numberInputWheelProps} name="timeoutMs" type="number" min="100" max="10000" step="100" defaultValue={fleetAutomation.timeoutMs} /></Field>
          </div>
          <div className="bd-actions">
            <button type="submit">Save fleet discovery settings</button>
            <button type="button" className="secondary" onClick={() => setFleetPaused(!fleetAutomation.paused)}>{fleetAutomation.paused ? "Resume fictional recurrence" : "Pause fictional recurrence"}</button>
            <button type="button" onClick={runFleetManual} disabled={state.paused}>Run manual discovery simulation</button>
            <button type="button" className="secondary" onClick={runFleetRecurring} disabled={state.paused || !fleetAutomation.enabled}>Run due recurring simulation</button>
          </div>
          <p className="bd-muted">Status: {fleetAutomation.status}; last run {fleetAutomation.lastRunAt ? new Date(fleetAutomation.lastRunAt).toLocaleString() : "never"}. Manual due-run control is always available. Automatic checks are opt-in, default off and run only while this app is open; there is no background scheduler, network probe or live retrieval.</p>
        </form>
      </div>

      <div className="bd-form"><h3>Daily prospecting dashboard — {fleetDashboard?.day} {fleetDashboard?.timeZone}</h3>
        <div className="bd-metrics">
          <div><strong>{fleetDashboard?.newCount || 0}</strong><span>new review</span></div>
          <div><strong>{fleetDashboard?.researchQualifiedCount || 0}</strong><span>research-qualified</span></div>
          <div><strong>{fleetDashboard?.skippedCount || 0}</strong><span>skipped</span></div>
          <div><strong>{fleetDashboard?.suppressedCount || 0}</strong><span>suppressed</span></div>
          <div><strong>{fleetDashboard?.importedCount || 0}</strong><span>imported</span></div>
        </div>
        <p className="bd-muted">{fleetDashboard?.qualificationNote}</p>
        {fleetDashboard?.qualificationExclusions ? <p className="bd-muted">Excluded from actionable qualification: conflicting {fleetDashboard.qualificationExclusions.conflicting}; blocked {fleetDashboard.qualificationExclusions.blocked}; excluded {fleetDashboard.qualificationExclusions.excluded}; suppressed {fleetDashboard.qualificationExclusions.suppressed}; skipped {fleetDashboard.qualificationExclusions.skipped}; duplicate/already in pipeline {fleetDashboard.qualificationExclusions.duplicate}.</p> : null}
      </div>

      <div className="bd-section-head"><h3>Review before import</h3><button type="button" onClick={importFleetRows} disabled={state.paused || !fleetRows.some((row) => row.reviewStatus === "approved")}>Import approved candidates</button></div>
      {fleetRows.length ? <div className="bd-table-wrap"><table><thead><tr><th>Business</th><th>Evidence analysis</th><th>Status</th><th>Ranking and next action</th><th>Actions</th></tr></thead><tbody>{fleetRows.map((row) => {
        const org = state.organizations.find((candidate) => candidate.id === row.organizationId);
        return <tr key={row.key}>
          <td><strong>{row.name}</strong><br />{row.industry} · {row.serviceArea}<br />{row.domain}<br />{row.sourceNote}</td>
          <td>{row.analysis.evidence.map((item) => <p key={`${row.key}-${item.id}`}><strong>{item.kind}</strong> · {item.sourceUrl} · {item.observedAt ? new Date(item.observedAt).toLocaleDateString() : "date missing"}<br />{item.fact}{item.unsupported ? <><br /><em>Unsupported claim excluded.</em></> : null}</p>)}
            {row.analysis.conflicts.map((item) => <p className="bd-warning" key={`${row.key}-${item}`}>{item}</p>)}
            {row.analysis.gaps.map((item) => <p className="bd-muted" key={`${row.key}-${item}`}>{item}</p>)}
          </td>
          <td>{row.reviewStatus}{row.suppressed ? " · suppressed" : ""}{row.duplicate ? " · duplicate" : ""}{row.hardErrors.length ? ` · ${row.hardErrors.join("; ")}` : ""}<br />{row.routing ? `${row.routing.status}; attempts ${row.routing.attempts}; node ${row.routing.nodeId}` : "not routed"}</td>
          <td><strong>{row.analysis.researchPriorityScore}/100 research priority</strong><br />{row.analysis.rankingReasons.join("; ")}<br /><em>{row.analysis.qualificationNote}</em><br /><strong>Next:</strong> {row.analysis.nextAction}</td>
          <td><div className="bd-actions">
            {row.reviewStatus === "new" ? <><button type="button" onClick={() => approveFleetRow(row.key)} disabled={state.paused || !row.importable}>Approve</button><button type="button" className="secondary" onClick={() => skipFleetRow(row.key)}>Skip</button></> : null}
            {org ? <><button type="button" className="secondary" onClick={() => generateReview(org)} disabled={state.paused}>Generate review</button><button type="button" className="secondary" onClick={() => createDraft(org)} disabled={state.paused}>Create gated draft</button></> : null}
          </div></td>
        </tr>;
      })}</tbody></table></div> : <p className="bd-empty">No fleet candidates yet. Run a manual or due recurring simulation. Empty discovery is safe; no quota is filled with weak prospects.</p>}

      <h3>Persisted run history</h3>
      {(state.fleetDiscoveryRuns || []).length ? <div className="bd-table-wrap"><table><thead><tr><th>Started</th><th>Mode/status</th><th>Filters</th><th>Candidates</th><th>Routing</th></tr></thead><tbody>{state.fleetDiscoveryRuns.slice(0, 20).map((run) => <tr key={run.id}><td>{new Date(run.startedAt).toLocaleString()}</td><td>{run.mode} · {run.status}{run.reason ? ` · ${run.reason}` : ""}</td><td>{run.filters?.industry || "unknown"} · {run.filters?.geography || "unknown"} · {run.timeZone}</td><td>{run.candidatesSeen} seen · {run.skippedDuplicates || 0} duplicate · {run.skippedSuppressed || 0} suppressed · {run.skippedOutOfScope || 0} out of scope</td><td>{run.routingStatus}; external calls {run.externalCalls ?? 0}</td></tr>)}</tbody></table></div> : <p className="bd-empty">No fleet discovery runs yet.</p>}
    </section> : null}

    {tab === "prospects" ? <section><div className="bd-section-head"><h2>Prospects</h2><div className="bd-actions"><input aria-label="Filter prospects" placeholder="Filter name, industry or source" value={prospectFilter.text} onChange={(e) => setProspectFilter({ ...prospectFilter, text: e.target.value })} /><select aria-label="Filter by source" value={prospectFilter.source} onChange={(e) => setProspectFilter({ ...prospectFilter, source: e.target.value })}><option value="">All sources</option>{uniqueSources.map((source) => <option key={source} value={source}>{source}</option>)}</select><select aria-label="Filter by pipeline stage" value={prospectFilter.stage} onChange={(e) => setProspectFilter({ ...prospectFilter, stage: e.target.value })}><option value="">All stages</option>{uniqueStages.map((stage) => <option key={stage} value={stage}>{stage}</option>)}</select></div></div>
      {filteredRanked.length ? filteredRanked.map(renderCard) : <p className="bd-empty">No prospects match these filters. The empty state is safe: no quota is filled with weak prospects.</p>}</section> : null}

    {tab === "drafts" ? <section><h2>Drafts</h2>{state.drafts.length ? state.drafts.map((item) => {
      const org = state.organizations.find((o) => o.id === item.organizationId);
      return <article className="bd-card" key={item.id}>
        <h3>{org?.name || "Unknown business"}</h3>
        <Field label="Subject"><input value={item.subject} onChange={(e) => patchDraft(item.id, { subject: e.target.value })} /></Field>
        <Field label="Email draft"><textarea value={item.body} onChange={(e) => patchDraft(item.id, { body: e.target.value })} rows={8} /></Field>
        <p className="bd-muted">Status: {item.status}; approval {item.approvalValid ? "valid for this exact copy" : "not valid"}. Editing invalidates approval. Approval never sends.</p>
        <div className="bd-actions"><button type="button" onClick={() => approveDraft(item.id)} disabled={state.paused}>Approve draft</button><button type="button" className="secondary" onClick={() => patchDraft(item.id, { status: "rejected" }, "Draft skipped")}>Skip</button><button type="button" className="secondary" onClick={() => patchDraft(item.id, { status: "needs-evidence" }, "More evidence requested")}>Ask for more evidence</button></div>
      </article>;
    }) : <p className="bd-empty">No drafts yet. Create one from a prospect after reviewing the evidence.</p>}</section> : null}

    {tab === "outreach" ? <section><h2>Supervised simulated outreach</h2>
      <div className="bd-banner">Simulation only: mail, booking, CRM and webhook adapters record local fictional receipts. Approval or queue never sends; there is no enabled external delivery.</div>
      <div className="bd-form">
        <h3>Create editable day 1/5/12 tasks</h3>
        <div className="bd-grid">
          <Field label="Fictional business"><select value={outreachOrgId} onChange={(e) => setOutreachOrgId(e.target.value)}><option value="">Choose reviewed business</option>{outreachCandidates.map((org) => <option key={org.id} value={org.id}>{org.name} — {org.branch} — consent recorded</option>)}</select></Field>
          <div className="bd-actions"><button type="button" onClick={createSupervisedSequence} disabled={state.paused || !outreachOrgId}>Create supervised tasks</button><button type="button" className="secondary" onClick={dispatchSimulatedOutreach} disabled={state.paused || !(state.outbox || []).some((entry) => entry.status === "queued")}>Run simulated dispatch</button><button type="button" className="secondary" onClick={reconcileSimulatedOutreach} disabled={!(state.outbox || []).some((entry) => entry.status === "unknown")}>Reconcile unknowns</button></div>
        </div>
        <p className="bd-muted">Follow-up requires explicit recorded marketing consent in addition to evidence review. It cannot queue or dispatch until the prior step has confirmed simulated delivery. Dispatch rechecks pause, suppression, consent, eligibility, adapter health and exact approval. Uncertainty fails closed.</p>
        {consentBlockedCandidates.length ? <p className="bd-muted"><strong>Consent needed before follow-up:</strong> {consentBlockedCandidates.slice(0, 4).map((org) => org.name).join(", ")}{consentBlockedCandidates.length > 4 ? ` and ${consentBlockedCandidates.length - 4} more` : ""}. Evidence review or a contact address is not consent; import or record explicit consent before these appear in the selector.</p> : null}
        {deliveryReadiness ? <div className="bd-next"><strong>Supervised delivery control: {deliveryReadiness.deliverable ? `${deliveryReadiness.adapter} ready` : "blocked/off"}</strong> <span>{deliveryReadiness.deliverable ? `Server controls and the ${deliveryReadiness.adapter} adapter are configured for the permitted test mode.` : "Separate server controls, sender readiness, exact activation or adapter verification are incomplete or off."} Intended sender: {deliveryReadiness.sender?.name || "not configured"} {deliveryReadiness.sender?.email ? `<${deliveryReadiness.sender.email}>` : ""}; sender review readiness: {deliveryReadiness.sender?.readiness || "unknown"}. Approval alone never sends; activation sends nothing; only the explicit per-message button can attempt dispatch. Production-capable SMTP delivery is implemented but disabled by default; live external delivery permitted in this mode: {deliveryReadiness.externalDeliveryPermittedInCurrentMode ? "yes" : "no"}. Kill switch: {deliveryReadiness.killSwitchActive ? "active" : "off"}.</span>{deliveryReadiness.adapter === "smtp" ? <> <button type="button" className="secondary" onClick={verifyDeliveryTransport}>Verify SMTP sender transport</button></> : null}{deliveryReadiness.checks?.filter((check) => check.status !== "pass").length ? <><br /><em>Blocked checks: {deliveryReadiness.checks.filter((check) => check.status !== "pass").map((check) => check.id).join(", ")}</em></> : null}</div> : null}
      </div>
      <div className="bd-metrics">
        <div><strong>{outreachMetrics.byStatus.draft}</strong><span>draft</span></div>
        <div><strong>{outreachMetrics.byStatus.approved}</strong><span>approved</span></div>
        <div><strong>{outreachMetrics.byStatus.queued}</strong><span>queued</span></div>
        <div><strong>{outreachMetrics.byStatus.accepted}</strong><span>accepted</span></div>
        <div><strong>{outreachMetrics.byStatus.delivered}</strong><span>delivered</span></div>
        <div><strong>{outreachMetrics.byStatus.failed}</strong><span>failed</span></div>
        <div><strong>{outreachMetrics.byStatus.unknown}</strong><span>unknown</span></div>
        <div><strong>{outreachMetrics.byStatus.suppressed}</strong><span>suppressed</span></div>
      </div>
      <p className="bd-muted">{outreachMetrics.note} Replies {outreachMetrics.replies}; opt-outs {outreachMetrics.optouts}; bounces {outreachMetrics.bounces}; complaints {outreachMetrics.complaints}; bookings {outreachMetrics.bookings}; conversions {outreachMetrics.conversions}.</p>
      {outreachMessages.length ? outreachMessages.map((item) => {
        const org = state.organizations.find((candidate) => candidate.id === item.organizationId);
        const stopped = Boolean(item.stopReason);
        const editable = ["draft", "approved"].includes(item.status) && !stopped;
        const eventType = outreachEventTypes[item.organizationId] || "reply";
        const orgMessages = outreachMessages.filter((candidate) => candidate.organizationId === item.organizationId);
        const firstInGroup = orgMessages[0]?.id === item.id;
        const deliveredMessage = orgMessages.find((candidate) => candidate.status === "delivered");
        return <article className="bd-card" key={item.id}>
          {firstInGroup ? <h3>{org?.name || "Unknown business"}</h3> : null}
          <h4>Day {item.step} email task — status {item.status}{stopped ? ` — stopped after ${item.stopReason}` : ""}</h4>
          <OutreachEditorFields item={item} editable={editable} onPatch={(patch) => applyOutreachState((draft) => editOutreachMessage(draft, item.id, patch, isoNow()))} />
          <p className="bd-muted">Approval is valid only for this exact content, recipient, channel, sender and timing. Editing returns the message to draft and invalidates approval. {stopped ? `This remaining task is stopped after a simulated ${item.stopReason}; it is retained only as an audit record and cannot be approved or queued. ` : ""}Attempts {item.attempts || 0}/{item.maxAttempts || 2}; idempotency key <code>{item.idempotencyKey}</code>.</p>
          <div className="bd-actions">
            {item.status === "draft" && !stopped ? <button type="button" onClick={() => applyOutreachState((draft) => approveOutreachMessage(draft, item.id, isoNow(), { configuredSender: deliveryReadiness?.sender?.configured ? deliveryReadiness.sender.email : "" }), "Exact copy approved locally. Approval sent nothing.")}>Approve exact copy</button> : null}
            {item.status === "approved" && !stopped ? <button type="button" onClick={() => applyOutreachState((draft) => queueOutreachMessage(draft, item.id, isoNow(), { configuredSender: deliveryReadiness?.sender?.configured ? deliveryReadiness.sender.email : "" }), "Exact approved copy queued in the simulated outbox. Nothing external was sent.")}>Queue approved copy</button> : null}
            {item.status === "approved" && !stopped ? <button type="button" className="secondary" disabled={!serverSynced || !deliveryReadiness?.deliverable} onClick={() => deliverApprovedCopy(item)}>Send exact approved copy</button> : null}
            {item.status === "unknown" ? <><button type="button" className="secondary" onClick={() => applyOutreachState((draft) => overrideOutreachMessage(draft, item.id, "delivered", "operator reviewed simulated receipt", isoNow()), "Unknown outcome manually marked delivered after simulated receipt review.")}>Override delivered</button><button type="button" className="danger" onClick={() => applyOutreachState((draft) => overrideOutreachMessage(draft, item.id, "failed", "operator reviewed simulated receipt", isoNow()), "Unknown outcome manually marked failed after simulated receipt review.")}>Override failed</button></> : null}
          </div>
          {firstInGroup && deliveredMessage ? <div className="bd-actions">
            <Field label="Simulated event"><select value={eventType} onChange={(e) => setOutreachEventTypes({ ...outreachEventTypes, [item.organizationId]: e.target.value })}>{["reply", "optout", "bounce", "complaint", "booking", "conversion"].map((type) => <option key={type} value={type}>{type}</option>)}</select></Field>
            <button type="button" className="secondary" onClick={() => applyOutreachState((draft) => recordOutreachEvent(draft, { organizationId: item.organizationId, messageId: deliveredMessage.id, type: eventType, detail: `simulated ${eventType}` }, isoNow()), `Simulated ${eventType} recorded; remaining follow-up stopped.`)}>Record event and stop sequence</button>
          </div> : null}
        </article>;
      }) : <p className="bd-empty">No supervised outreach tasks yet. Create them only after reviewing fit; the empty state is safe.</p>}
      <details className="bd-card"><summary>Simulated outbox, attribution and audit log</summary>
        <h3>Outbox</h3>
        {(state.outbox || []).length ? <div className="bd-table-wrap"><table><thead><tr><th>Message</th><th>Status</th><th>Attempts</th><th>Idempotency key</th><th>Last error</th></tr></thead><tbody>{state.outbox.map((entry) => <tr key={entry.id}><td>{entry.messageId}</td><td>{entry.status}</td><td>{entry.attempts || 0}</td><td>{entry.idempotencyKey}</td><td>{entry.lastError || ""}</td></tr>)}</tbody></table></div> : <p className="bd-empty">No queued simulated mail.</p>}
        <h3>Attribution</h3>
        {outreachMetrics.attribution.length ? outreachMetrics.attribution.map((item) => <p key={`${item.messageId}-${item.organizationId}`}>{item.organizationId}: message {item.messageId || "unattributed"} — replies {item.replies}, bookings {item.bookings}, conversions {item.conversions}</p>) : <p className="bd-empty">No attributed simulated outcomes yet.</p>}
        <h3>Redacted delivery log</h3>
        {(state.deliveryLog || []).length ? (state.deliveryLog || []).slice(0, 20).map((entry) => <p key={entry.id}><strong>{entry.status}</strong> — adapter {entry.adapter}; simulated {entry.simulated ? "yes" : "no"}; external delivery {entry.externalDelivery ? "yes" : "no"}; recipient hash {String(entry.recipientHash || "").slice(0, 12)}… · {new Date(entry.at).toLocaleString()}</p>) : <p className="bd-empty">No deliberate mock deliveries recorded.</p>}
        <h3>Audit log</h3>
        {(state.outreachAudit || []).slice(0, 30).map((entry) => <p key={entry.id}><strong>{entry.type}</strong> — {entry.detail} · {new Date(entry.at).toLocaleString()}</p>)}
      </details>
    </section> : null}

    {tab === "assessments" ? <section><h2>Assessments</h2>
      <div className="bd-integration-panel">
        <h3>Integration status</h3>
        <p><strong>Marketing Powerhouse:</strong> {integrations?.marketingPowerhouse?.adapter?.status || integrations?.marketingPowerhouse?.status || "manual/fixture"} — package {integrations?.marketingPowerhouse?.adapter?.packageVersion || "unknown"}, runtime {integrations?.marketingPowerhouse?.adapter?.runtimeVersion || "not reported"}, expected {integrations?.marketingPowerhouse?.adapter?.expectedVersion || "0.9.22"}. {integrations?.marketingPowerhouse?.adapter?.plainEnglish || "No hosted API claim."}</p>
        <p><strong>Business Growth Advisor:</strong> {integrations?.businessGrowthAdvisor?.adapter?.status || "unconfigured"} — package {integrations?.businessGrowthAdvisor?.adapter?.packageVersion || "unknown"}, runtime {integrations?.businessGrowthAdvisor?.adapter?.runtimeVersion || "not reported"}, expected {integrations?.businessGrowthAdvisor?.adapter?.expectedVersion || "0.9.0"}. {integrations?.businessGrowthAdvisor?.adapter?.plainEnglish || "Use the handoff download for the local schema-v2 runtime when Larry supplies it."}</p>
        <p><strong>Recurring research:</strong> {integrations?.recurringResearch?.enabled ? "enabled" : "disabled"}; operator-initiated retrieval only. Fixtures/manual evidence are labeled and are never silent generic fallback.</p>
      </div>
      <form className="bd-form bd-paid-form" onSubmit={generatePaidAssessment}>
        <h3>Paid comprehensive assessment</h3>
        <p className="bd-muted">Blocked until Larry confirms scope and engagement. Demo inquiries/jobs are empty, so cost and funnel answers remain unavailable rather than invented.</p>
        <Field label="Business"><select value={paidForm.organizationId} onChange={(e) => setPaidForm({ ...EMPTY_PAID_FORM, organizationId: e.target.value })}><option value="">Choose business</option>{state.organizations.map((org) => <option key={org.id} value={org.id}>{org.name} — {org.branch}</option>)}</select></Field>
        <Field label="Owner decision/goal"><input value={paidForm.goal} onChange={(e) => setPaidForm({ ...paidForm, goal: e.target.value })} placeholder="Example: decide whether to increase remodeling inquiries" /></Field>
        <div className="bd-grid bd-paid-inputs">
          <Field label="Currency for scenario"><input value={paidForm.currency} onChange={(e) => setPaidForm({ ...paidForm, currency: e.target.value })} placeholder="USD" /></Field>
          <Field label="Source period"><input value={paidForm.period} onChange={(e) => setPaidForm({ ...paidForm, period: e.target.value })} placeholder="Prior 30 days" /></Field>
          <Field label="Average job price"><input {...numberInputWheelProps} type="number" min="0" step="0.01" value={paidForm.unitPrice} onChange={(e) => setPaidForm({ ...paidForm, unitPrice: e.target.value })} /></Field>
          <Field label="Variable cost per job"><input {...numberInputWheelProps} type="number" min="0" step="0.01" value={paidForm.variableCostPerJob} onChange={(e) => setPaidForm({ ...paidForm, variableCostPerJob: e.target.value })} /></Field>
          <Field label="Completed jobs in period"><input {...numberInputWheelProps} type="number" min="0" step="1" value={paidForm.units} onChange={(e) => setPaidForm({ ...paidForm, units: e.target.value })} /></Field>
          <Field label="Period fixed costs"><input {...numberInputWheelProps} type="number" min="0" step="0.01" value={paidForm.periodFixedCosts} onChange={(e) => setPaidForm({ ...paidForm, periodFixedCosts: e.target.value })} /></Field>
          <Field label="Inquiries in period"><input {...numberInputWheelProps} type="number" min="0" step="1" value={paidForm.inquiriesTotal} onChange={(e) => setPaidForm({ ...paidForm, inquiriesTotal: e.target.value })} /></Field>
          <Field label="Qualified inquiries"><input {...numberInputWheelProps} type="number" min="0" step="1" value={paidForm.qualifiedInquiries} onChange={(e) => setPaidForm({ ...paidForm, qualifiedInquiries: e.target.value })} /></Field>
          <Field label="Estimates issued"><input {...numberInputWheelProps} type="number" min="0" step="1" value={paidForm.estimatesIssued} onChange={(e) => setPaidForm({ ...paidForm, estimatesIssued: e.target.value })} /></Field>
          <Field label="Open estimates"><input {...numberInputWheelProps} type="number" min="0" step="1" value={paidForm.openEstimates} onChange={(e) => setPaidForm({ ...paidForm, openEstimates: e.target.value })} /></Field>
          <Field label="Won estimates"><input {...numberInputWheelProps} type="number" min="0" step="1" value={paidForm.wonEstimates} onChange={(e) => setPaidForm({ ...paidForm, wonEstimates: e.target.value })} /></Field>
          <Field label="Lost estimates"><input {...numberInputWheelProps} type="number" min="0" step="1" value={paidForm.lostEstimates} onChange={(e) => setPaidForm({ ...paidForm, lostEstimates: e.target.value })} /></Field>
          <Field label="Available capacity"><input value={paidForm.capacity} onChange={(e) => setPaidForm({ ...paidForm, capacity: e.target.value })} placeholder="Unknown, or hours/jobs available" /></Field>
          <Field label="Cash timing"><input value={paidForm.cashTiming} onChange={(e) => setPaidForm({ ...paidForm, cashTiming: e.target.value })} placeholder="Unknown, deposit timing, or payment cycle" /></Field>
        </div>
        <p className="bd-muted">Funnel counts become aggregate scenario rows, not customer records. Counts must reconcile: qualified ≤ total, estimates ≤ qualified, and open+won+lost ≤ estimates. Optional unit economics are labeled scenario inputs. Empty or unknown costs stay unknown; no profit claim or BGA calculation is invented.</p>
        <label className="bd-check"><input type="checkbox" checked={paidForm.scopeConfirmed} onChange={(e) => setPaidForm({ ...paidForm, scopeConfirmed: e.target.checked })} /> Scope confirmed</label>
        <label className="bd-check"><input type="checkbox" checked={paidForm.engagementConfirmed} onChange={(e) => setPaidForm({ ...paidForm, engagementConfirmed: e.target.checked })} /> Engagement confirmed</label>
        <button type="submit">Prepare paid assessment</button>
      </form>
      {state.assessments.length ? <>
        <div className="bd-form"><h3>Assessment history</h3><p className="bd-muted">Archive hides an entire assessment without deleting it; Delete moves the entire assessment to recoverable trash; Restore undoes either state. This is separate from editing or deleting individual client-document sections below. Linked business records, evidence, consent, opt-outs, suppression and audit history remain unchanged.</p>
          {state.assessments.some((item) => item.archivedAt && !item.trashedAt) ? <details className="bd-muted"><summary>Archived assessments ({state.assessments.filter((item) => item.archivedAt && !item.trashedAt).length})</summary>{state.assessments.filter((item) => item.archivedAt && !item.trashedAt).slice(0, 10).map((item) => <p key={item.id}>{item.content?.preparedFor || item.preparedFor || item.id} <button type="button" className="secondary" onClick={() => applyHistoryRecordAction("assessments", item.id, "restore")}>Restore</button></p>)}</details> : null}
          {state.assessments.some((item) => item.trashedAt) ? <details className="bd-muted"><summary>Assessment trash ({state.assessments.filter((item) => item.trashedAt).length})</summary>{state.assessments.filter((item) => item.trashedAt).slice(0, 10).map((item) => <p key={item.id}>{item.content?.preparedFor || item.preparedFor || item.id} <button type="button" className="secondary" onClick={() => applyHistoryRecordAction("assessments", item.id, "restore")}>Undo / restore</button></p>)}</details> : null}
        </div>
        {state.assessments.filter((assessment) => !assessment.archivedAt && !assessment.trashedAt).map((assessment) => {
        const org = state.organizations.find((o) => o.id === assessment.organizationId);
        const content = assessment.content || {};
        const clientDocument = normalizeClientDocument(content);
        const titleParts = splitAssessmentTitle(content.title || clientDocument.title);
        const blocks = clientDocument.blocks;
        const sections = flattenClientDocument(clientDocument);
        const capacity = estimateComplimentaryCapacity(clientDocument);
        const isNewest = selectedAssessmentId === assessment.id;
        const handoff = org ? buildBgaHandoff(state, org, content) : null;
        const mpReview = content.adapterSynthesis?.marketingPowerhouseModelReview || content.integration?.marketingPowerhouse?.qualityReview || null;
        const mpExecutionSummary = mpReview?.modelExecuted
          ? (mpReview.actuallyUsed ? "model executed, validated and used" : mpReview.outputValidated && mpReview.contribution?.abstention ? "model executed and validated; explicit abstention — baseline used" : mpReview.outputValidated ? "model executed and validated; no client-visible added value — baseline used" : "model executed but output rejected; baseline used")
          : mpReview?.modelAttempted
            ? "model attempted but did not execute; baseline used"
            : "no MP inference attempted";
        return <article className={`bd-card ${isNewest ? "bd-selected" : ""}`} key={assessment.id}>
          <h3><span className="bd-report-title">{titleParts.report}</span>{titleParts.client ? <span className="bd-report-client">{titleParts.client}</span> : null}{isNewest ? <span className="bd-newest">newest</span> : null}</h3>
          <p>{titleParts.client ? "" : `Prepared for ${org?.name || content.preparedFor || "Unknown business"} · `}branch {org?.branch || content.branch || "Main"} · prepared {content.preparedAt || assessment.createdAt ? new Date(content.preparedAt || assessment.createdAt).toLocaleString() : "date unavailable"} · status {content.status || assessment.status} · type {content.type || assessment.type || "complimentary"}</p>
          <div className="bd-provenance">Evidence boundary: observed, owner-reported, calculated, hypothetical and unavailable items are labeled. Manual handoff/fixture status is explicit; no hosted integration is claimed.</div>
          <div className="bd-actions"><button type="button" className="secondary" onClick={() => applyHistoryRecordAction("assessments", assessment.id, "archive")}>Archive assessment</button><button type="button" className="danger" onClick={() => applyHistoryRecordAction("assessments", assessment.id, "trash")}>Delete assessment</button></div>
          {content.integration ? <details><summary>Adapter execution and provenance</summary>
            <p><strong>MP:</strong> {content.integration.marketingPowerhouse?.status || "unavailable"} · package {content.integration.marketingPowerhouse?.packageVersion || "unknown"} / runtime {content.integration.marketingPowerhouse?.runtimeVersion || "unreported"} / expected {content.integration.marketingPowerhouse?.expectedVersion || "0.9.22"} · {mpExecutionSummary}</p>
            <p><strong>Loaded MP skills:</strong> {(content.integration.marketingPowerhouse?.loadedSkills || []).join(", ") || "none"}</p>
            {content.adapterSynthesis?.marketingPowerhouse?.localModel ? <p><strong>Local MP model:</strong> interface {content.adapterSynthesis.marketingPowerhouse.localModel.interface} · identifier hash {content.adapterSynthesis.marketingPowerhouse.localModel.modelIdentifierSha256} · version {content.adapterSynthesis.marketingPowerhouse.localModel.modelVersion} · endpoint {content.adapterSynthesis.marketingPowerhouse.localModel.endpoint} · skills used {(content.adapterSynthesis.marketingPowerhouse.localModel.skillsUsed || []).join(", ")}</p> : null}
            {content.evidenceSynthesis?.best || (content.evidenceSynthesis?.conflicts || []).length ? <p><strong>Deterministic evidence synthesis:</strong> {content.evidenceSynthesis.best ? `${content.evidenceSynthesis.best.type} · evidence ${content.evidenceSynthesis.best.evidenceIds.join(", ")} · uncertainty ${(content.evidenceSynthesis.uncertainties || []).join(" ") || "none recorded"}` : `no ranked hypothesis · conflicts ${(content.evidenceSynthesis.conflicts || []).map((item) => item.text).join(" ")}`}</p> : null}
            {content.adapterSynthesis?.marketingPowerhouseModelReview ? <div>
              <p><strong>MP model quality review:</strong> attempted {content.adapterSynthesis.marketingPowerhouseModelReview.modelAttempted ? "yes" : "no"} · executed {content.adapterSynthesis.marketingPowerhouseModelReview.modelExecuted ? "yes" : "no"} · validated {content.adapterSynthesis.marketingPowerhouseModelReview.outputValidated ? "yes" : "no"} · actually used {content.adapterSynthesis.marketingPowerhouseModelReview.actuallyUsed ? "yes" : "no"} · attempts {content.adapterSynthesis.marketingPowerhouseModelReview.attempts || 0}</p>
              <p><strong>Reason:</strong> {content.adapterSynthesis.marketingPowerhouseModelReview.reason || "No reason recorded."}</p>
              {content.adapterSynthesis.marketingPowerhouseModelReview.contribution ? <div>
                <p><strong>Narrow contribution:</strong> {content.adapterSynthesis.marketingPowerhouseModelReview.contribution.kind || "unknown"} · source {content.adapterSynthesis.marketingPowerhouseModelReview.contribution.source || "unavailable"} · classification {content.adapterSynthesis.marketingPowerhouseModelReview.contribution.classification || "unclassified"} · attempted {content.adapterSynthesis.marketingPowerhouseModelReview.contribution.attempted ? "yes" : "no"} · executed {content.adapterSynthesis.marketingPowerhouseModelReview.contribution.executed ? "yes" : "no"} · validated {content.adapterSynthesis.marketingPowerhouseModelReview.contribution.validated ? "yes" : "no"} · actually used {content.adapterSynthesis.marketingPowerhouseModelReview.contribution.actuallyUsed ? "yes" : "no"}</p>
                <p><strong>Contribution before:</strong> {describeReviewValue(content.adapterSynthesis.marketingPowerhouseModelReview.contribution.before)}</p>
                <p><strong>Contribution after:</strong> {describeReviewValue(content.adapterSynthesis.marketingPowerhouseModelReview.contribution.after)}</p>
                {content.adapterSynthesis.marketingPowerhouseModelReview.contribution.rejectedProposal ? <p><strong>Rejected proposal (redacted):</strong> {describeReviewValue(content.adapterSynthesis.marketingPowerhouseModelReview.contribution.rejectedProposal)}</p> : null}
                {(content.adapterSynthesis.marketingPowerhouseModelReview.contribution.condensedFields || []).length ? <p><strong>Sentence-boundary condensed fields:</strong> {content.adapterSynthesis.marketingPowerhouseModelReview.contribution.condensedFields.join(", ")} (generated draft only; custom edits are never silently deleted)</p> : null}
                {(content.adapterSynthesis.marketingPowerhouseModelReview.contribution.normalizedFields || []).length ? <p><strong>Branch-condition normalized fields:</strong> {content.adapterSynthesis.marketingPowerhouseModelReview.contribution.normalizedFields.join(", ")} (redundant field-label wording removed without changing evidence)</p> : null}
                <p><strong>Semantic value decision:</strong> format compatible {content.adapterSynthesis.marketingPowerhouseModelReview.contribution.formatCompatible ? "yes" : "no"} · semantically valid {content.adapterSynthesis.marketingPowerhouseModelReview.contribution.semanticallyValid ? "yes" : "no"} · redundant {content.adapterSynthesis.marketingPowerhouseModelReview.contribution.redundant ? "yes" : "no"} · added value {content.adapterSynthesis.marketingPowerhouseModelReview.contribution.addedValue ? "yes" : "no"} · novel {content.adapterSynthesis.marketingPowerhouseModelReview.contribution.novel ? "yes" : "no"} · consulting value {content.adapterSynthesis.marketingPowerhouseModelReview.contribution.consultingValue ? "yes" : "no"} · abstention {content.adapterSynthesis.marketingPowerhouseModelReview.contribution.abstention ? "yes" : "no"} · client-visible added value {content.adapterSynthesis.marketingPowerhouseModelReview.contribution.clientVisibleAddedValue ? "yes" : "no"} · error stage {content.adapterSynthesis.marketingPowerhouseModelReview.contribution.errorStage || "none"}</p>
                {(content.adapterSynthesis.marketingPowerhouseModelReview.contribution.valueReasons || []).length ? <p><strong>Added-value assessment:</strong> {content.adapterSynthesis.marketingPowerhouseModelReview.contribution.valueReasons.join("; ")}</p> : null}
                {(content.adapterSynthesis.marketingPowerhouseModelReview.contribution.applicationLossFields || []).length ? <p><strong>Layout condensation lost meaning in:</strong> {content.adapterSynthesis.marketingPowerhouseModelReview.contribution.applicationLossFields.join(", ")}</p> : null}
                {(content.adapterSynthesis.marketingPowerhouseModelReview.contribution.repairedFields || []).length || (content.adapterSynthesis.marketingPowerhouseModelReview.contribution.preservedGoodFields || []).length ? <p><strong>Selective retry:</strong> repaired {(content.adapterSynthesis.marketingPowerhouseModelReview.contribution.repairedFields || []).join(", ") || "none"} · preserved correct {(content.adapterSynthesis.marketingPowerhouseModelReview.contribution.preservedGoodFields || []).join(", ") || "none"}</p> : null}
              </div> : null}
              {(content.adapterSynthesis.marketingPowerhouseModelReview.attemptReviews || []).length ? <details><summary>Per-attempt original/processed validation provenance</summary>
                {content.adapterSynthesis.marketingPowerhouseModelReview.attemptReviews.map((attempt) => <div key={`attempt-${attempt.attempt}`}>
                  <p><strong>Attempt {attempt.attempt}:</strong> format compatible {attempt.formatCompatible ? "yes" : "no"} · semantically valid {attempt.semanticallyValid ? "yes" : "no"} · redundant {attempt.redundant ? "yes" : "no"} · added value {attempt.addedValue ? "yes" : "no"} · novel {attempt.novel ? "yes" : "no"} · consulting value {attempt.consultingValue ? "yes" : "no"} · abstention {attempt.abstention ? "yes" : "no"} · client-visible added value {attempt.clientVisibleAddedValue ? "yes" : "no"} · actual-use candidate {attempt.actualUseCandidate ? "yes" : "no"} · error stage {attempt.errorStage || "none"}</p>
                  <p><strong>Original meaning:</strong> {describeReviewValue(attempt.original)}</p>
                  <p><strong>Processed meaning:</strong> {describeReviewValue(attempt.processed)}</p>
                  {(attempt.valueReasons || []).length ? <p><strong>Added-value reasons:</strong> {attempt.valueReasons.join("; ")}</p> : null}
                  {(attempt.errors || []).length ? <p><strong>Attempt errors:</strong> {attempt.errors.join("; ")}</p> : null}
                  {(attempt.originalModelErrors || []).length ? <p><strong>Original model errors:</strong> {attempt.originalModelErrors.join("; ")}</p> : null}
                  {(attempt.applicationLossFields || []).length ? <p><strong>Application condensation loss:</strong> {attempt.applicationLossFields.join(", ")}</p> : null}
                  {(attempt.condensedFields || []).length || (attempt.normalizedFields || []).length ? <p><strong>Field processing:</strong> condensed {(attempt.condensedFields || []).join(", ") || "none"} · normalized {(attempt.normalizedFields || []).join(", ") || "none"}</p> : null}
                  {(attempt.repairedFields || []).length || (attempt.preservedGoodFields || []).length ? <p><strong>Retry field handling:</strong> repaired {(attempt.repairedFields || []).join(", ") || "none"} · preserved correct {(attempt.preservedGoodFields || []).join(", ") || "none"}</p> : null}
                </div>)}
              </details> : null}
              {content.adapterSynthesis.marketingPowerhouseModelReview.before ? <p><strong>Baseline before AI editing:</strong> {describeReviewValue(content.adapterSynthesis.marketingPowerhouseModelReview.before)}</p> : null}
              {content.adapterSynthesis.marketingPowerhouseModelReview.after ? <p><strong>Model output after:</strong> {describeReviewValue(content.adapterSynthesis.marketingPowerhouseModelReview.after)}</p> : null}
              {content.adapterSynthesis.marketingPowerhouseModelReview.protectedFields ? <p><strong>Protected fields:</strong> {describeReviewValue(content.adapterSynthesis.marketingPowerhouseModelReview.protectedFields)}</p> : null}
              {(content.adapterSynthesis.marketingPowerhouseModelReview.ignoredProtectedFields || []).length ? <p><strong>Ignored protected-field rewrites:</strong> {content.adapterSynthesis.marketingPowerhouseModelReview.ignoredProtectedFields.join(", ")}</p> : null}
              {(content.adapterSynthesis.marketingPowerhouseModelReview.firstAttemptErrors || []).length ? <p><strong>First attempt rejected because:</strong> {content.adapterSynthesis.marketingPowerhouseModelReview.firstAttemptErrors.join("; ")}</p> : null}
              {(content.adapterSynthesis.marketingPowerhouseModelReview.semanticErrors || []).length ? <p><strong>Rejected because:</strong> {content.adapterSynthesis.marketingPowerhouseModelReview.semanticErrors.join("; ")}</p> : null}
              {(content.adapterSynthesis.marketingPowerhouseModelReview.modelRuns || []).length ? <p><strong>Local model runs:</strong> {content.adapterSynthesis.marketingPowerhouseModelReview.modelRuns.map((run) => `attempt ${run.attempt}: ${(Number(run.latencyMs || 0) / 1000).toFixed(1)}s, ${run.tokensIn ?? "?"} in/${run.tokensOut ?? "?"} out, stop ${run.stopReason || "unreported"}`).join(" · ")}</p> : null}
            </div> : null}
            <p><strong>MP workflow loader:</strong> {content.integration.marketingPowerhouse?.provenance?.contractVersion || content.integration.marketingPowerhouse?.capabilities?.workflowLoaderVersion || "mp-evidence-recommendation-v1"} · inference {mpExecutionSummary}</p>
            <p><strong>BGA:</strong> {content.integration.businessGrowthAdvisor?.status || "unavailable"} · package {content.integration.businessGrowthAdvisor?.packageVersion || "unknown"} / runtime {content.integration.businessGrowthAdvisor?.runtimeVersion || "unreported"} / expected {content.integration.businessGrowthAdvisor?.expectedVersion || "0.9.0"} · validation {content.integration.businessGrowthAdvisor?.validationStatus || "not run"}</p>
            <p>{content.integration.businessGrowthAdvisor?.plainEnglish || content.integration.marketingPowerhouse?.plainEnglish || "Integration fallback is labeled."}</p>
            <p><strong>BGA operations:</strong> validation {content.integration.businessGrowthAdvisor?.validationStatus || "not run"} · intake {content.integration.businessGrowthAdvisor?.intakeStatus || "not run"} · report {content.integration.businessGrowthAdvisor?.reportStatus || "not run"}</p>
            <p><strong>BGA calculation:</strong> {content.integration.businessGrowthAdvisor?.calculationSupport?.status || "not run"} — {content.integration.businessGrowthAdvisor?.calculationSupport?.detail || "No calculation details."}</p>
            {content.adapterSynthesis?.businessGrowthAdvisorCalculation?.output ? <p><strong>Scenario output:</strong> contribution per unit {content.adapterSynthesis.businessGrowthAdvisorCalculation.output.results?.contribution_per_unit || content.adapterSynthesis.businessGrowthAdvisorCalculation.output.contribution_per_unit || "unavailable"} · included in client report as labeled scenario arithmetic only</p> : null}
          </details> : null}
          <h4>Edit client document</h4>
          <p className="bd-muted">This saved document is the single source for the paginated preview, Word and PDF. Technical readiness, provenance, scoring and sales notes stay in the private operator areas below.</p>
          {capacity.exceedsCapacity ? <p className="bd-warning" role="alert">{capacity.warning}</p> : null}
          {blocks.map((block, i) => <div className="bd-doc-edit-row" key={`${assessment.id}-${block.id}-${i}`}>
            <Field label={`Client section ${i + 1} — ${block.kind}${block.locked ? " (required demo disclosure)" : ""}`}><textarea value={block.text} readOnly={block.locked} rows={Math.min(8, Math.max(2, Math.ceil(block.text.length / 140)))} onChange={(e) => patchAssessmentBlock(assessment.id, i, e.target.value)} /></Field>
            {!block.locked ? <button type="button" className="danger" onClick={() => deleteAssessmentBlock(assessment.id, i)}>Delete section</button> : null}
          </div>)}
          <h4>Accurate paginated client preview</h4>
          {serverSynced ? <>
            <iframe className="bd-pdf-preview" key={`${assessment.id}-${saveVersion}`} title={`Paginated preview for ${clientDocument.title}`} src={`/api/bizdev/assessments/${assessment.id}/export.pdf?inline=1&v=${saveVersion}`} />
            <div className="bd-paper-preview bd-mobile-paper-preview" aria-label={`Mobile-readable preview for ${clientDocument.title}`}>{blocks.map((block, i) => <p key={`mobile-${i}`} className={`bd-doc-${block.kind}`}>{block.text}</p>)}</div>
          </> : <div className="bd-paper-preview">{blocks.map((block, i) => <p key={`offline-${i}`} className={`bd-doc-${block.kind}`}>{block.text}</p>)}</div>}
          {content.strengths?.length || content.opportunities?.length ? <details><summary>Structured findings</summary>
            {(content.strengths || []).map((item, index) => <p key={`s${index}`}><strong>Strength ({item.status}):</strong> {item.text}</p>)}
            {(content.opportunities || []).map((item, index) => <p key={`o${index}`}><strong>Opportunity ({item.status}):</strong> {item.observation} <em>Try/confirm:</em> {item.tryOrConfirm}</p>)}
          </details> : null}
          {content.action ? <details><summary>Action, measure and hypotheses</summary><p><strong>{content.action.title}</strong> — {content.action.description}</p><p>{content.action.measure}</p>{(content.action.hypotheses || []).map((item) => <p key={item}>Hypothesis, not finding: {item}</p>)}</details> : null}
          <details><summary>Sources, assumptions and unknowns</summary>
            {(content.sources || []).map((source) => <p key={source.evidenceId || source.url}>{source.status || "unavailable"} · {source.observedAt ? new Date(source.observedAt).toLocaleString() : "date unavailable"} · {source.url} — {source.excerpt}</p>)}
            {(content.assumptions || []).map((item) => <p key={item}>Assumption: {item}</p>)}
            {(content.unknowns || []).map((item) => <p key={item}>Unknown: {item}</p>)}
          </details>
          <div className="bd-actions">
            <button type="button" onClick={() => downloadAssessmentExport(assessment, "docx")}>Download branded Word</button>
            <button type="button" onClick={() => downloadAssessmentExport(assessment, "pdf")}>Download branded PDF</button>
            <button type="button" onClick={() => downloadText(`${content.preparedFor || org?.name || "assessment"}-${content.type || "review"}-editable.txt`, `${content.title}\n\n${sections.join("\n\n")}`)}>Download editable text</button>
            {org ? <button type="button" className="secondary" onClick={() => downloadBgaPrompt(org, assessment)}>Download BGA manual handoff</button> : null}
          </div>
          {handoff ? <details><summary>Copyable Business Growth Advisor manual prompt ({handoff.status})</summary><p className="bd-muted">Expected interface: {handoff.expectedInterface}. Validate before trusting any returned result.</p><textarea readOnly rows={9} value={handoff.prompt} onFocus={(e) => e.target.select()} /></details> : null}
          {org ? <Field label="Import validated manual BGA JSON result"><input type="file" accept=".json,application/json" onChange={(e) => importBgaResult(assessment, org, e.target.files[0])} /></Field> : null}
          {content.privateBriefing ? <details className="bd-private"><summary>Private advisor briefing — never exported or sent to the client</summary>
            {(content.privateBriefing.evidenceGaps || []).map((item) => <p key={`gap-${item}`}>Evidence gap: {item}</p>)}
            {(content.privateBriefing.objections || []).map((item) => <p key={`obj-${item}`}>Objection: {item}</p>)}
            <p>Follow-up: {content.privateBriefing.followUp}</p>
            <p>Engagement recommendation: {content.privateBriefing.engagementRecommendation}</p>
            {(content.operatorNotes || []).map((item) => <p key={`op-${item}`}>Operator note: {item}</p>)}
          </details> : null}
        </article>;
        })}
      </> : <p className="bd-empty">No reviews yet. Generate one from Today or Prospects.</p>}
    </section> : null}

    {tab === "pipeline" ? <section><h2>Consultation scheduling and sales pipeline</h2>
      <div className="bd-banner">Simulation only: the calendar, checkout and payment events are local fictional records. No external calendar write, real booking, card data, payment transaction or pricing commitment exists.</div>
      <div className="bd-grid">
        <form className="bd-form" onSubmit={saveAvailabilitySettings}>
          <h3>Simulated availability</h3>
          <div className="bd-grid">
            <Field label="Time zone"><input name="timeZone" defaultValue={state.availability?.timeZone || state.setup.timeZone} /></Field>
            <Field label="Weekday start"><input name="start" type="time" defaultValue={state.availability?.windows?.[0]?.start || "09:00"} /></Field>
            <Field label="Weekday end"><input name="end" type="time" defaultValue={state.availability?.windows?.[0]?.end || "15:00"} /></Field>
            <Field label="Slot minutes"><input {...numberInputWheelProps} name="slotMinutes" type="number" min="15" max="120" step="15" defaultValue={state.availability?.slotMinutes || 30} /></Field>
            <Field label="Buffer minutes"><input {...numberInputWheelProps} name="bufferMinutes" type="number" min="0" max="60" step="5" defaultValue={state.availability?.bufferMinutes || 0} /></Field>
          </div>
          <button type="submit">Save simulated availability</button>
        </form>
        <div className="bd-form">
          <h3>Book simulated consultation</h3>
          <div className="bd-grid">
            <Field label="Business"><select value={consultForm.organizationId} onChange={(e) => setConsultForm({ ...consultForm, organizationId: e.target.value })}><option value="">Choose business</option>{state.organizations.filter((org) => org.interested || org.reviewRequested || state.assessments.some((assessment) => assessment.organizationId === org.id)).map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}</select></Field>
            <Field label="Date"><input type="date" value={consultForm.date} onChange={(e) => setConsultForm({ ...consultForm, date: e.target.value, slot: "" })} /></Field>
            <Field label="Available slot"><select value={consultForm.slot} onChange={(e) => setConsultForm({ ...consultForm, slot: e.target.value })}><option value="">Choose slot</option>{consultationSlots.map((slot) => <option key={slot.start} value={slot.start}>{slot.localTime} {slot.timeZone}</option>)}</select></Field>
          </div>
          <Field label="Preparation notes"><textarea rows={3} value={consultForm.notes} onChange={(e) => setConsultForm({ ...consultForm, notes: e.target.value })} /></Field>
          <button type="button" onClick={bookSelectedConsultation} disabled={state.paused}>Book in simulated calendar</button>
          <p className="bd-muted">Slots come from the local availability rules and conflict check. No invite is sent.</p>
        </div>
      </div>
      <h3>Pipeline outcome dashboard</h3>
      <div className="bd-metrics">{Object.entries(pipeline.counts).map(([stage, count]) => <div key={stage}><strong>{count}</strong><span>{stage}</span></div>)}</div>
      <div className="bd-table-wrap"><table><thead><tr><th>Business</th><th>Stage</th><th>Research priority</th><th>Next action</th></tr></thead><tbody>{pipeline.rows.map((row) => {
        const org = state.organizations.find((item) => item.id === row.organizationId);
        const next = org ? recommendedNext(state, org) : null;
        return <tr key={row.organizationId}><td>{row.name}</td><td>{row.stage}</td><td>{row.score.blocked ? "Blocked" : `${row.score.total}/100`}</td><td>{next ? next.step : "None"}</td></tr>;
      })}</tbody></table></div>
      <h3>Open tasks and reminders</h3>
      {state.tasks.filter((task) => task.status === "open").length ? <div className="bd-table-wrap"><table><thead><tr><th>Due</th><th>Business</th><th>Task/reminder</th><th>Kind</th></tr></thead><tbody>{state.tasks.filter((task) => task.status === "open").sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate))).slice(0, 20).map((task) => {
        const org = state.organizations.find((candidate) => candidate.id === task.organizationId);
        return <tr key={task.id}><td>{task.dueDate || "unscheduled"}</td><td>{org?.name || "Workspace"}</td><td>{task.title}</td><td>{task.kind || "task"}</td></tr>;
      })}</tbody></table></div> : <p className="bd-empty">No open task reminders. Empty is safe; nothing is invented to fill a quota.</p>}
      <h3>Consultations, notes and next actions</h3>
      {(state.consultations || []).length ? state.consultations.map((item) => {
        const org = state.organizations.find((candidate) => candidate.id === item.organizationId);
        const localStart = utcToZoneParts(item.start, item.timeZone || state.setup.timeZone);
        const outcomeDraft = consultOutcome[item.id] || {};
        return <article className="bd-card" key={item.id}>
          <h3>{org?.name || "Unknown business"} — {item.type}</h3>
          <p>{localStart.date} at {localStart.time} {item.timeZone} · status {item.status} · simulated calendar only</p>
          <Field label="Notes"><textarea rows={3} value={item.status === "scheduled" ? (outcomeDraft.notes ?? item.notes ?? "") : item.notes || ""} readOnly={item.status !== "scheduled"} onChange={(e) => setConsultOutcome({ ...consultOutcome, [item.id]: { ...outcomeDraft, notes: e.target.value } })} /></Field>
          {item.status === "scheduled" ? <div className="bd-grid"><Field label="Outcome"><select value={outcomeDraft.outcome || "open"} onChange={(e) => setConsultOutcome({ ...consultOutcome, [item.id]: { ...outcomeDraft, outcome: e.target.value } })}><option value="open">Open</option><option value="won">Won</option><option value="lost">Lost</option></select></Field><div className="bd-actions"><button type="button" onClick={() => completeConsultationItem(item)}>Mark completed</button><button type="button" className="secondary" onClick={() => moveConsultationToNextSlot(item)}>Move to next open slot</button><button type="button" className="danger" onClick={() => cancelConsultationItem(item)}>Cancel</button></div></div> : null}
          {item.outcome ? <p className="bd-muted">Outcome: {item.outcome}. Cancellation reason: {item.cancellationReason || "none"}.</p> : null}
        </article>;
      }) : <p className="bd-empty">No simulated consultations yet.</p>}
      <h3>Mock checkout and paid delivery</h3>
      <div className="bd-form">
        <div className="bd-grid">
          <Field label="Paid assessment"><select value={checkoutForm.assessmentId} onChange={(e) => setCheckoutForm({ ...checkoutForm, assessmentId: e.target.value })}><option value="">Choose paid draft</option>{paidAssessments.map((item) => {
            const org = state.organizations.find((candidate) => candidate.id === item.organizationId);
            return <option key={item.id} value={item.id}>{org?.name || "Unknown"} — {new Date(item.createdAt).toLocaleDateString()} — {item.status}</option>;
          })}</select></Field>
          <Field label="Editable fictional price"><input {...numberInputWheelProps} type="number" min="0" step="0.01" value={checkoutForm.amount} onChange={(e) => setCheckoutForm({ ...checkoutForm, amount: e.target.value })} /></Field>
          <Field label="Currency"><input value={checkoutForm.currency} onChange={(e) => setCheckoutForm({ ...checkoutForm, currency: e.target.value })} /></Field>
        </div>
        <button type="button" onClick={createCheckoutForAssessment}>Create mock checkout order</button>
        <p className="bd-muted">The amount is editable practice pricing only. It is not a live price quote or commitment.</p>
      </div>
      {(state.checkoutOrders || []).length ? state.checkoutOrders.map((order) => {
        const org = state.organizations.find((candidate) => candidate.id === order.organizationId);
        const duplicateCount = (state.paymentEvents || []).filter((event) => event.orderId === order.id).length;
        return <article className="bd-card" key={order.id}>
          <h3>{org?.name || "Unknown business"} — {order.currency} {(order.amountCents / 100).toFixed(2)}</h3>
          <p>Status {order.status} · checkout {order.checkoutStatus} · simulated, live payment false · events recorded {duplicateCount}</p>
          <p className="bd-muted">Scope confirmed {order.intakeSnapshot?.scopeConfirmed ? "yes" : "no"}; engagement confirmed {order.intakeSnapshot?.engagementConfirmed ? "yes" : "no"}. Success is blocked until both are true.</p>
          <div className="bd-actions">{["success", "failure", "cancel", "refund"].map((type) => <button key={type} type="button" className={type === "failure" || type === "cancel" ? "secondary" : type === "refund" ? "danger" : ""} onClick={() => recordCheckoutEvent(order, type)}>Simulate {type}</button>)}</div>
        </article>;
      }) : <p className="bd-empty">No mock checkout orders yet.</p>}
    </section> : null}

    {tab === "results" ? <Results state={state} /> : null}

    {tab === "release" ? <section><h2>Private release candidate</h2>
      <div className="bd-banner">This is a local private release candidate, not a deployed product. Every external-looking integration here is simulated, labeled and disabled server-side.</div>
      <div className="bd-grid">
        <div className="bd-form"><h3>Operator onboarding</h3>{onboarding.steps.map((step) => <p key={step.key}><strong>{step.done ? "Done" : "Next"}:</strong> {step.title}<br /><span className="bd-muted">{step.detail}</span></p>)}<p><strong>{onboarding.complete ? "Onboarding complete for the fictional workflow." : "Finish the remaining onboarding steps before local verification."}</strong></p></div>
        <div className="bd-form"><h3>Authorization, privacy and recovery audit</h3>
          <p><strong>Authorization:</strong> {releaseAudit.authorization.finding}</p>
          <p><strong>Privacy:</strong> {releaseAudit.privacy.finding}</p>
          <p><strong>Persistence:</strong> {releaseAudit.persistence.finding} Backup behavior: {releaseAudit.persistence.backupBehavior}.</p>
          <p><strong>Accessibility:</strong> {releaseAudit.accessibility.finding}</p>
        </div>
        <div className="bd-form"><h3>Server launch-readiness verification</h3>
          {serverLaunchReadiness ? <>
            <p><strong>{serverLaunchReadiness.status}</strong> — {serverLaunchReadiness.plainEnglish}</p>
            <p>Launch authorized: <strong>{serverLaunchReadiness.launchAuthorized ? "yes" : "no"}</strong>; activation: <strong>{serverLaunchReadiness.activationStatus}</strong>; workspace revision {serverLaunchReadiness.data?.workspaceRevision}; backups {serverLaunchReadiness.data?.file?.backupCount}.</p>
            {serverLaunchReadiness.checks.map((item) => <p key={item.id}><strong>{item.status}:</strong> {item.plainEnglish}</p>)}
          </> : <p>Server launch-readiness is unavailable in offline/manual mode. Do not treat offline state as launch verified.</p>}
        </div>
      </div>
      <div className="bd-form"><h3>Concise operator guide</h3>
        <ol>
          <li>Open Today and handle requested reviews, consultations, due tasks and uncertain outcomes first.</li>
          <li>Use Discovery only with fictional adapters or deliberate manual/CSV import; read source, dedupe and ranking explanations before selecting records.</li>
          <li>Review evidence in Prospects. Create a draft only when the fit is explainable; approval never sends anything.</li>
          <li>Generate the complimentary assessment, edit the client document if needed, and verify the branded preview before Word/PDF export.</li>
          <li>Practice Outreach only as simulation. Replies, opt-outs, bounces, bookings, complaints and conversion stop follow-up; suppression persists through reimport.</li>
          <li>Use Pipeline for simulated consultations, notes, outcomes and mock checkout. Do not enter real card data.</li>
          <li>Use Release to check onboarding, privacy, backups, live dependencies and rollback before any future launch decision.</li>
        </ol>
      </div>
      <div className="bd-grid">
        <div className="bd-form"><h3>Launch gate — unresolved live dependencies</h3>{releaseAudit.unresolvedLiveDependencies.map((item) => <p key={item}>• {item}</p>)}</div>
        <div className="bd-form"><h3>Rollback checklist</h3>{releaseAudit.rollbackChecklist.map((item, index) => <p key={item}>{index + 1}. {item}</p>)}</div>
      </div>
      <div className="bd-form"><h3>Reproducible local start and test</h3>
        <p><code>npm install</code></p>
        <p><code>npm test -- --runInBand --watchAll=false</code></p>
        <p><code>npm run build</code></p>
        <p><code>npm run smoke:bizdev</code></p>
        <p><code>npm run verify:m45</code>, <code>npm run verify:m46</code>, then <code>npm run verify:m50</code> for repeatable isolated worker, customer-journey and launch-readiness checks.</p>
        <p><code>PILOT_ROOT=&lt;disposable-pilot-folder&gt; MP_PLUGIN_PATH=&lt;authorized-local-path&gt; BGA_RUNTIME_PATH=&lt;authorized-local-path&gt; node scripts/pilot-check.cjs</code></p>
        <p><code>npm start</code>, sign in locally, open Business Development, then run the fictional discovery → assessment → simulated outreach → consultation → mock checkout smoke path.</p>
      </div>
    </section> : null}

    {tab === "setup" ? <section><h2>Setup wizard</h2><form className="bd-form" onSubmit={saveSetup}>
      <Field label="SWA brand"><input name="brand" defaultValue={state.setup.brand} /></Field>
      <Field label="Approved territory" hint="Required before any live discovery in a later milestone."><input name="territory" defaultValue={state.setup.territory} /></Field>
      <Field label="Industries" hint="Comma-separated"><input name="industries" defaultValue={(state.setup.industries || []).join(", ")} /></Field>
      <Field label="Desired customer"><input name="desiredCustomer" defaultValue={state.setup.desiredCustomer} /></Field>
      <Field label="Service"><input name="service" defaultValue={state.setup.service} /></Field>
      <Field label="Time zone"><input name="timeZone" defaultValue={state.setup.timeZone} /></Field>
      <Field label="Research cap per run"><input {...numberInputWheelProps} name="researchCap" type="number" min="1" max="10" defaultValue={state.setup.researchCap} /></Field>
      <Field label="Excluded companies" hint="Comma or line separated"><textarea name="excludedCompanies" defaultValue={state.setup.excludedCompanies} /></Field>
      <button type="submit">Save setup</button>
    </form>
    <div className="bd-form"><h3>Provider and research boundary</h3>
      <p>Public retrieval is operator-initiated, capped, and uses safe public URL checks. Recurring research stays off; nothing research-related runs on a schedule or in the background.</p>
      <p>BGA runtime status: {integrations?.businessGrowthAdvisor?.adapter?.detail || "Not configured; manual handoff remains available."}</p>
      <p>MP connection: {integrations?.marketingPowerhouse?.adapter?.plainEnglish || "Reference workflow; installed plugin version unavailable here."}</p>
      <p>MP local model status: {integrations?.marketingPowerhouse?.adapter?.modelInterface?.status || "not configured"} — {integrations?.marketingPowerhouse?.adapter?.modelInterface?.missingDependency || "loopback endpoint and installed local model required before inference can be verified."}</p>
      <div className="bd-muted">
        Windows-safe setup: start the already-approved local model server on this computer, then use discovery below. Manual alternative: set <code>MP_MODEL_ENDPOINT</code> to a loopback Ollama <code>/api/generate</code> or OpenAI-compatible <code>/chat/completions</code> URL, set <code>MP_MODEL_NAME</code> to the installed model, restart this app, then run the check. Do not use an external endpoint for client evidence. Quick readiness command: <code>node scripts\check-mp-model-readiness.cjs</code>.
      </div>
      <div className="bd-actions">
        <button type="button" className="secondary" onClick={discoverMpModels} disabled={!serverSynced}>Discover local models</button>
        <button type="button" className="secondary" onClick={checkMpModelConnection} disabled={!serverSynced}>Check local MP model connection</button>
      </div>
      {mpDiscovery ? <div className="bd-muted" role="status">
        <p>Discovery: {mpDiscovery.status || "unknown"} — {mpDiscovery.scope || mpDiscovery.error || "loopback-only scan"}</p>
        {(mpDiscovery.candidates || []).map((candidate) => <p key={candidate.id}>{candidate.label}: {candidate.reachable ? `${candidate.status}; ${candidate.models.length} model${candidate.models.length === 1 ? "" : "s"}` : `not reachable (${candidate.error || "no response"})`}</p>)}
        {mpDiscovery.availableModels?.length ? <Field label="Available loopback model"><select value={mpSelectionKey} onChange={(e) => setMpSelectionKey(e.target.value)}>{mpDiscovery.availableModels.map((item) => <option key={`${item.inferenceEndpoint}|${item.name}`} value={`${item.inferenceEndpoint}|${item.name}`}>{item.name} — {item.candidateLabel}{item.sizeBytes ? ` (${Math.round(item.sizeBytes / 1024 / 1024 / 1024 * 10) / 10} GB)` : ""}</option>)}</select></Field> : null}
        {mpDiscovery.availableModels?.length ? <div className="bd-actions"><button type="button" onClick={selectMpModel}>Use selected local model</button></div> : null}
        {mpDiscovery.status && !mpDiscovery.ok && mpDiscovery.setup?.proposedModel ? <p>Next setup step after Larry approves downloads: install/start Ollama, then run <code>ollama pull qwen2.5:7b-instruct</code>. Proposed model download {mpDiscovery.setup.proposedModel.downloadSize}; license {mpDiscovery.setup.proposedModel.license}. {mpDiscovery.setup.proposedModel.hardware} {mpDiscovery.setup.proposedModel.approvalNeeded}</p> : null}
      </div> : null}
      {mpModelCheck ? <p role="status">MP model check: {mpModelCheck.status || "unknown"} — {mpModelCheck.detail || mpModelCheck.error || "No detail"}</p> : null}
    </div></section> : null}

    {tab === "import" ? <section><h2>Import and manual entry</h2>
      <div className="bd-grid">
        <form className="bd-form" onSubmit={addManual}>
          <h3>Add one record</h3>
          <Field label="Route"><select value={manual.type} onChange={(e) => setManual({ ...manual, type: e.target.value })}><option value="manual-url">Manual URL</option><option value="referral">Referral</option><option value="inbound">Inbound inquiry</option></select></Field>
          <Field label="Business name"><input value={manual.name} onChange={(e) => setManual({ ...manual, name: e.target.value })} /></Field>
          <Field label="Website"><input value={manual.website} onChange={(e) => setManual({ ...manual, website: e.target.value })} placeholder="business.example" /></Field>
          <Field label="Industry"><input value={manual.industry} onChange={(e) => setManual({ ...manual, industry: e.target.value })} /></Field>
          <Field label="Email"><input value={manual.email} onChange={(e) => setManual({ ...manual, email: e.target.value })} /></Field>
          <Field label="Phone"><input value={manual.phone} onChange={(e) => setManual({ ...manual, phone: e.target.value })} /></Field>
          {manual.type === "referral" ? <Field label="Referral partner"><input value={manual.referralPartner} onChange={(e) => setManual({ ...manual, referralPartner: e.target.value })} /></Field> : null}
          <Field label="Service area"><input value={manual.serviceArea} onChange={(e) => setManual({ ...manual, serviceArea: e.target.value })} /></Field>
          <button type="submit">Add record</button>
        </form>
        <form className="bd-form" onSubmit={addManualEvidence}>
          <h3>Add manual evidence</h3>
          <p className="bd-muted">Use screenshots, copied page text or owner reports when public retrieval is unavailable. This is labeled manual evidence; no crawl is claimed.</p>
          <Field label="Business"><select value={manualEvidence.organizationId} onChange={(e) => setManualEvidence({ ...manualEvidence, organizationId: e.target.value })}><option value="">Choose business</option>{state.organizations.map((org) => <option key={org.id} value={org.id}>{org.name} — {org.branch}</option>)}</select></Field>
          <Field label="Evidence type"><select value={manualEvidence.evidenceType} onChange={(e) => setManualEvidence({ ...manualEvidence, evidenceType: e.target.value })}><option value="owner-reported">Owner-reported</option><option value="observed">Observed by operator</option><option value="calculated">Calculated</option><option value="hypothetical">Hypothetical</option><option value="unavailable">Unavailable</option></select></Field>
          <Field label="Fact or unavailable note"><textarea value={manualEvidence.fact} onChange={(e) => setManualEvidence({ ...manualEvidence, fact: e.target.value })} rows={4} /></Field>
          <Field label="Possible implication"><textarea value={manualEvidence.implication} onChange={(e) => setManualEvidence({ ...manualEvidence, implication: e.target.value })} rows={3} /></Field>
          <Field label="Owner question"><input value={manualEvidence.ownerQuestion} onChange={(e) => setManualEvidence({ ...manualEvidence, ownerQuestion: e.target.value })} /></Field>
          <Field label="Confidence"><select value={manualEvidence.confidence} onChange={(e) => setManualEvidence({ ...manualEvidence, confidence: e.target.value })}><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></Field>
          <button type="submit">Add manual evidence</button>
        </form>
        <div className="bd-form"><h3>UTF-8 CSV import</h3><input aria-label="CSV file" type="file" accept=".csv,text/csv" onChange={(e) => e.target.files[0] && readCsv(e.target.files[0])} />
          {csv ? <div><h4>Mapping and preview</h4>{Object.keys(mapping).map((key) => <Field key={key} label={key}><select value={mapping[key]} onChange={(e) => setMapping({ ...mapping, [key]: e.target.value })}><option value="">Not imported</option>{csv.headers.map((h) => <option key={h} value={h}>{h}</option>)}</select></Field>)}
          <div className="bd-table-wrap"><table><thead><tr><th>Row</th><th>Business</th><th>Status</th></tr></thead><tbody>{csvPreview.map((row) => <tr key={row.rowNumber}><td>{row.rowNumber}</td><td>{row.name || "Missing"}</td><td>{row.errors.join("; ") || (row.duplicate ? "Duplicate review" : row.suppressed ? "Suppressed import" : "Ready")}</td></tr>)}</tbody></table></div>
          <button type="button" onClick={applyImport}>Import valid new rows</button></div> : <p className="bd-empty">Choose a CSV to map, preview and review duplicates before anything is imported.</p>}
          <h4>Import history</h4>{state.importBatches.map((batch) => <p key={batch.id}>{batch.fileName}: {batch.organizationIds.length} imported, {batch.skipped} skipped {batch.undone ? "(undone)" : <button type="button" className="secondary" onClick={() => undoImport(batch.id)}>Undo</button>}</p>)}
        </div>
      </div>
    </section> : null}

    {tab === "inbound" ? <section><h2>Staging inbound review request</h2>
      <form className="bd-form" onSubmit={submitInbound}>
        <p className="bd-muted">Staging form only. It creates a requested review; it does not send marketing, enroll the requester, or contact anyone. Privacy notice: the details are used to prepare and manage the requested review.</p>
        <input className="bd-honeypot" aria-label="Company URL" tabIndex="-1" autoComplete="off" value={inboundForm.companyUrl} onChange={(e) => setInboundForm({ ...inboundForm, companyUrl: e.target.value })} />
        <Field label="Your name"><input required value={inboundForm.name} onChange={(e) => setInboundForm({ ...inboundForm, name: e.target.value })} /></Field>
        <Field label="Business name"><input required value={inboundForm.business} onChange={(e) => setInboundForm({ ...inboundForm, business: e.target.value })} /></Field>
        <Field label="Service or decision"><input required value={inboundForm.service} onChange={(e) => setInboundForm({ ...inboundForm, service: e.target.value })} /></Field>
        <Field label="Website"><input value={inboundForm.website} onChange={(e) => setInboundForm({ ...inboundForm, website: e.target.value })} placeholder="business.example" /></Field>
        <Field label="Email"><input required type="email" value={inboundForm.email} onChange={(e) => setInboundForm({ ...inboundForm, email: e.target.value })} /></Field>
        <Field label="Main challenge"><textarea required rows={5} value={inboundForm.mainChallenge} onChange={(e) => setInboundForm({ ...inboundForm, mainChallenge: e.target.value })} /></Field>
        <label className="bd-check"><input type="checkbox" checked={inboundForm.marketingConsent} onChange={(e) => setInboundForm({ ...inboundForm, marketingConsent: e.target.checked })} /> Optional: I consent to occasional Smart Web Advisors marketing messages. This is separate from the review request.</label>
        <button type="submit">Submit staging request</button>
      </form>
    </section> : null}
  </main>;
}

function Results({ state }) {
  const outcomes = state.outcomes || [];
  const outreach = outreachFunnelMetrics(state);
  const won = outcomes.filter((o) => o.result === "won").length;
  const lost = outcomes.filter((o) => o.result === "lost").length;
  const open = outcomes.filter((o) => o.result === "open").length;
  const decided = won + lost;
  const winRate = decided ? `${Math.round((won / decided) * 100)}%` : "Unavailable";
  const counts = {
    businesses: state.organizations.length,
    interested: state.organizations.filter((o) => o.interested).length,
    reviews: state.assessments.length,
    approvals: state.approvals.length,
    suppressed: state.suppressions.length,
  };
  return <section><h2>Results</h2><div className="bd-metrics">
    {Object.entries(counts).map(([k, v]) => <div key={k}><strong>{v}</strong><span>{k}</span></div>)}
    <div><strong>{winRate}</strong><span>decided estimates won</span></div>
    <div><strong>{open}</strong><span>open estimates</span></div>
    <div><strong>{outreach.byStatus.delivered}</strong><span>simulated delivered</span></div>
    <div><strong>{outreach.replies}</strong><span>simulated replies</span></div>
    <div><strong>{outreach.bookings}</strong><span>simulated bookings</span></div>
  </div><p className="bd-muted">Demo activity is labeled demo and is not a production total. Sent, replied, booked and won remain separate. Simulated outreach funnel counts are demo-only: {outreach.messages} messages, {outreach.byStatus.queued} queued, {outreach.byStatus.failed} failed, {outreach.byStatus.unknown} unknown, {outreach.byStatus.suppressed} suppressed. No live sends exist.</p></section>;
}
