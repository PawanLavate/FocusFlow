import { Router } from "express";
import { isIP } from "node:net";
import { prisma } from "../config/database.ts";
import { requireAuth } from "../middleware/require-auth.ts";

export const syncRouter = Router();

function validDomain(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 253) return false;
  try {
    const host = new URL(`https://${value}`).hostname;
    const unbracketed = value.startsWith("[") && value.endsWith("]") ? value.slice(1, -1) : value;
    const isLocalHost = value === "localhost";
    const isIpAddress = isIP(unbracketed) !== 0;
    const isDomain = value.includes(".") && !value.includes("..");
    return host === value && (isLocalHost || isIpAddress || isDomain);
  } catch {
    return false;
  }
}

function validDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`));
}

function validTime(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

syncRouter.post("/sync", requireAuth, async (request, response, next) => {
  const body = request.body;
  const clientId = body?.device?.clientId;
  const deviceName = body?.device?.name;
  const dailyUsage = body?.dailyUsage;
  const hourlyUsage = body?.hourlyUsage ?? [];
  const focusSessions = body?.focusSessions;
  const policies = body?.policies;

  if (typeof clientId !== "string" || clientId.length > 100 || typeof deviceName !== "string" || deviceName.length > 120) {
    response.status(400).json({ error: "A device ID and name are required." });
    return;
  }
  if (!Array.isArray(dailyUsage) || dailyUsage.length > 10_000 || !Array.isArray(hourlyUsage) || hourlyUsage.length > 10_000 || !Array.isArray(focusSessions) || focusSessions.length > 300 || !Array.isArray(policies) || policies.length > 200) {
    response.status(400).json({ error: "The sync payload is invalid or too large." });
    return;
  }
  const invalidUsageIndex = dailyUsage.findIndex((item) => !validDomain(item?.domain)
    || !validDate(item?.date)
    || !Number.isInteger(item?.seconds) || item.seconds < 0 || item.seconds > 86_400
    || !Number.isInteger(item?.visits) || item.visits < 0 || item.visits > 100_000);
  if (invalidUsageIndex !== -1) {
    const item = dailyUsage[invalidUsageIndex];
    const issue = !validDomain(item?.domain) ? "domain" : !validDate(item?.date) ? "date" : "seconds or visit count";
    response.status(400).json({ error: `Usage row ${invalidUsageIndex + 1} has an invalid ${issue}.` });
    return;
  }
  const invalidHourlyUsageIndex = hourlyUsage.findIndex((item: any) => !validDomain(item?.domain)
    || !validDate(item?.date)
    || !Number.isInteger(item?.hour) || item.hour < 0 || item.hour > 23
    || !Number.isInteger(item?.seconds) || item.seconds < 0 || item.seconds > 3600);
  if (invalidHourlyUsageIndex !== -1) {
    response.status(400).json({ error: `Hourly usage row ${invalidHourlyUsageIndex + 1} is invalid.` });
    return;
  }
  const invalidSessions = focusSessions.some((item) => typeof item?.id !== "string" || item.id.length > 120
    || !Number.isFinite(Date.parse(item.startedAt)) || !Number.isFinite(Date.parse(item.endedAt))
    || !Number.isInteger(item.plannedMinutes) || item.plannedMinutes < 1 || item.plannedMinutes > 180
    || typeof item.completed !== "boolean");
  if (invalidSessions) {
    response.status(400).json({ error: "Focus session rows are invalid." });
    return;
  }
  const invalidPolicies = policies.some((item) => !validDomain(item?.domain)
    || typeof item?.blockImmediately !== "boolean"
    || !(item.dailyTimeLimitSeconds === null || Number.isInteger(item.dailyTimeLimitSeconds) && item.dailyTimeLimitSeconds >= 0)
    || !(item.dailyVisitLimit === null || Number.isInteger(item.dailyVisitLimit) && item.dailyVisitLimit >= 0)
    || !Array.isArray(item.schedules) || item.schedules.length > 50
    || item.schedules.some((schedule: any) => !Array.isArray(schedule.days)
      || schedule.days.some((day: unknown) => !Number.isInteger(day) || (day as number) < 0 || (day as number) > 6)
      || !validTime(schedule.start) || !validTime(schedule.end)));
  if (invalidPolicies) {
    response.status(400).json({ error: "Website policies or schedules are invalid." });
    return;
  }

  try {
    const userId = request.userId!;
    const result = await prisma.$transaction(async (tx) => {
      const device = await tx.device.upsert({
        where: { userId_clientId: { userId, clientId } },
        create: { userId, clientId, name: deviceName, lastSeenAt: new Date() },
        update: { name: deviceName, lastSeenAt: new Date() }
      });
      const websites = new Map<string, { id: string }>();
      await tx.websitePolicy.updateMany({ where: { userId }, data: { enabled: false } });
      async function websiteFor(domain: string) {
        const cached = websites.get(domain);
        if (cached) return cached;
        const website = await tx.website.upsert({ where: { domain }, create: { domain }, update: {} });
        websites.set(domain, website);
        return website;
      }

      for (const row of dailyUsage) {
        const website = await websiteFor(row.domain);
        const date = new Date(`${row.date}T00:00:00.000Z`);
        await tx.dailyUsage.upsert({
          where: { userId_deviceId_websiteId_date: { userId, deviceId: device.id, websiteId: website.id, date } },
          create: { userId, deviceId: device.id, websiteId: website.id, date, seconds: row.seconds, visits: row.visits },
          update: { seconds: row.seconds, visits: row.visits }
        });
      }

      for (const row of hourlyUsage) {
        const website = await websiteFor(row.domain);
        const date = new Date(`${row.date}T00:00:00.000Z`);
        await tx.hourlyUsage.upsert({
          where: { userId_deviceId_websiteId_date_hour: { userId, deviceId: device.id, websiteId: website.id, date, hour: row.hour } },
          create: { userId, deviceId: device.id, websiteId: website.id, date, hour: row.hour, seconds: row.seconds },
          update: { seconds: row.seconds }
        });
      }

      for (const session of focusSessions) {
        await tx.focusSession.upsert({
          where: { userId_deviceId_clientId: { userId, deviceId: device.id, clientId: session.id } },
          create: {
            userId,
            deviceId: device.id,
            clientId: session.id,
            startedAt: new Date(session.startedAt),
            endedAt: new Date(session.endedAt),
            plannedMinutes: session.plannedMinutes,
            status: session.completed ? "COMPLETED" : "INTERRUPTED"
          },
          update: {
            startedAt: new Date(session.startedAt),
            endedAt: new Date(session.endedAt),
            plannedMinutes: session.plannedMinutes,
            status: session.completed ? "COMPLETED" : "INTERRUPTED"
          }
        });
      }

      for (const policy of policies) {
        const website = await websiteFor(policy.domain);
        const savedPolicy = await tx.websitePolicy.upsert({
          where: { userId_websiteId: { userId, websiteId: website.id } },
          create: {
            userId,
            websiteId: website.id,
            blockImmediately: policy.blockImmediately,
            dailyTimeLimitSeconds: policy.dailyTimeLimitSeconds,
            dailyVisitLimit: policy.dailyVisitLimit,
            enabled: true
          },
          update: {
            blockImmediately: policy.blockImmediately,
            dailyTimeLimitSeconds: policy.dailyTimeLimitSeconds,
            dailyVisitLimit: policy.dailyVisitLimit,
            enabled: true
          }
        });
        await tx.schedule.deleteMany({ where: { policyId: savedPolicy.id } });
        if (policy.schedules.length) {
          await tx.schedule.createMany({
            data: policy.schedules.map((schedule: any) => ({
              policyId: savedPolicy.id,
              days: schedule.days,
              startTime: schedule.start,
              endTime: schedule.end,
              timeZone: schedule.timeZone || "UTC"
            }))
          });
        }
      }

      return { deviceId: device.id };
    });

    response.json({
      status: "synced",
      deviceId: result.deviceId,
      usageRows: dailyUsage.length,
      hourlyUsageRows: hourlyUsage.length,
      focusSessions: focusSessions.length,
      policies: policies.length,
      syncedAt: new Date().toISOString()
    });
  } catch (error) {
    next(error);
  }
});
