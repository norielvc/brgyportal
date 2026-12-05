import { authenticateToken } from "../../../src/lib/api-auth";
import { supabase } from "../../../lib/supabase";
import {
  alignBusinessPermitCertificateStatus,
  certificateStatusForStep,
  isBusinessPermitPreparationStep,
  isCaptainApprovalStep,
  isPhysicalInspectionTeamStep,
  isReleasingTeamStep,
  normalizeWorkflowStepsForSave,
  resolveBusinessPermitCaptainStep,
  resolveWorkflowStepIndex,
} from "../../../src/lib/workflowStatus";

const certTypes = [
  "barangay_clearance",
  "first_time_job_seeker",
  "certificate_of_indigency",
  "barangay_residency",
  "natural_death",
  "barangay_guardianship",
  "barangay_cohabitation",
  "medico_legal",
  "business_permit",
  "business_closure",
  "certification_same_person",
  "educational_assistance",
  "libreng_gamot",
];
const activeStatuses = [
  "pending",
  "submitted",
  "staff_review",
  "processing",
  "secretary_approval",
  "captain_approval",
  "oic_review",
  "ready",
  "ready_for_pickup",
  "physical_inspection",
  "verifying",
  "Treasury",
];

export default async function handler(req, res) {
  if (req.method !== "POST")
    return res
      .status(405)
      .json({ success: false, message: "Method not allowed" });

  const user = await authenticateToken(req, res);
  if (!user) return;
  if (!["admin", "superadmin", "captain"].includes(user.role))
    return res
      .status(403)
      .json({ success: false, message: "Admin access required" });

  const tenantId = user.tenant_id || req.headers["x-tenant-id"];
  if (!tenantId)
    return res
      .status(403)
      .json({ success: false, message: "Tenant context required" });

  const { data: workflowConfigs } = await supabase
    .from("workflow_configurations")
    .select("*")
    .eq("tenant_id", tenantId);
  const { data: users } = await supabase
    .from("users")
    .select("*")
    .eq("tenant_id", tenantId);

  let totalAssignments = 0;
  let realignedStatuses = 0;
  const errors = [];

  for (const certType of certTypes) {
    const config = workflowConfigs?.find(
      (c) => c.certificate_type === certType,
    );
    const steps = normalizeWorkflowStepsForSave(
      config?.workflow_config?.steps,
      certType,
    );
    if (!steps?.length) continue;

    await supabase
      .from("workflow_assignments")
      .delete()
      .eq("request_type", certType)
      .eq("status", "pending")
      .eq("tenant_id", tenantId);

    const { data: requests } = await supabase
      .from("certificate_requests")
      .select("id, status, certificate_type")
      .eq("certificate_type", certType)
      .eq("tenant_id", tenantId)
      .in("status", activeStatuses);

    for (const request of requests || []) {
      let currentStep = null;
      const s = request.status;
      let requestForRouting = request;

      if (certType === "business_permit") {
        const { data: history } = await supabase
          .from("workflow_history")
          .select("action, step_name, previous_status, new_status, created_at")
          .eq("request_id", request.id)
          .eq("tenant_id", tenantId)
          .order("created_at", { ascending: false })
          .limit(30);
        requestForRouting = {
          ...request,
          certificate_type: certType,
          workflow_history: history || [],
        };
        const alignedStatus = alignBusinessPermitCertificateStatus(
          steps,
          requestForRouting,
        );
        if (alignedStatus && alignedStatus !== request.status) {
          const { error: statusErr } = await supabase
            .from("certificate_requests")
            .update({
              status: alignedStatus,
              updated_at: new Date().toISOString(),
            })
            .eq("id", request.id)
            .eq("tenant_id", tenantId);
          if (!statusErr) {
            realignedStatuses += 1;
            requestForRouting.status = alignedStatus;
            request.status = alignedStatus;
          } else {
            errors.push(
              `Failed to realign status for business permit ${request.id}: ${statusErr.message}`,
            );
          }
        }
        const stepIndex = resolveWorkflowStepIndex(steps, requestForRouting);
        if (stepIndex !== -1) currentStep = steps[stepIndex];
      }

      if (!currentStep) {
        if (["staff_review", "pending", "submitted"].includes(s))
          currentStep =
            steps.find((st) => st.status === "staff_review") ||
            steps.find((st) => st.requiresApproval);
        else if (s === "secretary_approval")
          currentStep = steps.find((st) => st.status === "secretary_approval");
        else if (s === "physical_inspection") {
          currentStep =
            steps.find(isPhysicalInspectionTeamStep) ||
            steps.find((st) => st.status === "physical_inspection");
        } else if (s === "verifying") {
          currentStep =
            steps.find((st) => String(st.status || "").toLowerCase() === "verifying") ||
            steps.find((st) => String(st.name || "").toLowerCase().includes("finance"));
        } else if (s === "Treasury") {
          currentStep =
            steps.find((st) => String(st.status || "").toLowerCase() === "treasury") ||
            steps.find((st) => String(st.name || "").toLowerCase().includes("treasury"));
        } else if (s === "captain_approval") {
          currentStep =
            certType === "business_permit"
              ? resolveBusinessPermitCaptainStep(steps, requestForRouting)
              : steps.find(
                  (st) =>
                    st.status === "captain_approval" ||
                    isCaptainApprovalStep(st),
                );
        } else if (s === "processing") {
          currentStep =
            steps.find(
              (st) =>
                String(st.status || "").toLowerCase() === "witness_verification" ||
                String(st.status || "").toLowerCase() === "processing" ||
                String(st.name || "").toLowerCase().includes("witness"),
            ) ||
            steps.find(
              (st) =>
                certificateStatusForStep(st, certType) === "witness_verification",
            );
        } else if (s === "oic_review" && certType === "business_permit") {
          currentStep =
            steps.find(isBusinessPermitPreparationStep) ||
            steps.find(isReleasingTeamStep) ||
            steps.find((st) => st.status === "oic_review");
        } else {
          currentStep =
            steps.find((st) => certificateStatusForStep(st, certType) === s) ||
            steps.find((st) => st.status === s) ||
            [...steps].reverse().find((st) => st.requiresApproval);
        }
      }

      if (currentStep?.assignedUsers?.length) {
        for (const userId of currentStep.assignedUsers) {
          if (!users?.find((u) => u.id === userId)) continue;
          const { error } = await supabase.from("workflow_assignments").insert([
            {
              request_id: request.id,
              tenant_id: tenantId,
              request_type: certType,
              step_id: currentStep.id.toString(),
              step_name: currentStep.name,
              assigned_user_id: userId,
              status: "pending",
            },
          ]);
          if (!error) totalAssignments++;
          else errors.push(`Failed to assign ${userId} to ${request.id}`);
        }
      }
    }
  }

  return res
    .status(200)
    .json({
      success: true,
      message: "Workflow assignments synced",
      data: {
        totalAssignments,
        realignedStatuses,
        updatedSteps: totalAssignments,
        errors,
      },
    });
}
