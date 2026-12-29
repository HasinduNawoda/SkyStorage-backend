import { Router, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { requireAuth } from "../middleware/requireAuth";

export const privacyRouter = Router();

const updateSettingsSchema = z.object({
  loginAlertsEnabled: z.boolean().optional(),
  e2eEncryption: z.boolean().optional(),
  encryptionAtRest: z.boolean().optional(),
});

privacyRouter.get("/settings", requireAuth, async (req: Request, res: Response) => {
  try {
    let settings = await db.privacySettings.findUnique({
      where: { userId: req.userId },
    });

    if (!settings) {
      settings = await db.privacySettings.create({
        data: { userId: req.userId as string },
      });
    }

    res.json(settings);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

privacyRouter.patch("/settings", requireAuth, async (req: Request, res: Response) => {
  try {
    const parsed = updateSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
    }

    const updated = await db.privacySettings.upsert({
      where: { userId: req.userId },
      update: parsed.data,
      create: {
        userId: req.userId as string,
        ...parsed.data,
      },
    });

    res.json(updated);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /privacy/login-alerts (for Phase 4)
privacyRouter.get("/login-alerts", requireAuth, async (req: Request, res: Response) => {
  try {
    const alerts = await db.auditLog.findMany({
      where: { 
        userId: req.userId,
        action: "new_device_login"
      },
      orderBy: { createdAt: "desc" }
    });
    res.json(alerts);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

privacyRouter.patch("/login-alerts/:id/dismiss", requireAuth, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    
    // Use metadata field to track dismissal
    const log = await db.auditLog.findUnique({ where: { id } });
    if (!log || log.userId !== req.userId) {
      return res.status(404).json({ error: "Alert not found" });
    }

    const metadata = (log.metadata as Record<string, any>) || {};
    metadata.dismissed = true;

    await db.auditLog.update({
      where: { id },
      data: { metadata }
    });

    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});
