import { Router } from "express";
import { prisma } from "../config/database.ts";
import { requireAuth } from "../middleware/require-auth.ts";

export const dashboardRouter = Router();

dashboardRouter.get("/summary", requireAuth, async (request, response, next) => {
  const requestedDays = Number(request.query.days ?? 7);
  const days = Number.isInteger(requestedDays) ? Math.min(Math.max(requestedDays, 1), 30) : 7;
  const currentFrom = new Date();
  currentFrom.setUTCHours(0, 0, 0, 0);
  currentFrom.setUTCDate(currentFrom.getUTCDate() - (days - 1));
  const previousFrom = new Date(currentFrom);
  previousFrom.setUTCDate(previousFrom.getUTCDate() - days);
  const periodEnd = new Date(currentFrom);
  periodEnd.setUTCDate(periodEnd.getUTCDate() + days);

  try {
    const [usageRows, hourlyUsageRows, focusSessions, policies] = await Promise.all([
      prisma.dailyUsage.findMany({
        where: { userId: request.userId!, date: { gte: previousFrom, lt: periodEnd } },
        include: { website: { select: { domain: true } } },
        orderBy: { date: "asc" }
      }),
      prisma.hourlyUsage.findMany({
        where: { userId: request.userId!, date: { gte: currentFrom, lt: periodEnd } },
        select: { hour: true, seconds: true }
      }),
      prisma.focusSession.findMany({
        where: { userId: request.userId!, endedAt: { gte: previousFrom, lt: periodEnd } },
        select: { startedAt: true, endedAt: true, plannedMinutes: true, status: true },
        orderBy: { endedAt: "desc" },
        take: 300
      }),
      prisma.websitePolicy.findMany({
        where: { userId: request.userId!, enabled: true },
        include: { website: { select: { domain: true } }, schedules: true },
        orderBy: { website: { domain: "asc" } }
      })
    ]);

    const currentByDayAndDomain = new Map<string, { date: string; domain: string; seconds: number; visits: number }>();
    const previousByDayAndDomain = new Map<string, { date: string; domain: string; seconds: number; visits: number }>();
    for (const row of usageRows) {
      const date = row.date.toISOString().slice(0, 10);
      const key = `${date}\u0000${row.website.domain}`;
      const target = row.date >= currentFrom ? currentByDayAndDomain : previousByDayAndDomain;
      const aggregate = target.get(key) ?? { date, domain: row.website.domain, seconds: 0, visits: 0 };
      aggregate.seconds += row.seconds;
      aggregate.visits += row.visits;
      target.set(key, aggregate);
    }

    const currentFocusSessions = focusSessions.filter((session) => session.endedAt && session.endedAt >= currentFrom);
    const previousFocusSessions = focusSessions.filter((session) => session.endedAt && session.endedAt < currentFrom);
    const secondsByHour = new Map<number, number>();
    for (const row of hourlyUsageRows) secondsByHour.set(row.hour, (secondsByHour.get(row.hour) ?? 0) + row.seconds);

    response.json({
      days,
      usage: [...currentByDayAndDomain.values()],
      previousUsage: [...previousByDayAndDomain.values()],
      hourlyUsage: Array.from({ length: 24 }, (_, hour) => ({ hour, seconds: secondsByHour.get(hour) ?? 0 })),
      focusSessions: currentFocusSessions,
      previousFocusSessions,
      policies: policies.map((policy) => ({
        domain: policy.website.domain,
        blockImmediately: policy.blockImmediately,
        dailyTimeLimitSeconds: policy.dailyTimeLimitSeconds,
        dailyVisitLimit: policy.dailyVisitLimit,
        schedules: policy.schedules.map((schedule) => ({
          days: schedule.days,
          start: schedule.startTime,
          end: schedule.endTime,
          timeZone: schedule.timeZone
        }))
      }))
    });
  } catch (error) {
    next(error);
  }
});
