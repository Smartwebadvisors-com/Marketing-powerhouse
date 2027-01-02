import { savedRunViewRows } from './BusinessDevelopment';

function row(name, historyStatus, score) {
  return { key: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, historyStatus, researchPriorityScore: score };
}

describe('M62 saved run expansion', () => {
  const run = {
    id: 'pdp_fixture',
    rows: [row('Lehigh Valley Home Maintenance & Services', 'new', 70), row('Hire a Husband, Inc.', 'new', 60), row("KROMER'S SERVICES", 'new', 60)],
    allRows: [
      row('DR HANDYMAN', 'seen', 70),
      row('FATHER & SON HANDYMAN SVC', 'seen', 70),
      row('Lehigh Handyman (Repair Wizards, LLC)', 'seen', 70),
      row('Lehigh Valley Home Maintenance & Services', 'new', 70),
      row('Hire a Husband, Inc.', 'new', 60),
      row("KROMER'S SERVICES", 'new', 60),
      row('VALLEY PROPERTY MAINTENANCE', 'new', 60),
      row('Ally Handyman Services, LLC', 'new', 55),
      row('Bitar Home Services', 'new', 55),
      row("Casey's Painting, LLC", 'new', 55),
    ],
    filters: { showNewOnly: true, excludeReviewed: true },
    filterSummary: { eligibleRows: 10, repeatedRows: 3 },
  };

  test('expanded new-only view shows every stored new eligible row in original order without touching history labels', () => {
    const view = savedRunViewRows(run, { expanded: true });
    expect(view.rows).toHaveLength(7);
    expect(view.rows.map((item) => item.name)).toEqual([
      'Lehigh Valley Home Maintenance & Services',
      'Hire a Husband, Inc.',
      "KROMER'S SERVICES",
      'VALLEY PROPERTY MAINTENANCE',
      'Ally Handyman Services, LLC',
      'Bitar Home Services',
      "Casey's Painting, LLC",
    ]);
    expect(view.rows.map((item) => item.historyStatus)).toEqual(Array(7).fill('new'));
    expect(run.rows).toHaveLength(3);
  });

  test('explicit repeat inclusion shows all stored eligible rows while reviewed exclusion remains active', () => {
    const reviewedRun = { ...run, allRows: [...run.allRows, row('Reviewed Example', 'human-reviewed', 50)], filterSummary: { eligibleRows: 11, repeatedRows: 3 } };
    const view = savedRunViewRows(reviewedRun, { expanded: true, includeRepeats: true });
    expect(view.rows.map((item) => item.name)).toContain('DR HANDYMAN');
    expect(view.rows).toHaveLength(10);
    expect(view.rows.some((item) => item.historyStatus === 'human-reviewed')).toBe(false);
  });

  test('legacy snapshots are not fabricated beyond capped rows', () => {
    const legacy = { id: 'pdp_legacy', rows: run.rows, filters: {}, filterSummary: { eligibleRows: 10 } };
    const view = savedRunViewRows(legacy, { expanded: true });
    expect(view.rows).toHaveLength(3);
    expect(view.legacyIncomplete).toBe(true);
  });

  test('expanded rows survive reload-style rerender and archived fixture state without changing capped history', () => {
    const archivedRun = { ...JSON.parse(JSON.stringify(run)), archivedAt: '2027-01-02T03:00:00.000Z' };
    const firstRender = savedRunViewRows(archivedRun, { expanded: true });
    const reloadRender = savedRunViewRows(JSON.parse(JSON.stringify(archivedRun)), { expanded: true });
    expect(firstRender.rows.map((item) => item.name)).toEqual(reloadRender.rows.map((item) => item.name));
    expect(reloadRender.rows).toHaveLength(7);
    expect(archivedRun.rows).toHaveLength(3);
    expect(archivedRun.allRows).toHaveLength(10);
  });
});
