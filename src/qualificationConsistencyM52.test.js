import { seedDemoState, scoreOrganization, recommendedNext, makeDraft } from "./bizdevLogic";
import { createOutreachSequence, recordOutreachEvent } from "./bizdevOutreach";
import { dailyPriorities, fictionalDiscoverySources, runFictionalDiscovery, reconcileObsoleteTasks } from "./bizdevWorkflow";

const NOW = "2026-02-05T12:00:00.000Z";

function importPilotRow(state, key, now = NOW) {
  const source = fictionalDiscoverySources().find((item) => item.id === "fixture-three-business-pilot");
  runFictionalDiscovery(state, [source.id], now, [key]);
  return state.organizations.find((item) => item.sourceNote === `fictional pilot pattern ${key.includes("keystone") ? "P-1" : key.includes("steady") ? "P-2" : "P-3"}`) || state.organizations.find((item) => item.name.toLowerCase().includes(key.split("-")[0]));
}

test("handyman pilot rows keep the same supported-opportunity review decision after import without treating the score as buyer intent", () => {
  const state = seedDemoState();
  state.setupComplete = false;
  state.setup.industries = [];
  state.setup.territory = "";
  ["keystone-detail-services", "steady-home-maintenance", "small-fix-remodeling"].forEach((key) => importPilotRow(state, key));
  const pilotIds = state.organizations.filter((item) => ["Keystone Detail Services", "Steady Home Maintenance", "Small Fix Remodeling"].includes(item.name)).map((item) => item.id);
  state.contacts = state.contacts.filter((item) => !pilotIds.includes(item.organizationId));
  state.evidence = state.evidence.map((item) => pilotIds.includes(item.organizationId) ? { ...item, confidence: "medium" } : item);
  ["Keystone Detail Services", "Steady Home Maintenance", "Small Fix Remodeling"].forEach((name) => {
    const org = state.organizations.find((item) => item.name === name);
    const score = scoreOrganization(state, org);
    const next = recommendedNext(state, org, NOW);
    expect(score.total).toBeLessThan(60);
    expect(score.evidenceSufficiency).toBe("supported-opportunity");
    expect(next.nextActionKey).toBe("review-opportunity");
    expect(next.contactQualifiesBuyer).toBe(false);
    expect(next.scoreQualifiesBuyer).toBe(false);
    expect(next.buyerIntent).not.toBe("verified");
    expect(score.note).toMatch(/not sales qualification/i);
  });
});

test("reply stops obsolete draft and follow-up tasks while requested review remains separate", () => {
  const state = seedDemoState();
  const org = state.organizations.find((item) => item.id === "solidrockcontracting");
  const withSequence = createOutreachSequence(state, org.id, NOW);
  const approved = { ...withSequence.outreachMessages.find((message) => message.step === 1), status: "approved" };
  withSequence.outreachMessages = withSequence.outreachMessages.map((message) => message.id === approved.id ? approved : message);
  const replied = recordOutreachEvent(withSequence, { organizationId: org.id, messageId: approved.id, type: "reply", detail: "Please send the complimentary review" }, NOW);
  const reconciled = reconcileObsoleteTasks(replied, NOW);
  expect(reconciled.tasks.find((task) => task.id === "task_solid")?.status).toBe("cancelled");
  expect(reconciled.tasks.filter((task) => task.organizationId === org.id && task.status === "cancelled").every((task) => /reply/i.test(`${task.cancellationReason || ""} ${task.note || ""}`))).toBe(true);
  const today = dailyPriorities(reconciled, NOW);
  expect(today.filter((item) => item.organizationId === org.id && item.type === "due-task")).toHaveLength(0);
  expect(today.some((item) => item.organizationId === org.id && item.type === "requested-review")).toBe(true);
  expect(reconciled.organizations.find((item) => item.id === "solidrockcontracting-east")?.branch).toBe("East Branch");
});

test("generic replies stop outreach without becoming explicit review requests", () => {
  const state = seedDemoState();
  const org = state.organizations.find((item) => item.id === "solidrockcontracting");
  const withSequence = createOutreachSequence(state, org.id, NOW);
  const replied = recordOutreachEvent(withSequence, { organizationId: org.id, type: "reply", detail: "Thanks, I saw this." }, NOW);
  const updated = replied.organizations.find((item) => item.id === org.id);
  expect(updated.interested).toBe(true);
  expect(updated.reviewRequested).toBe(false);
  expect(replied.tasks.some((task) => task.organizationId === org.id && task.kind === "reply-triage" && task.status === "open")).toBe(true);
  expect(dailyPriorities(replied, NOW).some((item) => item.organizationId === org.id && item.type === "reply-triage")).toBe(true);
  expect(dailyPriorities(replied, NOW).some((item) => item.organizationId === org.id && item.type === "requested-review")).toBe(false);
});

test("supervised copy uses first-person Larry voice without internal simulation wording and preserves opt-out instructions", () => {
  const state = seedDemoState();
  const org = state.organizations.find((item) => item.id === "solidrockcontracting");
  const created = createOutreachSequence(state, org.id, NOW);
  created.outreachMessages.forEach((message) => {
    expect(message.body).not.toMatch(/\bLarry (reviewed|will|does|can|would)\b|simulated|simulation|internal/i);
    expect(message.body).toMatch(/reply “no” or “unsubscribe” and I will stop/i);
  });
  const warm = makeDraft(state.organizations.find((item) => item.id === "cedarhilladvisors"), state.evidence.find((item) => item.organizationId === "cedarhilladvisors"), "warm");
  expect(warm.body).toMatch(/not a cold pitch/i);
  expect(warm.body.replace(/not a cold pitch/ig, "")).not.toMatch(/\bLarry (can|will|would)\b|cold pitch|simulated/i);
});
