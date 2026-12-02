import { authenticateToken } from "../../../../src/lib/api-auth";
import {
  clearCaptainSignatureDetails,
  mergeCaptainSignatureDetails,
} from "../../../../src/lib/captainSignatureDetails";
import {
  normalizeWorkflowStepsForSave,
  resolveBusinessPermitApproveTarget,
  resolveWorkflowStepIndex,
  normalizeCertificateStatus,
} from "../../../../src/lib/workflowStatus";
import { supabase } from "../../../../lib/supabase";

const statusFlow = {
  staff_review: "secretary_approval",  // After staff review, goes to secretary
  pending: "secretary_approval",
  submitted: "secretary_approval",
  returned: "secretary_approval",
  processing: "secretary_approval",  // Legacy: processing = waiting for secretary
  secretary_approval: "captain_approval",
  captain_approval: "ready",
  Treasury: "oic_review",
  oic_review: "ready",
  ready: "released",
  ready_for_pickup: "released",
};

export default async function handler(req, res) {
  if (req.method !== "PUT")
    return res.status(405).json({ success: false, message: "Method not allowed" });

  const user = await authenticateToken(req, res);
  if (!user) return;

  const tenantId = user.tenant_id || req.headers["x-tenant-id"];
  if (!tenantId)
    return res.status(403).json({ success: false, message: "Tenant context required" });

  const { id } = req.query;
  const { current_step, action, signatureData } = req.body;
  const comments = req.body?.comments ?? req.body?.comment ?? "";
  let rawStatus = req.body?.status;

  // Fetch current cert to know its current status before update
  const { data: currentCert } = await supabase
    .from("certificate_requests")
    .select("status, certificate_type, details")
    .eq("id", id)
    .eq("tenant_id", tenantId)
    .single();

  const isAdminRole = ["admin", "superadmin", "super_admin"].includes(
    String(user.role || "").toLowerCase(),
  );
  if (
    (action === "return_to_pickup" ||
      (currentCert?.status === "released" &&
        ["ready", "ready_for_pickup"].includes(String(rawStatus || "").toLowerCase()))) &&
    !isAdminRole
  ) {
    return res.status(403).json({
      success: false,
      message: "Only administrators can return a released request to Pickup Management.",
    });
  }

  if (
    action === "approve" &&
    currentCert?.certificate_type === "business_permit"
  ) {
    const { data: wfRow } = await supabase
      .from("workflow_configurations")
      .select("workflow_config")
      .eq("certificate_type", "business_permit")
      .eq("tenant_id", tenantId)
      .maybeSingle();
    const steps = normalizeWorkflowStepsForSave(
      wfRow?.workflow_config?.steps,
      "business_permit",
    );
    const { data: pendingAssignment } = await supabase
      .from("workflow_assignments")
      .select("step_id, step_name")
      .eq("request_id", id)
      .eq("tenant_id", tenantId)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const { data: priorHistory } = await supabase
      .from("workflow_history")
      .select("action, step_name, previous_status, new_status, created_at")
      .eq("request_id", id)
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(40);

    const target = resolveBusinessPermitApproveTarget(steps, {
      status: currentCert.status,
      assignmentStepId: pendingAssignment?.step_id,
      history: priorHistory || [],
    });
    if (target?.status) {
      rawStatus = target.status;
    } else if (steps.length) {
      const idx = resolveWorkflowStepIndex(steps, {
        ...currentCert,
        workflow_assignment: pendingAssignment || undefined,
      });
      if (idx !== -1 && steps[idx + 1]) {
        rawStatus = normalizeCertificateStatus(steps[idx + 1].status, {
          stepName: steps[idx + 1].name,
          certificateType: "business_permit",
        });
      }
    }
  }

  const status =
    String(rawStatus || "").trim().toLowerCase() === "verifying"
      ? "verifying"
      : rawStatus;

  if (!status)
    return res.status(400).json({ success: false, message: "Status is required" });

  const dbStatus = (status === "witness_verification" || status === "Witness Verification") ? "processing" : status;
  const updateData = { status: dbStatus, updated_at: new Date().toISOString() };

  const { data, error } = await supabase
    .from("certificate_requests")
    .update(updateData)
    .eq("id", id)
    .eq("tenant_id", tenantId)
    .select()
    .single();
  if (error)
    return res.status(400).json({ success: false, message: error.message });

  // Mark all pending assignments for this request as completed
  await supabase.from("workflow_assignments")
    .update({ status: ["rejected", "cancelled"].includes(status) ? status : "approved", updated_at: new Date().toISOString() })
    .eq("request_id", id)
    .eq("tenant_id", tenantId)
    .eq("status", "pending");

  // Fetch workflow config to get step_id and official role for this step
  let officialRole = null;
  let historyStepId = ["released", "ready", "ready_for_pickup"].includes(String(status || "").toLowerCase()) || ["pickup", "return_to_pickup"].includes(String(action || "").toLowerCase()) ? 999 : 0;
  try {
    const { data: wfConfig } = await supabase
      .from("workflow_configurations")
      .select("workflow_config")
      .eq("certificate_type", data.certificate_type)
      .eq("tenant_id", tenantId)
      .single();
    const steps = wfConfig?.workflow_config?.steps || [];
    const matchingStep = steps.find(s => s.status === currentCert?.status);
    if (matchingStep?.id != null && Number.isFinite(Number(matchingStep.id))) {
      historyStepId = Number(matchingStep.id);
    }
    officialRole = matchingStep?.officialRole || null;
  } catch (e) { /* ignore */ }

  const resolvedHistoryStepName =
    action === "return_to_pickup"
      ? "Return to Pickup Management"
      : action === "pickup" || status === "released"
        ? "Pickup / Release"
        : current_step || currentCert?.status?.replace(/_/g, " ") || status;

  // Log to workflow history
  const { error: historyErr } = await supabase.from("workflow_history").insert([{
    tenant_id: tenantId,
    request_id: id,
    request_type: data.certificate_type,
    step_id: historyStepId,
    step_name: resolvedHistoryStepName,
    action: action || "approve",
    performed_by: user._id,
    comments: comments || "",
    signature_data: signatureData || null,
    official_role: officialRole,
    previous_status: currentCert?.status || null,
    new_status: status,
  }]);
  if (historyErr) {
    console.error("[STATUS] workflow_history insert failed:", historyErr.message);
  }

  const stepName =
    current_step || currentCert?.status?.replace(/_/g, " ") || status;
  let detailsPatch = null;
  if (
    action === "return" ||
    action === "send_back_to_start" ||
    action === "send_back"
  ) {
    detailsPatch = clearCaptainSignatureDetails(currentCert?.details);
  } else {
    const mergedCaptainDetails = mergeCaptainSignatureDetails(
      currentCert?.details,
      signatureData,
      currentCert?.status,
      stepName,
      officialRole,
    );
    if (mergedCaptainDetails) detailsPatch = mergedCaptainDetails;
  }
  if (detailsPatch) {
    await supabase
      .from("certificate_requests")
      .update({ details: detailsPatch, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("tenant_id", tenantId);
  }

  // Create next-step assignments if this is an approval moving forward
  const isApproval = action === "approve" || (!["rejected", "cancelled", "returned", "staff_review"].includes(status));
  if (isApproval && !["released", "rejected", "cancelled"].includes(status)) {
    try {
      const { data: wfConfig } = await supabase
        .from("workflow_configurations")
        .select("workflow_config")
        .eq("certificate_type", data.certificate_type)
        .eq("tenant_id", tenantId)
        .single();

      const steps = normalizeWorkflowStepsForSave(
        wfConfig?.workflow_config?.steps,
        data.certificate_type,
      );
      const isWitness = status === "witness_verification" || String(status).toLowerCase().includes("witness") || (dbStatus === "processing" && data.certificate_type === "first_time_job_seeker");
      let nextStep = null;

      if (data.certificate_type === "business_permit" && action === "approve") {
        const { data: pendingAssignment } = await supabase
          .from("workflow_assignments")
          .select("step_id, step_name")
          .eq("request_id", id)
          .eq("tenant_id", tenantId)
          .eq("status", "pending")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        const { data: priorHistory } = await supabase
          .from("workflow_history")
          .select("action, step_name, previous_status, new_status, created_at")
          .eq("request_id", id)
          .eq("tenant_id", tenantId)
          .order("created_at", { ascending: false })
          .limit(40);
        const target = resolveBusinessPermitApproveTarget(steps, {
          status: currentCert?.status,
          assignmentStepId: pendingAssignment?.step_id,
          history: priorHistory || [],
        });
        nextStep = target?.next || null;
        if (!nextStep) {
          const fromIdx = steps.findIndex(
            (s) => String(s.id) === String(pendingAssignment?.step_id),
          );
          if (fromIdx !== -1) nextStep = steps[fromIdx + 1] || null;
        }
      }

      if (!nextStep) {
        nextStep = isWitness
          ? steps.find((s) => String(s.name || "").toLowerCase().includes("witness") || String(s.status || "").toLowerCase().includes("witness"))
          : (["ready", "ready_for_pickup"].includes(status)
            ? steps.find((s) =>
                String(s.name || "").toLowerCase().includes("releasing"),
              ) ||
              steps.find(
                (s) =>
                  String(s.status || "").toLowerCase() === "oic_review" &&
                  !String(s.name || "").toLowerCase().includes("preparation"),
              ) ||
              steps.find((s) => s.status === status)
            : steps.find((s) => s.status === status));
      }

      if (nextStep?.assignedUsers?.length) {
        for (const userId of nextStep.assignedUsers) {
          await supabase.from("workflow_assignments").insert([{
            request_id: id,
            tenant_id: tenantId,
            request_type: data.certificate_type,
            step_id: nextStep.id.toString(),
            step_name: nextStep.name,
            assigned_user_id: userId,
            status: "pending",
          }]);
        }
      }

      if (
        status === "captain_approval" ||
        String(status || "").toLowerCase().includes("captain")
      ) {
        const { notifyBarangayCaptainStep } = await import(
          "@/lib/requestNotificationHelper"
        );
        await notifyBarangayCaptainStep({
          supabase,
          tenantId,
          requestId: id,
          referenceNumber: data.reference_number,
          certificateType: data.certificate_type,
          applicantName: data.full_name || "Applicant",
          comments: comments || "",
          captainUserIds: nextStep?.assignedUsers || [],
        });
      }

      if (
        status === "witness_verification" ||
        String(status || "").toLowerCase().includes("witness") ||
        (dbStatus === "processing" &&
          data.certificate_type === "first_time_job_seeker" &&
          nextStep &&
          (String(nextStep.name || "").toLowerCase().includes("witness") ||
            String(nextStep.status || "").toLowerCase().includes("witness")))
      ) {
        const { notifyWitnessAssignmentStep } = await import(
          "@/lib/requestNotificationHelper"
        );
        await notifyWitnessAssignmentStep({
          supabase,
          tenantId,
          requestId: id,
          referenceNumber: data.reference_number,
          certificateType: data.certificate_type,
          applicantName: data.full_name || "Applicant",
          comments: comments || "",
          witnessUserIds: nextStep?.assignedUsers || [],
        });
      }
    } catch (wfErr) {
      console.warn("Could not create next-step assignments:", wfErr.message);
    }
  }

  // If returned/send_back_to_start, reassign to Step 1
  if ((status === "staff_review" || status === "returned") && currentCert?.status !== "staff_review") {
    try {
      const { data: wfConfig } = await supabase
        .from("workflow_configurations")
        .select("workflow_config")
        .eq("certificate_type", data.certificate_type)
        .eq("tenant_id", tenantId)
        .single();

      const steps = wfConfig?.workflow_config?.steps || [];
      const firstStep = steps.find(s => s.requiresApproval);
      if (firstStep?.assignedUsers?.length) {
        for (const userId of firstStep.assignedUsers) {
          await supabase.from("workflow_assignments").insert([{
            request_id: id,
            tenant_id: tenantId,
            request_type: data.certificate_type,
            step_id: firstStep.id.toString(),
            step_name: firstStep.name,
            assigned_user_id: userId,
            status: "pending",
          }]);
        }
      }
    } catch (wfErr) {
      console.warn("Could not create return assignments:", wfErr.message);
    }
  }

  // Send rejection email to resident if request was rejected
  if (status === "rejected" || action === "reject") {
    try {
      let applicantEmail = data.email;
      if (!applicantEmail && data.resident_id) {
        const { data: resObj } = await supabase
          .from("residents")
          .select("email")
          .eq("id", data.resident_id)
          .maybeSingle();
        if (resObj?.email) applicantEmail = resObj.email;
      }
      if (applicantEmail) {
        const { isEmailNotificationsEnabled } = await import(
          "@/lib/requestNotificationHelper"
        );
        const { sendProcessNotification } = await import("@/lib/mailer");
        const emailEnabled = await isEmailNotificationsEnabled(supabase);
        if (emailEnabled) {
          await sendProcessNotification({
            recipientEmail: applicantEmail,
            recipientName: data.full_name || "Valued Resident",
            eventType: "REJECTED",
            certificateType: data.certificate_type,
            referenceNumber: data.reference_number,
            applicantName: data.full_name || "Valued Resident",
            comments:
              comment ||
              comments ||
              "Your application was reviewed by the barangay and could not be approved at this time.",
            requestId: id,
            tenantId,
          });
          console.log(
            `📧 Rejection email sent to resident: ${applicantEmail} for ${data.reference_number}`,
          );
        }
      }
    } catch (rejectMailErr) {
      console.warn("Rejection email error:", rejectMailErr.message);
    }
  }

  return res.json({ success: true, data });
}
