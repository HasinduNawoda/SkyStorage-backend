import { db } from "../db";
import { Request } from "express";

export async function logAudit(params: {
  userId: string;
  action: string;
  detail?: string;
  req?: Request;
  metadata?: Record<string, unknown>;
}) {
  try {
    let ipAddress = "Unknown IP";
    let userAgent = "Unknown Browser";

    if (params.req) {
      ipAddress = params.req.ip || params.req.connection?.remoteAddress || "Unknown IP";
      userAgent = params.req.headers["user-agent"] || "Unknown Browser";
    }

    await db.auditLog.create({
      data: {
        userId: params.userId,
        action: params.action,
        detail: params.detail,
        ipAddress,
        userAgent,
        metadata: (params.metadata || {}) as any,
      },
    });
  } catch (err) {
    console.error("Failed to write audit log:", err);
  }
}
