const EXPECTED_RELEASE_URL = "https://larry-powerhouse.p2psites.com/";
const EXPECTED_RELEASE_HOST = "larry-powerhouse.p2psites.com";
const FORBIDDEN_HOST_PARTS = ["hostinger", "marketingpowerhouse.com"];

function validateReleaseTarget(env = process.env) {
  const raw = String(env.MP_RELEASE_TARGET_URL || env.MP_DEPLOY_TARGET_URL || "").trim();
  if (!raw) {
    return {
      ok: true,
      configured: false,
      mode: "review-build-only",
      expectedReleaseUrl: EXPECTED_RELEASE_URL,
      detail: "No release target is configured. This build is not authorized for publishing.",
    };
  }
  let url;
  try {
    url = new URL(raw);
  } catch (error) {
    return { ok: false, configured: true, error: "release-target-invalid-url", detail: "Release target is not a valid URL.", expectedReleaseUrl: EXPECTED_RELEASE_URL };
  }
  const host = url.hostname.toLowerCase();
  const forbidden = FORBIDDEN_HOST_PARTS.find((part) => host.includes(part));
  if (forbidden) {
    return { ok: false, configured: true, error: "forbidden-release-host", detail: `Release target host ${host} matches forbidden host marker ${forbidden}; publishing is blocked.`, expectedReleaseUrl: EXPECTED_RELEASE_URL };
  }
  if (url.protocol !== "https:" || host !== EXPECTED_RELEASE_HOST || (url.pathname !== "/" && url.pathname !== "")) {
    return { ok: false, configured: true, error: "unexpected-release-target", detail: `Release target must be exactly ${EXPECTED_RELEASE_URL}; observed ${url.href}. Publishing is blocked.`, expectedReleaseUrl: EXPECTED_RELEASE_URL };
  }
  return { ok: true, configured: true, releaseTarget: EXPECTED_RELEASE_URL, expectedReleaseUrl: EXPECTED_RELEASE_URL, detail: "Release target matches the Larry Fleet application exactly; this check does not publish or deploy." };
}

module.exports = {
  EXPECTED_RELEASE_URL,
  EXPECTED_RELEASE_HOST,
  validateReleaseTarget,
};
