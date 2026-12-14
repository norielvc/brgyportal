import path from "path";
import fs from "fs/promises";
import { upsertBusinessFromPermitRequest } from "../../../src/lib/businessSync";

// Protection config — reads from Supabase system_settings, falls back to defaults
const getProtectionConfig = async (supabase) => {
  try {
    const { data, error } = await supabase
      .from("system_settings")
      .select("value")
      .eq("key", "protection_config")
      .single();
    if (!error && data?.value) return data.value;
  } catch {}
  // Default: all disabled (safe fallback if table doesn't exist)
  return {
    rateLimitEnabled: false,
    rateLimitMax: 5,
    rateLimitWindowHours: 1,
    duplicateCheckEnabled: false,
    cooldownEnabled: false,
    cooldownDays: 30,
  };
};

// In-memory rate limiter (resets on server restart)
const ipSubmissions = new Map();

function publicSubmitErrorMessage(failure) {
  const msg = String(failure?.message || "").trim();
  const code = failure?.code || "";
  if (/abort|timeout|fetch failed|ECONNREFUSED|ENOTFOUND|network/i.test(msg)) {
    return "Could not reach the server database. Please try again in a few minutes.";
  }
  if (
    code === "42501" ||
    /row-level security|permission denied|invalid api key|JWT/i.test(msg)
  ) {
    return "Your request could not be saved due to a server configuration issue. Please contact the barangay office.";
  }
  if (/duplicate key|unique constraint/i.test(msg)) {
    return "A similar request may already exist. Use Track Status or contact the barangay office.";
  }
  if (msg && msg.length <= 180) {
    return `Could not save your request: ${msg}`;
  }
  return "Could not save your request right now. Please try again or visit the barangay hall.";
}

function checkRateLimit(ip, config) {
  if (!config.rateLimitEnabled) return { blocked: false };

  const now = Date.now();
  const windowMs = config.rateLimitWindowHours * 60 * 60 * 1000;
  const maxPerWindow = config.rateLimitMax;

  const record = ipSubmissions.get(ip) || { count: 0, resetAt: now + windowMs };
  if (now > record.resetAt) {
    record.count = 1;
    record.resetAt = now + windowMs;
  } else {
    record.count += 1;
  }
  ipSubmissions.set(ip, record);

  if (record.count > maxPerWindow) {
    const minutesLeft = Math.ceil((record.resetAt - now) / 60000);
    return { blocked: true, minutesLeft };
  }
  return { blocked: false };
}

/**
 * UNIFIED CERTIFICATE SUBMISSION API (Next.js)
 * ------------------------------------------
 * Handles POST /api/portal/submit
 * Implements "Resilience Buffer" - if Supabase is offline, saves locally.
 */
export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, message: "Method Not Allowed" });
  }

  // 1. Rate limit by IP — shared Supabase client for config fetch
  const { supabase, isSupabaseServerConfigured } = await import(
    "../../../lib/supabase"
  );
  if (!isSupabaseServerConfigured()) {
    return res.status(500).json({ success: false, message: "Database not configured" });
  }
  const config = await getProtectionConfig(supabase);
  const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'unknown';
  const rateCheck = checkRateLimit(ip, config);
  if (rateCheck.blocked) {
    return res.status(429).json({
      success: false,
      message: `Too many requests. Please wait ${rateCheck.minutesLeft} minute(s) before submitting again.`,
      code: 'RATE_LIMITED'
    });
  }

  const { type, formData } = req.body;
  const rawTenantId = req.headers["x-tenant-id"] || formData?.tenantId;
  const tenantId = rawTenantId ? rawTenantId.toLowerCase() : rawTenantId;

  if (!type || !formData) {
    return res.status(400).json({ success: false, message: "Missing type or formData" });
  }
  if (!tenantId) {
    return res.status(400).json({ success: false, message: "Missing tenant context (x-tenant-id header)" });
  }

  /**
   * STAGE 1: Normalize type aliases to canonical workflow config keys
   */
  const typeAliases = {
    same_person: "certification_same_person",
    cohabitation: "barangay_cohabitation",
  };
  const canonicalType = typeAliases[type] || type;

  const year = new Date().getFullYear();
  const prefixMap = {
    barangay_clearance: "BC",
    first_time_job_seeker: "FTJS",
    certificate_of_indigency: "CI",
    barangay_residency: "BR",
    natural_death: "ND",
    barangay_guardianship: "GD",
    medico_legal: "ML",
    business_permit: "BP",
    business_closure: "BCL",
    educational_assistance: "EA",
    certification_same_person: "SP",
    barangay_cohabitation: "CH",
    libreng_gamot: "LG",
    same_person: "SP",
    cohabitation: "CH",
  };
  const prefix = prefixMap[canonicalType] || "REF";
  const timestamp = Date.now().toString().slice(-5);
  const refNumber =
    formData.referenceNumber || `${prefix}-${year}-${timestamp}`;

  const { generateBrgydeskNo } = await import("../../../src/lib/certificateVerify");
  const brgydeskNo = formData.brgydeskNo || generateBrgydeskNo(year);

  /**
   * STAGE 2: Attempt Live Supabase Insert
   */
  let supabaseFailure = null;
  try {
    // 0. SUBSCRIPTION ENFORCEMENT
    const { data: sub } = await supabase
      .from('barangay_subscriptions')
      .select('*, plan:subscription_plans(*)')
      .eq('barangay_id', tenantId)
      .eq('status', 'active')
      .maybeSingle();

    if (sub && sub.plan) {
      // Pro plan bypass - all certificates allowed
      const isProPlan = sub.plan.max_requests === -1;
      
      // Standard plan - basic certificates + all certificates always allowed
      const isStandardPlan = sub.plan_id === 'standard';
      const basicCertificates = ['barangay_clearance', 'first_time_job_seeker', 'certificate_of_indigency', 'barangay_residency'];
      
      // Feature Gate (Bypass if Pro/Unlimited or Standard plan with basic certs)
      if (!isProPlan && !isStandardPlan) {
        // Starter plan - check features array
        if (sub.plan.features && sub.plan.features.length > 0 && !sub.plan.features.includes(canonicalType)) {
          return res.status(403).json({
            success: false,
            message: `Your current plan does not support ${canonicalType.replace(/_/g, ' ')} requests. Please contact your barangay admin to upgrade.`,
            code: 'PLAN_RESTRICTED'
          });
        }
      }

      // Usage Limit Gate (e.g. 500/mo for Starter, 2000/mo for Standard)
      if (sub.plan.max_requests !== -1) {
          const { count: requestsThisMonth } = await supabase
            .from('certificate_requests')
            .select('id', { count: 'exact', head: true })
            .eq('tenant_id', tenantId)
            .gte('created_at', sub.current_period_start || new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString());
            
          if (requestsThisMonth >= sub.plan.max_requests) {
            return res.status(403).json({
              success: false,
              message: "Monthly request limit reached for this barangay. Please try again next month or upgrade your plan.",
              code: 'PLAN_LIMIT_REACHED'
            });
          }
      }
    }

    console.log(`📡 Cloud Submit [${canonicalType}] for tenant: ${tenantId}`);

    // 2. Duplicate check — block if same resident has a pending request of same type
    if (formData.residentId) {
      if (config.duplicateCheckEnabled) {
        const { data: existing } = await supabase
          .from("certificate_requests")
          .select("id, reference_number, status, created_at")
          .eq("tenant_id", tenantId)
          .eq("certificate_type", canonicalType)
          .eq("resident_id", formData.residentId)
          .not("status", "in", '("released","rejected","cancelled")')
          .order("created_at", { ascending: false })
          .limit(1)
          .single();

        if (existing) {
          return res.status(409).json({
            success: false,
            message: `You already have a pending ${canonicalType.replace(/_/g, ' ')} request (Ref: ${existing.reference_number}). Please wait for it to be processed before submitting a new one.`,
            code: 'DUPLICATE_REQUEST',
            existingRef: existing.reference_number,
            existingStatus: existing.status,
          });
        }
      }

      // 3. Cooldown check
      if (config.cooldownEnabled && config.cooldownDays > 0) {
        const cutoff = new Date(Date.now() - config.cooldownDays * 24 * 60 * 60 * 1000).toISOString();
        const { data: recent } = await supabase
          .from("certificate_requests")
          .select("id, reference_number, created_at")
          .eq("tenant_id", tenantId)
          .eq("certificate_type", canonicalType)
          .eq("resident_id", formData.residentId)
          .eq("status", "released")
          .gte("created_at", cutoff)
          .limit(1)
          .single();

        if (recent) {
          const daysAgo = Math.floor((Date.now() - new Date(recent.created_at).getTime()) / 86400000);
          const daysLeft = config.cooldownDays - daysAgo;
          return res.status(429).json({
            success: false,
            message: `You recently received this certificate (${daysAgo} days ago). You can reapply in ${daysLeft} day(s).`,
            code: 'COOLDOWN_ACTIVE',
          });
        }
      }
    }

    let structuredName = {
      first_name: "",
      middle_name: "",
      last_name: "",
      suffix: "",
    };
    let residentFullAddress = "";
    if (formData.residentId) {
      const { data: residentRow } = await supabase
        .from("residents")
        .select(
          "first_name, middle_name, last_name, suffix, house_number, purok, subdivision, barangay, municipality, province, residential_address",
        )
        .eq("id", formData.residentId)
        .eq("tenant_id", tenantId)
        .maybeSingle();
      if (residentRow) {
        structuredName = {
          first_name: (residentRow.first_name || "").toUpperCase(),
          middle_name: (residentRow.middle_name || "").toUpperCase(),
          last_name: (residentRow.last_name || "").toUpperCase(),
          suffix: (residentRow.suffix || "").toUpperCase(),
        };
        const { generateFullAddress } = await import(
          "../../../src/lib/addressHelper"
        );
        residentFullAddress =
          generateFullAddress(residentRow) ||
          (residentRow.residential_address || "").trim();
      }
    }

    const submittedFullName =
      (formData.fullName || formData.ownerFullName || formData.deceasedFullName)?.toUpperCase() ||
      "";
    const fullNameFromParts = [
      structuredName.first_name,
      structuredName.middle_name,
      structuredName.last_name,
      structuredName.suffix,
    ]
      .filter(Boolean)
      .join(" ")
      .trim();

    if (
      canonicalType === "business_permit" &&
      String(formData.clearanceType || "").toUpperCase() === "RENEWAL" &&
      formData.renewalBusinessId
    ) {
      const { data: unpaidFines } = await supabase
        .from("business_fines")
        .select("id, amount")
        .eq("tenant_id", tenantId)
        .eq("business_id", formData.renewalBusinessId)
        .eq("status", "ACTIVE");

      if (Array.isArray(unpaidFines) && unpaidFines.length > 0) {
        return res.status(400).json({
          success: false,
          code: "UNPAID_FINES",
          message:
            "We kindly ask that you visit the Barangay Hall first to complete a quick verification before proceeding with your permit renewal. Thank you for your cooperation.",
        });
      }
    }

    const insertData = {
      tenant_id: tenantId,
      reference_number: refNumber,
      certificate_type: canonicalType,
      full_name: submittedFullName || fullNameFromParts,
      ...structuredName,
      age: parseInt(formData.age) || 0,
      sex: (formData.sex || formData.gender)?.toUpperCase() || "",
      civil_status: formData.civilStatus?.toUpperCase() || "",
      address: (() => {
        if (canonicalType === "barangay_cohabitation") {
          return (formData.currentAddress || formData.address || "")?.toUpperCase();
        }
        const submitted = (
          formData.address ||
          formData.ownerAddress ||
          formData.deceasedAddress ||
          ""
        )
          .trim()
          .toUpperCase();
        if (residentFullAddress && !/\b(HOUSE\s*NO|PHASE|BLOCK|LOT)\b/i.test(submitted)) {
          return residentFullAddress.toUpperCase();
        }
        return submitted || residentFullAddress.toUpperCase() || "";
      })(),
      contact_number: formData.contactNumber || "",
      email: formData.email || "",
      purpose:
        formData.purpose?.toUpperCase() ||
        (canonicalType === "business_permit"
          ? "BUSINESS PERMIT / CLEARANCE"
          : canonicalType === "business_closure"
            ? "BUSINESS CLOSURE"
            : canonicalType === "libreng_gamot"
              ? (Array.isArray(formData.medicines) && formData.medicines.length > 0
                  ? `LIBRENG GAMOT: ${formData.medicines
                      .filter((m) => m?.name && Number(m?.quantity) > 0)
                      .map((m) => `${String(m.name).trim()} (${Number(m.quantity)})`)
                      .join(", ")}`
                  : "LIBRENG GAMOT REQUEST"
                ).toUpperCase()
              : ""),
      date_of_birth: formData.dateOfBirth || null,
      place_of_birth: formData.placeOfBirth?.toUpperCase() || "",
      resident_id: formData.residentId || null,
      pickup_method: formData.pickupMethod || "pickup",
      ...((
        ["barangay_clearance", "certificate_of_indigency", "barangay_residency"].includes(
          canonicalType,
        ) && String(formData.guardianName || "").trim()
      )
        ? {
            guardian_name: String(formData.guardianName).trim().toUpperCase(),
            guardian_relationship: String(
              formData.guardianRelationship || "",
            )
              .trim()
              .toUpperCase(),
          }
        : {}),
      status: "staff_review",
      date_issued: new Date().toISOString(),
      created_at: new Date().toISOString(),
      // Top-level cohabitation columns (read by certificate preview)
      ...(canonicalType === "barangay_cohabitation" ? {
        partner_full_name: formData.partnerFullName?.toUpperCase() || "",
        partner_age: parseInt(formData.partnerAge) || null,
        partner_sex: formData.partnerSex?.toUpperCase() || "",
        partner_date_of_birth: formData.partnerDateOfBirth || null,
        partner_residential_address: formData.partnerResidentialAddress?.toUpperCase() || "",
        no_of_children: parseInt(formData.numberOfChildren) || 0,
        living_together_years: parseInt(formData.yearsLiving) || 0,
        living_together_months: parseInt(formData.monthsLiving) || 0,
      } : {}),
      // Top-level medico legal columns
      ...(canonicalType === "medico_legal" ? {
        date_of_examination: formData.date_of_examination || formData.dateOfExamination || null,
        usaping_barangay: formData.usaping_barangay || formData.usapingBarangay || "",
        date_of_hearing: formData.date_of_hearing || formData.dateOfHearing || null,
      } : {}),
      // JSON storage for certificate-specific fields
      details: {
        brgydesk_no: brgydeskNo,
        // Business Fields
        ownerFullName: formData.ownerFullName?.toUpperCase(),
        ownerAddress: formData.ownerAddress?.toUpperCase(),
        businessName: formData.businessName?.toUpperCase(),
        natureOfBusiness: formData.natureOfBusiness?.toUpperCase(),
        businessAddress: formData.businessAddress?.toUpperCase(),
        contactPerson: formData.contactPerson?.toUpperCase(),
        applicationDate: formData.applicationDate,
        clearanceType: formData.clearanceType,
        closureDate: formData.closureDate || null,
        closureReason: formData.closureReason || "",
        // Natural Death Fields
        date_of_death: formData.dateOfDeath,
        cause_of_death: formData.causeOfDeath?.toUpperCase(),
        covid_related: formData.covidRelated,
        // Same Person / Alias
        alias_name: formData.aliasName?.toUpperCase(),
        // Guardianship
        guardian_name:
          formData.guardianName?.toUpperCase() ||
          (canonicalType === "barangay_guardianship" &&
          formData.guardianshipRole === "guardian_requestor"
            ? submittedFullName || fullNameFromParts
            : undefined),
        guardian_relationship: formData.guardianRelationship?.toUpperCase(),
        guardian_resident_id:
          formData.guardianResidentId ||
          (canonicalType === "barangay_guardianship" &&
          formData.guardianshipRole === "guardian_requestor"
            ? formData.residentId || null
            : null),
        guardian_resident_address:
          formData.guardianResidentAddress?.toUpperCase() ||
          (canonicalType === "barangay_guardianship" &&
          formData.guardianshipRole === "guardian_requestor"
            ? residentFullAddress.toUpperCase()
            : undefined),
        guardian_resident_age: formData.guardianResidentAge || null,
        guardian_resident_sex: formData.guardianResidentSex?.toUpperCase(),
        ...(canonicalType === "barangay_guardianship" &&
        formData.guardianshipRole === "guardian_requestor"
          ? {
              guardianshipRole: "guardian_requestor",
              wardName: formData.wardName?.toUpperCase() || "",
              wardResidentId: formData.wardResidentId || null,
              wardAddress: formData.wardAddress?.toUpperCase() || "",
              wardAge: formData.wardAge || "",
              wardSex: formData.wardSex?.toUpperCase() || "",
              wardCivilStatus: formData.wardCivilStatus?.toUpperCase() || "",
              wardDateOfBirth: formData.wardDateOfBirth || null,
              wardPlaceOfBirth: formData.wardPlaceOfBirth?.toUpperCase() || "",
            }
          : {}),
        // Cohabitation — store with all key variants for compatibility
        partner_name: formData.partnerFullName?.toUpperCase(),
        partnerFullName: formData.partnerFullName?.toUpperCase(),
        partnerId: formData.partnerId || null,
        partnerAge: formData.partnerAge || "",
        partnerSex: formData.partnerSex?.toUpperCase() || "",
        partnerDateOfBirth: formData.partnerDateOfBirth || "",
        partnerResidentialAddress: formData.partnerResidentialAddress?.toUpperCase() || "",
        noOfChildren: formData.numberOfChildren || "0",
        livingTogetherYears: formData.yearsLiving || "0",
        livingTogetherMonths: formData.monthsLiving || "0",
        houseNo: formData.houseNo?.toUpperCase(),
        purok: formData.purok?.toUpperCase(),
        // Explicitly store the submitted address — separate from resident's address on file
        currentAddress: formData.currentAddress?.toUpperCase() || "",
        // First Time Job Seeker — year on certificate ("resident of …, since YYYY")
        ...(canonicalType === "first_time_job_seeker" &&
        formData.residentSinceYear
          ? {
              since_year: String(formData.residentSinceYear).trim(),
              sinceYear: String(formData.residentSinceYear).trim(),
              resident_since_year: String(formData.residentSinceYear).trim(),
            }
          : {}),
        // Libreng Gamot — medicines list
        ...(canonicalType === "libreng_gamot"
          ? {
              medicines: Array.isArray(formData.medicines)
                ? formData.medicines
                    .filter((m) => m?.name && Number(m?.quantity) > 0)
                    .map((m, idx) => ({
                      slot: idx + 1,
                      name: String(m.name).trim(),
                      quantity: parseInt(m.quantity, 10) || 1,
                    }))
                : [],
            }
          : {}),
        // Others
        ...formData.details,
      },
    };

    const { data, error } = await supabase
      .from("certificate_requests")
      .insert([insertData])
      .select()
      .single();

    if (!error) {
      console.log(`✅ LIVE Request stored: ${refNumber}`);

      if (canonicalType === "business_permit" && data) {
        try {
          await upsertBusinessFromPermitRequest(supabase, data);
        } catch (bizErr) {
          console.warn("⚠️ Auto-create business from permit failed:", bizErr?.message);
        }
      }

      // Create initial workflow assignment so staff can see it in their queue
      try {
        const { data: workflowConfig } = await supabase
          .from("workflow_configurations")
          .select("workflow_config")
          .eq("certificate_type", canonicalType)
          .eq("tenant_id", tenantId)
          .single();

        let staffUserIds = [];
        let initialStepId = 1;
        let initialStepName = "Review Request";

        if (workflowConfig?.workflow_config?.steps) {
          const firstStep = workflowConfig.workflow_config.steps.find(
            (s) => s.requiresApproval === true,
          );
          if (firstStep) {
            staffUserIds = firstStep.assignedUsers || [];
            initialStepId = firstStep.id;
            initialStepName = firstStep.name;
          }
        }

        // Fallback: assign to all admin/staff users of this tenant
        if (staffUserIds.length === 0) {
          const { data: staffUsers } = await supabase
            .from("users")
            .select("id")
            .eq("tenant_id", tenantId)
            .in("role", [
              "admin",
              "superadmin",
              "staff",
              "secretary",
              "captain",
              "treasurer",
              "clerk",
            ]);
          staffUserIds = (staffUsers || []).map((u) => u.id);
        }

        for (const userId of staffUserIds) {
          await supabase.from("workflow_assignments").insert([
            {
              request_id: data.id,
              tenant_id: tenantId,
              request_type: canonicalType,
              step_id: initialStepId.toString(),
              step_name: initialStepName,
              assigned_user_id: userId,
              status: "pending",
            },
          ]);
        }

        try {
          const { notifyNewCertificateRequest } = await import(
            "@/lib/requestNotificationHelper"
          );
          const notifyResult = await notifyNewCertificateRequest({
            supabase,
            tenantId,
            requestId: data.id,
            referenceNumber: refNumber,
            certificateType: canonicalType,
            applicantName:
              formData.fullName || formData.ownerFullName || "Applicant",
            applicantEmail: formData.email || data.email || "",
            staffUserIds,
            residentId: formData.residentId || null,
          });
          console.log("[portal/submit] notifications:", notifyResult);
        } catch (emailError) {
          console.error("❌ Request notification error:", emailError);
        }

        // Log initial history entry
        await supabase.from("workflow_history").insert([
          {
            tenant_id: tenantId,
            request_id: data.id,
            request_type: canonicalType,
            step_id: 0,
            step_name: "Request Submission",
            action: "submitted",
            comments: "Request submitted via portal.",
            new_status: "staff_review",
          },
        ]);

        console.log(
          `✅ Workflow assignments created for ${refNumber} (${staffUserIds.length} staff)`,
        );
      } catch (wfError) {
        console.warn(
          "⚠️ Workflow assignment creation failed (non-critical):",
          wfError.message,
        );
      }

      return res.status(200).json({
        success: true,
        referenceNumber: refNumber,
        brgydeskNo,
        source: "cloud_supabase",
        data,
      });
    }

    supabaseFailure = error;
    console.error("Supabase insert error:", error.message, error.code, error.details);
    throw error;
  } catch (cloudError) {
    if (!supabaseFailure && cloudError) {
      supabaseFailure = cloudError;
    }
    console.error("⚠️ Submission cloud error (full):", {
      message: cloudError?.message,
      code: cloudError?.code,
      details: cloudError?.details,
      hint: cloudError?.hint,
    });
  }

  /**
   * STAGE 3: Local Resilience Fallback (dev only — not on Vercel)
   */
  const allowLocalBuffer = !process.env.VERCEL;
  if (allowLocalBuffer) {
    try {
      const dataPath = path.join(
        process.cwd(),
        "src/data/mock/pending_requests.json",
      );
      const jsonData = await fs.readFile(dataPath, "utf8");
      const pending = JSON.parse(jsonData);

      const offlineRequest = {
        ...formData,
        id: `TEMP-${refNumber}`,
        referenceNumber: refNumber,
        brgydeskNo,
        certificate_type: type,
        tenant_id: tenantId,
        submitted_at: new Date().toISOString(),
        status: "OFFLINE_PENDING",
      };

      pending.push(offlineRequest);
      await fs.writeFile(dataPath, JSON.stringify(pending, null, 2));

      return res.status(200).json({
        success: true,
        referenceNumber: refNumber,
        brgydeskNo,
        source: "local_resilience_buffer",
        message: "Saved to local buffer. System will sync once online.",
      });
    } catch (fsError) {
      console.error("Local submit buffer failed:", fsError.message);
    }
  }

  return res.status(503).json({
    success: false,
    code: "SUBMIT_FAILED",
    message: publicSubmitErrorMessage(supabaseFailure),
  });
}
