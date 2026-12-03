import { authenticateToken } from "../../../src/lib/api-auth";
import { supabase } from "../../../lib/supabase";
import {
  allocateBusinessNumbers,
  syncBusinessesFromCertificates,
} from "../../../src/lib/businessSync";

const UPPERCASE_FIELDS = [
  "business_name",
  "business_type",
  "owner_name",
  "contact_number",
  "business_address",
  "reference_number",
  "permit_status",
  "status",
  "remarks",
];

function sanitizeBusinessPayload(body = {}) {
  const payload = {};
  UPPERCASE_FIELDS.forEach((field) => {
    const val = body[field];
    if (val === undefined) return;
    const trimmed = String(val ?? "").trim();
    payload[field] = trimmed ? trimmed.toUpperCase() : null;
  });

  if (body.application_date !== undefined) {
    const d = String(body.application_date || "").trim();
    payload.application_date = d || new Date().toISOString().split("T")[0];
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
      // Auto-sync all business_permit requests so every permit request appears as a business
      if (req.query.sync !== "false") {
        const syncResult = await syncBusinessesFromCertificates(supabase, tenantId);
        if (syncResult.tableMissing) {
          return res.status(200).json({
            success: true,
            data: [],
            tableMissing: true,
            message: "Run backend/ADD_BUSINESS_MONITORING.sql in Supabase first.",
          });
        }
      }

      const { data: businesses, error } = await supabase
        .from("businesses")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false })
        .limit(1000);

      if (error) {
        if (
          error.code === "PGRST205" ||
          /does not exist|schema cache/i.test(error.message || "")
        ) {
          return res.status(200).json({
            success: true,
            data: [],
            tableMissing: true,
            message: "Run backend/ADD_BUSINESS_MONITORING.sql in Supabase first.",
          });
        }
        throw error;
      }

      const bizIds = (businesses || []).map((b) => b.id).filter(Boolean);
      const fineStatsByBiz = {};

      if (bizIds.length > 0) {
        const { data: fines } = await supabase
          .from("business_fines")
          .select("business_id, amount, status")
          .eq("tenant_id", tenantId)
          .in("business_id", bizIds);

        (fines || []).forEach((f) => {
          if (!f.business_id) return;
          if (!fineStatsByBiz[f.business_id]) {
            fineStatsByBiz[f.business_id] = {
              active_fines_count: 0,
              active_fines_amount: 0,
              paid_fines_count: 0,
              paid_fines_amount: 0,
            };
          }
          const amt = Number(f.amount) || 0;
          const st = String(f.status || "ACTIVE").toUpperCase();
          if (st === "ACTIVE") {
            fineStatsByBiz[f.business_id].active_fines_count += 1;
            fineStatsByBiz[f.business_id].active_fines_amount += amt;
          } else if (st === "PAID") {
            fineStatsByBiz[f.business_id].paid_fines_count += 1;
            fineStatsByBiz[f.business_id].paid_fines_amount += amt;
          }
        });
      }

      const enriched = (businesses || []).map((b) => ({
        ...b,
        active_fines_count: fineStatsByBiz[b.id]?.active_fines_count || 0,
        active_fines_amount: fineStatsByBiz[b.id]?.active_fines_amount || 0,
        paid_fines_count: fineStatsByBiz[b.id]?.paid_fines_count || 0,
        paid_fines_amount: fineStatsByBiz[b.id]?.paid_fines_amount || 0,
      }));

      return res.status(200).json({ success: true, data: enriched });
    } catch (error) {
      console.error("[businesses GET]", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Failed to load businesses",
      });
    }
  }

  if (req.method === "POST") {
    try {
      const sanitized = sanitizeBusinessPayload(req.body);
      if (!sanitized.business_name) {
        return res
          .status(400)
          .json({ success: false, message: "Business name is required" });
      }

      const [generatedBizNum] = await allocateBusinessNumbers(supabase, tenantId, 1);

      const insertRow = {
        tenant_id: tenantId,
        resident_id: req.body?.resident_id || null,
        ...(generatedBizNum ? { business_number: generatedBizNum } : {}),
        business_name: sanitized.business_name,
        business_type: sanitized.business_type ?? null,
        owner_name: sanitized.owner_name ?? null,
        contact_number: sanitized.contact_number ?? null,
        business_address: sanitized.business_address ?? null,
        reference_number: sanitized.reference_number ?? null,
        permit_status: sanitized.permit_status ?? "MANUAL",
        status: sanitized.status || "ACTIVE",
        application_date:
          sanitized.application_date || new Date().toISOString().split("T")[0],
        remarks: sanitized.remarks ?? null,
        created_by: user._id || user.id || null,
      };

      const { data, error } = await supabase
        .from("businesses")
        .insert([insertRow])
        .select("*")
        .single();

      if (error) {
        if (
          error.code === "PGRST205" ||
          /does not exist|schema cache/i.test(error.message || "")
        ) {
          return res.status(400).json({
            success: false,
            tableMissing: true,
            message:
              "Database table businesses is not created yet. Run backend/ADD_BUSINESS_MONITORING.sql in Supabase.",
          });
        }
        throw error;
      }

      return res.status(201).json({
        success: true,
        data: {
          ...data,
          active_fines_count: 0,
          active_fines_amount: 0,
          paid_fines_count: 0,
          paid_fines_amount: 0,
        },
        message: "Business registered",
      });
    } catch (error) {
      console.error("[businesses POST]", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Failed to register business",
      });
    }
  }

  return res
    .status(405)
    .json({ success: false, message: "Method not allowed" });
}
