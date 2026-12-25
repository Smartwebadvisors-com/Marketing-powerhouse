/**
 * @jest-environment node
 */
const zlib = require("zlib");
const { Readable, PassThrough } = require("stream");
const { assertPublicAuditUrl, isPublicIp, pinnedLookup, PublicHttpResponse, htmlToVisibleText } = require("../server/brandAudit");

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

  test("decodes compressed response bodies", async () => {
    const html = "<html><body>Compressed brand evidence</body></html>";
    const message = Readable.from([zlib.gzipSync(Buffer.from(html, "utf8"))]);
    message.statusCode = 200;
    message.statusMessage = "OK";
    message.headers = { "content-encoding": "gzip" };
    await expect(new PublicHttpResponse(message).text()).resolves.toBe(html);
  });

  test("preserves utf8 characters split across response chunks", async () => {
    const bytes = Buffer.from("Café — reliable roofing", "utf8");
    const splitAt = bytes.indexOf(Buffer.from("é", "utf8")[0]) + 1;
    const message = Readable.from([bytes.subarray(0, splitAt), bytes.subarray(splitAt)]);
    message.statusCode = 200;
    message.statusMessage = "OK";
    message.headers = {};
    await expect(new PublicHttpResponse(message).text()).resolves.toBe("Café — reliable roofing");
  });

  test("bounds decompressed response text in memory", async () => {
    const compressed = zlib.gzipSync(Buffer.alloc(200000, 65));
    const message = Readable.from([compressed]);
    message.statusCode = 200;
    message.statusMessage = "OK";
    message.headers = { "content-encoding": "gzip" };
    const text = await new PublicHttpResponse(message).text(10000);
    expect(text).toHaveLength(10000);
  });

  test("propagates compressed response source errors", async () => {
    const message = new PassThrough();
    message.statusCode = 200;
    message.statusMessage = "OK";
    message.headers = { "content-encoding": "gzip" };
    const response = new PublicHttpResponse(message);
    const reading = response.text();
    setImmediate(() => message.destroy(new Error("upstream disconnected")));
    await expect(reading).rejects.toThrow("upstream disconnected");
  });

  test("removes an unclosed trailing script from visible evidence", () => {
    const text = htmlToVisibleText("<html><body>Roofing in Bethlehem<script>var trackingKeyword = 'not visible copy'");
    expect(text).toBe("Roofing in Bethlehem");
    expect(text).not.toMatch(/trackingKeyword|not visible copy/);
  });

  test("preserves visible copy after commented or whitespace-closed scripts", () => {
    const commented = htmlToVisibleText("<div>Before</div><!-- <script>var hidden = true; --><div>After</div>");
    expect(commented).toBe("Before After");
    const whitespaceClosed = htmlToVisibleText("<div>Before</div><script>var hidden = true;</script ><div>After</div>");
    expect(whitespaceClosed).toBe("Before After");
  });
});
