import {
  DEFAULT_LIBRENG_GAMOT_MEDICINES,
  getLibrengGamotSettings,
} from "../../../src/lib/librengGamotConfig";

/**
 * PUBLIC GET /api/portal/libreng-gamot-medicines
 * Returns the configurable medicine dropdown list for the tenant.
 */
export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ success: false, message: "Method not allowed" });
  }

  const tenantId = (req.headers["x-tenant-id"] || req.query?.tenantId || "")
    .toString()
    .trim()
    .toLowerCase();

  try {
    const { supabase, isSupabaseServerConfigured } = await import(
      "../../../lib/supabase"
    );
    if (!isSupabaseServerConfigured() || !tenantId) {
      return res.status(200).json({
        success: true,
        medicines: DEFAULT_LIBRENG_GAMOT_MEDICINES,
      });
    }

    const settings = await getLibrengGamotSettings(supabase, tenantId);
    return res.status(200).json({
      success: true,
      medicines: settings.medicines,
    });
  } catch (err) {
    console.error("[portal/libreng-gamot-medicines] error:", err);
    return res.status(200).json({
      success: true,
      medicines: DEFAULT_LIBRENG_GAMOT_MEDICINES,
    });
  }
}
