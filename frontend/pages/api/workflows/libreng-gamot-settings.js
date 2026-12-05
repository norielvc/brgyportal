import { authenticateToken } from "../../../src/lib/api-auth";
import { supabase } from "../../../lib/supabase";
import {
  getLibrengGamotSettings,
  saveLibrengGamotSettings,
} from "../../../src/lib/librengGamotConfig";

export default async function handler(req, res) {
  const user = await authenticateToken(req, res);
  if (!user) return;

  const tenantId = user.tenant_id || req.headers["x-tenant-id"];
  if (!tenantId) {
    return res
      .status(403)
      .json({ success: false, message: "Tenant context required" });
  }

  if (req.method === "GET") {
    const settings = await getLibrengGamotSettings(supabase, tenantId);
    return res.status(200).json({ success: true, data: settings });
  }

  if (req.method === "PUT") {
    const role = String(user.role || "").toLowerCase();
    if (!["admin", "superadmin", "captain", "secretary"].includes(role)) {
      return res.status(403).json({
        success: false,
        message: "Only admin, secretary, or barangay chairman can update Libreng Gamot medicines",
      });
    }

    try {
      const saved = await saveLibrengGamotSettings(
        supabase,
        tenantId,
        req.body?.settings || req.body,
      );
      return res.status(200).json({
        success: true,
        message: "Libreng Gamot medicine list saved",
        data: saved,
      });
    } catch (error) {
      console.error("[libreng-gamot-settings] save:", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Failed to save Libreng Gamot settings",
      });
    }
  }

  return res.status(405).json({ success: false, message: "Method not allowed" });
}
