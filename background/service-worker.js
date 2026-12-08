const TRACKING_KEY = "trackingState";
const USAGE_KEY = "dailyUsage";
const HOURLY_USAGE_KEY = "hourlyUsage";
const LIMITS_KEY = "dailyLimits";
const VISIT_LIMITS_KEY = "dailyVisitLimits";
const VISITS_KEY = "dailyVisits";
const SCHEDULES_KEY = "blockingSchedules";
const FOCUS_DOMAINS_KEY = "focusDomains";
const FOCUS_SESSION_KEY = "focusSession";
const FOCUS_SESSIONS_KEY = "focusSessions";
const FOCUS_LIFETIME_KEY = "focusLifetimeStats";
const FOCUS_GOAL_KEY = "focusGoal";
const ALARM_NAME = "focus-flow-usage-sample";
const FOCUS_ALARM_NAME = "focus-flow-session-transition";
const MAX_SAMPLE_GAP_MS = 90_000;
const LIMIT_RULE_ID_START = 10_000;
const LIMIT_RULE_ID_END = 20_000;
const VISIT_RULE_ID_START = 20_000;
const VISIT_RULE_ID_END = 30_000;
const SCHEDULE_RULE_ID_START = 30_000;
const SCHEDULE_RULE_ID_END = 40_000;
const FOCUS_RULE_ID_START = 40_000;
const FOCUS_RULE_ID_END = 50_000;
let sampleQueue = Promise.resolve();

function dateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function siteFromUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

function domainMatches(host, policyDomain) {
  return host === policyDomain || host.endsWith(`.${policyDomain}`);
}

function usageForDomain(stats, domain) {
  return Object.entries(stats).reduce((total, [host, amount]) => {
    return domainMatches(host, domain) ? total + amount : total;
  }, 0);
}

async function getActiveSite() {
  const [windows, idleState] = await Promise.all([
    chrome.windows.getAll({ populate: true, windowTypes: ["normal"] }),
    chrome.idle.queryState(60)
  ]);

  if (idleState !== "active") return null;
  const focusedWindow = windows.find((window) => window.focused);
  if (!focusedWindow) return null;
  const activeTab = focusedWindow.tabs?.find((tab) => tab.active);
  return siteFromUrl(activeTab?.url);
}

function addUsageInterval(usage, domain, startMs, endMs) {
  let cursor = startMs;
  while (cursor < endMs) {
    const date = new Date(cursor);
    const nextDay = new Date(date);
    nextDay.setHours(24, 0, 0, 0);
    const segmentEnd = Math.min(endMs, nextDay.getTime());
    const seconds = Math.floor((segmentEnd - cursor) / 1000);
    if (seconds > 0) {
      const key = dateKey(date);
      usage[key] ??= {};
      usage[key][domain] = (usage[key][domain] ?? 0) + seconds;
    }
    cursor = segmentEnd;
  }
}

function addHourlyUsageInterval(hourlyUsage, domain, startMs, endMs) {
  let cursor = startMs;
  while (cursor < endMs) {
    const date = new Date(cursor);
    const nextHour = new Date(date);
    nextHour.setMinutes(60, 0, 0);
    const segmentEnd = Math.min(endMs, nextHour.getTime());
    const seconds = Math.floor((segmentEnd - cursor) / 1000);
    if (seconds > 0) {
      const day = dateKey(date);
      const hour = String(date.getHours());
      hourlyUsage[day] ??= {};
      hourlyUsage[day][hour] ??= {};
      hourlyUsage[day][hour][domain] = (hourlyUsage[day][hour][domain] ?? 0) + seconds;
    }
    cursor = segmentEnd;
  }
}

async function performSample({ reset = false } = {}) {
  const now = Date.now();
  const stored = await chrome.storage.local.get([TRACKING_KEY, USAGE_KEY, HOURLY_USAGE_KEY, VISITS_KEY]);
  const previous = stored[TRACKING_KEY];
  const usage = stored[USAGE_KEY] ?? {};
  const hourlyUsage = stored[HOURLY_USAGE_KEY] ?? {};
  const visits = stored[VISITS_KEY] ?? {};

  if (!reset && previous?.domain && Number.isFinite(previous.lastAt)) {
    const start = Math.max(previous.lastAt, now - MAX_SAMPLE_GAP_MS);
    if (start < now) {
      addUsageInterval(usage, previous.domain, start, now);
      addHourlyUsageInterval(hourlyUsage, previous.domain, start, now);
    }
  }

  const today = dateKey(new Date(now));
  for (const key of Object.keys(usage)) {
    if (key < today && key < dateKey(new Date(now - 30 * 24 * 60 * 60 * 1000))) {
      delete usage[key];
    }
  }
  for (const key of Object.keys(hourlyUsage)) {
    if (key < today && key < dateKey(new Date(now - 30 * 24 * 60 * 60 * 1000))) delete hourlyUsage[key];
  }
  for (const key of Object.keys(visits)) {
    if (key < today && key < dateKey(new Date(now - 30 * 24 * 60 * 60 * 1000))) delete visits[key];
  }

  const domain = await getActiveSite();
  await chrome.storage.local.set({
    [TRACKING_KEY]: { domain, lastAt: now },
    [USAGE_KEY]: usage,
    [HOURLY_USAGE_KEY]: hourlyUsage,
    [VISITS_KEY]: visits
  });
  await syncQuotaRules(usage, visits, now);
}

function dailyRule(domain, index) {
  return {
    id: LIMIT_RULE_ID_START + index,
    priority: 2,
    action: {
      type: "redirect",
      redirect: { extensionPath: `/blocked/blocked.html?reason=time&site=${encodeURIComponent(domain)}` }
    },
    condition: {
      urlFilter: `||${domain}`,
      resourceTypes: ["main_frame"]
    }
  };
}

async function syncTimeLimitRules(usage, now = Date.now()) {
  const stored = await chrome.storage.local.get(LIMITS_KEY);
  const limits = stored[LIMITS_KEY] && typeof stored[LIMITS_KEY] === "object" ? stored[LIMITS_KEY] : {};
  const todayUsage = usage[dateKey(new Date(now))] ?? {};
  const exceeded = Object.entries(limits)
    .filter(([domain, seconds]) => Number.isFinite(seconds) && usageForDomain(todayUsage, domain) >= seconds)
    .map(([domain]) => domain);
  const rules = exceeded.map(dailyRule);
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const existingLimitRules = existing.filter((rule) => rule.id >= LIMIT_RULE_ID_START && rule.id < LIMIT_RULE_ID_END);

  if (JSON.stringify(existingLimitRules) !== JSON.stringify(rules)) {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: existingLimitRules.map((rule) => rule.id),
      addRules: rules
    });
  }

  if (exceeded.length) {
    const exceededSet = new Set(exceeded);
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      const domain = siteFromUrl(tab.url);
      if (tab.id !== undefined && domain && [...exceededSet].some((blockedDomain) => domainMatches(domain, blockedDomain))) {
        await chrome.tabs.update(tab.id, {
          url: `${chrome.runtime.getURL("blocked/blocked.html")}?reason=time&site=${encodeURIComponent(domain)}`
        });
      }
    }
  }
}

async function syncVisitLimitRules(visits, now = Date.now()) {
  const stored = await chrome.storage.local.get(VISIT_LIMITS_KEY);
  const limits = stored[VISIT_LIMITS_KEY] && typeof stored[VISIT_LIMITS_KEY] === "object" ? stored[VISIT_LIMITS_KEY] : {};
  const todayVisits = visits[dateKey(new Date(now))] ?? {};
  const exceeded = Object.entries(limits)
    .filter(([domain, count]) => Number.isInteger(count) && usageForDomain(todayVisits, domain) >= count)
    .map(([domain]) => domain);
  const rules = exceeded.map((domain, index) => ({
    id: VISIT_RULE_ID_START + index,
    priority: 3,
    action: {
      type: "redirect",
      redirect: { extensionPath: `/blocked/blocked.html?reason=visits&site=${encodeURIComponent(domain)}` }
    },
    condition: {
      urlFilter: `||${domain}`,
      resourceTypes: ["main_frame"]
    }
  }));
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const current = existing.filter((rule) => rule.id >= VISIT_RULE_ID_START && rule.id < VISIT_RULE_ID_END);
  if (JSON.stringify(current) !== JSON.stringify(rules)) {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: current.map((rule) => rule.id),
      addRules: rules
    });
  }
}

function scheduleIsActive(schedule, date) {
  const currentMinutes = date.getHours() * 60 + date.getMinutes();
  const [startHour, startMinute] = schedule.start.split(":").map(Number);
  const [endHour, endMinute] = schedule.end.split(":").map(Number);
  const startMinutes = startHour * 60 + startMinute;
  const endMinutes = endHour * 60 + endMinute;
  const selectedDays = Array.isArray(schedule.days) ? schedule.days : [];

  if (startMinutes < endMinutes) {
    return selectedDays.includes(date.getDay()) && currentMinutes >= startMinutes && currentMinutes < endMinutes;
  }

  if (currentMinutes >= startMinutes) return selectedDays.includes(date.getDay());
  if (currentMinutes < endMinutes) return selectedDays.includes((date.getDay() + 6) % 7);
  return false;
}

async function syncScheduleRules(now = Date.now()) {
  const stored = await chrome.storage.local.get(SCHEDULES_KEY);
  const schedules = Array.isArray(stored[SCHEDULES_KEY]) ? stored[SCHEDULES_KEY] : [];
  const date = new Date(now);
  const active = schedules.filter((schedule) => scheduleIsActive(schedule, date));
  const rules = active.map((schedule, index) => ({
    id: SCHEDULE_RULE_ID_START + index,
    priority: 4,
    action: {
      type: "redirect",
      redirect: { extensionPath: `/blocked/blocked.html?reason=schedule&site=${encodeURIComponent(schedule.domain)}` }
    },
    condition: {
      urlFilter: `||${schedule.domain}`,
      resourceTypes: ["main_frame"]
    }
  }));
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const current = existing.filter((rule) => rule.id >= SCHEDULE_RULE_ID_START && rule.id < SCHEDULE_RULE_ID_END);
  if (JSON.stringify(current) !== JSON.stringify(rules)) {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: current.map((rule) => rule.id),
      addRules: rules
    });
  }

  if (active.length) {
    const blockedDomains = new Set(active.map((schedule) => schedule.domain));
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      const domain = siteFromUrl(tab.url);
      if (tab.id !== undefined && domain && [...blockedDomains].some((blockedDomain) => domainMatches(domain, blockedDomain))) {
        await chrome.tabs.update(tab.id, {
          url: `${chrome.runtime.getURL("blocked/blocked.html")}?reason=schedule&site=${encodeURIComponent(domain)}`
        });
      }
    }
  }
}

async function syncFocusRules(now = Date.now()) {
  const stored = await chrome.storage.local.get([FOCUS_DOMAINS_KEY, FOCUS_SESSION_KEY]);
  const domains = Array.isArray(stored[FOCUS_DOMAINS_KEY]) ? stored[FOCUS_DOMAINS_KEY] : [];
  const session = stored[FOCUS_SESSION_KEY];
  const active = session?.state === "focus" && session.endsAt > now ? domains : [];
  const rules = active.map((domain, index) => ({
    id: FOCUS_RULE_ID_START + index,
    priority: 5,
    action: {
      type: "redirect",
      redirect: { extensionPath: `/blocked/blocked.html?reason=focus&site=${encodeURIComponent(domain)}` }
    },
    condition: {
      urlFilter: `||${domain}`,
      resourceTypes: ["main_frame"]
    }
  }));
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const current = existing.filter((rule) => rule.id >= FOCUS_RULE_ID_START && rule.id < FOCUS_RULE_ID_END);
  if (JSON.stringify(current) !== JSON.stringify(rules)) {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: current.map((rule) => rule.id),
      addRules: rules
    });
  }

  if (active.length) {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      const domain = siteFromUrl(tab.url);
      if (tab.id !== undefined && domain && active.some((focusDomain) => domainMatches(domain, focusDomain))) {
        await chrome.tabs.update(tab.id, {
          url: `${chrome.runtime.getURL("blocked/blocked.html")}?reason=focus&site=${encodeURIComponent(domain)}`
        });
      }
    }
  }
}

async function syncQuotaRules(usage, visits, now = Date.now()) {
  await syncTimeLimitRules(usage, now);
  await syncVisitLimitRules(visits, now);
  await syncScheduleRules(now);
  await syncFocusRules(now);
}

async function handleFocusTransition() {
  const now = Date.now();
  const stored = await chrome.storage.local.get(FOCUS_SESSION_KEY);
  const session = stored[FOCUS_SESSION_KEY];
  if (!session || session.endsAt > now) return;

  let nextSession = null;
  if (session.state === "focus" && session.breakMinutes > 0) {
    const breakEndsAt = session.endsAt + session.breakMinutes * 60_000;
    await recordFocusSession(session, true, session.endsAt);
    if (breakEndsAt > now) {
      nextSession = {
        id: session.id,
        state: "break",
        startedAt: session.startedAt,
        plannedMinutes: session.plannedMinutes,
        endsAt: breakEndsAt,
        breakMinutes: 0
      };
    }
  } else if (session.state === "focus") {
    await recordFocusSession(session, true, session.endsAt);
  }
  await chrome.storage.local.set({ [FOCUS_SESSION_KEY]: nextSession });
  if (nextSession) {
    await chrome.alarms.create(FOCUS_ALARM_NAME, { when: nextSession.endsAt });
  } else {
    await chrome.alarms.clear(FOCUS_ALARM_NAME);
  }

  const data = await chrome.storage.local.get([USAGE_KEY, VISITS_KEY]);
  await syncQuotaRules(data[USAGE_KEY] ?? {}, data[VISITS_KEY] ?? {}, now);
}

async function recordFocusSession(session, completed, endedAt) {
  const stored = await chrome.storage.local.get([FOCUS_SESSIONS_KEY, FOCUS_LIFETIME_KEY]);
  const records = Array.isArray(stored[FOCUS_SESSIONS_KEY]) ? stored[FOCUS_SESSIONS_KEY] : [];
  const id = session.id || `focus-${session.startedAt || endedAt}`;
  if (records.some((record) => record.id === id)) return;
  const startedAt = Number.isFinite(session.startedAt)
    ? session.startedAt
    : endedAt - (session.plannedMinutes || 0) * 60_000;
  records.push({
    id,
    startedAt,
    endedAt,
    durationSeconds: Math.max(0, Math.floor((endedAt - startedAt) / 1000)),
    plannedMinutes: session.plannedMinutes || 0,
    completed
  });
  const lifetime = stored[FOCUS_LIFETIME_KEY] ?? {
    completedSessions: records.filter((record) => record.completed).length,
    completedSeconds: records.filter((record) => record.completed).reduce((total, record) => total + (record.durationSeconds ?? 0), 0)
  };
  if (completed) {
    lifetime.completedSessions += 1;
    lifetime.completedSeconds += Math.max(0, Math.floor((endedAt - startedAt) / 1000));
  }
  const retentionCutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
  await chrome.storage.local.set({
    [FOCUS_SESSIONS_KEY]: records.filter((record) => record.endedAt >= retentionCutoff).slice(-300),
    [FOCUS_LIFETIME_KEY]: lifetime
  });
}

async function stopFocusSession() {
  const now = Date.now();
  const stored = await chrome.storage.local.get(FOCUS_SESSION_KEY);
  const session = stored[FOCUS_SESSION_KEY];
  if (session?.state === "focus") {
    const completed = now >= session.endsAt;
    await recordFocusSession(session, completed, completed ? session.endsAt : now);
  }
  await chrome.alarms.clear(FOCUS_ALARM_NAME);
  await chrome.storage.local.set({ [FOCUS_SESSION_KEY]: null });
  const data = await chrome.storage.local.get([USAGE_KEY, VISITS_KEY]);
  await syncQuotaRules(data[USAGE_KEY] ?? {}, data[VISITS_KEY] ?? {}, now);
}

function sampleUsage(options) {
  sampleQueue = sampleQueue.then(
    () => performSample(options),
    () => performSample(options)
  );
  return sampleQueue;
}

function recordVisit(details) {
  if (details.frameId !== 0) return;
  const domain = siteFromUrl(details.url);
  if (!domain) return;

  sampleQueue = sampleQueue.then(async () => {
    const now = Date.now();
    const stored = await chrome.storage.local.get([USAGE_KEY, VISITS_KEY]);
    const visits = stored[VISITS_KEY] ?? {};
    const today = dateKey(new Date(now));
    visits[today] ??= {};
    visits[today][domain] = (visits[today][domain] ?? 0) + 1;
    for (const key of Object.keys(visits)) {
      if (key < today && key < dateKey(new Date(now - 30 * 24 * 60 * 60 * 1000))) delete visits[key];
    }
    await chrome.storage.local.set({ [VISITS_KEY]: visits });
    await syncQuotaRules(stored[USAGE_KEY] ?? {}, visits, now);
  }).catch(() => {});
}

function startUsageTracking() {
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1 });
  sampleUsage({ reset: true }).then(restoreFocusSession).catch(() => {});
}

async function restoreFocusSession() {
  const stored = await chrome.storage.local.get(FOCUS_SESSION_KEY);
  const session = stored[FOCUS_SESSION_KEY];
  if (!session) {
    await chrome.alarms.clear(FOCUS_ALARM_NAME);
    return;
  }
  if (session.endsAt <= Date.now()) {
    await handleFocusTransition();
    return;
  }
  await chrome.alarms.create(FOCUS_ALARM_NAME, { when: session.endsAt });
}

chrome.runtime.onInstalled.addListener(startUsageTracking);
chrome.runtime.onStartup.addListener(startUsageTracking);
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) sampleUsage().catch(() => {});
  if (alarm.name === FOCUS_ALARM_NAME) handleFocusTransition().catch(() => {});
});
chrome.tabs.onActivated.addListener(() => sampleUsage().catch(() => {}));
chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete") {
    recordVisit({ frameId: 0, url: tab.url });
    sampleUsage().catch(() => {});
  } else if (changeInfo.url) {
    sampleUsage().catch(() => {});
  }
});
chrome.windows.onFocusChanged.addListener(() => sampleUsage().catch(() => {}));
chrome.idle.onStateChanged.addListener(() => sampleUsage().catch(() => {}));
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "sync-quotas" && message?.type !== "end-focus-session") return false;
  sampleQueue = sampleQueue.then(async () => {
    if (message.type === "end-focus-session") {
      await stopFocusSession();
    } else {
      const stored = await chrome.storage.local.get([USAGE_KEY, VISITS_KEY]);
      await syncQuotaRules(stored[USAGE_KEY] ?? {}, stored[VISITS_KEY] ?? {});
    }
  });
  sampleQueue.then(() => sendResponse({ ok: true })).catch((error) => sendResponse({ error: error.message }));
  return true;
});
