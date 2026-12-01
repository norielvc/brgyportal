import { authenticateToken } from "../../../src/lib/api-auth";
import { supabase } from "../../../lib/supabase";

const ADMIN_ROLES = ["admin", "superadmin", "super_admin"];
const UPPERCASE_FIELDS = [
  "assistance_type",
  "program_name",
  "item_details",
  "voucher_or_ref_no",
  "remarks",
];

export default async function handler(req, res) {
  const user = await authenticateToken(req, res);
  if (!user) return;

  const tenantId = user.tenant_id || req.headers["x-tenant-id"];
  if (!tenantId) {
    return res
      .status(403)
      .json({ success: false, message: "Tenant context required" });
  }

  const role = String(user.role || "").toLowerCase();
  if (!ADMIN_ROLES.includes(role)) {
    return res.status(403).json({
      success: false,
      message: "Only administrators can modify or delete assistance records",
    });
  }

  const { id } = req.query;

  if (req.method === "PUT") {
    try {
      const updates = { updated_at: new Date().toISOString() };
      UPPERCASE_FIELDS.forEach((field) => {
        if (req.body?.[field] !== undefined) {
          const trimmed = String(req.body[field] ?? "").trim();
          updates[field] = trimmed ? trimmed.toUpperCase() : null;
        }
      });
      if (req.body?.amount !== undefined) {
        if (req.body.amount === "" || req.body.amount === null) {
          updates.amount = null;
        } else {
          const num = Number(req.body.amount);
          updates.amount = Number.isFinite(num) && num >= 0 ? num : null;
        }
      }
      if (req.body?.date_received) {
        updates.date_received = String(req.body.date_received).trim();
      }

      const { data, error } = await supabase
        .from("resident_assistances")
        .update(updates)
        .eq("id", id)
        .eq("tenant_id", tenantId)
        .select()
        .single();

      if (error) throw error;
      return res.status(200).json({ success: true, data });
    } catch (error) {
      console.error("[resident-assistances PUT]", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Failed to update assistance record",
      });
    }
  }

  if (req.method === "DELETE") {
    try {
      const { error } = await supabase
        .from("resident_assistances")
        .delete()
        .eq("id", id)
        .eq("tenant_id", tenantId);

      if (error) throw error;
      return res.status(200).json({
        success: true,
        message: "Assistance record deleted",
      });
    } catch (error) {
      console.error("[resident-assistances DELETE]", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Failed to delete assistance record",
      });
    }
  }

  return res
    .status(405)
    .json({ success: false, message: "Method not allowed" });
}
