/**
 * @jest-environment node
 */
const { assertPublicAuditUrl, isPublicIp, pinnedLookup } = require("../server/brandAudit");

describe("brand audit public URL guard", () => {
  test("classifies private, loopback, and non-routable addresses as blocked", () => {
    for (const ip of [
      "127.0.0.1",
      "10.1.2.3",
      "172.16.0.1",
      "192.168.1.10",
      "169.254.1.1",
      "100.64.0.1",
      "198.51.100.20",
      "203.0.113.5",
      "192.0.0.9",
      "192.0.2.10",
      "::1",
      "fc00::1",
      "fe80::1",
      "::ffff:192.168.0.1",
    ]) {
      expect(isPublicIp(ip)).toBe(false);
    }
    expect(isPublicIp("8.8.8.8")).toBe(true);
    expect(isPublicIp("192.0.78.9")).toBe(true);
    expect(isPublicIp("2001:4860:4860::8888")).toBe(true);
  });

  test("rejects loopback and credential-bearing audit URLs", async () => {
    for (const url of [
      "http://127.0.0.1/",
      "https://localhost/",
      "ftp://example.com/",
      "https://user:pass@example.com/",
    ]) {
      await expect(assertPublicAuditUrl(url)).rejects.toThrow(/public http\(s\) websites/);
    }
    await expect(assertPublicAuditUrl("http://8.8.8.8/")).resolves.toBeTruthy();
  });

  test("pinned lookup reuses the validated public address instead of resolving again", (done) => {
    const lookup = pinnedLookup([{ address: "192.0.78.9", family: 4 }]);
    lookup("example.com", {}, (err, address, family) => {
      expect(err).toBeNull();
      expect(address).toBe("192.0.78.9");
      expect(family).toBe(4);
      done();
    });
  });
});
