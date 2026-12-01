import { authenticateToken } from "../../../src/lib/api-auth";
import { supabase } from "../../../lib/supabase";

const ADMIN_ROLES = ["admin", "superadmin", "super_admin"];

export default async function handler(req, res) {
  const user = await authenticateToken(req, res);
  if (!user) return;

  const tenantId = user.tenant_id || req.headers["x-tenant-id"];
  const { id } = req.query;

  if (!id) {
    return res
      .status(400)
      .json({ success: false, message: "Fine ID is required" });
  }

  if (req.method === "PUT") {
    try {
      const nextStatus = String(req.body?.status || "").trim().toUpperCase();
      const updates = { updated_at: new Date().toISOString() };

      if (nextStatus === "PAID") {
        updates.status = "PAID";
        updates.or_number =
          String(req.body?.or_number || "").trim().toUpperCase() || null;
        updates.paid_at = req.body?.paid_at || new Date().toISOString();
        updates.collected_by = user._id || user.id || null;
      } else if (nextStatus === "ACTIVE") {
        updates.status = "ACTIVE";
        updates.paid_at = null;
        updates.or_number = null;
        updates.collected_by = null;
      } else if (nextStatus === "WAIVED") {
        const role = String(user.role || "").toLowerCase();
        if (!ADMIN_ROLES.includes(role)) {
          return res.status(403).json({
            success: false,
            message: "Only administrators can waive fines",
          });
        }
        updates.status = "WAIVED";
      }

      if (req.body?.description !== undefined) {
        const desc = String(req.body.description || "").trim().toUpperCase();
        updates.description = desc || null;
      }

      const { data, error } = await supabase
        .from("business_fines")
        .update(updates)
        .eq("id", id)
        .eq("tenant_id", tenantId)
        .select("*")
        .single();

      if (error) throw error;
      if (!data) {
        return res
          .status(404)
          .json({ success: false, message: "Fine record not found" });
      }

      return res.status(200).json({
        success: true,
        data,
        message: nextStatus === "PAID" ? "Fine marked as PAID" : "Fine updated",
      });
    } catch (error) {
      console.error("[business-fines PUT]", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Failed to update fine",
      });
    }
  }

  if (req.method === "DELETE") {
    const role = String(user.role || "").toLowerCase();
    if (!ADMIN_ROLES.includes(role)) {
      return res.status(403).json({
        success: false,
        message: "Only administrators can delete fine records",
      });
    }

    try {
      const { error } = await supabase
        .from("business_fines")
        .delete()
        .eq("id", id)
        .eq("tenant_id", tenantId);

      if (error) throw error;

      return res.status(200).json({
        success: true,
        message: "Fine record deleted",
      });
    } catch (error) {
      console.error("[business-fines DELETE]", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Failed to delete fine",
      });
    }
  }

  return res
    .status(405)
    .json({ success: false, message: "Method not allowed" });
}
