/**
 * @jest-environment node
 */
const { archiveReplacedDeliverables } = require("../server/campaigns");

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
