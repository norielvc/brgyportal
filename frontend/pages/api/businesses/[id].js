import { authenticateToken } from "../../../src/lib/api-auth";
import { supabase } from "../../../lib/supabase";

const ADMIN_ROLES = ["admin", "superadmin", "super_admin"];
const UPPERCASE_FIELDS = [
  "business_name",
  "business_type",
  "owner_name",
  "contact_number",
  "business_address",
  "reference_number",
  "status",
  "remarks",
];

export default async function handler(req, res) {
  const user = await authenticateToken(req, res);
  if (!user) return;

  const tenantId = user.tenant_id || req.headers["x-tenant-id"];
  const { id } = req.query;

  if (!id) {
    return res
      .status(400)
      .json({ success: false, message: "Business ID is required" });
  }

  if (req.method === "PUT") {
    try {
      const updates = { updated_at: new Date().toISOString() };
      UPPERCASE_FIELDS.forEach((field) => {
        if (req.body?.[field] !== undefined) {
          const trimmed = String(req.body[field] ?? "").trim();
          updates[field] = trimmed ? trimmed.toUpperCase() : null;
        }
      });

      const { data, error } = await supabase
        .from("businesses")
        .update(updates)
        .eq("id", id)
        .eq("tenant_id", tenantId)
        .select("*")
        .single();

      if (error) throw error;
      if (!data) {
        return res
          .status(404)
          .json({ success: false, message: "Business not found" });
      }

      return res.status(200).json({
        success: true,
        data,
        message: "Business updated",
      });
    } catch (error) {
      console.error("[businesses PUT]", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Failed to update business",
      });
    }
  }

  if (req.method === "DELETE") {
    const role = String(user.role || "").toLowerCase();
    if (!ADMIN_ROLES.includes(role)) {
      return res.status(403).json({
        success: false,
        message: "Only administrators can delete business records",
      });
    }

    try {
      const { error } = await supabase
        .from("businesses")
        .delete()
        .eq("id", id)
        .eq("tenant_id", tenantId);

      if (error) throw error;

      return res.status(200).json({
        success: true,
        message: "Business record deleted",
      });
    } catch (error) {
      console.error("[businesses DELETE]", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Failed to delete business",
      });
    }
  }

  return res
    .status(405)
    .json({ success: false, message: "Method not allowed" });
}
