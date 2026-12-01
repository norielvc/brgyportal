function toUpperOrNull(val) {
  const s = String(val ?? "").trim();
  return s ? s.toUpperCase() : null;
}

function toIsoDate(raw) {
  if (!raw) return new Date().toISOString().split("T")[0];
  const m = String(raw).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : new Date().toISOString().split("T")[0];
}

export function extractBusinessFromRequest(reqRow = {}) {
  const details = reqRow.details || {};
  const businessName =
    toUpperOrNull(details.businessName || details.business_name) ||
    toUpperOrNull(reqRow.business_name) ||
    "UNNAMED BUSINESS";

  return {
    tenant_id: reqRow.tenant_id,
    resident_id: reqRow.resident_id || null,
    source_request_id: reqRow.id,
    reference_number: toUpperOrNull(reqRow.reference_number),
    business_name: businessName,
    business_type: toUpperOrNull(
      details.natureOfBusiness || details.business_type || reqRow.business_type,
    ),
    owner_name: toUpperOrNull(details.ownerFullName || reqRow.full_name),
    contact_number: toUpperOrNull(reqRow.contact_number),
    business_address: toUpperOrNull(
      details.businessAddress || details.business_address || reqRow.address,
    ),
    permit_status: toUpperOrNull(reqRow.status),
    application_date: toIsoDate(details.applicationDate || reqRow.created_at),
  };
}

export async function upsertBusinessFromPermitRequest(supabase, reqRow) {
  if (!reqRow || reqRow.certificate_type !== "business_permit" || !reqRow.tenant_id) {
    return null;
  }

  const mapped = extractBusinessFromRequest(reqRow);

  const { data: existing, error: selErr } = await supabase
    .from("businesses")
    .select("id, status")
    .eq("tenant_id", reqRow.tenant_id)
    .eq("source_request_id", reqRow.id)
    .maybeSingle();

  if (selErr) {
    if (selErr.code === "PGRST205" || /does not exist|schema cache/i.test(selErr.message || "")) {
      return { tableMissing: true };
    }
    throw selErr;
  }

  if (existing) {
    const { data: updated, error: updErr } = await supabase
      .from("businesses")
      .update({
        permit_status: mapped.permit_status,
        reference_number: mapped.reference_number,
        business_name: mapped.business_name,
        business_type: mapped.business_type,
        owner_name: mapped.owner_name,
        contact_number: mapped.contact_number,
        business_address: mapped.business_address,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id)
      .select("*")
      .single();
    if (updErr) throw updErr;
    return updated;
  }

  const { data: inserted, error: insErr } = await supabase
    .from("businesses")
    .insert([{ ...mapped, status: "ACTIVE" }])
    .select("*")
    .single();
  if (insErr) throw insErr;
  return inserted;
}

export async function syncBusinessesFromCertificates(supabase, tenantId) {
  const { data: certRows, error: certErr } = await supabase
    .from("certificate_requests")
    .select(
      "id, tenant_id, resident_id, reference_number, certificate_type, full_name, address, contact_number, status, details, created_at",
    )
    .eq("tenant_id", tenantId)
    .in("certificate_type", ["business_permit", "business_closure"])
    .order("created_at", { ascending: false })
    .limit(1000);

  if (certErr) throw certErr;

  const permitRequests = (certRows || []).filter(
    (r) => r.certificate_type === "business_permit",
  );
  const closureRequests = (certRows || []).filter(
    (r) =>
      r.certificate_type === "business_closure" &&
      ["released", "completed"].includes(String(r.status || "").toLowerCase()),
  );

  const { data: existingBusinesses, error: bizErr } = await supabase
    .from("businesses")
    .select("id, source_request_id, business_name, permit_status, status")
    .eq("tenant_id", tenantId);

  if (bizErr) {
    if (
      bizErr.code === "PGRST205" ||
      /does not exist|schema cache/i.test(bizErr.message || "")
    ) {
      return { tableMissing: true, syncedCount: 0 };
    }
    throw bizErr;
  }

  const bySourceId = {};
  (existingBusinesses || []).forEach((b) => {
    if (b.source_request_id) bySourceId[b.source_request_id] = b;
  });

  const toInsert = [];
  const toUpdate = [];

  permitRequests.forEach((reqRow) => {
    const mapped = extractBusinessFromRequest(reqRow);
    const existing = bySourceId[reqRow.id];
    if (!existing) {
      toInsert.push({ ...mapped, status: "ACTIVE" });
    } else if (existing.permit_status !== mapped.permit_status) {
      toUpdate.push({
        id: existing.id,
        permit_status: mapped.permit_status,
        reference_number: mapped.reference_number,
        business_name: mapped.business_name,
        business_type: mapped.business_type,
        owner_name: mapped.owner_name,
        contact_number: mapped.contact_number,
        business_address: mapped.business_address,
        updated_at: new Date().toISOString(),
      });
    }
  });

  if (toInsert.length > 0) {
    const { error: insErr } = await supabase.from("businesses").insert(toInsert);
    if (insErr) throw insErr;
  }

  for (const upd of toUpdate) {
    const { id, ...fields } = upd;
    await supabase.from("businesses").update(fields).eq("id", id);
  }

  // Mark closed businesses when a business_closure request is released
  if (closureRequests.length > 0) {
    const closedNames = new Set(
      closureRequests
        .map((c) => toUpperOrNull(c.details?.businessName || c.details?.business_name))
        .filter(Boolean),
    );
    if (closedNames.size > 0) {
      const { data: activeBiz } = await supabase
        .from("businesses")
        .select("id, business_name, status")
        .eq("tenant_id", tenantId)
        .eq("status", "ACTIVE");

      const toCloseIds = (activeBiz || [])
        .filter((b) => closedNames.has(toUpperOrNull(b.business_name)))
        .map((b) => b.id);

      if (toCloseIds.length > 0) {
        await supabase
          .from("businesses")
          .update({ status: "CLOSED", updated_at: new Date().toISOString() })
          .in("id", toCloseIds);
      }
    }
  }

  return {
    tableMissing: false,
    syncedCount: toInsert.length,
    updatedCount: toUpdate.length,
  };
}
