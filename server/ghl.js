const express = require("express");
const crypto = require("node:crypto");
const { privatePilotEnabled } = require("./zeroAiPolicy");

const DEFAULT_GHL_BASE = "https://services.leadconnectorhq.com";
const GHL_API_VERSION = "2021-07-28";
const REQUIRED_SOCIAL_SCOPES = [
  "socialplanner/account.readonly",
  "socialplanner/post.readonly",
  "socialplanner/post.write",
];

function redactSecrets(text) {
  return String(text || "")
    .replace(/pit-[A-Za-z0-9._-]+/g, "pit-[REDACTED]")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, "$1[REDACTED]")
    .slice(0, 320);
}

function tokenMetadata(token, sourceLabel) {
  if (!token) {
    return {
      present: false,
      source: sourceLabel || "none",
      length: 0,
      isPitPrefix: false,
      sha256_12: null,
    };
  }
  return {
    present: true,
    source: sourceLabel || "env",
    length: token.length,
    isPitPrefix: token.startsWith("pit-"),
    sha256_12: crypto.createHash("sha256").update(token, "utf8").digest("hex").slice(0, 12),
  };
}

function ghlConfig() {
  // Prefer a dedicated sub-account PIT if configured; otherwise fall back to the agency PIT.
  const locationPit = (process.env.GHL_LOCATION_PIT || "").trim();
  const agencyPit = (process.env.GHL_PRIVATE_INTEGRATION_TOKEN || "").trim();
  const token = locationPit || agencyPit;
  const tokenSource = locationPit
    ? "GHL_LOCATION_PIT"
    : agencyPit
    ? "GHL_PRIVATE_INTEGRATION_TOKEN"
    : "none";
  return {
    apiBase: (process.env.GHL_API_BASE || DEFAULT_GHL_BASE).trim().replace(/\/+$/, ""),
    token,
    tokenSource,
    agencyToken: agencyPit,
    locationId: (process.env.GHL_LOCATION_ID || "").trim(),
    locationName: (process.env.GHL_LOCATION_NAME || "").trim(),
    companyId: (process.env.GHL_COMPANY_ID || "").trim(),
    userId: (process.env.GHL_USER_ID || "").trim(),
  };
}

function classifyGhlProbe(status, rawText) {
  if (status >= 200 && status < 300) return "authorized";
  const low = String(rawText || "").toLowerCase();
  if (status === 401 && low.includes("not authorized for this scope")) return "missing_scope";
  if (status === 401 && (low.includes("invalid jwt") || low.includes("unauthorized"))) return "invalid_token";
  if (status === 403) return "forbidden";
  if (status === 0) return "network_error";
  return `http_${status}`;
}

async function ghlRequest(cfg, method, endpointPath, body = null, timeoutMs = 15000, tokenOverride = null) {
  const bearer = tokenOverride || cfg.token;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${cfg.apiBase}${endpointPath}`, {
      method,
      headers: {
        Authorization: `Bearer ${bearer}`,
        Version: GHL_API_VERSION,
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
        "User-Agent": "MarketingPowerhouseGHL/1.0",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const raw = await res.text();
    let json = null;
    try { json = raw ? JSON.parse(raw) : null; } catch { json = null; }
    return { status: res.status, json, raw: redactSecrets(raw) };
  } catch (err) {
    return { status: 0, json: null, raw: redactSecrets(err.message || "network error") };
  } finally {
    clearTimeout(timer);
  }
}

function normalizeAccounts(json) {
  const list =
    (json && json.results && Array.isArray(json.results.accounts) && json.results.accounts) ||
    (json && Array.isArray(json.accounts) && json.accounts) ||
    (Array.isArray(json) && json) ||
    [];
  return list
    .map((a) => {
      const deleted = a.deleted === true;
      const isExpired = a.isExpired === true;
      const active = a.active !== false && !deleted && !isExpired;
      return {
        id: String(a.id || a._id || ""),
        name: String(a.name || a.title || a.accountName || a.platform || "Account"),
        platform: String(a.platform || a.type || "social").toLowerCase(),
        type: String(a.type || "").toLowerCase(),
        avatar: a.avatar || a.profilePic || "",
        active,
        isExpired,
        deleted,
      };
    })
    .filter((a) => a.id && !a.deleted);
}

function normalizePosts(json) {
  const list =
    (json && json.results && Array.isArray(json.results.posts) && json.results.posts) ||
    (json && Array.isArray(json.posts) && json.posts) ||
    (Array.isArray(json) && json) ||
    [];
  return list
    .filter((p) => p && typeof p === "object")
    .map((p) => ({
      id: String(p.id || p._id || ""),
      createdBy: String(p.createdBy || "").trim(),
      userId: String(p.userId || "").trim(),
      status: String(p.status || "").trim(),
      type: String(p.type || "").trim(),
      createdAt: p.createdAt || null,
    }));
}

function extractLatestPostUserId(posts) {
  for (const post of Array.isArray(posts) ? posts : []) {
    const candidate = String((post && (post.createdBy || post.userId)) || "").trim();
    if (candidate) return candidate;
  }
  return "";
}

function extractPlatforms(accounts, { includeInactive = false } = {}) {
  const seen = new Set();
  const out = [];
  for (const acc of Array.isArray(accounts) ? accounts : []) {
    if (acc && (includeInactive || acc.active !== false) && acc.platform) {
      const p = String(acc.platform).toLowerCase();
      if (!seen.has(p)) {
        seen.add(p);
        out.push(p);
      }
    }
  }
  return out;
}

function buildGhlPostPayload({
  summary,
  accountIds,
  media,
  scheduleDate,
  mode = "publish",
  userId = "",
  requireUserId = false,
}) {
  const cleanSummary = String(summary || "").trim();
  const cleanUserId = String(userId || "").trim();
  const ids = Array.isArray(accountIds)
    ? accountIds.map((x) => String(x || "").trim()).filter(Boolean)
    : [];
  const errors = [];
  if (!cleanSummary) errors.push("Post content (summary) is required.");
  if (ids.length === 0) errors.push("At least one GoHighLevel social accountId is required.");
  if (requireUserId && !cleanUserId) errors.push("A valid GoHighLevel userId is required.");

  const isSchedule = mode === "schedule" || Boolean(scheduleDate);
  let isoSchedule = null;
  if (isSchedule) {
    const parsed = new Date(scheduleDate);
    if (!scheduleDate || Number.isNaN(parsed.getTime())) {
      errors.push("A valid ISO scheduleDate is required when scheduling a post.");
    } else {
      isoSchedule = parsed.toISOString();
    }
  }

  const normalizedMedia = Array.isArray(media)
    ? media
        .map((m) => {
          if (typeof m === "string" && m.trim()) return { url: m.trim(), type: "image/png" };
          if (m && typeof m === "object" && m.url) {
            return {
              url: String(m.url).trim(),
              type: String(m.type || "image/png"),
              caption: m.caption ? String(m.caption) : undefined,
            };
          }
          return null;
        })
        .filter(Boolean)
    : [];

  const payload = {
    accountIds: ids,
    summary: cleanSummary,
    type: "post",
    status: isSchedule ? "scheduled" : "published",
    media: normalizedMedia,
    ...(isoSchedule ? { scheduleDate: isoSchedule } : {}),
    ...(cleanUserId ? { userId: cleanUserId } : {}),
  };

  return { valid: errors.length === 0, errors, payload };
}

let cachedStatus = null;
let cachedAt = 0;
const cachedUsers = new Map();
const STATUS_CACHE_MS = 60 * 1000;

async function resolveGhlUserId(cfg, locationId, { forceRefresh = false, posts = null, requestUserId = "" } = {}) {
  const explicit = String(requestUserId || "").trim();
  if (explicit) {
    return {
      userId: explicit,
      source: "request_override",
      userCount: null,
      check: { httpStatus: null, verdict: "request_override" },
    };
  }

  if (cfg.userId) {
    return {
      userId: cfg.userId,
      source: "env",
      userCount: null,
      check: { httpStatus: null, verdict: "env_override" },
    };
  }

  const loc = String(locationId || cfg.locationId || "").trim();
  if (!loc || !cfg.token) {
    return {
      userId: "",
      source: "none",
      userCount: 0,
      check: { httpStatus: 0, verdict: "missing_location" },
    };
  }

  const existing = cachedUsers.get(loc);
  if (!forceRefresh && existing && Date.now() - existing.at < STATUS_CACHE_MS) {
    return existing.value;
  }

  const usersRes = await ghlRequest(cfg, "GET", `/users/?locationId=${encodeURIComponent(loc)}`);
  const usersVerdict = classifyGhlProbe(usersRes.status, usersRes.raw);
  const rawUsers = usersRes.json && Array.isArray(usersRes.json.users) ? usersRes.json.users : [];
  const activeUsers = rawUsers.filter((u) => u && u.id && u.deleted !== true);
  const picked = activeUsers[0] || rawUsers.find((u) => u && u.id) || null;

  if (picked) {
    const result = {
      userId: String(picked.id),
      source: "dynamic_lookup",
      userCount: rawUsers.length,
      check: {
        httpStatus: usersRes.status,
        verdict: usersVerdict,
        userCount: rawUsers.length,
      },
    };
    cachedUsers.set(loc, { at: Date.now(), value: result });
    return result;
  }

  // Fallback: infer userId from latest existing Social Planner post's createdBy
  let postList = Array.isArray(posts) ? posts : null;
  if (!postList) {
    const postsRes = await ghlRequest(cfg, "POST", `/social-media-posting/${encodeURIComponent(loc)}/posts/list`, {
      limit: "5",
      skip: "0",
    });
    if (postsRes.status >= 200 && postsRes.status < 300) {
      postList = normalizePosts(postsRes.json);
    } else {
      postList = [];
    }
  }
  const inferred = extractLatestPostUserId(postList);
  const result = {
    userId: inferred,
    source: inferred ? "latest_post_createdBy" : "none",
    userCount: rawUsers.length,
    check: {
      httpStatus: usersRes.status,
      verdict: usersVerdict,
      userCount: rawUsers.length,
      ...(inferred ? { fallbackSource: "latest_post_createdBy" } : {}),
    },
  };
  cachedUsers.set(loc, { at: Date.now(), value: result });
  return result;
}

async function probeGhlStatus({ forceRefresh = false } = {}) {
  if (!forceRefresh && cachedStatus && Date.now() - cachedAt < STATUS_CACHE_MS) {
    return cachedStatus;
  }
  const cfg = ghlConfig();
  const tokMeta = tokenMetadata(cfg.token, cfg.tokenSource);

  if (!cfg.token) {
    const out = {
      configured: false,
      connected: false,
      canPublish: false,
      socialScopesAuthorized: false,
      status: "offline",
      token: tokMeta,
      locationId: cfg.locationId || null,
      locationName: cfg.locationName || null,
      companyId: cfg.companyId || null,
      userId: null,
      userIdSource: "none",
      platforms: [],
      expiredPlatforms: [],
      connectedPlatforms: [],
      accounts: [],
      missingScopes: REQUIRED_SOCIAL_SCOPES,
      limitedOptionalScopes: [],
      scopeDetails: {},
      checks: {},
      details: "No GoHighLevel Private Integration Token configured on the server.",
      recommendedAction: "Configure a GoHighLevel Sub-Account Private Integration Token with Social Planner scopes (socialplanner/account.readonly, socialplanner/post.readonly, socialplanner/post.write).",
      checkedAt: new Date().toISOString(),
    };
    cachedStatus = out;
    cachedAt = Date.now();
    return out;
  }

  const checks = {};
  let locationName = null;
  let companyId = cfg.companyId || null;

  // 1. Agency locations search (read-only; skipped when using dedicated sub-account PIT with locationId)
  if (cfg.tokenSource === "GHL_LOCATION_PIT" && cfg.locationId) {
    checks.agencyLocations = {
      httpStatus: null,
      verdict: "skipped_location_token",
    };
  } else {
    const agRes = await ghlRequest(cfg, "GET", "/locations/search?limit=1");
    checks.agencyLocations = {
      httpStatus: agRes.status,
      verdict: classifyGhlProbe(agRes.status, agRes.raw),
    };
  }

  // 2. Configured location ping (read-only). Missing scope on /locations/:id is non-fatal when Social Planner works.
  if (cfg.locationId) {
    const locRes = await ghlRequest(cfg, "GET", `/locations/${encodeURIComponent(cfg.locationId)}`);
    const locVerdict = classifyGhlProbe(locRes.status, locRes.raw);
    const locObj = locRes.json && locRes.json.location ? locRes.json.location : null;
    if (locObj) {
      locationName = locObj.name || null;
      companyId = locObj.companyId || companyId;
    }
    checks.locationPing = {
      httpStatus: locRes.status,
      verdict: locVerdict,
      locationName,
    };

    // Non-sensitive metadata fallback via configured agency PIT or GHL_LOCATION_NAME label
    if (!locationName && cfg.agencyToken && cfg.agencyToken !== cfg.token) {
      const agLocRes = await ghlRequest(
        cfg,
        "GET",
        `/locations/${encodeURIComponent(cfg.locationId)}`,
        null,
        10000,
        cfg.agencyToken
      );
      const agLocObj = agLocRes.json && agLocRes.json.location ? agLocRes.json.location : null;
      if (agLocObj && agLocObj.name) {
        locationName = agLocObj.name;
        companyId = agLocObj.companyId || companyId;
      }
      checks.locationMetadataFallback = {
        source: "agency_token",
        httpStatus: agLocRes.status,
        verdict: classifyGhlProbe(agLocRes.status, agLocRes.raw),
        locationName,
      };
    }
    if (!locationName && cfg.locationName) {
      locationName = cfg.locationName;
      checks.locationMetadataFallback = {
        source: "env_label",
        httpStatus: null,
        verdict: "configured_label",
        locationName,
      };
    }
  }

  // 3. Social Planner accounts & posts list (read-only scope check)
  let accounts = [];
  let posts = [];
  let userInfo = { userId: cfg.userId || "", source: cfg.userId ? "env" : "none", userCount: null, check: null };
  if (cfg.locationId) {
    const accRes = await ghlRequest(cfg, "GET", `/social-media-posting/${encodeURIComponent(cfg.locationId)}/accounts`);
    checks.socialAccounts = {
      httpStatus: accRes.status,
      verdict: classifyGhlProbe(accRes.status, accRes.raw),
      detail: accRes.status >= 400 ? redactSecrets((accRes.json && accRes.json.message) || accRes.raw) : "authorized",
    };
    if (accRes.status >= 200 && accRes.status < 300) {
      accounts = normalizeAccounts(accRes.json);
    }

    const postsRes = await ghlRequest(cfg, "POST", `/social-media-posting/${encodeURIComponent(cfg.locationId)}/posts/list`, {
      limit: "5",
      skip: "0",
    });
    checks.socialPostsRead = {
      httpStatus: postsRes.status,
      verdict: classifyGhlProbe(postsRes.status, postsRes.raw),
      detail: postsRes.status >= 400 ? redactSecrets((postsRes.json && postsRes.json.message) || postsRes.raw) : "authorized",
    };
    if (postsRes.status >= 200 && postsRes.status < 300) {
      posts = normalizePosts(postsRes.json);
    }

    userInfo = await resolveGhlUserId(cfg, cfg.locationId, { forceRefresh, posts });
    checks.locationUsers = userInfo.check;
  }

  const activeAccounts = accounts.filter((a) => a.active);
  const expiredAccounts = accounts.filter((a) => !a.active && a.isExpired);
  const platforms = extractPlatforms(activeAccounts);
  const connectedPlatforms = extractPlatforms(accounts, { includeInactive: true });
  const expiredPlatforms = extractPlatforms(expiredAccounts, { includeInactive: true }).filter(
    (p) => !platforms.includes(p)
  );

  const socialAccountsOk = Boolean(checks.socialAccounts && checks.socialAccounts.verdict === "authorized");
  const socialPostsOk = Boolean(checks.socialPostsRead && checks.socialPostsRead.verdict === "authorized");
  const socialOk = socialAccountsOk && socialPostsOk;
  const locationOrAgencyOk =
    (checks.locationPing && checks.locationPing.verdict === "authorized") ||
    (checks.agencyLocations && checks.agencyLocations.verdict === "authorized") ||
    (checks.locationMetadataFallback && checks.locationMetadataFallback.verdict === "authorized");

  const limitedOptionalScopes = [];
  if (checks.locationPing && checks.locationPing.verdict === "missing_scope") {
    limitedOptionalScopes.push("locations.readonly");
  }
  if (checks.locationUsers && checks.locationUsers.verdict === "missing_scope") {
    limitedOptionalScopes.push("users.readonly");
  }

  const scopeDetails = {
    social_accounts_read: checks.socialAccounts ? checks.socialAccounts.verdict : "not_checked",
    social_posts_read: checks.socialPostsRead ? checks.socialPostsRead.verdict : "not_checked",
    location_read: checks.locationPing ? checks.locationPing.verdict : "not_checked",
    users_read: checks.locationUsers ? checks.locationUsers.verdict : "not_checked",
  };

  let status = "offline";
  let details = "GoHighLevel token could not be verified.";
  let missingScopes = [];
  let recommendedAction = "";

  if (socialOk) {
    status = "connected";
    const locLabel = locationName || cfg.locationId || "Sub-Account";
    const platformSummary = platforms.length ? ` (${platforms.join(", ")})` : "";
    const expiredSummary = expiredPlatforms.length ? `; ${expiredPlatforms.join(", ")} expired` : "";
    details = `GHL Connected — ${locLabel} · ${activeAccounts.length} active of ${accounts.length} linked social account${accounts.length === 1 ? "" : "s"}${platformSummary}${expiredSummary}.`;
    if (activeAccounts.length === 0) {
      recommendedAction = "Connect or reconnect at least one active social media profile in GoHighLevel Social Planner for this sub-account to publish.";
    } else if (!userInfo.userId) {
      recommendedAction = "Set GHL_USER_ID or enable users.readonly scope so Social Planner publish payloads include a valid userId.";
    } else if (expiredPlatforms.length > 0) {
      recommendedAction = `Reconnect expired ${expiredPlatforms.join(", ")} accounts in GoHighLevel Social Planner if you need to publish to them.`;
    }
  } else if (locationOrAgencyOk) {
    status = "scope_limited";
    missingScopes = REQUIRED_SOCIAL_SCOPES;
    details = `GHL Agency API verified${locationName ? ` (${locationName})` : ""}, but Social Planner endpoints returned HTTP ${checks.socialAccounts ? checks.socialAccounts.httpStatus : 401} (not authorized for this scope).`;
    recommendedAction = "Create a Sub-Account Private Integration Token in GoHighLevel with scopes socialplanner/account.readonly, socialplanner/post.readonly, and socialplanner/post.write, and set GHL_LOCATION_PIT on the server (preserving the Agency token). Use GHL CSV export in the meantime.";
  } else {
    status = "offline";
    missingScopes = REQUIRED_SOCIAL_SCOPES;
    details = `GoHighLevel verification failed (social accounts HTTP ${checks.socialAccounts ? checks.socialAccounts.httpStatus : 0}, location HTTP ${checks.locationPing ? checks.locationPing.httpStatus : 0}).`;
  }

  const out = {
    configured: true,
    connected: status === "connected",
    canPublish: Boolean(socialOk && activeAccounts.length > 0 && userInfo.userId),
    socialScopesAuthorized: Boolean(socialOk),
    status,
    apiBase: cfg.apiBase,
    apiVersion: GHL_API_VERSION,
    token: tokMeta,
    locationId: cfg.locationId || null,
    locationName,
    companyId,
    userId: userInfo.userId || null,
    userIdSource: userInfo.source,
    platforms,
    expiredPlatforms,
    connectedPlatforms,
    activeAccountCount: activeAccounts.length,
    expiredAccountCount: expiredAccounts.length,
    totalAccountCount: accounts.length,
    accounts,
    missingScopes,
    limitedOptionalScopes,
    scopeDetails,
    checks,
    details,
    recommendedAction,
    csvFallbackAvailable: true,
    checkedAt: new Date().toISOString(),
  };
  cachedStatus = out;
  cachedAt = Date.now();
  return out;
}

function clearGhlStatusCache() {
  cachedStatus = null;
  cachedAt = 0;
  cachedUsers.clear();
}

function mountGhl(app) {
  app.get("/api/ghl/status", async (req, res) => {
    const forceRefresh = req.query.refresh === "1" || req.query.refresh === "true";
    const status = await probeGhlStatus({ forceRefresh });
    res.status(200).json(status);
  });

  app.get("/api/ghl/accounts", async (req, res) => {
    const status = await probeGhlStatus({ forceRefresh: req.query.refresh === "1" });
    if (!status.socialScopesAuthorized) {
      res.status(403).json({
        error: status.details,
        status: status.status,
        missingScopes: status.missingScopes,
        locationId: status.locationId,
        locationName: status.locationName,
        platforms: [],
        expiredPlatforms: [],
        connectedPlatforms: [],
        accounts: [],
      });
      return;
    }
    res.status(200).json({
      locationId: status.locationId,
      locationName: status.locationName,
      companyId: status.companyId,
      platforms: status.platforms,
      expiredPlatforms: status.expiredPlatforms,
      connectedPlatforms: status.connectedPlatforms,
      activeAccountCount: status.activeAccountCount,
      expiredAccountCount: status.expiredAccountCount,
      totalAccountCount: status.totalAccountCount,
      userId: status.userId,
      userIdSource: status.userIdSource,
      accounts: status.accounts,
    });
  });

  async function handlePost(req, res, mode) {
    const cfg = ghlConfig();
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const dryRun = Boolean(body.dryRun);
    const locationId = String(body.locationId || cfg.locationId || "").trim();

    if (!locationId) {
      res.status(400).json({ error: "GHL locationId is not configured." });
      return;
    }

    const pilotDryRun = privatePilotEnabled() && dryRun;
    const status = pilotDryRun
      ? {
        status: "pilot-dry-run-local-validation",
        details: "Private pilot dry-run validates payload shape locally without contacting GoHighLevel.",
        accounts: [],
        socialScopesAuthorized: false,
        missingScopes: [],
        locationId,
        locationName: "not probed in private pilot",
        userId: "",
        userIdSource: "none",
      }
      : await probeGhlStatus();
    const allAccounts = Array.isArray(status.accounts) ? status.accounts : [];
    const activeAccounts = allAccounts.filter((a) => a.active);
    const expiredMap = new Map(allAccounts.filter((a) => !a.active).map((a) => [a.id, a]));

    // User ID resolution order: explicit request override (testing) -> GHL_USER_ID -> /users/?locationId -> latest post createdBy
    let effectiveUserId = "";
    let effectiveUserIdSource = "none";
    const requestUserId = String(body.userId || "").trim();
    if (requestUserId) {
      effectiveUserId = requestUserId;
      effectiveUserIdSource = "request_override";
    } else if (locationId === status.locationId && status.userId) {
      effectiveUserId = status.userId;
      effectiveUserIdSource = status.userIdSource || "env";
    } else if (!pilotDryRun) {
      const resolved = await resolveGhlUserId(cfg, locationId);
      effectiveUserId = resolved.userId || "";
      effectiveUserIdSource = resolved.source || "none";
    } else if (cfg.userId) {
      effectiveUserId = cfg.userId;
      effectiveUserIdSource = "env";
    }

    const built = buildGhlPostPayload({
      summary: body.summary || body.text || "",
      accountIds: body.accountIds,
      media: body.media,
      scheduleDate: body.scheduleDate,
      mode,
      userId: effectiveUserId,
      requireUserId: Boolean(status.socialScopesAuthorized),
    });

    if (!built.valid) {
      res.status(400).json({
        error: built.errors.join(" "),
        errors: built.errors,
        payload: built.payload,
      });
      return;
    }

    if (status.socialScopesAuthorized && allAccounts.length > 0) {
      const activeMap = new Map(activeAccounts.map((a) => [a.id, a]));
      const expiredSelected = built.payload.accountIds.filter((id) => expiredMap.has(id));
      if (expiredSelected.length > 0) {
        res.status(400).json({
          error: "One or more selected GoHighLevel social accounts are expired and must be reconnected in GHL before publishing.",
          expiredAccountIds: expiredSelected,
          availableAccountIds: activeAccounts.map((a) => ({ id: a.id, name: a.name, platform: a.platform })),
        });
        return;
      }
      const invalidIds = built.payload.accountIds.filter((id) => id.startsWith("dryrun-") || !activeMap.has(id));
      if (invalidIds.length > 0) {
        res.status(400).json({
          error: "Select one or more real connected GoHighLevel social accounts (placeholder or unknown account IDs are not allowed).",
          invalidAccountIds: invalidIds,
          availableAccountIds: activeAccounts.map((a) => ({ id: a.id, name: a.name, platform: a.platform })),
        });
        return;
      }
    }

    const endpoint = `${cfg.apiBase}/social-media-posting/${encodeURIComponent(locationId)}/posts`;
    const activeById = new Map(activeAccounts.map((a) => [a.id, a]));
    const selectedAccountDetails = built.payload.accountIds
      .map((id) => activeById.get(id))
      .filter(Boolean)
      .map((a) => ({ id: a.id, name: a.name, platform: a.platform, type: a.type }));

    if (dryRun) {
      res.status(200).json({
        ok: true,
        dryRun: true,
        mode,
        endpoint,
        apiVersion: GHL_API_VERSION,
        locationId,
        locationName: status.locationName,
        ghlStatus: status.status,
        socialScopesAuthorized: status.socialScopesAuthorized,
        userIdSource: effectiveUserIdSource,
        missingScopes: status.missingScopes,
        selectedAccounts: selectedAccountDetails,
        payload: built.payload,
        note: status.socialScopesAuthorized
          ? "Dry-run payload validated locally against connected GHL accounts. Live posting was not executed."
          : pilotDryRun
            ? "Private pilot dry-run payload validated locally with zero GoHighLevel network calls. Live posting was not executed."
            : "Dry-run payload validated locally. Live publishing requires a Sub-Account PIT with Social Planner write scope.",
      });
      return;
    }

    if (!status.socialScopesAuthorized) {
      res.status(403).json({
        error: status.details,
        status: status.status,
        missingScopes: status.missingScopes,
        recommendedAction: status.recommendedAction,
        csvFallbackAvailable: true,
        validatedPayload: built.payload,
      });
      return;
    }

    const upstream = await ghlRequest(
      cfg,
      "POST",
      `/social-media-posting/${encodeURIComponent(locationId)}/posts`,
      built.payload,
      25000
    );
    if (upstream.status >= 200 && upstream.status < 300) {
      res.status(200).json({
        ok: true,
        mode,
        locationId,
        result: upstream.json || { status: upstream.status },
      });
      return;
    }
    res.status(upstream.status || 502).json({
      error: (upstream.json && upstream.json.message) || upstream.raw || `GoHighLevel returned HTTP ${upstream.status}`,
      httpStatus: upstream.status,
    });
  }

  app.post("/api/ghl/publish", express.json({ limit: "1mb" }), (req, res) => handlePost(req, res, "publish"));
  app.post("/api/ghl/schedule", express.json({ limit: "1mb" }), (req, res) => handlePost(req, res, "schedule"));
}

module.exports = {
  mountGhl,
  ghlConfig,
  probeGhlStatus,
  resolveGhlUserId,
  normalizeAccounts,
  normalizePosts,
  extractLatestPostUserId,
  extractPlatforms,
  buildGhlPostPayload,
  classifyGhlProbe,
  clearGhlStatusCache,
  REQUIRED_SOCIAL_SCOPES,
};
