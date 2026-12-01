import { authenticateToken } from "../../../src/lib/api-auth";
import { supabase } from "../../../lib/supabase";

const UPPERCASE_FIELDS = [
  "assistance_type",
  "program_name",
  "item_details",
  "voucher_or_ref_no",
  "remarks",
];

function sanitizeAssistancePayload(body = {}) {
  const payload = {};
  UPPERCASE_FIELDS.forEach((field) => {
    const val = body[field];
    if (val === undefined) return;
    const trimmed = String(val ?? "").trim();
    payload[field] = trimmed ? trimmed.toUpperCase() : null;
  });

  if (body.amount !== undefined) {
    if (body.amount === "" || body.amount === null) {
      payload.amount = null;
    } else {
      const num = Number(body.amount);
      payload.amount = Number.isFinite(num) && num >= 0 ? num : null;
    }
  }

  if (body.date_received !== undefined) {
    const d = String(body.date_received || "").trim();
    payload.date_received = d || new Date().toISOString().split("T")[0];
  }

  return payload;
}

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
      const { resident_id, event_id, assistance_type, date_from, date_to, search } =
        req.query;

      let query = supabase
        .from("resident_assistances")
        .select(
          "*, residents:resident_id (id, first_name, middle_name, last_name, suffix, full_name, purok, residential_address, ec_card_number)",
        )
        .eq("tenant_id", tenantId)
        .order("date_received", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(500);

      if (resident_id) query = query.eq("resident_id", resident_id);
      if (event_id) query = query.eq("event_id", event_id);
      if (assistance_type && assistance_type !== "ALL") {
        query = query.eq("assistance_type", String(assistance_type).toUpperCase());
      }
      if (date_from) query = query.gte("date_received", date_from);
      if (date_to) query = query.lte("date_received", date_to);

      const { data, error } = await query;
      if (error) {
        const msg = String(error.message || "");
        if (
          error.code === "PGRST205" ||
          /does not exist|schema cache/i.test(msg)
        ) {
          return res.status(200).json({
            success: true,
            data: [],
            tableMissing: true,
            message: "Run backend/ADD_RESIDENT_ASSISTANCES.sql in Supabase first.",
          });
        }
        throw error;
      }

      const recorderIds = [
        ...new Set((data || []).map((r) => r.recorded_by).filter(Boolean)),
      ];
      let usersById = {};
      if (recorderIds.length > 0) {
        const { data: users } = await supabase
          .from("users")
          .select("id, first_name, last_name, email")
          .in("id", recorderIds);
        (users || []).forEach((u) => {
          usersById[u.id] = u;
        });
      }

      let rows = (data || []).map((row) => ({
        ...row,
        recorded_by_user: row.recorded_by ? usersById[row.recorded_by] || null : null,
      }));

      if (search && String(search).trim()) {
        const term = String(search).trim().toLowerCase();
        rows = rows.filter((row) => {
          const rName = String(
            row.residents?.full_name ||
              [
                row.residents?.first_name,
                row.residents?.middle_name,
                row.residents?.last_name,
              ]
                .filter(Boolean)
                .join(" "),
          ).toLowerCase();
          return (
            rName.includes(term) ||
            String(row.assistance_type || "").toLowerCase().includes(term) ||
            String(row.program_name || "").toLowerCase().includes(term) ||
            String(row.item_details || "").toLowerCase().includes(term) ||
            String(row.voucher_or_ref_no || "").toLowerCase().includes(term)
          );
        });
      }

      return res.status(200).json({ success: true, data: rows });
    } catch (error) {
      console.error("[resident-assistances GET]", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Failed to load resident assistances",
      });
    }
  }

  if (req.method === "POST") {
    try {
      const residentId = req.body?.resident_id;
      if (!residentId) {
        return res
          .status(400)
          .json({ success: false, message: "Resident is required" });
      }

      const sanitized = sanitizeAssistancePayload(req.body);
      if (!sanitized.assistance_type) {
        return res
          .status(400)
          .json({ success: false, message: "Assistance type is required" });
      }

      const eventId = req.body?.event_id || null;

      if (!req.body?.force) {
        if (eventId) {
          const { data: sameEventRows } = await supabase
            .from("resident_assistances")
            .select("id, assistance_type, program_name, amount, item_details, date_received")
            .eq("tenant_id", tenantId)
            .eq("event_id", eventId)
            .eq("resident_id", residentId)
            .limit(1);

          const sameEventClaim = Array.isArray(sameEventRows) ? sameEventRows[0] : null;
          if (sameEventClaim) {
            return res.status(409).json({
              success: false,
              duplicateWarning: true,
              sameEvent: true,
              recentClaim: sameEventClaim,
              message: `Resident is already recorded in this event (${sameEventClaim.date_received}).`,
            });
          }
        }

        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - 30);
        const cutoffIso = cutoff.toISOString().split("T")[0];

        let dupQuery = supabase
          .from("resident_assistances")
          .select("id, assistance_type, program_name, amount, item_details, date_received")
          .eq("tenant_id", tenantId)
          .eq("resident_id", residentId)
          .eq("assistance_type", sanitized.assistance_type)
          .gte("date_received", cutoffIso)
          .order("date_received", { ascending: false })
          .limit(1);

        if (sanitized.program_name) {
          dupQuery = dupQuery.eq("program_name", sanitized.program_name);
        }

        const { data: recentRows } = await dupQuery;
        const recentClaim = Array.isArray(recentRows) ? recentRows[0] : null;
        if (recentClaim) {
          return res.status(409).json({
            success: false,
            duplicateWarning: true,
            recentClaim,
            message: `Resident already received ${recentClaim.assistance_type} on ${recentClaim.date_received}.`,
          });
        }
      }

      const insertRow = {
        tenant_id: tenantId,
        event_id: eventId,
        resident_id: residentId,
        assistance_type: sanitized.assistance_type,
        program_name: sanitized.program_name ?? null,
        amount: sanitized.amount ?? null,
        item_details: sanitized.item_details ?? null,
        date_received:
          sanitized.date_received || new Date().toISOString().split("T")[0],
        voucher_or_ref_no: sanitized.voucher_or_ref_no ?? null,
        remarks: sanitized.remarks ?? null,
        recorded_by: user._id || user.id || null,
      };

      const { data, error } = await supabase
        .from("resident_assistances")
        .insert([insertRow])
        .select(
          "*, residents:resident_id (id, first_name, middle_name, last_name, suffix, full_name, purok, residential_address, ec_card_number)",
        )
        .single();

      if (error) throw error;

      return res.status(201).json({
        success: true,
        data,
        message: "Assistance recorded successfully",
      });
    } catch (error) {
      console.error("[resident-assistances POST]", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Failed to record assistance",
      });
    }
  }

  return res
    .status(405)
    .json({ success: false, message: "Method not allowed" });
}
