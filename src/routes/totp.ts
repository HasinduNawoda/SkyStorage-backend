import { Router, Request, Response } from "express";
import * as OTPAuth from "otpauth";
import QRCode from "qrcode";
import { db } from "../db";
import { requireAuth } from "../middleware/requireAuth";
import { logAudit } from "../utils/auditLog";
import crypto from "crypto";
import bcrypt from "bcrypt";

export const totpRouter = Router();

const generateBackupCodes = () => {
  return Array.from({ length: 8 }, () => crypto.randomBytes(4).toString("hex"));
};

totpRouter.post("/setup", requireAuth, async (req: Request, res: Response) => {
  try {
    const user = await db.user.findUnique({ where: { id: req.userId } });
    if (!user) return res.status(404).json({ error: "User not found" });

    const secret = new OTPAuth.Secret({ size: 20 });
    
    await db.user.update({
      where: { id: user.id },
      data: { totpSecret: secret.base32 }
    });

    const totp = new OTPAuth.TOTP({
      issuer: "SkyStorage",
      label: user.email,
      algorithm: "SHA1",
      digits: 6,
      period: 30,
      secret
    });

    const uri = totp.toString();
    const qrCode = await QRCode.toDataURL(uri);

    res.json({ qrCode, secret: secret.base32 });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

totpRouter.post("/verify", requireAuth, async (req: Request, res: Response) => {
  try {
    const { code } = req.body;
    if (!code) return res.status(400).json({ error: "Code required" });

    const user = await db.user.findUnique({ where: { id: req.userId } });
    if (!user || !user.totpSecret) return res.status(400).json({ error: "TOTP not setup" });

    const totp = new OTPAuth.TOTP({
      issuer: "SkyStorage",
      label: user.email,
      algorithm: "SHA1",
      digits: 6,
      period: 30,
      secret: OTPAuth.Secret.fromBase32(user.totpSecret)
    });

    const delta = totp.validate({ token: code, window: 1 });
    if (delta === null) {
      return res.status(400).json({ error: "Invalid code" });
    }

    const backupCodes = generateBackupCodes();
    const hashedCodes = await Promise.all(backupCodes.map(c => bcrypt.hash(c, 10)));

    await db.user.update({
      where: { id: user.id },
      data: { 
        totpEnabled: true,
        totpBackupCodes: hashedCodes
      }
    });

    await logAudit({
      userId: user.id,
      action: "2fa_enabled",
      req
    });

    res.json({ backupCodes });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

totpRouter.post("/disable", requireAuth, async (req: Request, res: Response) => {
  try {
    const { password } = req.body;
    if (!password || typeof password !== "string") {
      return res.status(400).json({ error: "Password required" });
    }
    const user = await db.user.findUnique({ where: { id: req.userId } });
    
    if (!user) return res.status(404).json({ error: "User not found" });
    
    const isCorrect = await bcrypt.compare(password, user.passwordHash);
    if (!isCorrect) return res.status(400).json({ error: "Incorrect password" });

    await db.user.update({
      where: { id: user.id },
      data: {
        totpEnabled: false,
        totpSecret: null,
        totpBackupCodes: []
      }
    });

    await logAudit({
      userId: user.id,
      action: "2fa_disabled",
      req
    });

    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});
