function unlinkErrorMessage(error) {
  const msg = String(error?.message || "");
  if (msg.includes("certificate_requests_resident_id_fkey")) {
    return "This resident is still linked to certificate requests. The server could not unlink them automatically.";
  }
  if (msg.includes("foreign key constraint")) {
    return "This resident is linked to other records and cannot be deleted yet. Remove or unlink those records first.";
  }
  return msg || "Delete failed";
}

/**
 * Unlink dependent rows, then delete a resident (keeps certificate requests; clears resident_id).
 */
export async function deleteResidentById(supabase, tenantId, residentId) {
  const { data: resident, error: fetchErr } = await supabase
    .from("residents")
    .select("id, first_name, last_name")
    .eq("id", residentId)
    .eq("tenant_id", tenantId)
    .maybeSingle();

  if (fetchErr) throw fetchErr;
  if (!resident) {
    return { ok: false, status: 404, message: "Resident not found" };
  }

  const summary = {
    requestsUnlinked: 0,
    guardianUnlinked: 0,
    householdMembersUnlinked: 0,
    ecCardsRemoved: 0,
    assistanceUnlinked: 0,
  };

  const { count: requestCount, error: reqCountErr } = await supabase
    .from("certificate_requests")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .eq("resident_id", residentId);
  if (reqCountErr) throw reqCountErr;

  const { count: guardianCount, error: guardCountErr } = await supabase
    .from("certificate_requests")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .eq("guardian_id", residentId);
  if (guardCountErr && !String(guardCountErr.message || "").includes("guardian_id")) {
    throw guardCountErr;
  }

  const { error: unlinkRequestErr } = await supabase
    .from("certificate_requests")
    .update({
      resident_id: null,
      updated_at: new Date().toISOString(),
    })
    .eq("tenant_id", tenantId)
    .eq("resident_id", residentId);
  if (unlinkRequestErr) throw unlinkRequestErr;
  summary.requestsUnlinked = requestCount || 0;

  if (!guardCountErr) {
    const { error: unlinkGuardianErr } = await supabase
      .from("certificate_requests")
      .update({
        guardian_id: null,
        updated_at: new Date().toISOString(),
      })
      .eq("tenant_id", tenantId)
      .eq("guardian_id", residentId);
    if (unlinkGuardianErr) throw unlinkGuardianErr;
    summary.guardianUnlinked = guardianCount || 0;
  }

  const { count: householdCount, error: hhCountErr } = await supabase
    .from("residents")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .eq("household_head_id", residentId);
  if (hhCountErr) throw hhCountErr;

  const { error: hhErr } = await supabase
    .from("residents")
    .update({
      household_head_id: null,
      updated_at: new Date().toISOString(),
    })
    .eq("tenant_id", tenantId)
    .eq("household_head_id", residentId);
  if (hhErr) throw hhErr;
  summary.householdMembersUnlinked = householdCount || 0;

  const { error: assistErr } = await supabase
    .from("assistance_inquiries")
    .update({ resident_id: null })
    .eq("resident_id", residentId);
  if (assistErr && !String(assistErr.message || "").includes("does not exist")) {
    console.warn("Assistance inquiry unlink:", assistErr.message);
  } else if (!assistErr) {
    summary.assistanceUnlinked = 1;
  }

  const { count: ecCount, error: ecCountErr } = await supabase
    .from("barangay_ids")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .eq("resident_id", residentId);
  if (!ecCountErr) {
    const { error: ecDelErr } = await supabase
      .from("barangay_ids")
      .delete()
      .eq("tenant_id", tenantId)
      .eq("resident_id", residentId);
    if (ecDelErr) throw ecDelErr;
    summary.ecCardsRemoved = ecCount || 0;
  }

  const { error: deleteErr } = await supabase
    .from("residents")
    .delete()
    .eq("id", residentId)
    .eq("tenant_id", tenantId);

  if (deleteErr) {
    return {
      ok: false,
      status: 409,
      message: unlinkErrorMessage(deleteErr),
    };
  }

  const name = [resident.first_name, resident.last_name].filter(Boolean).join(" ").trim();
  const parts = [];
  if (summary.requestsUnlinked > 0) {
    parts.push(
      `${summary.requestsUnlinked} certificate request${summary.requestsUnlinked === 1 ? "" : "s"} unlinked`,
    );
  }
  if (summary.ecCardsRemoved > 0) {
    parts.push(
      `${summary.ecCardsRemoved} barangay ID record${summary.ecCardsRemoved === 1 ? "" : "s"} removed`,
    );
  }

  return {
    ok: true,
    status: 200,
    message:
      parts.length > 0
        ? `${name || "Resident"} deleted. ${parts.join("; ")}.`
        : `${name || "Resident"} deleted successfully.`,
    summary,
  };
}