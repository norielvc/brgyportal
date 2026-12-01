import { authenticateToken } from "../../../src/lib/api-auth";
import { supabase } from "../../../lib/supabase";

const ADMIN_ROLES = ["admin", "superadmin", "super_admin"];
const UPPERCASE_FIELDS = [
  "event_name",
  "assistance_type",
  "item_details",
  "remarks",
  "status",
];

export default async function handler(req, res) {
  const user = await authenticateToken(req, res);
  if (!user) return;

  const tenantId = user.tenant_id || req.headers["x-tenant-id"];
  const { id } = req.query;

  if (!id) {
    return res
      .status(400)
      .json({ success: false, message: "Event ID is required" });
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

      if (req.body?.amount !== undefined) {
        if (req.body.amount === "" || req.body.amount === null) {
          updates.amount = null;
        } else {
          const num = Number(req.body.amount);
          updates.amount = Number.isFinite(num) && num >= 0 ? num : null;
        }
      }

      if (req.body?.event_date !== undefined) {
        const d = String(req.body.event_date || "").trim();
        if (d) updates.event_date = d;
      }

      const { data, error } = await supabase
        .from("assistance_events")
        .update(updates)
        .eq("id", id)
        .eq("tenant_id", tenantId)
        .select("*")
        .single();

      if (error) throw error;
      if (!data) {
        return res
          .status(404)
          .json({ success: false, message: "Event not found" });
      }

      return res.status(200).json({
        success: true,
        data,
        message: "Event updated",
      });
    } catch (error) {
      console.error("[assistance-events PUT]", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Failed to update event",
      });
    }
  }

  if (req.method === "DELETE") {
    const role = String(user.role || "").toLowerCase();
    if (!ADMIN_ROLES.includes(role)) {
      return res.status(403).json({
        success: false,
        message: "Only administrators can delete assistance events",
      });
    }

    try {
      await supabase
        .from("resident_assistances")
        .delete()
        .eq("event_id", id)
        .eq("tenant_id", tenantId);

      const { error } = await supabase
        .from("assistance_events")
        .delete()
        .eq("id", id)
        .eq("tenant_id", tenantId);

      if (error) throw error;

      return res.status(200).json({
        success: true,
        message: "Assistance event deleted",
      });
    } catch (error) {
      console.error("[assistance-events DELETE]", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Failed to delete event",
      });
    }
  }

  return res
    .status(405)
    .json({ success: false, message: "Method not allowed" });
}
