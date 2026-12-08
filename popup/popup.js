const STORAGE_KEY = "blockedDomains";
const LIMITS_KEY = "dailyLimits";
const VISIT_LIMITS_KEY = "dailyVisitLimits";
const VISITS_KEY = "dailyVisits";
const SCHEDULES_KEY = "blockingSchedules";
const FOCUS_DOMAINS_KEY = "focusDomains";
const FOCUS_SESSION_KEY = "focusSession";
const FOCUS_SESSIONS_KEY = "focusSessions";
const FOCUS_GOAL_KEY = "focusGoal";
const FOCUS_LIFETIME_KEY = "focusLifetimeStats";
const CLOUD_SYNC_KEY = "cloudSync";
const SYNC_DEVICE_KEY = "syncDeviceId";
const RULE_ID_START = 1;
const LIMIT_RULE_ID_START = 10_000;

const form = document.querySelector("#add-form");
const input = document.querySelector("#domain-input");
const list = document.querySelector("#domain-list");
const count = document.querySelector("#site-count");
const emptyState = document.querySelector("#empty-state");
const status = document.querySelector("#status");
const addButton = form.querySelector("button[type='submit']");
const usageList = document.querySelector("#usage-list");
const usageTotal = document.querySelector("#usage-total");
const usageEmpty = document.querySelector("#usage-empty");
const visitList = document.querySelector("#visit-list");
const visitTotal = document.querySelector("#visit-total");
const visitEmpty = document.querySelector("#visit-empty");
const limitForm = document.querySelector("#limit-form");
const limitDomainInput = document.querySelector("#limit-domain");
const limitMinutesInput = document.querySelector("#limit-minutes");
const limitAddButton = limitForm.querySelector("button[type='submit']");
const limitList = document.querySelector("#limit-list");
const limitEmpty = document.querySelector("#limit-empty");
const visitLimitForm = document.querySelector("#visit-limit-form");
const visitLimitDomainInput = document.querySelector("#visit-limit-domain");
const visitLimitCountInput = document.querySelector("#visit-limit-count");
const visitLimitAddButton = visitLimitForm.querySelector("button[type='submit']");
const visitLimitList = document.querySelector("#visit-limit-list");
const visitLimitEmpty = document.querySelector("#visit-limit-empty");
const scheduleForm = document.querySelector("#schedule-form");
const scheduleDomainInput = document.querySelector("#schedule-domain");
const scheduleStartInput = document.querySelector("#schedule-start");
const scheduleEndInput = document.querySelector("#schedule-end");
const scheduleSubmitButton = scheduleForm.querySelector("button[type='submit']");
const scheduleList = document.querySelector("#schedule-list");
const scheduleEmpty = document.querySelector("#schedule-empty");
const focusMinutesInput = document.querySelector("#focus-minutes");
const breakMinutesInput = document.querySelector("#break-minutes");
const focusState = document.querySelector("#focus-state");
const startFocusButton = document.querySelector("#start-focus");
const endFocusButton = document.querySelector("#end-focus");
const focusDomainForm = document.querySelector("#focus-domain-form");
const focusDomainInput = document.querySelector("#focus-domain");
const focusDomainAddButton = focusDomainForm.querySelector("button[type='submit']");
const focusDomainList = document.querySelector("#focus-domain-list");
const focusDomainEmpty = document.querySelector("#focus-domain-empty");
const focusGoalForm = document.querySelector("#focus-goal-form");
const focusGoalInput = document.querySelector("#focus-goal");
const focusTodayCount = document.querySelector("#focus-today-count");
const focusStreak = document.querySelector("#focus-streak");
const focusHistory = document.querySelector("#focus-history");
const focusHistoryEmpty = document.querySelector("#focus-history-empty");
const achievementList = document.querySelector("#achievement-list");
const exportReportButton = document.querySelector("#export-report");
const syncConnectForm = document.querySelector("#sync-connect-form");
const syncApiInput = document.querySelector("#sync-api");
const syncEmailInput = document.querySelector("#sync-email");
const syncPasswordInput = document.querySelector("#sync-password");
const syncConnectButton = document.querySelector("#sync-connect");
const syncNowButton = document.querySelector("#sync-now");
const syncDisconnectButton = document.querySelector("#sync-disconnect");
const syncAccountLabel = document.querySelector("#sync-account");
const syncStatusLabel = document.querySelector("#sync-status");
let domainsCache = [];
let limitsCache = {};
let visitLimitsCache = {};
let schedulesCache = [];
let focusDomainsCache = [];
let focusSessionCache = null;
let focusSessionsCache = [];
let focusLifetimeCache = { completedSessions: 0, completedSeconds: 0 };
let cloudSyncCache = null;

function normalizeDomain(value) {
  const candidate = value.trim().replace(/\s+/g, "");
  if (!candidate) throw new Error("Enter a website domain first.");

  let parsed;
  try {
    parsed = new URL(candidate.includes("://") ? candidate : `https://${candidate}`);
  } catch {
    throw new Error("That doesn’t look like a valid website domain.");
  }

  if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new Error("Enter a website using http or https.");
  }

  let hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (hostname.startsWith("www.")) hostname = hostname.slice(4);
  if (!hostname.includes(".") || hostname.includes("..")) {
    throw new Error("Enter a full domain, such as example.com.");
  }
  return hostname;
}

function rulesFor(domains) {
  return domains.map((domain, index) => ({
    id: RULE_ID_START + index,
    priority: 1,
    action: {
      type: "redirect",
      redirect: { extensionPath: "/blocked/blocked.html" }
    },
    condition: {
      urlFilter: `||${domain}`,
      resourceTypes: ["main_frame"]
    }
  }));
}

function originsFor(domain) {
  return [`http://*.${domain}/*`, `https://*.${domain}/*`];
}

function normalizeApiBase(value) {
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error("Enter a valid API address, such as http://localhost:3000.");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("The API address must use http or https and must not include credentials.");
  }
  return { base: url.origin, originPattern: `${url.origin}/*` };
}

async function syncApiRequest(base, path, body, token) {
  const response = await fetch(`${base}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify(body)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `API request failed (${response.status}).`);
  return result;
}

function renderSyncState(config) {
  cloudSyncCache = config;
  const connected = Boolean(config?.token);
  syncNowButton.disabled = !connected;
  syncDisconnectButton.hidden = !connected;
  syncAccountLabel.textContent = connected
    ? `Connected as ${config.email} · ${config.apiBase}`
    : "Connect to your Focus Flow account to sync this device.";
  syncApiInput.value = config?.apiBase ?? syncApiInput.value ?? "http://localhost:3000";
  syncEmailInput.value = config?.email ?? "";
}

async function connectSyncAccount(event) {
  event.preventDefault();
  syncStatusLabel.textContent = "";
  syncStatusLabel.classList.remove("sync-status-error");
  let address;
  try {
    address = normalizeApiBase(syncApiInput.value);
  } catch (error) {
    syncStatusLabel.textContent = error.message;
    syncStatusLabel.classList.add("sync-status-error");
    return;
  }

  syncConnectButton.disabled = true;
  syncConnectButton.textContent = "Connecting…";
  try {
    const granted = await chrome.permissions.request({ origins: [address.originPattern] });
    if (!granted) throw new Error("API site access wasn’t granted.");
    const result = await syncApiRequest(address.base, "/api/auth/login", {
      email: syncEmailInput.value.trim(),
      password: syncPasswordInput.value
    });
    const config = {
      apiBase: address.base,
      email: result.user.email,
      token: result.token,
      lastSyncedAt: null
    };
    await chrome.storage.local.set({ [CLOUD_SYNC_KEY]: config });
    syncPasswordInput.value = "";
    syncStatusLabel.textContent = "Connected. Choose Sync now to upload this device’s data.";
    renderSyncState(config);
  } catch (error) {
    syncStatusLabel.textContent = error.message;
    syncStatusLabel.classList.add("sync-status-error");
  } finally {
    syncConnectButton.disabled = false;
    syncConnectButton.textContent = "Connect account";
  }
}

async function syncLocalData() {
  if (!cloudSyncCache?.token) return;
  syncNowButton.disabled = true;
  syncStatusLabel.textContent = "Syncing this device…";
  syncStatusLabel.classList.remove("sync-status-error");
  try {
    const keys = [STORAGE_KEY, LIMITS_KEY, VISIT_LIMITS_KEY, SCHEDULES_KEY, "dailyUsage", "hourlyUsage", VISITS_KEY, FOCUS_SESSIONS_KEY, SYNC_DEVICE_KEY];
    const data = await chrome.storage.local.get(keys);
    let clientId = data[SYNC_DEVICE_KEY];
    if (!clientId) {
      clientId = crypto.randomUUID();
      await chrome.storage.local.set({ [SYNC_DEVICE_KEY]: clientId });
    }

    const usageDays = data.dailyUsage ?? {};
    const visitDays = data[VISITS_KEY] ?? {};
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - 29);
    const cutoffKey = localDateKey(cutoffDate);
    const dates = [...new Set([...Object.keys(usageDays), ...Object.keys(visitDays)])]
      .filter((date) => date >= cutoffKey)
      .sort();
    const dailyUsage = [];
    for (const date of dates) {
      const domains = new Set([...Object.keys(usageDays[date] ?? {}), ...Object.keys(visitDays[date] ?? {})]);
      for (const domain of domains) {
        dailyUsage.push({
          date,
          domain,
          seconds: usageDays[date]?.[domain] ?? 0,
          visits: visitDays[date]?.[domain] ?? 0
        });
      }
    }
    const hourlyUsage = [];
    for (const [date, hours] of Object.entries(data.hourlyUsage ?? {})) {
      if (date < cutoffKey) continue;
      for (const [hour, domains] of Object.entries(hours ?? {})) {
        for (const [domain, seconds] of Object.entries(domains ?? {})) {
          hourlyUsage.push({ date, hour: Number(hour), domain, seconds });
        }
      }
    }

    const policiesByDomain = new Map();
    function policyFor(domain) {
      if (!policiesByDomain.has(domain)) {
        policiesByDomain.set(domain, {
          domain,
          blockImmediately: false,
          dailyTimeLimitSeconds: null,
          dailyVisitLimit: null,
          schedules: []
        });
      }
      return policiesByDomain.get(domain);
    }
    for (const domain of data[STORAGE_KEY] ?? []) policyFor(domain).blockImmediately = true;
    for (const [domain, seconds] of Object.entries(data[LIMITS_KEY] ?? {})) policyFor(domain).dailyTimeLimitSeconds = seconds;
    for (const [domain, visits] of Object.entries(data[VISIT_LIMITS_KEY] ?? {})) policyFor(domain).dailyVisitLimit = visits;
    for (const schedule of data[SCHEDULES_KEY] ?? []) {
      policyFor(schedule.domain).schedules.push({
        days: schedule.days,
        start: schedule.start,
        end: schedule.end,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
      });
    }

    const now = Date.now();
    const focusSessions = (data[FOCUS_SESSIONS_KEY] ?? [])
      .filter((session) => now - session.endedAt <= 90 * 24 * 60 * 60 * 1000)
      .slice(-300)
      .map((session) => ({
        id: session.id,
        startedAt: new Date(session.startedAt).toISOString(),
        endedAt: new Date(session.endedAt).toISOString(),
        plannedMinutes: session.plannedMinutes,
        completed: session.completed
      }));

    const result = await syncApiRequest(cloudSyncCache.apiBase, "/api/extension/sync", {
      device: { clientId, name: "Focus Flow browser extension" },
      dailyUsage,
      hourlyUsage,
      focusSessions,
      policies: [...policiesByDomain.values()]
    }, cloudSyncCache.token);
    const updated = { ...cloudSyncCache, lastSyncedAt: result.syncedAt };
    await chrome.storage.local.set({ [CLOUD_SYNC_KEY]: updated });
    renderSyncState(updated);
    syncStatusLabel.textContent = `Synced ${result.usageRows} daily and ${result.hourlyUsageRows ?? 0} hourly usage rows, ${result.focusSessions} focus sessions, and ${result.policies} policies.`;
  } catch (error) {
    syncStatusLabel.textContent = error.message;
    syncStatusLabel.classList.add("sync-status-error");
  } finally {
    syncNowButton.disabled = !cloudSyncCache?.token;
  }
}

async function disconnectSyncAccount() {
  const oldConfig = cloudSyncCache;
  await chrome.storage.local.remove(CLOUD_SYNC_KEY);
  renderSyncState(null);
  syncStatusLabel.textContent = "Disconnected. Local extension data remains on this device.";
  if (oldConfig?.apiBase) {
    try {
      const address = normalizeApiBase(oldConfig.apiBase);
      await chrome.permissions.remove({ origins: [address.originPattern] });
    } catch {
      // The local disconnect is complete even if browser access removal fails.
    }
  }
}

async function getDomains() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  return Array.isArray(stored[STORAGE_KEY]) ? stored[STORAGE_KEY] : [];
}

async function saveDomains(domains) {
  const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existingRules.filter((rule) => rule.id < LIMIT_RULE_ID_START).map((rule) => rule.id),
    addRules: rulesFor(domains)
  });
  await chrome.storage.local.set({ [STORAGE_KEY]: domains });
}

async function setSiteLimit(domain, limitSeconds) {
  const limits = { ...limitsCache, [domain]: limitSeconds };
  await chrome.storage.local.set({ [LIMITS_KEY]: limits });
  limitsCache = limits;
  await chrome.runtime.sendMessage({ type: "sync-quotas" });
}

async function removeSiteLimit(domain) {
  const limits = { ...limitsCache };
  delete limits[domain];
  await chrome.storage.local.set({ [LIMITS_KEY]: limits });
  limitsCache = limits;
  await chrome.runtime.sendMessage({ type: "sync-quotas" });
  if (!hasAnotherPolicy(domain)) {
    await chrome.permissions.remove({ origins: originsFor(domain) });
  }
  renderLimits(limitsCache);
}

async function setVisitLimit(domain, maxVisits) {
  const limits = { ...visitLimitsCache, [domain]: maxVisits };
  await chrome.storage.local.set({ [VISIT_LIMITS_KEY]: limits });
  visitLimitsCache = limits;
  await chrome.runtime.sendMessage({ type: "sync-quotas" });
  renderVisitLimits(visitLimitsCache);
}

async function removeVisitLimit(domain) {
  const limits = { ...visitLimitsCache };
  delete limits[domain];
  await chrome.storage.local.set({ [VISIT_LIMITS_KEY]: limits });
  visitLimitsCache = limits;
  await chrome.runtime.sendMessage({ type: "sync-quotas" });
  if (!hasAnotherPolicy(domain)) {
    await chrome.permissions.remove({ origins: originsFor(domain) });
  }
  renderVisitLimits(visitLimitsCache);
}

async function addSchedule(schedule) {
  schedulesCache = [...schedulesCache, schedule];
  await chrome.storage.local.set({ [SCHEDULES_KEY]: schedulesCache });
  await chrome.runtime.sendMessage({ type: "sync-quotas" });
  renderSchedules(schedulesCache);
}

async function removeSchedule(id) {
  const removed = schedulesCache.find((schedule) => schedule.id === id);
  schedulesCache = schedulesCache.filter((schedule) => schedule.id !== id);
  await chrome.storage.local.set({ [SCHEDULES_KEY]: schedulesCache });
  await chrome.runtime.sendMessage({ type: "sync-quotas" });
  if (removed && !hasAnotherPolicy(removed.domain)) {
    await chrome.permissions.remove({ origins: originsFor(removed.domain) });
  }
  renderSchedules(schedulesCache);
}

async function addFocusDomain(domain) {
  focusDomainsCache = [...new Set([...focusDomainsCache, domain])];
  await chrome.storage.local.set({ [FOCUS_DOMAINS_KEY]: focusDomainsCache });
  await chrome.runtime.sendMessage({ type: "sync-quotas" });
  renderFocusDomains(focusDomainsCache);
}

async function removeFocusDomain(domain) {
  focusDomainsCache = focusDomainsCache.filter((item) => item !== domain);
  await chrome.storage.local.set({ [FOCUS_DOMAINS_KEY]: focusDomainsCache });
  await chrome.runtime.sendMessage({ type: "sync-quotas" });
  if (!hasAnotherPolicy(domain)) await chrome.permissions.remove({ origins: originsFor(domain) });
  renderFocusDomains(focusDomainsCache);
}

async function startFocusSession() {
  const focusMinutes = Number(focusMinutesInput.value);
  const breakMinutes = Number(breakMinutesInput.value);
  if (!Number.isInteger(focusMinutes) || focusMinutes < 1 || focusMinutes > 180) {
    status.textContent = "Choose a focus duration from 1 to 180 minutes.";
    return;
  }
  if (!Number.isInteger(breakMinutes) || breakMinutes < 0 || breakMinutes > 60) {
    status.textContent = "Choose a break from 0 to 60 minutes.";
    return;
  }

  const session = {
    id: crypto.randomUUID(),
    state: "focus",
    startedAt: Date.now(),
    plannedMinutes: focusMinutes,
    endsAt: Date.now() + focusMinutes * 60_000,
    breakMinutes
  };
  await chrome.storage.local.set({ [FOCUS_SESSION_KEY]: session });
  await chrome.alarms.create("focus-flow-session-transition", { when: session.endsAt });
  focusSessionCache = session;
  await chrome.runtime.sendMessage({ type: "sync-quotas" });
  renderFocusSession();
}

async function endFocusSession() {
  await chrome.runtime.sendMessage({ type: "end-focus-session" });
}

async function saveFocusGoal(event) {
  event.preventDefault();
  const goal = Number(focusGoalInput.value);
  if (!Number.isInteger(goal) || goal < 1 || goal > 20) {
    status.textContent = "Choose a daily focus goal from 1 to 20 sessions.";
    return;
  }
  await chrome.storage.local.set({ [FOCUS_GOAL_KEY]: goal });
  renderFocusProgress(focusSessionsCache, goal, focusLifetimeCache);
}

function csvCell(value) {
  let text = String(value ?? "");
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

async function exportWeeklyReport() {
  status.textContent = "";
  exportReportButton.disabled = true;
  try {
    const stored = await chrome.storage.local.get(["dailyUsage", VISITS_KEY, FOCUS_SESSIONS_KEY]);
    const usage = stored.dailyUsage ?? {};
    const visits = stored[VISITS_KEY] ?? {};
    const sessions = Array.isArray(stored[FOCUS_SESSIONS_KEY]) ? stored[FOCUS_SESSIONS_KEY] : [];
    const today = new Date();
    const dates = [];
    for (let offset = 6; offset >= 0; offset -= 1) {
      const date = new Date(today);
      date.setDate(today.getDate() - offset);
      dates.push(localDateKey(date));
    }

    const rows = [["Date", "Record type", "Website", "Active seconds", "Visits", "Completed focus sessions", "Stopped focus sessions"]];
    for (const date of dates) {
      const dayUsage = usage[date] ?? {};
      const dayVisits = visits[date] ?? {};
      const domains = [...new Set([...Object.keys(dayUsage), ...Object.keys(dayVisits)])].sort();
      const daySessions = sessions.filter((session) => localDateKey(new Date(session.endedAt)) === date);
      for (const domain of domains) {
        rows.push([date, "website", domain, dayUsage[domain] ?? 0, dayVisits[domain] ?? 0, 0, 0]);
      }
      rows.push([
        date,
        "daily_total",
        "",
        Object.values(dayUsage).reduce((sum, seconds) => sum + seconds, 0),
        Object.values(dayVisits).reduce((sum, count) => sum + count, 0),
        daySessions.filter((session) => session.completed).length,
        daySessions.filter((session) => !session.completed).length
      ]);
    }

    const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
    const blobUrl = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = `focus-flow-report-${dates[0]}-to-${dates[6]}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
    status.textContent = "Weekly report downloaded.";
  } catch (error) {
    showError(error);
  } finally {
    exportReportButton.disabled = false;
  }
}

function hasAnotherPolicy(domain) {
  return domainsCache.includes(domain)
    || limitsCache[domain] !== undefined
    || visitLimitsCache[domain] !== undefined
    || schedulesCache.some((schedule) => schedule.domain === domain)
    || focusDomainsCache.includes(domain);
}

function renderLimits(limits) {
  limitList.replaceChildren();
  const entries = Object.entries(limits);
  limitEmpty.hidden = entries.length > 0;
  for (const [domain, seconds] of entries) {
    const item = document.createElement("li");
    item.className = "domain-item";
    const description = document.createElement("span");
    description.className = "domain-name";
    description.textContent = `${domain} · ${Math.round(seconds / 60)} min/day`;
    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "remove-button";
    removeButton.textContent = "Remove";
    removeButton.setAttribute("aria-label", `Remove daily limit for ${domain}`);
    removeButton.addEventListener("click", () => removeSiteLimit(domain).catch(showError));
    item.append(description, removeButton);
    limitList.append(item);
  }
}

function renderVisitLimits(limits) {
  visitLimitList.replaceChildren();
  const entries = Object.entries(limits);
  visitLimitEmpty.hidden = entries.length > 0;
  for (const [domain, maxVisits] of entries) {
    const item = document.createElement("li");
    item.className = "domain-item";
    const description = document.createElement("span");
    description.className = "domain-name";
    description.textContent = `${domain} · ${maxVisits} visits/day`;
    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "remove-button";
    removeButton.textContent = "Remove";
    removeButton.setAttribute("aria-label", `Remove daily visit limit for ${domain}`);
    removeButton.addEventListener("click", () => removeVisitLimit(domain).catch(showError));
    item.append(description, removeButton);
    visitLimitList.append(item);
  }
}

function renderSchedules(schedules) {
  scheduleList.replaceChildren();
  scheduleEmpty.hidden = schedules.length > 0;
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  for (const schedule of schedules) {
    const item = document.createElement("li");
    item.className = "domain-item";
    const description = document.createElement("span");
    description.className = "domain-name";
    const dayText = schedule.days.map((day) => days[day]).join(", ");
    description.textContent = `${schedule.domain} · ${dayText} · ${schedule.start}–${schedule.end}`;
    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "remove-button";
    removeButton.textContent = "Remove";
    removeButton.setAttribute("aria-label", `Remove schedule for ${schedule.domain}`);
    removeButton.addEventListener("click", () => removeSchedule(schedule.id).catch(showError));
    item.append(description, removeButton);
    scheduleList.append(item);
  }
}

function renderFocusDomains(domains) {
  focusDomainList.replaceChildren();
  focusDomainEmpty.hidden = domains.length > 0;
  for (const domain of domains) {
    const item = document.createElement("li");
    item.className = "domain-item";
    const name = document.createElement("span");
    name.className = "domain-name";
    name.textContent = domain;
    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "remove-button";
    removeButton.textContent = "Remove";
    removeButton.setAttribute("aria-label", `Remove ${domain} from focus sites`);
    removeButton.addEventListener("click", () => removeFocusDomain(domain).catch(showError));
    item.append(name, removeButton);
    focusDomainList.append(item);
  }
}

function renderFocusSession() {
  const session = focusSessionCache;
  startFocusButton.hidden = Boolean(session);
  endFocusButton.hidden = !session;
  focusMinutesInput.disabled = Boolean(session);
  breakMinutesInput.disabled = Boolean(session);
  if (!session) {
    focusState.textContent = "No session active.";
    return;
  }

  const remaining = Math.max(0, Math.ceil((session.endsAt - Date.now()) / 1000));
  const minutes = String(Math.floor(remaining / 60)).padStart(2, "0");
  const seconds = String(remaining % 60).padStart(2, "0");
  const label = session.state === "break" ? "Break" : "Focus time";
  focusState.textContent = `${label} · ${minutes}:${seconds} remaining`;
}

function renderFocusProgress(sessions, goal = Number(focusGoalInput.value) || 4, lifetime = focusLifetimeCache) {
  const completed = sessions.filter((session) => session.completed);
  const countsByDay = {};
  for (const session of completed) {
    const key = localDateKey(new Date(session.endedAt));
    countsByDay[key] = (countsByDay[key] ?? 0) + 1;
  }

  const today = new Date();
  const todayKey = localDateKey(today);
  focusTodayCount.textContent = `${countsByDay[todayKey] ?? 0} / ${goal}`;

  let cursor = new Date(today);
  if ((countsByDay[todayKey] ?? 0) < goal) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while ((countsByDay[localDateKey(cursor)] ?? 0) >= goal) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  focusStreak.textContent = `${streak} ${streak === 1 ? "day" : "days"}`;

  const completedSeconds = lifetime.completedSeconds ?? 0;
  const completedSessions = lifetime.completedSessions ?? 0;
  const achievements = [
    { title: "First Focus", description: "Complete your first focus session", unlocked: completedSessions >= 1, progress: `${Math.min(completedSessions, 1)} / 1` },
    { title: "Focus Builder", description: "Complete five focus sessions", unlocked: completedSessions >= 5, progress: `${Math.min(completedSessions, 5)} / 5` },
    { title: "Goal Getter", description: "Meet your daily session goal", unlocked: (countsByDay[todayKey] ?? 0) >= goal, progress: `${Math.min(countsByDay[todayKey] ?? 0, goal)} / ${goal} today` },
    { title: "Week of Focus", description: "Meet your goal for seven days in a row", unlocked: streak >= 7, progress: `${Math.min(streak, 7)} / 7 days` },
    { title: "Deep Work", description: "Complete five hours of focus", unlocked: completedSeconds >= 18_000, progress: `${formatDuration(Math.min(completedSeconds, 18_000))} / 5h` }
  ];
  achievementList.replaceChildren();
  for (const achievement of achievements) {
    const item = document.createElement("li");
    item.className = `achievement-item${achievement.unlocked ? " unlocked" : ""}`;
    const copy = document.createElement("span");
    copy.className = "achievement-copy";
    const title = document.createElement("span");
    title.className = "achievement-title";
    title.textContent = `${achievement.unlocked ? "✓ " : ""}${achievement.title}`;
    const description = document.createElement("span");
    description.textContent = achievement.description;
    const progress = document.createElement("span");
    progress.className = "achievement-progress";
    progress.textContent = achievement.unlocked ? "Earned" : achievement.progress;
    copy.append(title, description);
    item.append(copy, progress);
    achievementList.append(item);
  }

  focusHistory.replaceChildren();
  const recent = [...sessions].reverse().slice(0, 5);
  focusHistoryEmpty.hidden = recent.length > 0;
  for (const session of recent) {
    const item = document.createElement("li");
    item.className = "focus-history-item";
    const date = new Date(session.endedAt);
    const dateLabel = date.toLocaleDateString([], { month: "short", day: "numeric" });
    const timeLabel = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    const outcome = session.completed ? "Complete" : "Stopped";
    const duration = formatDuration(session.durationSeconds);
    const title = document.createElement("span");
    title.textContent = `${dateLabel}, ${timeLabel} · ${outcome}`;
    const time = document.createElement("span");
    time.textContent = duration;
    item.append(title, time);
    focusHistory.append(item);
  }
}

function renderDomains(domains) {
  list.replaceChildren();
  count.textContent = String(domains.length);
  emptyState.hidden = domains.length > 0;

  for (const domain of domains) {
    const item = document.createElement("li");
    item.className = "domain-item";

    const name = document.createElement("span");
    name.className = "domain-name";
    name.textContent = domain;

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "remove-button";
    removeButton.textContent = "Remove";
    removeButton.setAttribute("aria-label", `Remove ${domain}`);
    removeButton.addEventListener("click", () => removeDomain(domain));

    item.append(name, removeButton);
    list.append(item);
  }
}

function localDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDuration(seconds) {
  if (seconds < 60) return "<1 min";
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return hours ? `${hours}h ${remainingMinutes}m` : `${minutes} min`;
}

async function renderUsage() {
  const stored = await chrome.storage.local.get(["dailyUsage", VISITS_KEY]);
  const today = stored.dailyUsage?.[localDateKey(new Date())] ?? {};
  const entries = Object.entries(today).filter(([, seconds]) => seconds > 0).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((sum, [, seconds]) => sum + seconds, 0);
  usageTotal.textContent = formatDuration(total);
  usageList.replaceChildren();
  usageEmpty.hidden = entries.length > 0;

  for (const [domain, seconds] of entries.slice(0, 5)) {
    const row = document.createElement("li");
    row.className = "usage-row";
    const name = document.createElement("span");
    name.textContent = domain;
    const duration = document.createElement("span");
    duration.textContent = formatDuration(seconds);
    row.append(name, duration);
    usageList.append(row);
  }

  const todayVisits = stored[VISITS_KEY]?.[localDateKey(new Date())] ?? {};
  const visitEntries = Object.entries(todayVisits).filter(([, visits]) => visits > 0).sort((a, b) => b[1] - a[1]);
  visitTotal.textContent = String(visitEntries.reduce((sum, [, visits]) => sum + visits, 0));
  visitList.replaceChildren();
  visitEmpty.hidden = visitEntries.length > 0;
  for (const [domain, visits] of visitEntries.slice(0, 5)) {
    const row = document.createElement("li");
    row.className = "usage-row";
    const name = document.createElement("span");
    name.textContent = domain;
    const count = document.createElement("span");
    count.textContent = String(visits);
    row.append(name, count);
    visitList.append(row);
  }
}

async function refresh() {
  const stored = await chrome.storage.local.get([STORAGE_KEY, LIMITS_KEY, VISIT_LIMITS_KEY, SCHEDULES_KEY, FOCUS_DOMAINS_KEY, FOCUS_SESSION_KEY, FOCUS_SESSIONS_KEY, FOCUS_GOAL_KEY, FOCUS_LIFETIME_KEY, CLOUD_SYNC_KEY]);
  domainsCache = Array.isArray(stored[STORAGE_KEY]) ? stored[STORAGE_KEY] : [];
  limitsCache = stored[LIMITS_KEY] && typeof stored[LIMITS_KEY] === "object" ? stored[LIMITS_KEY] : {};
  visitLimitsCache = stored[VISIT_LIMITS_KEY] && typeof stored[VISIT_LIMITS_KEY] === "object" ? stored[VISIT_LIMITS_KEY] : {};
  schedulesCache = Array.isArray(stored[SCHEDULES_KEY]) ? stored[SCHEDULES_KEY] : [];
  focusDomainsCache = Array.isArray(stored[FOCUS_DOMAINS_KEY]) ? stored[FOCUS_DOMAINS_KEY] : [];
  focusSessionCache = stored[FOCUS_SESSION_KEY] ?? null;
  focusSessionsCache = Array.isArray(stored[FOCUS_SESSIONS_KEY]) ? stored[FOCUS_SESSIONS_KEY] : [];
  focusLifetimeCache = stored[FOCUS_LIFETIME_KEY] ?? { completedSessions: 0, completedSeconds: 0 };
  renderSyncState(stored[CLOUD_SYNC_KEY] ?? null);
  focusGoalInput.value = String(stored[FOCUS_GOAL_KEY] ?? 4);
  renderDomains(domainsCache);
  renderLimits(limitsCache);
  renderVisitLimits(visitLimitsCache);
  renderSchedules(schedulesCache);
  renderFocusDomains(focusDomainsCache);
  renderFocusSession();
  renderFocusProgress(focusSessionsCache, Number(focusGoalInput.value), focusLifetimeCache);
  await renderUsage();
  addButton.disabled = false;
  limitAddButton.disabled = false;
  visitLimitAddButton.disabled = false;
  scheduleSubmitButton.disabled = false;
  focusDomainAddButton.disabled = false;
}

function showError(error) {
  status.textContent = error?.message ? `Could not update Focus Flow: ${error.message}` : "Could not update Focus Flow.";
}

async function addDomain(event) {
  event.preventDefault();
  status.textContent = "";

  let domain;
  try {
    domain = normalizeDomain(input.value);
  } catch (error) {
    status.textContent = error.message;
    return;
  }

  if (domainsCache.includes(domain)) {
    status.textContent = `${domain} is already on your list.`;
    return;
  }

  addButton.disabled = true;
  addButton.textContent = "Adding…";
  try {
    const granted = await chrome.permissions.request({
      origins: originsFor(domain)
    });
    if (!granted) {
      status.textContent = "Site access wasn’t granted, so this website wasn’t added.";
      return;
    }

    const updated = [...domainsCache, domain];
    await saveDomains(updated);
    domainsCache = updated;
    if (limitsCache[domain] !== undefined) {
      await chrome.runtime.sendMessage({ type: "sync-quotas" });
    }
    input.value = "";
    await refresh();
  } catch (error) {
    status.textContent = `Could not add this website: ${error.message}`;
  } finally {
    addButton.disabled = false;
    addButton.textContent = "Add";
  }
}

async function removeDomain(domain) {
  status.textContent = "";
  try {
    const updated = domainsCache.filter((item) => item !== domain);
    await saveDomains(updated);
    domainsCache = updated;
    if (!hasAnotherPolicy(domain)) {
      await chrome.permissions.remove({ origins: originsFor(domain) });
    }
    await refresh();
  } catch (error) {
    status.textContent = `Could not remove this website: ${error.message}`;
  }
}

async function addSiteLimit(event) {
  event.preventDefault();
  status.textContent = "";
  let domain;
  try {
    domain = normalizeDomain(limitDomainInput.value);
  } catch (error) {
    status.textContent = error.message;
    return;
  }

  const minutes = Number(limitMinutesInput.value);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
    status.textContent = "Choose a daily limit from 1 to 1440 minutes.";
    return;
  }

  limitAddButton.disabled = true;
  limitAddButton.textContent = "Saving…";
  try {
    const granted = await chrome.permissions.request({ origins: originsFor(domain) });
    if (!granted) {
      status.textContent = "Site access wasn’t granted, so the daily limit wasn’t saved.";
      return;
    }
    await setSiteLimit(domain, minutes * 60);
    limitDomainInput.value = "";
    await refresh();
  } catch (error) {
    showError(error);
  } finally {
    limitAddButton.disabled = false;
    limitAddButton.textContent = "Set";
  }
}

async function addVisitLimit(event) {
  event.preventDefault();
  status.textContent = "";
  let domain;
  try {
    domain = normalizeDomain(visitLimitDomainInput.value);
  } catch (error) {
    status.textContent = error.message;
    return;
  }

  const maxVisits = Number(visitLimitCountInput.value);
  if (!Number.isInteger(maxVisits) || maxVisits < 1 || maxVisits > 1000) {
    status.textContent = "Choose a visit limit from 1 to 1000.";
    return;
  }

  visitLimitAddButton.disabled = true;
  visitLimitAddButton.textContent = "Saving…";
  try {
    const granted = await chrome.permissions.request({ origins: originsFor(domain) });
    if (!granted) {
      status.textContent = "Site access wasn’t granted, so the visit limit wasn’t saved.";
      return;
    }
    await setVisitLimit(domain, maxVisits);
    visitLimitDomainInput.value = "";
    await refresh();
  } catch (error) {
    showError(error);
  } finally {
    visitLimitAddButton.disabled = false;
    visitLimitAddButton.textContent = "Set";
  }
}

async function addScheduledBlock(event) {
  event.preventDefault();
  status.textContent = "";
  let domain;
  try {
    domain = normalizeDomain(scheduleDomainInput.value);
  } catch (error) {
    status.textContent = error.message;
    return;
  }

  const start = scheduleStartInput.value;
  const end = scheduleEndInput.value;
  const days = [...scheduleForm.querySelectorAll("input[name='schedule-day']:checked")].map((input) => Number(input.value));
  if (!start || !end || start === end) {
    status.textContent = "Choose different start and end times.";
    return;
  }
  if (days.length === 0) {
    status.textContent = "Select at least one day for this schedule.";
    return;
  }

  scheduleSubmitButton.disabled = true;
  scheduleSubmitButton.textContent = "Saving…";
  try {
    const granted = await chrome.permissions.request({ origins: originsFor(domain) });
    if (!granted) {
      status.textContent = "Site access wasn’t granted, so the schedule wasn’t saved.";
      return;
    }
    await addSchedule({ id: crypto.randomUUID(), domain, start, end, days });
    scheduleDomainInput.value = "";
  } catch (error) {
    showError(error);
  } finally {
    scheduleSubmitButton.disabled = false;
    scheduleSubmitButton.textContent = "Add schedule";
  }
}

async function addFocusSite(event) {
  event.preventDefault();
  status.textContent = "";
  let domain;
  try {
    domain = normalizeDomain(focusDomainInput.value);
  } catch (error) {
    status.textContent = error.message;
    return;
  }
  if (focusDomainsCache.includes(domain)) {
    status.textContent = `${domain} is already in your focus list.`;
    return;
  }
  focusDomainAddButton.disabled = true;
  focusDomainAddButton.textContent = "Adding…";
  try {
    const granted = await chrome.permissions.request({ origins: originsFor(domain) });
    if (!granted) {
      status.textContent = "Site access wasn’t granted, so this focus site wasn’t added.";
      return;
    }
    await addFocusDomain(domain);
    focusDomainInput.value = "";
  } catch (error) {
    showError(error);
  } finally {
    focusDomainAddButton.disabled = false;
    focusDomainAddButton.textContent = "Add";
  }
}

form.addEventListener("submit", addDomain);
limitForm.addEventListener("submit", addSiteLimit);
visitLimitForm.addEventListener("submit", addVisitLimit);
scheduleForm.addEventListener("submit", addScheduledBlock);
focusDomainForm.addEventListener("submit", addFocusSite);
focusGoalForm.addEventListener("submit", (event) => saveFocusGoal(event).catch(showError));
exportReportButton.addEventListener("click", () => exportWeeklyReport());
syncConnectForm.addEventListener("submit", connectSyncAccount);
syncNowButton.addEventListener("click", () => syncLocalData());
syncDisconnectButton.addEventListener("click", () => disconnectSyncAccount().catch(showError));
startFocusButton.addEventListener("click", () => startFocusSession().catch(showError));
endFocusButton.addEventListener("click", () => endFocusSession().catch(showError));
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && (changes[VISITS_KEY] || changes["dailyUsage"])) {
    renderUsage().catch(showError);
  }
  if (areaName === "local" && changes[FOCUS_SESSION_KEY]) {
    focusSessionCache = changes[FOCUS_SESSION_KEY].newValue ?? null;
    renderFocusSession();
  }
  if (areaName === "local" && (changes[FOCUS_SESSIONS_KEY] || changes[FOCUS_GOAL_KEY] || changes[FOCUS_LIFETIME_KEY])) {
    if (changes[FOCUS_SESSIONS_KEY]) focusSessionsCache = changes[FOCUS_SESSIONS_KEY].newValue ?? [];
    if (changes[FOCUS_LIFETIME_KEY]) focusLifetimeCache = changes[FOCUS_LIFETIME_KEY].newValue ?? { completedSessions: 0, completedSeconds: 0 };
    const goal = changes[FOCUS_GOAL_KEY]?.newValue ?? Number(focusGoalInput.value) ?? 4;
    renderFocusProgress(focusSessionsCache, goal, focusLifetimeCache);
  }
});
setInterval(renderFocusSession, 1000);
refresh().catch((error) => {
  status.textContent = `Could not load your list: ${error.message}`;
});
