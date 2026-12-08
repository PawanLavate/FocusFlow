import "dotenv/config";
import cors from "cors";
import express from "express";
import { prisma } from "./config/database.ts";
import { authRouter } from "./routes/auth.ts";
import { dashboardRouter } from "./routes/dashboard.ts";
import { syncRouter } from "./routes/sync.ts";

const app = express();
const port = Number(process.env.PORT ?? 3000);
const frontendOrigin = process.env.FRONTEND_ORIGIN ?? "http://localhost:5173";
if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is required. Copy backend/.env.example to backend/.env and set a secret.");

app.disable("x-powered-by");
app.use(cors({
  origin(origin, callback) {
    if (!origin || origin === frontendOrigin || origin.startsWith("chrome-extension://")) {
      callback(null, true);
      return;
    }
    callback(new Error("This origin is not allowed by the Focus Flow API."));
  }
}));
app.use(express.json({ limit: "2mb" }));

app.get("/", (_request, response) => {
  response.json({
    name: "Focus Flow API",
    status: "running",
    endpoints: {
      health: "GET /api/health",
      register: "POST /api/auth/register",
      login: "POST /api/auth/login",
      account: "GET /api/auth/me",
      sync: "POST /api/extension/sync",
      dashboard: "GET /api/dashboard/summary"
    }
  });
});

app.get("/api/health", async (_request, response) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    response.json({ status: "ok", database: "connected" });
  } catch {
    response.status(503).json({ status: "error", database: "unavailable" });
  }
});

app.use("/api/auth", authRouter);
app.use("/api/extension", syncRouter);
app.use("/api/dashboard", dashboardRouter);
app.use((_request, response) => response.status(404).json({ error: "Route not found." }));
app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
  console.error("API request failed:", error);
  response.status(500).json({ error: "The server could not complete the request." });
});

const server = app.listen(port, () => {
  console.log(`Focus Flow API listening at http://localhost:${port}`);
});

async function shutdown() {
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
