import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { getSentryStatus } from "../instrument";
import { deployedCommit, deployedVersion } from "../lib/build-info";

const router: IRouter = Router();

router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({
    status: "ok",
    version: deployedVersion(),
    commit: deployedCommit(),
    observability: { sentry: getSentryStatus() },
  });
  res.json(data);
});

export default router;
