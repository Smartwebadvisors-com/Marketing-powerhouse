/**
 * @jest-environment node
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { archiveReplacedDeliverables, syncCalendarEntries } = require("../server/campaigns");

describe("campaign deliverable regeneration history", () => {
  test("archives reviewed, edited, and published records replaced by regeneration", () => {
    const campaign = {
      deliverables: [
        { id: "published-1", content: "published old post", reviewStatus: "published", publishedAt: "2026-01-01T00:00:00Z", ghlResult: { mode: "publish" } },
        { id: "approved-edit", content: "approved edited post", reviewStatus: "approved", editedAt: "2026-01-02T00:00:00Z" },
        { id: "draft-only", content: "unreviewed draft" },
      ],
    };

    archiveReplacedDeliverables(campaign, "2026-01-03T00:00:00Z");

    expect(campaign.deliverableHistory).toHaveLength(2);
    expect(campaign.deliverableHistory.map((d) => d.id)).toEqual(["published-1", "approved-edit"]);
    expect(campaign.deliverableHistory[0].ghlResult).toEqual({ mode: "publish" });
    expect(campaign.deliverableHistory[0].supersededAt).toBe("2026-01-03T00:00:00Z");

    archiveReplacedDeliverables(campaign, "2026-01-04T00:00:00Z");
    expect(campaign.deliverableHistory).toHaveLength(2);
  });
});

describe("campaign calendar deletion markers", () => {
  const originalData = process.env.STUDIO_DATA_PATH;
  let dataFile;

  beforeEach(() => {
    dataFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mp-campaign-calendar-")), "studio.json");
    process.env.STUDIO_DATA_PATH = dataFile;
  });

  afterEach(() => {
    if (originalData === undefined) delete process.env.STUDIO_DATA_PATH;
    else process.env.STUDIO_DATA_PATH = originalData;
  });

  test("sync does not resurrect the same deleted entry but allows a changed planned post", () => {
    const campaign = {
      id: "camp1",
      name: "Launch",
      plannedPosts: [{ platform: "facebook", scheduledAt: "2026-01-01T14:00:00Z", pillar: "value education" }],
      deliverables: [],
    };
    fs.writeFileSync(dataFile, JSON.stringify({ calendar: [] }));
    syncCalendarEntries(campaign);
    const firstStudio = JSON.parse(fs.readFileSync(dataFile, "utf8"));
    expect(firstStudio.calendar).toHaveLength(1);
    const key = firstStudio.calendar[0]._campaignEntryKey;
    expect(key).toBeTruthy();

    fs.writeFileSync(dataFile, JSON.stringify({ calendar: [], deletedCampaignCalendarEntryKeys: [key] }));
    syncCalendarEntries(campaign);
    expect(JSON.parse(fs.readFileSync(dataFile, "utf8")).calendar).toHaveLength(0);

    campaign.plannedPosts[0].scheduledAt = "2026-01-02T14:00:00Z";
    syncCalendarEntries(campaign);
    expect(JSON.parse(fs.readFileSync(dataFile, "utf8")).calendar).toHaveLength(1);
  });
});
