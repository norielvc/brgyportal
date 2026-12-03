import { authenticateToken } from "../../../src/lib/api-auth";
import { supabase } from "../../../lib/supabase";
import { allocateBusinessNumbers } from "../../../src/lib/businessSync";

const VALID_STATUSES = new Set(["ACTIVE", "CLOSED", "SUSPENDED"]);

function toUpperOrNull(val) {
  const s = String(val ?? "").trim();
  return s ? s.toUpperCase() : null;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res
      .status(405)
      .json({ success: false, message: "Method not allowed" });
  }

  const user = await authenticateToken(req, res);
  if (!user) return;

  const tenantId = user.tenant_id || req.headers["x-tenant-id"];
  if (!tenantId) {
    return res
      .status(403)
      .json({ success: false, message: "Tenant context required" });
  }

  const rawRows = Array.isArray(req.body?.businesses) ? req.body.businesses : [];
  if (rawRows.length === 0) {
    return res
      .status(400)
      .json({ success: false, message: "No business rows provided" });
  }

  try {
    const { data: existing, error: selErr } = await supabase
      .from("businesses")
      .select("business_name, owner_name, reference_number")
      .eq("tenant_id", tenantId);

    if (selErr) {
      if (
        selErr.code === "PGRST205" ||
        /does not exist|schema cache/i.test(selErr.message || "")
      ) {
        return res.status(400).json({
          success: false,
          tableMissing: true,
          message:
            "Database table businesses is not created yet. Run backend/ADD_BUSINESS_MONITORING.sql in Supabase.",
        });
      }
      throw selErr;
    }

    const existingKeys = new Set();
    const existingRefs = new Set();
    (existing || []).forEach((b) => {
      const key = `${String(b.business_name || "").trim().toUpperCase()}||${String(b.owner_name || "").trim().toUpperCase()}`;
      existingKeys.add(key);
      const ref = String(b.reference_number || "").trim().toUpperCase();
      if (ref && ref !== "MANUAL") existingRefs.add(ref);
    });

    const toInsert = [];
    let skippedDuplicates = 0;
    let invalidCount = 0;
    const todayIso = new Date().toISOString().split("T")[0];
    const actorId = user._id || user.id || null;

    rawRows.forEach((row) => {
      const businessName = toUpperOrNull(row.business_name);
      if (!businessName) {
        invalidCount += 1;
        return;
      }

      const ownerName = toUpperOrNull(row.owner_name);
      const rawRef = toUpperOrNull(row.reference_number);
      const ref = rawRef && rawRef !== "MANUAL" ? rawRef : null;
      const key = `${businessName}||${ownerName || ""}`;

      if (existingKeys.has(key) || (ref && existingRefs.has(ref))) {
        skippedDuplicates += 1;
        return;
      }

      existingKeys.add(key);
      if (ref) existingRefs.add(ref);

      const rawStatus = toUpperOrNull(row.status);
      const status = VALID_STATUSES.has(rawStatus) ? rawStatus : "ACTIVE";

      toInsert.push({
        tenant_id: tenantId,
        business_name: businessName,
        business_type: toUpperOrNull(row.business_type),
        owner_name: ownerName,
        contact_number: toUpperOrNull(row.contact_number),
        business_address: toUpperOrNull(row.business_address),
        reference_number: ref,
        permit_status: toUpperOrNull(row.permit_status) || "MANUAL",
        status,
        application_date: todayIso,
        created_by: actorId,
      });
    });

    if (toInsert.length > 0) {
      const nums = await allocateBusinessNumbers(supabase, tenantId, toInsert.length);
      const rowsWithIds = toInsert.map((row, idx) => ({
        ...row,
        ...(nums[idx] ? { business_number: nums[idx] } : {}),
      }));
      const { error: insErr } = await supabase
        .from("businesses")
        .insert(rowsWithIds);
      if (insErr) throw insErr;
    }

    return res.status(200).json({
      success: true,
      inserted: toInsert.length,
      skippedDuplicates,
      invalidCount,
      message: `Uploaded ${toInsert.length} business(es)${
        skippedDuplicates ? `, ${skippedDuplicates} duplicate(s) skipped` : ""
      }${invalidCount ? `, ${invalidCount} invalid row(s) skipped` : ""}.`,
    });
  } catch (error) {
    console.error("[businesses/bulk POST]", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to bulk upload businesses",
    });
  }
}
