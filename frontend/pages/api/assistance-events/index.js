import { authenticateToken } from "../../../src/lib/api-auth";
import { supabase } from "../../../lib/supabase";

const UPPERCASE_FIELDS = [
  "event_name",
  "assistance_type",
  "item_details",
  "remarks",
  "status",
];

function sanitizeEventPayload(body = {}) {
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

  if (body.event_date !== undefined) {
    const d = String(body.event_date || "").trim();
    payload.event_date = d || new Date().toISOString().split("T")[0];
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
      const { data: events, error } = await supabase
        .from("assistance_events")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("event_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(200);

      if (error) {
        const msg = String(error.message || "");
        if (
          error.code === "PGRST205" ||
          /does not exist|schema cache|assistance_events/i.test(msg)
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

      const eventIds = (events || []).map((e) => e.id).filter(Boolean);
      const statsByEvent = {};
      if (eventIds.length > 0) {
        const { data: claims } = await supabase
          .from("resident_assistances")
          .select("event_id, amount")
          .eq("tenant_id", tenantId)
          .in("event_id", eventIds);

        (claims || []).forEach((c) => {
          if (!c.event_id) return;
          if (!statsByEvent[c.event_id]) {
            statsByEvent[c.event_id] = { recipient_count: 0, total_amount: 0 };
          }
          statsByEvent[c.event_id].recipient_count += 1;
          statsByEvent[c.event_id].total_amount +=
            c.amount != null ? Number(c.amount) || 0 : 0;
        });
      }

      const enriched = (events || []).map((ev) => ({
        ...ev,
        recipient_count: statsByEvent[ev.id]?.recipient_count || 0,
        total_amount: statsByEvent[ev.id]?.total_amount || 0,
      }));

      return res.status(200).json({ success: true, data: enriched });
    } catch (error) {
      console.error("[assistance-events GET]", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Failed to load assistance events",
      });
    }
  }

  if (req.method === "POST") {
    try {
      const sanitized = sanitizeEventPayload(req.body);
      if (!sanitized.event_name) {
        return res
          .status(400)
          .json({ success: false, message: "Event name is required" });
      }
      if (!sanitized.assistance_type) {
        return res
          .status(400)
          .json({ success: false, message: "Assistance type is required" });
      }

      const insertRow = {
        tenant_id: tenantId,
        event_name: sanitized.event_name,
        assistance_type: sanitized.assistance_type,
        amount: sanitized.amount ?? null,
        item_details: sanitized.item_details ?? null,
        event_date:
          sanitized.event_date || new Date().toISOString().split("T")[0],
        remarks: sanitized.remarks ?? null,
        status: sanitized.status || "ACTIVE",
        created_by: user._id || user.id || null,
      };

      const { data, error } = await supabase
        .from("assistance_events")
        .insert([insertRow])
        .select("*")
        .single();

      if (error) {
        const msg = String(error.message || "");
        if (
          error.code === "PGRST205" ||
          /does not exist|schema cache/i.test(msg)
        ) {
          return res.status(400).json({
            success: false,
            tableMissing: true,
            message:
              "Database table assistance_events is not created yet. Please run backend/ADD_RESIDENT_ASSISTANCES.sql in Supabase SQL Editor.",
          });
        }
        throw error;
      }

      return res.status(201).json({
        success: true,
        data: { ...data, recipient_count: 0, total_amount: 0 },
        message: "Assistance event created",
      });
    } catch (error) {
      console.error("[assistance-events POST]", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Failed to create assistance event",
      });
    }
  }

  return res
    .status(405)
    .json({ success: false, message: "Method not allowed" });
}
