import { authenticateToken } from "../../../src/lib/api-auth";
import { supabase } from "../../../lib/supabase";

const UPPERCASE_FIELDS = ["violation_type", "description", "or_number", "status"];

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
    try {
      const { business_id, status } = req.query;

      let query = supabase
        .from("business_fines")
        .select("*, businesses:business_id (id, business_name, owner_name)")
        .eq("tenant_id", tenantId)
        .order("date_issued", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(500);

      if (business_id) query = query.eq("business_id", business_id);
      if (status && status !== "ALL") {
        query = query.eq("status", String(status).toUpperCase());
      }

      const { data, error } = await query;
      if (error) {
        if (
          error.code === "PGRST205" ||
          /does not exist|schema cache/i.test(error.message || "")
        ) {
          return res.status(200).json({
            success: true,
            data: [],
            tableMissing: true,
          });
        }
        throw error;
      }

      const userIds = [
        ...new Set(
          (data || [])
            .flatMap((f) => [f.recorded_by, f.collected_by])
            .filter(Boolean),
        ),
      ];
      let usersById = {};
      if (userIds.length > 0) {
        const { data: users } = await supabase
          .from("users")
          .select("id, first_name, last_name, email")
          .in("id", userIds);
        (users || []).forEach((u) => {
          usersById[u.id] = u;
        });
      }

      const rows = (data || []).map((f) => ({
        ...f,
        recorded_by_user: f.recorded_by ? usersById[f.recorded_by] || null : null,
        collected_by_user: f.collected_by ? usersById[f.collected_by] || null : null,
      }));

      return res.status(200).json({ success: true, data: rows });
    } catch (error) {
      console.error("[business-fines GET]", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Failed to load fines",
      });
    }
  }

  if (req.method === "POST") {
    try {
      const businessId = req.body?.business_id;
      if (!businessId) {
        return res
          .status(400)
          .json({ success: false, message: "Business is required" });
      }

      const violationType = String(req.body?.violation_type || "").trim().toUpperCase();
      if (!violationType) {
        return res
          .status(400)
          .json({ success: false, message: "Violation type is required" });
      }

      const amount = Number(req.body?.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        return res
          .status(400)
          .json({ success: false, message: "Fine amount must be greater than 0" });
      }

      const payload = {
        tenant_id: tenantId,
        business_id: businessId,
        violation_type: violationType,
        description: String(req.body?.description || "").trim().toUpperCase() || null,
        amount,
        date_issued:
          String(req.body?.date_issued || "").trim() ||
          new Date().toISOString().split("T")[0],
        due_date: String(req.body?.due_date || "").trim() || null,
        status: "ACTIVE",
        recorded_by: user._id || user.id || null,
      };

      UPPERCASE_FIELDS.forEach(() => {}); // keep schema explicit

      const { data, error } = await supabase
        .from("business_fines")
        .insert([payload])
        .select("*")
        .single();

      if (error) throw error;

      return res.status(201).json({
        success: true,
        data,
        message: "Active fine issued",
      });
    } catch (error) {
      console.error("[business-fines POST]", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Failed to issue fine",
      });
    }
  }

  return res
    .status(405)
    .json({ success: false, message: "Method not allowed" });
}
