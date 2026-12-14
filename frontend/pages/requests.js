import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useRouter } from "next/router";
import Link from "next/link";
import { toast } from "react-hot-toast";
import Layout from "@/components/Layout/Layout";
import Pagination from "@/components/UI/Pagination";
import {
  deriveInitialsFromOfficialName,
  resolveEmployeeCodeForName,
  signatoryNamesMatch,
  userDisplayName,
  userEmployeeCode,
} from "@/lib/employeeCodeUtils";
import {
  alignBusinessPermitCertificateStatus,
  findWorkflowStepForCertificate,
  isBusinessPermitPreparationStep as isPrepWorkflowStep,
  isReleasingTeamStep,
  normalizeCertificateStatus,
  resolveBusinessPermitApproveTarget,
  resolveWorkflowStepIndex,
  workflowStatusesMatch,
} from "@/lib/workflowStatus";
import {
  businessPermitQueryToPreviewTab,
  certificateDetailUrl,
  ftjsQueryToPreviewTab,
  workflowHistoryUrl,
} from "@/lib/certificateApi";
import { DEFAULT_LIBRENG_GAMOT_MEDICINES } from "@/lib/librengGamotConfig";
import {
  FileText,
  Search,
  Eye,
  CheckCircle,
  XCircle,
  RotateCcw,
  Clock,
  User,
  Calendar,
  ChevronDown,
  X,
  AlertTriangle,
  FileCheck,
  History,
  Filter,
  Shield,
  Printer,
  Download,
  PenTool,
  ShieldAlert,
  Info,
  Edit,
  Save,
  RefreshCw,
  Database,
  Skull,
  Activity,
  Heart,
  Phone,
  Mail,
  MessageCircle,
  MapPin,
  Home,
  ShieldCheck,
  Users,
  ClipboardCheck,
  ClipboardList,
  Receipt,
  Store,
  Check,
  FilterX,
  Maximize2,
  Trash2,
  Copy,
  Briefcase,
  ArrowRight,
  Target,
  Camera,
  Upload,
} from "lucide-react";
import { getAuthToken, getUserData } from "@/lib/auth";
import { mergeOfficialsConfig } from "@/lib/officialsConfig";
import Modal from "@/components/UI/Modal";
import DeleteConfirmModal from "@/components/Modals/DeleteConfirmModal";
import CertificateVerifyQR from "@/components/UI/CertificateVerifyQR";
import useScrollLock from "@/lib/useScrollLock";
import {
  joinNameParts,
  resolveApplicantNameParts,
} from "@/lib/personName";
import {
  resolveRequestResidentialAddress,
  formatSexFull,
  formatCivilStatusFull,
  stripProvinceOf,
  formatCertificateResidentialAddress,
} from "@/lib/addressHelper";
import { pendingCaseRows } from "@/lib/caseRecordHistory";
import PendingCaseRecordsEditor from "@/components/Forms/PendingCaseRecordsEditor";
import { buildResidentSinceYearOptions } from "@/lib/residentSinceYear";
import {
  ageYearsFromForm,
  labelForGuardianRelationshipToApplicant,
  MINOR_GUARDIAN_CERT_TYPES,
} from "@/lib/minorGuardianFields";
import {
  BARANGAY_CLEARANCE_MAIN_PURPOSES,
  BARANGAY_CLEARANCE_UTILITY_SUB,
  FIRST_TIME_JOB_SEEKER_PURPOSES,
} from "@/lib/barangayClearancePurposes";
import { mergeResidentDemographicsOntoCertificate } from "@/lib/certificateRequestDemographics";
import {
  notifyPublishDeliveryFailure,
  notifyPublishDeliverySuccess,
} from "@/lib/publishDeliveryFeedback";
import { isCaptainWorkflowHistoryEntry } from "@/lib/captainSignatureDetails";
import {
  isSecretaryApprovalHistoryEntry,
  isWitnessVerificationHistoryEntry,
} from "@/lib/workflowSignatureHistory";
import {
  isCohabitationCertificate,
  isGuardianshipCertificate,
  isMedicoLegalCertificate,
  isNaturalDeathCertificate,
  isSamePersonCertificate,
} from "@/lib/certificateDocumentType";
// API Configuration
const API_URL = "/api";

function parseRequestDetails(request) {
  try {
    if (!request?.details) return {};
    if (typeof request.details === "string") {
      return JSON.parse(request.details) || {};
    }
    return request.details || {};
  } catch {
    return {};
  }
}

function resolveResidentSinceYearFromRequest(request) {
  const d = parseRequestDetails(request);
  return d.since_year || d.sinceYear || d.resident_since_year || "";
}

function formatDateForInput(val) {
  if (!val) return "";
  if (typeof val === "string" && /^\d{4}-\d{2}-\d{2}/.test(val)) {
    return val.slice(0, 10);
  }
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return "";
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60 * 1000);
  return local.toISOString().slice(0, 10);
}

/** Request row + linked resident — used for edit form and when list view loads full detail. */
function buildCertificateEditFormState(request) {
  const r = request?.residents;
  const details = parseRequestDetails(request);
  const names = resolveApplicantNameParts(request);
  const dobRaw = request?.date_of_birth || r?.date_of_birth || "";
  let age = request?.age;
  if (age === "" || age === null || age === undefined) {
    age = r?.age ?? "";
  } else if (Number(age) === 0 && r?.age) {
    age = r.age;
  }

  return {
    first_name: names.first_name || "",
    middle_name: names.middle_name || "",
    last_name: names.last_name || "",
    suffix: names.suffix || "",
    full_name: request?.full_name || request?.applicant_name || "",
    contact_number: request?.contact_number || r?.contact_number || "",
    email: request?.email || r?.email || "",
    age: age === 0 ? "" : age,
    sex: (request?.sex || r?.gender || r?.sex || "").toUpperCase(),
    civil_status: (request?.civil_status || r?.civil_status || "").toUpperCase(),
    date_of_birth: formatDateForInput(dobRaw),
    place_of_birth: request?.place_of_birth || r?.place_of_birth || "",
    address: resolveRequestResidentialAddress(request),
    purpose: request?.purpose || "",
    date_of_death: request?.date_of_death || details.date_of_death || "",
    cause_of_death: request?.cause_of_death || details.cause_of_death || "",
    covid_related: request?.covid_related ?? details.covid_related ?? false,
    requestor_name: request?.requestor_name || "",
    guardian_name: request?.guardian_name || details.guardian_name || "",
    guardian_relationship:
      request?.guardian_relationship || details.guardian_relationship || "",
    alias_name:
      request?.alias_name ||
      details.alias_name ||
      details.aliasName ||
      details.fullName2 ||
      details.name_2 ||
      details.name2 ||
      "",
    partner_full_name:
      request?.partner_full_name ||
      details.partner_name ||
      details.partnerFullName ||
      "",
    partner_sex:
      request?.partner_sex || details.partner_sex || details.partnerSex || "",
    partner_date_of_birth:
      formatDateForInput(
        request?.partner_date_of_birth || details.partnerDateOfBirth || "",
      ) || "",
    partner_residential_address:
      request?.partner_residential_address ||
      details.partnerResidentialAddress ||
      "",
    partner_address:
      request?.partner_address || request?.address || details.currentAddress || "",
    no_of_children: request?.no_of_children || "0",
    living_together_years: request?.living_together_years || "0",
    living_together_months: request?.living_together_months || "0",
    date_of_examination: request?.date_of_examination || "",
    usaping_barangay: request?.usaping_barangay || "",
    date_of_hearing: request?.date_of_hearing || "",
    ...(String(request?.certificate_type || "").toLowerCase() ===
      "first_time_job_seeker"
      ? {
        resident_since_year: resolveResidentSinceYearFromRequest(request),
      }
      : {}),
    ...(String(request?.certificate_type || "").toLowerCase() ===
      "business_closure"
      ? {
        businessName: details.businessName || "",
        natureOfBusiness: details.natureOfBusiness || "",
        businessAddress: details.businessAddress || "",
        closureDate: formatDateForInput(details.closureDate) || "",
        closureReason: details.closureReason || "",
      }
      : {}),
    ...(String(request?.certificate_type || "").toLowerCase() ===
      "libreng_gamot"
      ? {
        medicines: Array.from({ length: 5 }, (_, idx) => {
          const existing = Array.isArray(details.medicines)
            ? details.medicines[idx]
            : null;
          return {
            slot: idx + 1,
            name: existing?.name || "",
            quantity: existing?.quantity ? String(existing.quantity) : "",
          };
        }),
      }
      : {}),
  };
}

const PURPOSE_LIST_1 = [
  "PERSONAL LOAN - GM SYNERGY MICROFINANCE INC. (CITY OF MALOLOS, BULACAN)",
  "TESDA / SCHOOLING REQUIREMENT",
  "NATIONAL BUREAU OF INVESTIGATION (NBI) REQUIREMENT",
  "TAXPAYER IDENTIFICATION NUMBER (TIN) REQUIREMENT",
  "SOCIAL SECURITY SYSTEM (SSS) REQUIREMENT",
  "PAG-IBIG REQUIREMENT",
  "PHILHEALTH REQUIREMENT",
  "*TAXPAYER IDENTIFICATION NUMBERS (TIN) REQUIREMENT",
  "PERSONAL LOAN - BPI BANKO (CALUMPIT, BULACAN BRANCH)",
  "PERSONAL LOAN* - MERZON & SON FINANCING CORPORATION",
  "POSTAL ID REQUIREMENT - WORK / JOB APPLICATION",
  "CONVERGE INTERNET CONNECTION REQUIREMNET",
  "APPLICATION FOR PERSON WITH DISABILITIES (PWD)*",
  "APPLICATION FOR SENIOR CITIZEN'S ID*",
  "APPLICATION FOR WATER SERVICE CONNECTION (CAWADI)",
  "APPLICATION FOR ELECTRICAL SERVICE CONNECTION (MERALCO)",
  "SCHOLARSHIP ASSISTANCE - LCDFI*",
  "APPLICATION FOR ELECTRICAL SERVICE CONNECTION (MERALCO)*",
  "APPLICATION FOR SENIOR CITIZEN'S ID (OSCA)*",
  "TESDA* - NATIONAL CERTIFICATE II (NCII) APPLICATION REQUIREMENT",
  "SCHOLARSHIP ASSISTANCE* - LA CONSOLACION UNIVERSITY PHILPPINES (LCUP)",
  "PERSONAL LOAN* - LIFEBANK MICROFINANCE FOUNDATION INC.",
  "PERSONAL LOAN - ASA PHILIPPINES FOUNDATION MICRO FINANCE (CAL., BUL)",
  "PERSONAL LOAN - BPI BANKO (CALUMPIT, BULACAN BRANCH)",
  "PERSONAL LOAN - CASHLINE LENDING CORP. (PULILAN, BULACAN)",
  "PERSONAL LOAN - FAST AND EASY LENDING CORP. (CITY OF MAL., BUL.)",
  "PERSONAL LOAN - GM SYNERGY MICROFINANCE INC. (PULILAN, BULACAN)",
  "PERSONAL LOAN - KASAGANA (MALOLOS, BULACAN)",
  "PERSONAL LOAN - KASAGANA LENDING (CITY OF MALOLOS, BUL.)",
  "PERSONAL LOAN - LIBERTY LENDING (APALIT, PAMPANGA)",
  "PERSONAL LOAN - LIGHT MICRO FINANCE (MALOLOS, BULACAN)",
  "PERSONAL LOAN - PAG-ASA LENDING (CITY OF MALOLOS, BUL.)",
  "PERSONAL LOAN - SKY GO (CALUMPIT, BULACAN)",
  "PERSONAL LOAN - SUPERBIKES CENTER (CALUMPIT, BULACAN)",
  "PERSONAL LOAN - TALETE MICRO FINANCE (LONGOS, CITY OF MAL., BUL.)",
  "PERSONAL LOAN - WHEELTEK (CITY OF MALOLOS, BULACAN BRANCH)",
  "PERSONAL LOAN* - MITSUKOSHI MOTORS PHILIPPINES INC.",
  "PERSONAL LOAN - DSE LENDING INC. (CALUMPIT, BULACAN)",
  "PERSONAL LOAN - 7R FINANCE CO. (MALOLOS, BULACAN)",
  "PERSONAL LOAN - C4 STAR KAAGAPAY (MALOLOS, BULACAN)",
  "CANIOGAN COOPERATIVE MEMBERSHIP REQUIREMENT",
  "PERSONAL LOAN - NWOW EBIKE (CALUMPIT, BULACAN) CO-MAKER",
  "PERSONAL LOAN* - L5 AND SONS FINANCING CORPORATION",
  "PERSONAL LOAN - 3R LENDING (APALIT, PAMPANGA)",
  "PERSONAL LOAN - BISIKLETA STA. RITA (CALUMPIT, BULACAN)",
  "PERSONAL LOAN - FASTER LENDING (CITY OF MALOLOS, BULACAN)",
  "PERSONAL LOAN* - JEMS MERCADO AND SONS LENDING CORP.",
  "PERSONAL LOAN - L5 MICROFINANCE (CITY OF MALOLOS, BUL.)",
  "APPLICATION FOR INTERNET SERVICE CONNECTION",
  "FOR NATASHA REQUIREMENT",
  "ON THE JOB TRAINING (OJT) REQUIREMENT",
  "POLICE CLEARANCE REQUIREMENT - FOR RENEWAL OF LTOP*",
  "PERSONAL LOAN - BPI BANKO (APALIT, PAMPANGA)",
  "PERSONAL LOAN - AJ MICROFINANCE (CITY OF MALOLOS, BULACAN)",
  "MERALCO - TRANSFER OF METER",
  "PERSONAL LOAN - GABAY ALAY (MALOLOS, BULACAN)",
  "PERSONAL LOAN - E1 LENDING (PULILAN, BULACAN)",
  "BANK TRANSACTION - OPEN ACCOUNT",
  "APPLICATION FOR BUILDING PERMIT REQUIREMENT",
  "POLICE CLEARANCE REQUIREMENT - WORK / JOB APPLICATION",
  "FOR SCHOOL ADMISSION REQUIREMENT",
];

const PURPOSE_LIST_2 = [
  "CALUMPIT BRANCH",
  "BUREAU OF INTERNAL REVENUE (TIKTOK CONTENT CREATOR)",
  "PULILAN, BULACAN BRANCH",
  "APPLYING FOR INTERNET INSTALLATION REQUIREMENT",
  "MEDICAL CERTIFICATE ATTACHED",
  "OFFICE OF SENIOR CITIZENS AFFAIRS (OSCA)",
  "LANDBANK COUNTRYSIDE DEVELOPMENT FOUNDATION, INC.",
  "OFFICE OF THE SENIOR CITIZENS AFFAIR (OSCA)",
  "SOLAR NET METERING",
  "OFFICE OF THE SENIOR CITIZEN'S AFFAIR",
  "TECHNICAL EDUCATION AND SKILLS DEVELOPMENT AUTHORITY",
  "CITY OF MALOLOS, BULACAN",
  "IKABUHI",
  "DAKILA MALOLOS, BULACAN BRANCH",
  "CALUMPIT, BULACAN",
  "LICENSE TO OWN AND POSSESS FIREARMS",
];

const PURPOSE_LIST_3 = [
  "Medical Bill",
  "Medical abstract",
  "MEDICAL prescription",
];
const STATUS_OPTIONS = [
  { value: "staff_review", label: "Staff Review" },
  {
    value: "pending",
    label: "Pending (Group)",
    description: "Includes Staff, Submitted, Returned",
  },
  { value: "under_review", label: "Under Review" },
  { value: "processing", label: "Processing" },
  { value: "physical_inspection", label: "Physical Inspection" },
  { value: "Treasury", label: "Treasury" },
  { value: "secretary_approval", label: "Secretary Approval" },
  { value: "captain_approval", label: "Barangay Chairman Approval" },
  { value: "oic_review", label: "Releasing Team" },
  { value: "ready", label: "Ready for Pickup" },
  { value: "ready_for_pickup", label: "Ready for Pickup" },
  { value: "verifying", label: "Finance Verification" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "returned", label: "Returned" },
  { value: "cancelled", label: "Cancelled" },
  { value: "released", label: "Released" },
];

const UNDER_REVIEW_STATUSES = new Set([
  "processing",
  "oic_review",
  "captain_approval",
  "secretary_approval",
  "physical_inspection",
  "verifying",
  "treasury",
  "witness_verification",
]);

const PICKUP_RELATED_STATUS_FILTERS = new Set([
  "ready",
  "ready_for_pickup",
  "released",
  "approved",
]);

const DELIVERY_FILTER_OPTIONS = [
  { value: "all", label: "All Delivery" },
  { value: "online", label: "Online Delivery" },
  { value: "pickup", label: "Pickup at Barangay" },
];

const QUICK_DELIVERY_ONLINE = "__delivery_online__";

function normalizeRequestStatus(status) {
  return String(status || "").toLowerCase();
}

function getRequestPickupMethod(req) {
  let details = req?.details;
  if (typeof details === "string") {
    try {
      details = JSON.parse(details || "{}");
    } catch {
      details = {};
    }
  } else if (!details || typeof details !== "object") {
    details = {};
  }
  return String(
    req?.pickup_method ||
    details.pickup_method ||
    details.pickupMethod ||
    "pickup",
  ).toLowerCase();
}

function requestMatchesStatusFilter(req, filterValue) {
  const status = normalizeRequestStatus(req.status);
  const rawStatus = String(req.status || "");
  switch (filterValue) {
    case "pending":
      return ["pending", "staff_review", "submitted", "returned"].includes(status);
    case "ready":
    case "ready_for_pickup":
      return ["ready", "ready_for_pickup"].includes(status);
    case "under_review":
      return (
        UNDER_REVIEW_STATUSES.has(status) ||
        status.includes("approval") ||
        status.includes("review") ||
        status.includes("inspection") ||
        status.includes("verif") ||
        status.includes("witness")
      );
    case "approved":
      return ["approved", "ready", "ready_for_pickup"].includes(status);
    case "processing":
      return status === "processing" || status.includes("witness");
    case "Treasury":
      return status === "treasury" || rawStatus === "Treasury";
    default:
      return (
        status === String(filterValue).toLowerCase() || rawStatus === filterValue
      );
  }
}

function normalizeCertificateType(type) {
  const t = String(type || "").toLowerCase();
  if (t.includes("medico")) return "medico_legal";
  return t;
}

function requestMatchesTypeFilter(req, typeFilterValues) {
  if (!typeFilterValues?.length) return true;
  const reqType = normalizeCertificateType(req.certificate_type);
  return typeFilterValues.some((tf) => {
    const f = normalizeCertificateType(tf);
    return reqType === f || String(req.certificate_type || "") === tf;
  });
}

const STEP_FILTER_ALIASES = {
  "Review Request Team": ["review request", "staff review", "staff_review"],
  "Releasing Team": ["releasing"],
  "Physical Inspection Team": ["physical inspection", "inspection team"],
  "Treasury Team": ["treasury", "finance team", "finance"],
  "Secretary Approval": ["secretary"],
  "Barangay Chairman Approval": ["chairman", "captain", "punong", "approval"],
  "Witness Verification": ["witness"],
  "Finance Team": ["finance", "verifying", "verification"],
  "Business Permit Preparation": ["preparation", "permit preparation", "staff clerk"],
};

function requestMatchesStepFilter(req, filterStepName, stepResolver) {
  const step = stepResolver(req);
  const names = [step?.name, req.workflow_assignment?.step_name, step?.status]
    .filter(Boolean)
    .map((n) => String(n).toLowerCase());
  const needle = String(filterStepName).toLowerCase();
  if (names.some((n) => n === needle || n.includes(needle) || needle.includes(n))) {
    return true;
  }
  const aliases = STEP_FILTER_ALIASES[filterStepName] || [];
  return names.some((n) => aliases.some((a) => n.includes(a) || a.includes(n)));
}

function formatRequestStatus(status, certificateType, workflowStepName = "") {
  const key = String(status || "").toLowerCase();
  const step = String(workflowStepName || "").toLowerCase();

  if (certificateType === "first_time_job_seeker") {
    if (
      step.includes("witness") ||
      key.includes("witness") ||
      (key === "processing" && (step.includes("witness") || !step))
    ) {
      return "WITNESS VERIFICATION";
    }
  }

  if (key === "oic_review" && certificateType === "business_permit") {
    const step = String(workflowStepName || "").toLowerCase();
    if (step.includes("releasing")) {
      return "RELEASING TEAM";
    }
    if (
      step.includes("business permit preparation") ||
      step.includes("staff clerk") ||
      (step.includes("preparation") && !step.includes("releasing"))
    ) {
      return "BUSINESS PERMIT PREPARATION";
    }
    return "RELEASING TEAM";
  }
  if (key === "verifying" && certificateType === "business_permit") {
    return "FINANCE VERIFICATION";
  }
  return String(status || "")
    .replace(/_/g, " ")
    .toUpperCase();
}

const TYPE_OPTIONS = [
  { value: "barangay_clearance", label: "Clearance" },
  { value: "first_time_job_seeker", label: "First Time Job Seeker" },
  { value: "certificate_of_indigency", label: "Indigency" },
  { value: "barangay_residency", label: "Residency" },
  { value: "natural_death", label: "Natural Death" },
  { value: "barangay_guardianship", label: "Guardianship" },
  { value: "barangay_cohabitation", label: "Co-habitation" },
  { value: "business_permit", label: "Business Permit" },
  { value: "business_closure", label: "Business Closure" },
  { value: "certification_same_person", label: "Same Person" },
  { value: "medico_legal", label: "Medico Legal" },
  { value: "libreng_gamot", label: "Libreng Gamot" },
];

const STEP_OPTIONS = [
  { value: "Review Request Team", label: "Review Request Team" },
  { value: "Releasing Team", label: "Releasing Team" },
  { value: "Business Permit Preparation", label: "Business Permit Preparation" },
  { value: "Physical Inspection Team", label: "Physical Inspection Team" },
  { value: "Finance Team", label: "Finance Team" },
  { value: "Treasury Team", label: "Treasury Team" },
  { value: "Secretary Approval", label: "Secretary Approval" },
  {
    value: "Barangay Chairman Approval",
    label: "Barangay Chairman Approval",
  },
  { value: "Witness Verification", label: "Witness Verification" },
];

const MultiSelectDropdown = ({
  label,
  options,
  selected,
  onChange,
  placeholder,
  icon: Icon,
  dropdownRef,
  isOpen,
  setIsOpen,
}) => (
  <div className="relative" ref={dropdownRef}>
    <button
      onClick={() => setIsOpen(!isOpen)}
      className={`flex items-center justify-between w-full min-w-[120px] pl-2 pr-7 py-1.5 border rounded-md focus:ring-1 focus:ring-[#03254c] bg-white text-xs transition-all ${selected.length > 0
        ? "border-blue-400 ring-1 ring-blue-50"
        : "border-gray-300"
        }`}
    >
      <div className="flex items-center gap-2 truncate">
        {Icon && (
          <Icon
            className={`w-3.5 h-3.5 ${selected.length > 0 ? "text-[#03254c]" : "text-gray-400"}`}
          />
        )}
        <span
          className={
            selected.length > 0 ? "text-blue-700 font-medium" : "text-gray-500"
          }
        >
          {selected.length === 0
            ? placeholder
            : selected.length === 1
              ? options.find((o) => o.value === selected[0])?.label
              : `${selected.length} ${label}s`}
        </span>
      </div>
      <ChevronDown
        className={`absolute right-2 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 transition-transform ${isOpen ? "rotate-180" : ""}`}
      />
    </button>

    {isOpen && (
      <div className="absolute z-[100] mt-2 left-0 sm:left-auto right-0 sm:right-auto min-w-[240px] max-w-[calc(100vw-2rem)] bg-white border border-gray-200 rounded-xl shadow-xl p-2 animate-in fade-in zoom-in duration-200 origin-top">
        <div className="flex items-center justify-between p-2 pb-1 border-b border-gray-100 mb-2">
          <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">
            {label} Filters
          </span>
          {selected.length > 0 && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onChange([]);
              }}
              className="text-[10px] font-bold text-blue-600 hover:text-blue-700 transition-colors uppercase"
            >
              Clear All
            </button>
          )}
        </div>
        <div className="max-h-60 overflow-y-auto custom-scrollbar">
          {options.map((option) => {
            const isSelected = selected.includes(option.value);
            return (
              <label
                key={option.value}
                className={`flex items-center px-2 py-2 rounded-lg cursor-pointer transition-colors mb-1 ${isSelected ? "bg-blue-50/50" : "hover:bg-gray-50"
                  }`}
                onClick={(e) => e.stopPropagation()}
              >
                <input
                  type="checkbox"
                  className="hidden"
                  checked={isSelected}
                  onChange={() => {
                    const newSelected = isSelected
                      ? selected.filter((v) => v !== option.value)
                      : [...selected, option.value];
                    onChange(newSelected);
                  }}
                />
                <div
                  className={`w-4 h-4 rounded border flex items-center justify-center transition-all ${isSelected
                    ? "bg-blue-600 border-blue-600"
                    : "bg-white border-gray-300"
                    }`}
                >
                  {isSelected && (
                    <Check className="w-3 h-3 text-white stroke-[3px]" />
                  )}
                </div>
                <div className="ml-3 pointer-events-none">
                  <p
                    className={`text-sm ${isSelected ? "text-blue-900 font-medium" : "text-gray-700"}`}
                  >
                    {option.label}
                  </p>
                  {option.description && (
                    <p className="text-[10px] text-gray-400 leading-tight">
                      {option.description}
                    </p>
                  )}
                </div>
              </label>
            );
          })}
        </div>
      </div>
    )}
  </div>
);

export default function RequestsPage() {
  const router = useRouter();
  const [requests, setRequests] = useState([]);
  const [allRequests, setAllRequests] = useState([]);
  const latestMyAssignedRef = useRef([]);
  const latestAllCertsRef = useRef([]);
  const skipViewModeFetchRef = useRef(true);
  const [workflows, setWorkflows] = useState(() => {
    if (typeof window === "undefined") return {};
    try {
      const saved = localStorage.getItem("certificateWorkflows");
      if (saved) return JSON.parse(saved);
    } catch {
      /* ignore */
    }
    return {};
  });
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState([]);
  const [typeFilter, setTypeFilter] = useState([]);
  const [stepFilter, setStepFilter] = useState([]);
  const [deliveryFilter, setDeliveryFilter] = useState("all");
  const [showStatusDropdown, setShowStatusDropdown] = useState(false);
  const [showTypeDropdown, setShowTypeDropdown] = useState(false);
  const [showStepDropdown, setShowStepDropdown] = useState(false);
  const statusDropdownRef = useRef(null);
  const typeDropdownRef = useRef(null);
  const stepDropdownRef = useRef(null);
  const [historyGroup, setHistoryGroup] = useState("all"); // 'all', 'active', 'closed'
  const [timeRange, setTimeRange] = useState("all"); // 'all', 'daily', 'weekly', 'monthly', 'yearly', 'custom'
  const [dateRange, setDateRange] = useState({ start: "", end: "" });
  const [viewMode, setViewMode] = useState("assigned"); // 'assigned' or 'all'
  const [currentPage, setCurrentPage] = useState(1);
  const REQUESTS_PER_PAGE = 20;
  const [totalCount, setTotalCount] = useState(0);
  const [assignedCount, setAssignedCount] = useState(0);
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [showActionModal, setShowActionModal] = useState(false);
  const [actionType, setActionType] = useState("");
  const [actionComment, setActionComment] = useState("");
  const [processing, setProcessing] = useState(false);
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  // Pickup Verification State
  const [showPickupModal, setShowPickupModal] = useState(false);
  const [pickupName, setPickupName] = useState("");

  const [userSignature, setUserSignature] = useState(null);
  const [requestHistory, setRequestHistory] = useState([]);
  const [pendingActionCount, setPendingActionCount] = useState(0);
  const [requestToDelete, setRequestToDelete] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [requestToReturnToPickup, setRequestToReturnToPickup] = useState(null);
  const [tableReturnNote, setTableReturnNote] = useState("");
  const [isTableReturning, setIsTableReturning] = useState(false);

  const isAdminUser = ["admin", "superadmin", "super_admin"].includes(
    String(currentUser?.role || "").toLowerCase()
  );

  const confirmReturnToPickupFromTable = async () => {
    if (!isAdminUser || !requestToReturnToPickup?.id || isTableReturning) return;
    const trimmedNote = tableReturnNote.trim();
    if (!trimmedNote) {
      toast.error("Please enter an audit note / reason before returning.");
      return;
    }
    setIsTableReturning(true);
    try {
      const token = getAuthToken();
      const response = await fetch(
        `${API_URL}/certificates/${requestToReturnToPickup.id}/status`,
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            "x-tenant-id":
              requestToReturnToPickup?.tenant_id ||
              currentUser?.tenant_id ||
              "ibaoeste",
          },
          body: JSON.stringify({
            status: "ready",
            action: "return_to_pickup",
            comments: `Returned to Pickup Management by admin: ${trimmedNote}`,
          }),
        },
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) {
        toast.error(data.message || "Failed to return request to Pickup Management");
        return;
      }
      toast.success(
        `${requestToReturnToPickup.reference_number || "Request"} returned to Pickup Management`,
      );
      setRequestToReturnToPickup(null);
      setTableReturnNote("");
      fetchRequests();
    } catch (err) {
      console.error("Return to pickup error:", err);
      toast.error("Failed to return request to Pickup Management");
    } finally {
      setIsTableReturning(false);
    }
  };

  // Handle clicking outside of dropdowns
  useEffect(() => {
    function handleClickOutside(event) {
      if (
        statusDropdownRef.current &&
        !statusDropdownRef.current.contains(event.target)
      ) {
        setShowStatusDropdown(false);
      }
      if (
        typeDropdownRef.current &&
        !typeDropdownRef.current.contains(event.target)
      ) {
        setShowTypeDropdown(false);
      }
      if (
        stepDropdownRef.current &&
        !stepDropdownRef.current.contains(event.target)
      ) {
        setShowStepDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Fetch history when selectedRequest changes
  useEffect(() => {
    const fetchHistory = async () => {
      if (!selectedRequest) {
        setRequestHistory([]);
        return;
      }

      try {
        const token = getAuthToken();
        const response = await fetch(
          `${API_URL}/workflow-assignments/history/${selectedRequest.id}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
          },
        );
        const data = await response.json();
        if (data.success) {
          setRequestHistory(Array.isArray(data.data) ? data.data : (Array.isArray(data.history) ? data.history : []));
        }
      } catch (error) {
        console.error("Error fetching history:", error);
      }
    };

    fetchHistory();
  }, [selectedRequest]);

  // Load current user, workflows, and then requests
  useEffect(() => {
    const user = getUserData();
    setCurrentUser(user);

    const initializeData = async () => {
      let loadedWorkflows = {};
      try {
        const token = getAuthToken();
        if (!token) {
          setLoading(false);
          return;
        }

        // Seed workflows from cache so the first list fetch can merge assignments without waiting on /workflows.
        const savedWorkflows = localStorage.getItem("certificateWorkflows");
        if (savedWorkflows) {
          try {
            loadedWorkflows = JSON.parse(savedWorkflows);
            setWorkflows(loadedWorkflows);
          } catch {
            loadedWorkflows = {};
          }
        }

        fetchUserSignature();

        const workflowsPromise = (async () => {
          try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 20000);
            const response = await fetch(`${API_URL}/workflows`, {
              headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
              },
              signal: controller.signal,
            });
            clearTimeout(timer);
            const data = await response.json();
            if (data.success && data.data && Object.keys(data.data).length > 0) {
              return data.data;
            }
          } catch (error) {
            console.log("Could not load workflows from API:", error);
          }
          return loadedWorkflows;
        })();

        const [, apiWorkflows] = await Promise.all([
          fetchRequests(loadedWorkflows, user),
          workflowsPromise,
        ]);

        if (apiWorkflows && Object.keys(apiWorkflows).length > 0) {
          loadedWorkflows = apiWorkflows;
          setWorkflows(apiWorkflows);
          applySmartMerge(apiWorkflows, user);
        }
      } finally {
        setLoading(false);
      }
    };

    initializeData();
  }, []);

  const fetchUserSignature = async () => {
    try {
      const token = getAuthToken();
      if (!token) return;

      const response = await fetch(`${API_URL}/user/signatures`, {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      });

      const data = await response.json();
      if (data.success && data.signatures && data.signatures.length > 0) {
        // Find default or use the first one
        const defaultSig =
          data.signatures.find((s) => s.id === data.defaultSignatureId) ||
          data.signatures[0];
        setUserSignature(defaultSig.signatureData);
      }
    } catch (error) {
      console.error("Error fetching user signature:", error);
    }
  };

  // Re-fetch when switching tabs (initial load is handled in initializeData)
  useEffect(() => {
    if (skipViewModeFetchRef.current) {
      skipViewModeFetchRef.current = false;
      return;
    }
    if (currentUser) {
      if (latestAllCertsRef.current.length > 0) {
        applySmartMerge(workflows, currentUser);
      } else {
        fetchRequests(workflows, currentUser);
      }
    }
  }, [viewMode]);

  const fetchWithTimeout = async (url, options = {}, ms = 20000) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  };

  const loadFullRequestIfNeeded = async (request) => {
    if (!request?.id) return request;
    if (request._detailLoaded) return request;

    try {
      const token = getAuthToken();
      const res = await fetch(`${API_URL}/certificates/${request.id}`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          "Content-Type": "application/json",
        },
      });
      const data = await res.json();
      if (data.success && (data.certificate || data.data)) {
        const full = data.certificate || data.data;
        const uid = String(currentUser?._id || currentUser?.id || "");
        const pendingList = Array.isArray(full.workflow_assignments)
          ? full.workflow_assignments.filter((a) => a.status === "pending")
          : [];
        const myPendingAssignment = uid
          ? pendingList.find((a) => String(a.assigned_user_id) === uid)
          : null;
        return {
          ...full,
          _detailLoaded: true,
          workflow_assignment:
            myPendingAssignment ||
            full.workflow_assignment ||
            request.workflow_assignment ||
            null,
        };
      }
    } catch (err) {
      console.error("Failed to load full request detail:", err);
    }
    return request;
  };

  const [requestDetailLoading, setRequestDetailLoading] = useState(false);

  const openRequestDetail = async (request) => {
    if (!request?.id) return;
    setSelectedRequest(request);
    setRequestDetailLoading(true);
    try {
      const full = await loadFullRequestIfNeeded(request);
      setSelectedRequest(full);
    } finally {
      setRequestDetailLoading(false);
    }
  };

  const ensureFullRequestDetail = async (request) => {
    const full = await loadFullRequestIfNeeded(request);
    setSelectedRequest(full);
    return full;
  };

  const applySmartMerge = (
    activeWorkflows = workflows,
    activeUser = currentUser,
    activeViewMode = viewMode,
  ) => {
    const myAssigned = latestMyAssignedRef.current || [];
    const allCertificates = latestAllCertsRef.current || [];
    const combined = [...myAssigned];

    allCertificates.forEach((cert) => {
      const alreadyIn = combined.some((c) => c.id === cert.id);
      if (
        !alreadyIn &&
        isUserAssignedToRequest(cert, activeWorkflows, activeUser)
      ) {
        combined.push(cert);
      }
    });

    combined.sort((a, b) => {
      const timeA = new Date(a.updated_at || a.created_at).getTime();
      const timeB = new Date(b.updated_at || b.created_at).getTime();
      if (isNaN(timeA)) return 1;
      if (isNaN(timeB)) return -1;
      return timeB - timeA;
    });

    setAssignedCount(combined.length);
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("certificate-requests-count", {
          detail: { count: combined.length },
        }),
      );
    }

    if (activeViewMode === "assigned") {
      setRequests(combined);
    } else {
      setRequests(allCertificates);
    }
  };

  const fetchRequests = async (
    activeWorkflows = workflows,
    activeUser = currentUser,
  ) => {
    setLoading(true);
    try {
      const token = getAuthToken();
      if (!token) {
        return;
      }

      const authHeaders = { Authorization: `Bearer ${token}` };

      const assignedPromise = fetchWithTimeout(
        `${API_URL}/workflow-assignments/my-assignments`,
        { headers: authHeaders },
      ).then((r) => r.json());

      const allPromise = fetchWithTimeout(`${API_URL}/certificates?view=list`, {
        headers: authHeaders,
      }).then((r) => r.json());

      if (viewMode === "assigned") {
        const assignedData = await assignedPromise;
        const myAssigned = assignedData.success
          ? assignedData.data || assignedData.certificates || []
          : [];
        latestMyAssignedRef.current = myAssigned;
        latestAllCertsRef.current = [];
        setRequests(myAssigned);
        setAssignedCount(myAssigned.length);
        setLoading(false);

        const allData = await allPromise;
        const allCertificates = allData.success ? allData.certificates || [] : [];
        latestAllCertsRef.current = allCertificates;
        setAllRequests(allCertificates);
        setTotalCount(allCertificates.length);
        applySmartMerge(activeWorkflows, activeUser, viewMode);
        return;
      }

      const [assignedData, allData] = await Promise.all([
        assignedPromise,
        allPromise,
      ]);

      const myAssigned = assignedData.success
        ? assignedData.data || assignedData.certificates || []
        : [];
      const allCertificates = allData.success ? allData.certificates || [] : [];

      latestMyAssignedRef.current = myAssigned;
      latestAllCertsRef.current = allCertificates;
      setAllRequests(allCertificates);
      setTotalCount(allCertificates.length);
      applySmartMerge(activeWorkflows, activeUser, viewMode);
    } catch (error) {
      console.error("Error fetching requests:", error);
    } finally {
      setLoading(false);
    }
  };

  const clearFilters = () => {
    setSearchTerm("");
    setStatusFilter([]);
    setTypeFilter([]);
    setStepFilter([]);
    setDeliveryFilter("all");
    setHistoryGroup("all");
    setTimeRange("all");
    setDateRange({ start: "", end: "" });
  };

  const [openPdfFromQuery, setOpenPdfFromQuery] = useState(false);
  const [jobSeekerPdfFromQuery, setJobSeekerPdfFromQuery] = useState(null);
  const [businessPermitPdfFromQuery, setBusinessPermitPdfFromQuery] =
    useState(null);

  // Handle Deep Linking from URL - Instant Fast-Path (loads in <100ms instead of waiting for all requests)
  useEffect(() => {
    if (!router.isReady) return;
    const certId = router.query.id;
    if (!certId || selectedRequest) return;

    if (router.query.pdf === "1" || router.query.directPdf === "1") {
      setOpenPdfFromQuery(true);
    }
    if (router.query.ftjs) {
      setJobSeekerPdfFromQuery(ftjsQueryToPreviewTab(router.query.ftjs));
    }
    if (router.query.bp) {
      setBusinessPermitPdfFromQuery(
        businessPermitQueryToPreviewTab(router.query.bp),
      );
    }

    // Fast-path 1: Instant load from sessionStorage / localStorage (from Pickup Management click)
    try {
      const cached =
        sessionStorage.getItem(`brgydesk_pdf_cert_${certId}`) ||
        localStorage.getItem(`brgydesk_pdf_cert_${certId}`);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (
          parsed &&
          (String(parsed.id) === String(certId) ||
            String(parsed.reference_number) === String(certId))
        ) {
          setSelectedRequest(parsed);
          return;
        }
      }
    } catch {
      /* ignore storage errors */
    }

    // Fast-path 2: Check current requests/allRequests pool if already loaded
    const pool = allRequests.length > 0 ? allRequests : requests;
    if (pool.length > 0) {
      const target = pool.find(
        (r) =>
          String(r.id) === String(certId) ||
          String(r.reference_number) === String(certId),
      );
      if (target) {
        void openRequestDetail(target);
        return;
      }
    }

    // Fast-path 3: Fetch ONLY this single certificate from API immediately
    const token = getAuthToken();
    const pdfDeepLink =
      router.query.pdf === "1" || router.query.directPdf === "1";
    fetch(
      certificateDetailUrl(API_URL, certId, {
        view: pdfDeepLink ? "pdf" : undefined,
        includeHistory: pdfDeepLink,
      }),
      {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          "Content-Type": "application/json",
        },
      },
    )
      .then((res) => res.json())
      .then((data) => {
        if (data.success && (data.certificate || data.data)) {
          const row = data.certificate || data.data;
          setSelectedRequest({ ...row, _detailLoaded: true });
        }
      })
      .catch((err) => console.error("Error direct loading cert for deep link:", err));
  }, [
    router.isReady,
    router.query.id,
    router.query.pdf,
    router.query.directPdf,
    router.query.ftjs,
    router.query.bp,
    selectedRequest,
  ]);

  // Check if current user is assigned to approve a request at its current step
  const isUserAssignedToRequest = (
    request,
    activeWorkflows = workflows,
    activeUser = currentUser,
  ) => {
    if (!activeUser || !request) return false;

    // Requests in Pickup Management (ready/ready_for_pickup or Releasing Team oic_review) or final statuses do not belong in /requests My Assignments
    const completedStatuses = [
      "ready",
      "ready_for_pickup",
      "released",
      "cancelled",
      "rejected",
    ];
    if (completedStatuses.includes(request.status)) {
      return false;
    }
    if (request.status === "oic_review") {
      if (request.certificate_type !== "business_permit") {
        return false;
      }
      const stepName = String(
        request.workflow_assignment?.step_name || "",
      ).toLowerCase();
      if (stepName.includes("releasing")) {
        return false;
      }
    }

    // Only superadmin and admin see all active workflow requests regardless of assignment
    const bypassRoles = ["superadmin", "super_admin", "admin"];
    if (bypassRoles.includes(activeUser.role?.toLowerCase())) return true;

    const currentUserId = activeUser._id || activeUser.id;
    if (
      Array.isArray(request.workflow_assignments) &&
      request.workflow_assignments.length > 0
    ) {
      const hasPendingForUser = request.workflow_assignments.some(
        (a) =>
          a.status === "pending" &&
          String(a.assigned_user_id || a.userId) === String(currentUserId),
      );
      if (hasPendingForUser) return true;
    }

    // Use the workflow_assignment data attached by the backend if available
    if (request.workflow_assignment) {
      const assignedId =
        request.workflow_assignment.assigned_user_id ||
        request.workflow_assignment.userId;
      return String(assignedId) === String(currentUserId);
    }

    // Fallback: Check based on current status and global workflows
    // 1. Trust explicit backend assignment if available
    if (
      request.workflow_assignment &&
      String(request.workflow_assignment.assigned_user_id) ===
      String(activeUser._id || activeUser.id)
    ) {
      return true;
    }

    // 2. Fallback to manual check based on current workflows
    if (!activeWorkflows) return false;
    const workflowSteps =
      activeWorkflows[request.certificate_type] ||
      Object.values(activeWorkflows)[0];
    if (!workflowSteps) return false;

    let currentStep;
    const s = (request.status || "").toLowerCase();

    if (
      ["staff_review", "staff review", "pending", "returned", "submitted"].some(
        (status) => s.includes(status),
      )
    ) {
      currentStep = workflowSteps.find(
        (step) => step.status === "staff_review",
      );
    } else if (
      ["oic_review", "oic review"].some((status) => s.includes(status))
    ) {
      currentStep =
        findWorkflowStepForCertificate(workflowSteps, request) ||
        workflowSteps.find((step) =>
          workflowStatusesMatch(step.status, "oic_review"),
        );
    } else if (s.includes("physical_inspection")) {
      currentStep = workflowSteps.find((step) =>
        workflowStatusesMatch(step.status, "physical_inspection"),
      );
    } else if (s === "verifying" || s.includes("finance")) {
      currentStep = workflowSteps.find((step) =>
        workflowStatusesMatch(step.status, "verifying"),
      );
    } else if (s.includes("treasury") || s === "treasury") {
      currentStep = workflowSteps.find((step) =>
        workflowStatusesMatch(step.status, "Treasury"),
      );
    } else if (s.includes("captain") || s === "captain_approval") {
      currentStep =
        findWorkflowStepForCertificate(workflowSteps, request) ||
        workflowSteps.find((step) =>
          workflowStatusesMatch(step.status, "captain_approval"),
        );
    } else if (s.includes("secretary")) {
      currentStep = workflowSteps.find((step) =>
        workflowStatusesMatch(step.status, "secretary_approval"),
      );
    } else if (s.includes("witness") || (s.includes("processing") && request.certificate_type === "first_time_job_seeker")) {
      currentStep = workflowSteps.find((step) =>
        workflowStatusesMatch(step.status, "witness_verification") ||
        workflowStatusesMatch(step.status, "Witness Verification") ||
        String(step.name || "").toLowerCase().includes("witness"),
      );
    } else if (s.includes("processing")) {
      // Find the first step that requires approval and isn't staff/oic
      currentStep = workflowSteps.find(
        (step) =>
          step.requiresApproval &&
          step.status !== "staff_review" &&
          step.status !== "oic_review",
      );
    }

    // 3. Precise Workflow Check
    if (!currentStep) return false;
    const userId = activeUser._id || activeUser.id;
    return (currentStep.assignedUsers || []).some(
      (id) => String(id) === String(userId),
    );
  };

  // Get the current workflow step for a request
  const getCurrentWorkflowStep = (request) => {
    if (!request) return null;
    const currentStatus = (request.status || "pending").toLowerCase();
    const workflowSteps =
      workflows?.[request.certificate_type] ||
      (workflows && Object.values(workflows)[0]);

    if (!Array.isArray(workflowSteps) || workflowSteps.length === 0) {
      if (request.workflow_assignment?.step_name) {
        return { name: request.workflow_assignment.step_name };
      }
      return null;
    }

    if (
      ["pending", "submitted", "staff_review", "returned"].includes(
        currentStatus,
      )
    ) {
      if (request?.certificate_type === "business_permit") {
        const alignedStatus = alignBusinessPermitCertificateStatus(
          workflowSteps,
          request,
        );
        if (alignedStatus && alignedStatus !== request.status) {
          const routed = findWorkflowStepForCertificate(workflowSteps, {
            ...request,
            status: alignedStatus,
          });
          if (routed) return routed;
        }
      }
      return workflowSteps[0] || null;
    }

    if (
      request?.certificate_type === "business_permit" &&
      ["ready", "ready_for_pickup", "released"].includes(currentStatus)
    ) {
      return (
        workflowSteps.find((step) => isReleasingTeamStep(step)) ||
        workflowSteps[workflowSteps.length - 1] ||
        null
      );
    }

    // 1. Prioritize explicit assignment data from the backend
    if (request.workflow_assignment) {
      const { step_id: stepId, step_name: stepName } =
        request.workflow_assignment;
      if (stepId != null) {
        const byId = workflowSteps.find(
          (s) => String(s.id) === String(stepId),
        );
        if (byId) return byId;
      }
      if (stepName) {
        const byName = workflowSteps.find((s) => s.name === stepName);
        return byName || { name: stepName };
      }
    }

    // 2. Fallback to status-based search
    if (currentStatus === "processing") {
      if (request.certificate_type === "first_time_job_seeker") {
        const witnessStep = workflowSteps.find(
          (s) =>
            String(s.name || "").toLowerCase().includes("witness") ||
            String(s.status || "").toLowerCase().includes("witness")
        );
        if (witnessStep) return witnessStep;
      }
      const activeStep = workflowSteps.find(
        (s) =>
          s.status !== "staff_review" &&
          s.status !== "oic_review" &&
          s.requiresApproval,
      );
      return activeStep || workflowSteps[1] || workflowSteps[0] || null;
    }

    const matchingStep = findWorkflowStepForCertificate(workflowSteps, request);
    return matchingStep || workflowSteps[0] || null;
  };

  // Check if user can take action on request
  const canUserTakeAction = (request) => {
    if (!currentUser) return false;
    return isUserAssignedToRequest(request);
  };

  const getStatusColor = (status) => {
    const colors = {
      pending: "bg-yellow-100 text-yellow-800 border-yellow-200",
      staff_review: "bg-green-100 text-green-800 border-green-200",
      submitted: "bg-blue-100 text-blue-800 border-blue-200",
      under_review: "bg-purple-100 text-purple-800 border-purple-200",
      processing: "bg-purple-100 text-purple-800 border-purple-200",
      captain_approval: "bg-purple-100 text-purple-800 border-purple-200",
      secretary_approval: "bg-purple-100 text-purple-800 border-purple-200",
      witness_verification: "bg-purple-100 text-purple-800 border-purple-200",
      "Witness Verification": "bg-purple-100 text-purple-800 border-purple-200",
      physical_inspection: "bg-amber-100 text-amber-800 border-amber-200",
      verifying: "bg-teal-100 text-teal-800 border-teal-200",
      Treasury: "bg-yellow-100 text-yellow-800 border-yellow-200",
      oic_review: "bg-indigo-100 text-indigo-800 border-indigo-200", // Color for Releasing Team step
      approved: "bg-green-100 text-green-800 border-green-200",
      rejected: "bg-red-100 text-red-800 border-red-200",
      returned: "bg-orange-100 text-orange-800 border-orange-200",
      ready: "bg-green-100 text-green-800 border-green-200",
      ready_for_pickup: "bg-green-100 text-green-800 border-green-200",
      released: "bg-gray-100 text-gray-800 border-gray-200",
    };
    return colors[status] || "bg-gray-100 text-gray-800 border-gray-200";
  };

  const getTypeLabel = (type) => {
    if (!type) return "N/A";
    const s = String(type).toLowerCase().trim().replace(/[-_ ]/g, "_");

    // Precise matches
    if (s.includes("natural_death")) return "Natural Death Certificate";
    if (s.includes("clearance")) return "Barangay Clearance";
    if (s.includes("indigency")) return "Certificate of Indigency";
    if (s.includes("residency")) return "Barangay Residency";
    if (s.includes("cohabitation")) return "Co-habitation Certificate";
    if (s.includes("same_person") || s.includes("same person"))
      return "Certification of Same Person";
    if (s.includes("business_permit")) return "Business Permit";
    if (s.includes("business_closure")) return "Business Closure";

    // Fallback: remove all underscores/dashes and capitalize
    return String(type)
      .replace(/[_-]/g, " ")
      .replace(/\b\w/g, (l) => l.toUpperCase())
      .trim();
  };

  const getTypeColor = (type) => {
    const s = String(type || "").toLowerCase();
    if (s.includes("death")) return "bg-gray-800";
    if (s.includes("clearance")) return "bg-blue-500";
    if (s.includes("indigency")) return "bg-green-500";
    if (s.includes("residency")) return "bg-orange-500";
    if (s.includes("business")) return "bg-purple-500";
    return "bg-gray-500";
  };

  const formatDate = (dateString) => {
    if (!dateString) return "N/A";
    return new Date(dateString).toLocaleDateString("en-PH", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const handleAction = async (request, action) => {
    const req = await loadFullRequestIfNeeded(request);

    // ⚡ DIRECT ACTION: Business permit — inspection done → next workflow step (Finance / Captain)
    if (
      action === "approve" &&
      req.certificate_type === "business_permit" &&
      req.status === "physical_inspection"
    ) {
      return submitAction(
        null,
        req,
        action,
        "Physical inspection completed and forwarded to the next workflow step.",
      );
    }

    // ⚡ DIRECT ACTION: Skip modal for "Ready to Pickup" (OIC approve)
    if (action === "approve" && req.status === "oic_review") {
      return submitAction(null, req, action);
    }

    // 📦 PICKUP MODAL: Show specialized pickup modal for final release
    if (
      action === "approve" &&
      ["ready", "ready_for_pickup"].includes(req.status)
    ) {
      setSelectedRequest(req);
      setPickupName(req.applicant_name || req.full_name || "");
      setShowPickupModal(true);
      return;
    }

    setSelectedRequest(req);
    setActionType(action);
    setActionComment("");
    setShowActionModal(true);
  };

  const handlePickupConfirm = async (deliveryMode = "pickup") => {
    if (deliveryMode === "pickup") {
      if (!pickupName.trim()) return;
      const comment = `Manually released to: ${pickupName}`;
      await submitAction(null, selectedRequest, "approve", comment);
    } else {
      const recipientEmail =
        selectedRequest?.email || selectedRequest?.residents?.email;
      try {
        const token = getAuthToken();
        const emailRes = await fetch(
          `${API_URL}/certificates/${selectedRequest.id}/send-email`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
          }
        );
        const emailData = await emailRes.json().catch(() => ({}));
        if (emailRes.ok && emailData.success) {
          toast.success(
            emailData.message ||
            `Certificate email sent to ${recipientEmail || "applicant"}`
          );
        } else {
          console.warn("[PICKUP-EMAIL] send-email returned:", emailData);
        }
      } catch (err) {
        console.warn("[PICKUP-EMAIL] Error calling send-email:", err);
      }
      const comment = `Certificate sent via email to: ${recipientEmail || ""}`;
      await submitAction(null, selectedRequest, "approve", comment);
    }

    setShowPickupModal(false);
    setPickupName("");
  };

  const getNextStatus = (currentStatus, action, request) => {
    if (action === "reject") return "rejected";
    if (action === "return") return "returned";
    if (action === "send_back_to_start") return "staff_review";
    if (action === "physical_inspection") return "physical_inspection";

    // For approve action, move to next workflow step
    if (action === "approve") {
      const steps = workflows?.[request?.certificate_type] || [];
      const certType = request?.certificate_type;
      if (
        certType === "business_permit" &&
        typeof resolveBusinessPermitApproveTarget === "function"
      ) {
        const target = resolveBusinessPermitApproveTarget(steps, {
          status: currentStatus,
          assignmentStepId: request?.workflow_assignment?.step_id,
          history: request?.workflow_history || [],
        });
        if (target?.status) return target.status;
        const stepIndex = resolveWorkflowStepIndex(steps, request);
        if (stepIndex !== -1 && steps[stepIndex + 1]) {
          return normalizeCertificateStatus(steps[stepIndex + 1].status, {
            stepName: steps[stepIndex + 1].name,
            certificateType: certType,
          });
        }
        return currentStatus;
      }
      const stepIndex = resolveWorkflowStepIndex(steps, request);
      if (stepIndex !== -1 && steps[stepIndex + 1]) {
        return normalizeCertificateStatus(steps[stepIndex + 1].status, {
          stepName: steps[stepIndex + 1].name,
          certificateType: certType,
        });
      }

      const currentKey = String(currentStatus || "").toLowerCase();

      if (certType === "first_time_job_seeker") {
        if (currentKey === "secretary_approval") return "witness_verification";
        if (currentKey === "witness_verification" || currentKey === "witness verification") return "captain_approval";
      }

      // Status progression mapping - must follow the workflow steps exactly
      const statusFlow = {
        witness_verification: "captain_approval",
        "witness verification": "captain_approval",
        pending: "secretary_approval",  // After staff review, goes to secretary
        staff_review: "secretary_approval",
        returned: "secretary_approval",
        submitted: "secretary_approval",
        processing: "secretary_approval",  // Legacy: processing = waiting for secretary
        secretary_approval: "captain_approval",
        physical_inspection: "captain_approval",
        verifying: "captain_approval",
        captain_approval: "ready",
        oic_review: "ready",
        Treasury: "oic_review",
        approved: "released",
        ready: "released",
        ready_for_pickup: "released",
      };

      return statusFlow[currentStatus] || statusFlow[currentKey] || currentStatus;
    }

    return currentStatus;
  };

  const submitActionLockRef = useRef(false);

  const submitAction = async (
    signatureData = null,
    overrideRequest = null,
    overrideAction = null,
    overrideComment = null,
  ) => {
    if (submitActionLockRef.current) return;
    const req = overrideRequest || selectedRequest;
    const act = overrideAction || actionType;
    console.log("[SUBMIT-ACTION] Triggered:", {
      reqId: req?.id,
      currentStatus: req?.status,
      action: act,
    });
    if (!req || !act) {
      console.warn("[SUBMIT-ACTION] Missing request or action, aborting.");
      return;
    }

    submitActionLockRef.current = true;
    setProcessing(true);
    try {
      const token = getAuthToken();
      const newStatus = getNextStatus(req.status, act, req);
      console.log("[SUBMIT-ACTION] Calculated newStatus:", newStatus);

      // Generate default comment based on action and status if no comment provided
      let defaultComment = "";
      if (overrideComment === undefined || overrideComment === null) {
        if (overrideAction) {
          // For direct action calls, generate meaningful comments
          if (act === "approve") {
            if (req.status === "staff_review")
              defaultComment =
                "Request approved and forwarded to Physical Inspection Team";
            else if (req.status === "physical_inspection")
              defaultComment = "Inspection completed and forwarded to Chairman";
            else if (
              req.status === "captain_approval" &&
              req.certificate_type === "business_permit"
            ) {
              const stepName = String(
                req.workflow_assignment?.step_name || "",
              ).toLowerCase();
              if (stepName.includes("physical")) {
                defaultComment =
                  "Physical inspection approved by Barangay Chairman and forwarded to Finance Team";
              } else if (stepName.includes("business permit")) {
                defaultComment =
                  "Business permit approved by Barangay Chairman and forwarded to the next workflow step";
              } else {
                defaultComment =
                  "Request approved by Barangay Chairman and forwarded to the next workflow step";
              }
            } else if (req.status === "captain_approval")
              defaultComment =
                "Request approved by Barangay Chairman and forwarded to Pickup Management";
            else if (String(req.status || "").toLowerCase().includes("witness"))
              defaultComment =
                "Request witnessed and forwarded to Barangay Chairman for approval";
            else if (req.status === "Treasury")
              defaultComment =
                "Payment processed and forwarded to Releasing Team";
            else if (req.status === "oic_review") {
              const steps = workflows?.[req?.certificate_type] || [];
              const step = findWorkflowStepForCertificate(steps, req);
              const bpPrep =
                req.certificate_type === "business_permit" &&
                (isPrepWorkflowStep(step) ||
                  String(step?.name || "")
                    .toLowerCase()
                    .includes("preparation"));
              defaultComment = bpPrep
                ? "Business permit documents prepared and forwarded to Barangay Chairman for final approval"
                : "Certificate marked as ready for pickup";
            }
            else defaultComment = "Request approved and forwarded";
          } else if (act === "reject") {
            defaultComment = "Request rejected";
          } else if (act === "return") {
            defaultComment = "Request sent back for revision";
          } else if (act === "send_back_to_start") {
            defaultComment =
              "Workflow reset: Sending back to Staff Review for complete re-processing";
          } else if (act === "physical_inspection") {
            defaultComment = "Initiated Physical Inspection - Forms Printed";
          } else {
            defaultComment = "";
          }
        } else {
          defaultComment = actionComment;
        }
      }

      let workflowAssignment = req.workflow_assignment;
      if (!workflowAssignment?.id) {
        try {
          const assignRes = await fetch(
            `${API_URL}/workflow-assignments/active-assignment/${req.id}`,
            {
              headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
              },
            },
          );
          if (assignRes.ok) {
            const assignData = await assignRes.json();
            if (assignData.success && assignData.assignment?.id) {
              workflowAssignment = assignData.assignment;
            }
          }
        } catch (assignErr) {
          console.warn("[SUBMIT-ACTION] Could not resolve assignment:", assignErr);
        }
      }

      let url = `${API_URL}/certificates/${req.id}/status`;
      let method = "PUT";
      let body = {
        status: newStatus,
        comment:
          overrideComment !== undefined && overrideComment !== null
            ? overrideComment
            : defaultComment,
        action: act,
        approvedBy: currentUser?.email,
        signatureData: signatureData,
      };

      if (workflowAssignment?.id) {
        url = `${API_URL}/workflow-assignments/${workflowAssignment.id}/status`;
        body = {
          action: act,
          comment:
            overrideComment !== undefined && overrideComment !== null
              ? overrideComment
              : defaultComment,
          signatureData: signatureData,
        };
        console.log(
          `[FRONTEND] Workflow assignment ${workflowAssignment.id} (${workflowAssignment.step_name}): ${act}`,
        );
      } else {
        console.warn(
          "[SUBMIT-ACTION] No workflow assignment — using certificates status API (limited audit trail for business permit).",
        );
      }

      let response = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });

      if (response.status === 404 && workflowAssignment?.id) {
        try {
          const freshRes = await fetch(
            `${API_URL}/workflow-assignments/active-assignment/${req.id}`,
            {
              headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
              },
            },
          );
          if (freshRes.ok) {
            const freshData = await freshRes.json();
            if (freshData.success && freshData.assignment?.id) {
              response = await fetch(
                `${API_URL}/workflow-assignments/${freshData.assignment.id}/status`,
                {
                  method,
                  headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                  },
                  body: JSON.stringify(body),
                },
              );
            }
          }
        } catch (retryErr) {
          console.warn("[SUBMIT-ACTION] Retry after 404 failed:", retryErr);
        }
      }

      const data = await response.json();
      console.log("[SUBMIT-ACTION] Response received:", {
        success: data.success,
        status: req.status,
        action: act,
      });

      if (data.success) {
        // Use actual status from backend if available (workflow returns newStatus, regular returns data.status)
        const confirmedStatus =
          data.newStatus || data.data?.status || newStatus;

        console.log(
          `[SUBMIT-ACTION] Request status: ${req.status}, Action: ${act}, Confirmed status: ${confirmedStatus}`,
        );

        // Show success message first
        let successMessage = "Request processed successfully";
        if (act === "approve") {
          if (req.status === "staff_review") {
            successMessage =
              "Request approved and forwarded to Physical Inspection Team";
          } else if (req.status === "physical_inspection") {
            successMessage =
              "Inspection completed and forwarded to the next workflow step";
          } else if (req.status === "captain_approval") {
            if (req.certificate_type === "business_permit") {
              const stepName = String(
                req.workflow_assignment?.step_name || "",
              ).toLowerCase();
              if (
                confirmedStatus === "verifying" ||
                stepName.includes("physical")
              ) {
                successMessage =
                  "Chairman approval recorded — forwarded to Finance Team";
              } else if (
                confirmedStatus === "ready" ||
                confirmedStatus === "ready_for_pickup"
              ) {
                successMessage =
                  "Request approved and forwarded to Pickup Management";
              } else {
                successMessage =
                  "Request approved and forwarded to the next workflow step";
              }
            } else {
              successMessage =
                confirmedStatus === "ready" ||
                  confirmedStatus === "ready_for_pickup"
                  ? "Request approved and forwarded to Pickup Management"
                  : "Request approved and forwarded to the next workflow step";
            }
          } else if (req.status === "Treasury") {
            successMessage =
              "Payment processed and forwarded to Releasing Team";
          } else {
            successMessage = "Request approved and forwarded successfully";
          }
        } else if (act === "reject") {
          successMessage = "Request rejected successfully";
        } else if (act === "return") {
          successMessage = "Request returned for revision";
        } else if (act === "physical_inspection") {
          successMessage = "Physical inspection initiated successfully";
        }

        toast.success(successMessage);

        // Close all modals
        setShowActionModal(false);
        setShowPickupModal(false);
        setSelectedRequest(null);

        // CRITICAL: Always reload page for staff_review stage (any action)
        // Also reload for returned status or physical_inspection action (business permit only)
        // Also reload for secretary_approval and captain_approval to ensure proper step transition
        const isStaffReviewStage = req.status === "staff_review";
        const isReturnedStatus = req.status === "returned";
        const isPhysicalInspectionAction =
          req.certificate_type === "business_permit" &&
          (act === "physical_inspection" ||
            (act === "approve" &&
              ["physical_inspection", "verifying"].includes(
                String(req.status || "").toLowerCase(),
              )));
        const isSecretaryApproval = req.status === "secretary_approval";
        const isCaptainApproval = req.status === "captain_approval";
        const isWitnessApproval = String(req.status || "").toLowerCase().includes("witness");

        const needsPageReload =
          isStaffReviewStage || isReturnedStatus || isPhysicalInspectionAction || isSecretaryApproval || isCaptainApproval || isWitnessApproval;

        console.log(`[SUBMIT-ACTION] Reload check:`, {
          reqStatus: req.status,
          action: act,
          certType: req.certificate_type,
          isStaffReviewStage,
          isReturnedStatus,
          isPhysicalInspectionAction,
          isSecretaryApproval,
          isCaptainApproval,
          needsPageReload,
        });

        if (needsPageReload) {
          console.log("[SUBMIT-ACTION] ⚠️ TRIGGERING PAGE RELOAD in 800ms...");
          // Reload page after a short delay to show the toast
          setTimeout(() => {
            console.log("[SUBMIT-ACTION] 🔄 EXECUTING RELOAD NOW!");
            // Force a hard reload by adding timestamp to prevent caching
            window.location.href =
              window.location.pathname + "?t=" + Date.now();
          }, 800);
        } else {
          console.log(
            "[SUBMIT-ACTION] Refreshing data only (no page reload)...",
          );
          // For other steps, just refresh data
          setTimeout(async () => {
            await fetchRequests(workflows, currentUser);
          }, 500);
        }
      } else {
        const conflictMsg =
          data.code === "ASSIGNMENT_ALREADY_PROCESSED"
            ? "This approval was already submitted. Refresh the page to see the latest status."
            : data.code === "WORKFLOW_STEP_MISMATCH"
              ? data.message ||
              "This request is no longer at your workflow step. Refresh and try again."
              : data.message || "Action failed";
        alert(conflictMsg);
      }
    } catch (error) {
      console.error("Error:", error);
      alert("Failed to process action");
    } finally {
      submitActionLockRef.current = false;
      setProcessing(false);
    }
  };

  const submitNote = async (note) => {
    if (!selectedRequest || !note.trim()) return;

    try {
      const token = getAuthToken();

      // Use history endpoint to insert a note/comment (we'll implement this backend route shortly)
      // Or use a dedicated endpoint
      const response = await fetch(`${API_URL}/workflow-assignments/add-note`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          requestId: selectedRequest.id,
          requestType: selectedRequest.certificate_type,
          comment: note,
          stepId: selectedRequest.workflow_assignment?.step_id,
          stepName:
            selectedRequest.workflow_assignment?.step_name || "Internal Note",
        }),
      });

      const data = await response.json();
      if (data.success) {
        // Refresh history
        const historyRes = await fetch(
          `${API_URL}/workflow-assignments/history/${selectedRequest.id}`,
          {
            headers: { Authorization: `Bearer ${token}` },
          },
        );
        const historyData = await historyRes.json();
        if (historyData.success) {
          setRequestHistory(historyData.data || historyData.history || []);
        }
        return true;
      }
      alert(data.message || "Failed to add note");
      return false;
    } catch (error) {
      console.error("Error adding note:", error);
      alert("Error adding note");
      return false;
    }
  };

  const handleUpdateDetails = async (requestId, updatedData) => {
    try {
      const token = getAuthToken();
      const response = await fetch(`${API_URL}/certificates/${requestId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(updatedData),
      });

      const data = await response.json();
      if (data.success) {
        setRequests((prev) =>
          prev.map((r) => (r.id === requestId ? { ...r, ...data.data } : r)),
        );
        setSelectedRequest({ ...selectedRequest, ...data.data });
        return true;
      }
      alert(data.message || "Update failed");
      return false;
    } catch (error) {
      console.error("Error updating certificate:", error);
      alert("Error updating certificate");
      return false;
    }
  };

  const confirmDeleteRequest = async () => {
    if (!requestToDelete) return;
    setIsDeleting(true);
    try {
      const token = getAuthToken();
      const response = await fetch(
        `${API_URL}/certificates/${requestToDelete.id}`,
        {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );
      const data = await response.json();
      if (response.ok && data.success) {
        toast.success(
          `Request ${requestToDelete.reference_number || ""} deleted successfully`
        );
        const deletedId = requestToDelete.id;
        setRequests((prev) => prev.filter((r) => r.id !== deletedId));
        if (selectedRequest?.id === deletedId) {
          setSelectedRequest(null);
          const { id, pdf, ...rest } = router.query;
          setOpenPdfFromQuery(false);
          if (id || pdf) {
            router.push(
              { pathname: router.pathname, query: rest },
              undefined,
              { shallow: true }
            );
          }
        }
        setRequestToDelete(null);
        fetchRequests(workflows, currentUser);
      } else {
        toast.error(data.message || "Failed to delete request");
      }
    } catch (error) {
      console.error("Error deleting request:", error);
      toast.error("Error deleting request");
    } finally {
      setIsDeleting(false);
    }
  };

  const usesFullRequestList =
    viewMode === "all" ||
    deliveryFilter !== "all" ||
    statusFilter.some((v) => PICKUP_RELATED_STATUS_FILTERS.has(v));

  const filterSource =
    usesFullRequestList && allRequests.length > 0 ? allRequests : requests;

  // Filter requests based on view mode and other filters
  const filteredRequests = filterSource
    .filter((req) => {
      // View mode filter - Robust fallback (pickup / delivery filters use full list)
      if (viewMode === "assigned" && !usesFullRequestList) {
        const isAssigned =
          req.workflow_assignment || isUserAssignedToRequest(req);
        if (!isAssigned) return false;
      }

      // History group filter (Active/Closed)
      if (historyGroup === "active") {
        const isActive = !["released", "cancelled", "rejected"].includes(
          req.status,
        );
        if (!isActive) return false;
      } else if (historyGroup === "closed") {
        const isClosed = ["released", "cancelled", "rejected"].includes(
          req.status,
        );
        if (!isClosed) return false;
      }

      // Time range filter
      if (timeRange !== "all") {
        const reqDate = new Date(req.created_at);
        const now = new Date();

        if (timeRange === "daily") {
          const reqDateStr = reqDate.toLocaleDateString("en-CA"); // YYYY-MM-DD
          const nowDateStr = now.toLocaleDateString("en-CA");
          if (reqDateStr !== nowDateStr) return false;
        } else if (timeRange === "weekly") {
          const oneWeekAgo = new Date();
          oneWeekAgo.setDate(now.getDate() - 7);
          if (reqDate < oneWeekAgo) return false;
        } else if (timeRange === "monthly") {
          if (
            reqDate.getMonth() !== now.getMonth() ||
            reqDate.getFullYear() !== now.getFullYear()
          )
            return false;
        } else if (timeRange === "yearly") {
          if (reqDate.getFullYear() !== now.getFullYear()) return false;
        } else if (timeRange === "custom") {
          if (
            dateRange.start &&
            new Date(req.created_at) < new Date(dateRange.start)
          )
            return false;
          if (dateRange.end) {
            const endDate = new Date(dateRange.end);
            endDate.setHours(23, 59, 59, 999);
            if (new Date(req.created_at) > endDate) return false;
          }
        }
      }

      const searchQ = searchTerm.trim().toLowerCase();
      const matchesSearch =
        !searchQ ||
        req.reference_number?.toLowerCase().includes(searchQ) ||
        req.applicant_name?.toLowerCase().includes(searchQ) ||
        req.full_name?.toLowerCase().includes(searchQ);
      const matchesStatus =
        statusFilter.length === 0 ||
        statusFilter.some((filterValue) =>
          requestMatchesStatusFilter(req, filterValue),
        );
      const matchesType = requestMatchesTypeFilter(req, typeFilter);

      const matchesStep =
        stepFilter.length === 0 ||
        stepFilter.some((stepName) =>
          requestMatchesStepFilter(req, stepName, getCurrentWorkflowStep),
        );

      const method = getRequestPickupMethod(req);
      const matchesDelivery =
        deliveryFilter === "all" ||
        (deliveryFilter === "online" && method === "online") ||
        (deliveryFilter === "pickup" &&
          (method === "pickup" || method === "" || method === "barangay"));

      return (
        matchesSearch &&
        matchesStatus &&
        matchesType &&
        matchesStep &&
        matchesDelivery
      );
    })
    .filter((req, index, arr) => {
      // Remove duplicates based on ID
      return arr.findIndex((r) => r.id === req.id) === index;
    });

  useEffect(() => {
    setCurrentPage(1);
  }, [
    viewMode,
    searchTerm,
    statusFilter,
    typeFilter,
    stepFilter,
    deliveryFilter,
    historyGroup,
    timeRange,
    dateRange.start,
    dateRange.end,
  ]);

  const totalRequestPages = Math.max(
    1,
    Math.ceil(filteredRequests.length / REQUESTS_PER_PAGE),
  );
  const safeCurrentPage = Math.min(currentPage, totalRequestPages);
  const paginatedRequests = filteredRequests.slice(
    (safeCurrentPage - 1) * REQUESTS_PER_PAGE,
    safeCurrentPage * REQUESTS_PER_PAGE,
  );

  // Fetch assignment counts for the floating orange badge
  useEffect(() => {
    const visibleAssigned = requests.filter((r) => isUserAssignedToRequest(r));

    const pending = visibleAssigned.filter((r) =>
      [
        "staff_review",
        "processing",
        "oic_review",
        "pending",
        "captain_approval",
        "secretary_approval",
        "physical_inspection",
        "Treasury",
        "ready",
        "ready_for_pickup",
      ].includes(r.status),
    ).length;

    setPendingActionCount(pending);
  }, [requests, viewMode, currentUser]);

  const activeFilterCount =
    (statusFilter.length > 0 ? 1 : 0) +
    (typeFilter.length > 0 ? 1 : 0) +
    (stepFilter.length > 0 ? 1 : 0) +
    (deliveryFilter !== "all" ? 1 : 0) +
    (historyGroup !== "all" ? 1 : 0) +
    (timeRange !== "all" ? 1 : 0);

  const QUICK_STATUS_OPTIONS = [
    { value: "", label: "All Status" },
    { value: "staff_review", label: "Staff Review" },
    { value: "under_review", label: "Under Review" },
    { value: "ready", label: "For Pickup" },
    { value: "released", label: "Released" },
    { value: "rejected", label: "Rejected" },
    {
      value: QUICK_DELIVERY_ONLINE,
      label: "Online Delivery",
      kind: "delivery",
    },
  ];

  return (
    <div className="space-y-2.5 max-w-[1600px] mx-auto text-[13px]">
      {(router.query.pdf === "1" || router.query.directPdf === "1") &&
        !selectedRequest && (
          <div className="fixed inset-0 z-[100000] bg-neutral-900 flex flex-col items-center justify-center text-white">
            <div className="w-10 h-10 border-3 border-white/25 border-t-blue-400 rounded-full animate-spin mb-3" />
            <p className="text-sm font-bold tracking-wide">Loading certificate preview…</p>
          </div>
        )}
      {/* Pending Action Banner on Mobile & Desktop */}
      {pendingActionCount > 0 && (
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-gradient-to-r from-amber-50/90 via-amber-50/40 to-white border border-amber-200/90 border-l-4 border-l-amber-500 rounded-xl shadow-xs">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-300/70 flex items-center justify-center shrink-0 text-amber-700">
              <AlertTriangle className="w-4 h-4" />
              <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-white animate-pulse" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 text-[9px] font-black uppercase tracking-wider">
                  Action Required
                </span>
                <p className="text-xs font-bold text-slate-900 truncate">
                  {pendingActionCount} request{pendingActionCount > 1 ? "s" : ""} awaiting your review
                </p>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                {viewMode === "assigned"
                  ? "Select a request below to review, sign, or forward to the next step."
                  : "Switch to My Assignments to act on your pending queue."}
              </p>
            </div>
          </div>
          {viewMode !== "assigned" ? (
            <button
              type="button"
              onClick={() => setViewMode("assigned")}
              className="px-3 py-1.5 bg-[#03254c] hover:bg-[#021c38] text-white rounded-lg text-[11px] font-bold shrink-0 transition-colors shadow-xs"
            >
              View My Tasks
            </button>
          ) : (
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-amber-200 text-amber-800 text-[11px] font-bold shrink-0 shadow-2xs">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
              {pendingActionCount} Pending
            </span>
          )}
        </div>
      )}

      {/* Segmented Control Tabs */}
      <div className="grid grid-cols-2 p-0.5 bg-slate-100 rounded-md border border-slate-200/80 gap-0.5">
        <button
          onClick={() => setViewMode("assigned")}
          className={`py-1.5 px-2 rounded text-[11px] font-bold transition-all flex items-center justify-center gap-1 ${viewMode === "assigned"
            ? "bg-white text-[#03254c] shadow-sm border border-slate-200/60"
            : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/50"
            }`}
        >
          <FileCheck className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">My Assignments</span>
          <span
            className={`px-1 py-px rounded-full text-[9px] font-bold tabular-nums ${viewMode === "assigned" ? "bg-blue-100 text-[#03254c]" : "bg-slate-200 text-slate-700"
              }`}
          >
            {assignedCount}
          </span>
        </button>

        <button
          onClick={() => setViewMode("all")}
          className={`py-1.5 px-2 rounded text-[11px] font-bold transition-all flex items-center justify-center gap-1 ${viewMode === "all"
            ? "bg-white text-[#03254c] shadow-sm border border-slate-200/60"
            : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/50"
            }`}
        >
          <History className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Request History</span>
          <span
            className={`px-1 py-px rounded-full text-[9px] font-bold tabular-nums ${viewMode === "all" ? "bg-blue-100 text-[#03254c]" : "bg-slate-200 text-slate-700"
              }`}
          >
            {totalCount}
          </span>
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-lg border border-gray-200 p-2.5 space-y-2">
        {/* Top Search & Filter Toggle Row */}
        <div className="flex items-center gap-1.5">
          {/* Search */}
          <div className="relative flex-1 min-w-0 max-w-full sm:max-w-md">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
            <input
              type="text"
              placeholder="Search reference or name..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-8 pr-8 py-1.5 border border-gray-200 rounded-md focus:ring-1 focus:ring-[#03254c]/20 focus:border-[#03254c] text-xs bg-gray-50 focus:bg-white transition-colors"
            />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full hover:bg-gray-200 text-gray-400 hover:text-gray-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Filter Toggle Button (Mobile) */}
          <button
            onClick={() => setShowMobileFilters(!showMobileFilters)}
            className={`md:hidden flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[11px] font-semibold border transition-all shrink-0 ${showMobileFilters || activeFilterCount > 0
              ? "bg-[#03254c] border-[#03254c] text-white"
              : "bg-white border-gray-200 text-gray-700 hover:bg-gray-50"
              }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>Filters</span>
            {activeFilterCount > 0 && (
              <span className="w-4 h-4 rounded-full bg-white text-[#03254c] text-[9px] font-bold flex items-center justify-center">
                {activeFilterCount}
              </span>
            )}
          </button>

          {/* Refresh Button */}
          <button
            onClick={() => fetchRequests(workflows, currentUser)}
            disabled={loading}
            className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-[#03254c] hover:opacity-90 rounded-md transition-all disabled:opacity-50 flex items-center justify-center gap-1 shrink-0"
            title="Refresh requests"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>

        {/* Quick Status Chips (Horizontal Scrollable on mobile) */}
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
          {QUICK_STATUS_OPTIONS.map((opt) => {
            const isSelected =
              opt.kind === "delivery"
                ? deliveryFilter === "online"
                : opt.value === ""
                  ? statusFilter.length === 0 && deliveryFilter === "all"
                  : statusFilter.length === 1 &&
                  statusFilter[0] === opt.value &&
                  deliveryFilter === "all";

            return (
              <button
                key={opt.value || "all"}
                onClick={() => {
                  const clearQuickFilters = () => {
                    setStatusFilter([]);
                    setDeliveryFilter("all");
                  };

                  if (opt.kind === "delivery") {
                    if (isSelected) {
                      clearQuickFilters();
                    } else {
                      setDeliveryFilter("online");
                      setStatusFilter([]);
                    }
                    return;
                  }
                  if (opt.value === "") {
                    clearQuickFilters();
                    return;
                  }
                  if (isSelected) {
                    clearQuickFilters();
                  } else {
                    setStatusFilter([opt.value]);
                    setDeliveryFilter("all");
                  }
                }}
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap transition-all shrink-0 border ${isSelected
                  ? "bg-[#03254c] text-white border-[#03254c]"
                  : "bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100"
                  }`}
              >
                {opt.label}
              </button>
            );
          })}

          {activeFilterCount > 0 && (
            <button
              onClick={clearFilters}
              className="px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-50 rounded-full transition-colors flex items-center gap-1 shrink-0 ml-auto"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          )}
        </div>

        {/* Expandable Advanced Filters Grid */}
        <div
          className={`${showMobileFilters ? "grid" : "hidden md:grid"
            } grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-1.5 border-t border-gray-100 animate-in fade-in duration-150`}
        >
          {/* Status MultiSelect */}
          <div className="w-full">
            <MultiSelectDropdown
              label="Status"
              options={STATUS_OPTIONS}
              selected={statusFilter}
              onChange={setStatusFilter}
              placeholder="All Status"
              icon={Filter}
              dropdownRef={statusDropdownRef}
              isOpen={showStatusDropdown}
              setIsOpen={setShowStatusDropdown}
            />
          </div>

          {/* Type MultiSelect */}
          <div className="w-full">
            <MultiSelectDropdown
              label="Type"
              options={TYPE_OPTIONS}
              selected={typeFilter}
              onChange={setTypeFilter}
              placeholder="All Types"
              icon={Database}
              dropdownRef={typeDropdownRef}
              isOpen={showTypeDropdown}
              setIsOpen={setShowTypeDropdown}
            />
          </div>

          {/* Step MultiSelect */}
          <div className="w-full">
            <MultiSelectDropdown
              label="Step"
              options={STEP_OPTIONS}
              selected={stepFilter}
              onChange={setStepFilter}
              placeholder="All Steps"
              icon={ClipboardList}
              dropdownRef={stepDropdownRef}
              isOpen={showStepDropdown}
              setIsOpen={setShowStepDropdown}
            />
          </div>

          {/* Delivery Method */}
          <div className="relative w-full">
            <select
              value={deliveryFilter}
              onChange={(e) => setDeliveryFilter(e.target.value)}
              className={`w-full appearance-none pl-7 pr-7 py-1.5 border rounded-md focus:ring-1 focus:ring-[#03254c]/20 text-xs font-semibold transition-colors ${deliveryFilter !== "all"
                ? "border-blue-400 bg-blue-50/60 text-blue-900"
                : "border-gray-200 bg-gray-50 text-gray-800"
                }`}
            >
              {DELIVERY_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <Mail className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
            <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
          </div>

          {/* History Group */}
          <div className="relative w-full">
            <select
              value={historyGroup}
              onChange={(e) => setHistoryGroup(e.target.value)}
              className="w-full appearance-none pl-2 pr-7 py-1.5 border border-gray-200 rounded-md focus:ring-1 focus:ring-[#03254c]/20 bg-gray-50 text-xs font-semibold text-gray-800"
            >
              <option value="all">All Records</option>
              <option value="active">Active Requests</option>
              <option value="closed">Closed / Archive</option>
            </select>
            <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
          </div>

          {/* Time Range */}
          <div className="relative w-full">
            <select
              value={timeRange}
              onChange={(e) => setTimeRange(e.target.value)}
              className="w-full appearance-none pl-7 pr-7 py-1.5 border border-gray-200 rounded-md focus:ring-1 focus:ring-[#03254c]/20 bg-gray-50 text-xs text-gray-700"
            >
              <option value="all">Any Time</option>
              <option value="daily">Today</option>
              <option value="weekly">This Week</option>
              <option value="monthly">This Month</option>
              <option value="yearly">This Year</option>
              <option value="custom">Custom Date</option>
            </select>
            <Calendar className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
            <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
          </div>

          {timeRange === "custom" && (
            <div className="col-span-full flex flex-wrap items-center gap-1.5 bg-gray-50 p-1.5 rounded-md border border-gray-200">
              <span className="text-xs font-semibold text-gray-500">From:</span>
              <input
                type="date"
                value={dateRange.start}
                onChange={(e) => setDateRange({ ...dateRange, start: e.target.value })}
                className="px-2 py-1 border border-gray-300 rounded bg-white text-xs"
              />
              <span className="text-xs font-semibold text-gray-500">To:</span>
              <input
                type="date"
                value={dateRange.end}
                onChange={(e) => setDateRange({ ...dateRange, end: e.target.value })}
                className="px-2 py-1 border border-gray-300 rounded bg-white text-xs"
              />
            </div>
          )}
        </div>
      </div>

      {/* Requests Container */}
      <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center">
            <div className="animate-spin w-7 h-7 border-2 border-gray-200 border-t-[#03254c] rounded-full mx-auto mb-2"></div>
            <p className="text-gray-500 text-xs font-medium">Loading requests...</p>
          </div>
        ) : filteredRequests.length === 0 ? (
          <div className="py-10 px-4 text-center">
            <FileText className="w-9 h-9 text-gray-300 mx-auto mb-2" />
            <p className="text-gray-700 font-semibold text-xs">
              {viewMode === "assigned"
                ? "No requests assigned to you"
                : "No requests found"}
            </p>
            <p className="text-gray-400 text-[11px] mt-0.5 max-w-sm mx-auto">
              {viewMode === "assigned" && !usesFullRequestList
                ? "Requests appear here when you are assigned as reviewer or approver"
                : viewMode === "assigned" && usesFullRequestList
                  ? "Showing matching requests from full history (pickup / delivery filters)"
                  : "Try clearing or adjusting your search filters"}
            </p>
            {activeFilterCount > 0 && (
              <button
                onClick={clearFilters}
                className="mt-3 px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-[#03254c] rounded-md text-[11px] font-bold transition-colors inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Clear All Filters
              </button>
            )}
          </div>
        ) : (
          <>
            {/* MOBILE VIEW: Dedicated Touch-Friendly Cards (block md:hidden) */}
            <div className="block md:hidden divide-y divide-gray-100">
              {paginatedRequests.map((request, index) => {
                const currentStep = getCurrentWorkflowStep(request);
                const canAct = canUserTakeAction(request);

                return (
                  <div
                    key={`${request.id}-${index}`}
                    onClick={() => openRequestDetail(request)}
                    className={`p-2.5 bg-white transition-all active:bg-blue-50/50 cursor-pointer ${canAct ? "bg-blue-50/20 border-l-2 border-l-[#03254c]" : ""
                      }`}
                  >
                    {/* Header Row: Ref Number + Action Badge + Status Pill */}
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono text-xs font-bold text-blue-600 truncate">
                          {request.reference_number}
                        </span>
                        {canAct && (
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-amber-100 text-amber-900 uppercase tracking-wide shrink-0">
                            Action
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${getStatusColor(
                            request.status
                          )}`}
                        >
                          {formatRequestStatus(
                            request.status,
                            request.certificate_type,
                            currentStep?.name ||
                            request.workflow_assignment?.step_name,
                          )}
                        </span>
                        {isAdminUser && (
                          <div className="flex items-center gap-1">
                            {String(request.status || "").toLowerCase() === "released" && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setTableReturnNote("");
                                  setRequestToReturnToPickup(request);
                                }}
                                className="p-1.5 text-amber-600 hover:text-amber-700 hover:bg-amber-50 rounded-lg transition-colors"
                                title="Return to Pickup Management"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setRequestToDelete(request);
                              }}
                              className="p-1.5 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                              title="Delete Request"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Middle Row: Applicant Profile */}
                    <div className="flex items-start gap-2.5 mb-2.5">
                      <div className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200/80 flex items-center justify-center shrink-0 mt-0.5">
                        <User className="w-4 h-4 text-slate-600" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs sm:text-sm font-bold text-gray-900 truncate uppercase">
                          {request.applicant_name || request.full_name || "N/A"}
                        </p>
                        <p className="text-[11px] text-gray-500 mt-0.5 truncate flex items-center gap-1">
                          <Phone className="w-3 h-3 text-gray-400 shrink-0" />
                          {request.contact_number || "No contact number"}
                        </p>
                      </div>
                    </div>

                    {/* Footer Row: Certificate Type, Current Step & Timestamp */}
                    <div className="pt-2 border-t border-gray-100 flex flex-wrap items-center justify-between gap-1.5 text-xs text-gray-500">
                      <div className="flex items-center gap-1.5 min-w-0 max-w-[55%]">
                        <div
                          className={`w-2 h-2 rounded-full shrink-0 ${getTypeColor(
                            request.certificate_type
                          )}`}
                        ></div>
                        <span className="font-semibold text-gray-700 truncate text-[11px]">
                          {getTypeLabel(request.certificate_type)}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-[11px] text-gray-400 shrink-0 ml-auto">
                        {String(request.pickup_method || "").toLowerCase() === "online" ? (
                          <span className="inline-flex items-center gap-1 bg-blue-50 text-blue-700 border border-blue-200 font-bold px-1.5 py-0.5 rounded text-[10px]">
                            <Mail className="w-2.5 h-2.5 shrink-0" />
                            Online
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-700 border border-slate-200 font-bold px-1.5 py-0.5 rounded text-[10px]">
                            <MapPin className="w-2.5 h-2.5 shrink-0" />
                            For Pick Up
                          </span>
                        )}
                        <span className="flex items-center gap-0.5 text-[10px]">
                          <Clock className="w-3 h-3 text-gray-400 shrink-0" />
                          {formatDate(request.updated_at || request.created_at)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* DESKTOP VIEW: Traditional High-Density Table (hidden md:block) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-[11px]">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th className="px-2.5 py-2 text-left text-[9px] font-bold text-gray-500 uppercase tracking-wide">
                      Reference
                    </th>
                    <th className="px-2.5 py-2 text-left text-[9px] font-bold text-gray-500 uppercase tracking-wide">
                      Applicant
                    </th>
                    <th className="px-2.5 py-2 text-left text-[9px] font-bold text-gray-500 uppercase tracking-wide">
                      Type
                    </th>
                    <th className="px-2.5 py-2 text-left text-[9px] font-bold text-gray-500 uppercase tracking-wide">
                      Status
                    </th>
                    <th className="px-2.5 py-2 text-left text-[9px] font-bold text-gray-500 uppercase tracking-wide">
                      Pickup Mode
                    </th>
                    <th className="px-2.5 py-2 text-left text-[9px] font-bold text-gray-500 uppercase tracking-wide">
                      Updated
                    </th>
                    {isAdminUser && (
                      <th className="px-2.5 py-2 text-right text-[9px] font-bold text-gray-500 uppercase tracking-wide">
                        Actions
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {paginatedRequests.map((request, index) => {
                    const currentStep = getCurrentWorkflowStep(request);
                    const canAct = canUserTakeAction(request);

                    return (
                      <tr
                        key={`${request.id}-${index}`}
                        onClick={() => openRequestDetail(request)}
                        className={`hover:bg-gray-50 transition-colors cursor-pointer ${canAct ? "bg-blue-50/30" : ""
                          }`}
                      >
                        <td className="px-2.5 py-1.5">
                          <Link
                            href={`/requests?id=${request.id}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (
                                !e.ctrlKey &&
                                !e.metaKey &&
                                !e.shiftKey &&
                                !e.altKey
                              ) {
                                e.preventDefault();
                                openRequestDetail(request);
                                router.push(
                                  {
                                    pathname: router.pathname,
                                    query: { ...router.query, id: request.id },
                                  },
                                  undefined,
                                  { shallow: true },
                                );
                              }
                            }}
                            className="font-mono font-bold text-[11px] text-[#03254c] hover:underline relative z-10"
                          >
                            {request.reference_number}
                          </Link>
                        </td>
                        <td className="px-2.5 py-1.5 max-w-[200px]">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="w-7 h-7 bg-gray-100 rounded-full flex items-center justify-center shrink-0">
                              <User className="w-3.5 h-3.5 text-gray-500" />
                            </div>
                            <div className="min-w-0">
                              <p className="font-semibold text-gray-900 text-[11px] truncate uppercase">
                                {request.applicant_name ||
                                  request.full_name ||
                                  "N/A"}
                              </p>
                              <p className="text-[10px] text-gray-500 truncate">
                                {request.contact_number || "No contact"}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-2.5 py-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <div
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${getTypeColor(
                                request.certificate_type
                              )}`}
                            ></div>
                            <span className="text-[11px] font-medium text-gray-700 truncate">
                              {getTypeLabel(request.certificate_type)}
                            </span>
                          </div>
                        </td>
                        <td className="px-2.5 py-1.5">
                          <span
                            className={`inline-flex items-center px-1.5 py-px rounded-full text-[9px] font-bold border ${getStatusColor(
                              request.status
                            )}`}
                          >
                            {formatRequestStatus(
                              request.status,
                              request.certificate_type,
                              currentStep?.name ||
                              request.workflow_assignment?.step_name,
                            )}
                          </span>
                        </td>
                        <td className="px-2.5 py-1.5 text-[11px] text-gray-600 whitespace-nowrap">
                          {String(request.pickup_method || "").toLowerCase() === "online" ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                              <Mail className="w-3 h-3 shrink-0" />
                              Online
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                              <MapPin className="w-3 h-3 shrink-0" />
                              For Pick Up
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-1.5 text-[10px] text-gray-500 tabular-nums whitespace-nowrap">
                          {formatDate(
                            request.updated_at || request.created_at
                          )}
                        </td>
                        {isAdminUser && (
                          <td className="px-2.5 py-1.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              {String(request.status || "").toLowerCase() === "released" && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setTableReturnNote("");
                                    setRequestToReturnToPickup(request);
                                  }}
                                  className="p-1.5 text-amber-600 hover:text-amber-700 hover:bg-amber-50 rounded-lg transition-colors inline-flex items-center justify-center"
                                  title="Return to Pickup Management"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setRequestToDelete(request);
                                }}
                                className="p-1.5 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors inline-flex items-center justify-center"
                                title="Delete Request"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              currentPage={safeCurrentPage}
              totalPages={totalRequestPages}
              onPageChange={(page) => setCurrentPage(page)}
              totalItems={filteredRequests.length}
              itemsPerPage={REQUESTS_PER_PAGE}
            />
          </>
        )}
      </div>

      {/* Request Details Modal */}
      {selectedRequest && !showActionModal && (
        <RequestDetailsModal
          request={selectedRequest}
          onClose={() => {
            setSelectedRequest(null);
            const { id, pdf, ...rest } = router.query;
            setOpenPdfFromQuery(false);
            if (id || pdf) {
              router.push(
                { pathname: router.pathname, query: rest },
                undefined,
                { shallow: true },
              );
            }
          }}
          onAction={handleAction}
          onUpdate={handleUpdateDetails}
          onRefreshRequests={() => fetchRequests()}
          onDelete={
            isAdminUser ? (req) => setRequestToDelete(req) : undefined
          }
          setSelectedRequest={setSelectedRequest}
          getStatusColor={getStatusColor}
          getTypeLabel={getTypeLabel}
          formatDate={formatDate}
          canUserTakeAction={canUserTakeAction}
          getCurrentWorkflowStep={getCurrentWorkflowStep}
          workflows={workflows}
          history={requestHistory}
          onHistoryRefresh={(newHistory) => setRequestHistory(newHistory)}
          currentUser={currentUser}
          userSignature={userSignature}
          openPdf={openPdfFromQuery}
          initialJobSeekerPreviewTab={jobSeekerPdfFromQuery}
          initialBusinessPreviewTab={businessPermitPdfFromQuery}
          detailLoading={requestDetailLoading}
          onEnsureFullDetail={ensureFullRequestDetail}
        />
      )}

      {selectedRequest && showActionModal && (
        <ActionModal
          request={selectedRequest}
          actionType={actionType}
          comment={actionComment}
          setComment={setActionComment}
          onSubmit={submitAction}
          onClose={() => setShowActionModal(false)}
          processing={processing}
          currentStep={getCurrentWorkflowStep(selectedRequest)}
          history={requestHistory}
          userSignature={userSignature}
        />
      )}

      {/* Pickup Verification Modal */}
      {showPickupModal && selectedRequest && (
        <ConfirmPickupModal
          certificate={selectedRequest}
          onClose={() => setShowPickupModal(false)}
          onConfirm={handlePickupConfirm}
          pickupName={pickupName}
          setPickupName={setPickupName}
          confirming={processing}
          getTypeLabel={getTypeLabel}
        />
      )}

      {/* Delete Confirmation Modal (Admin Only) */}
      <DeleteConfirmModal
        isOpen={Boolean(requestToDelete)}
        title="Delete Request"
        message={
          requestToDelete
            ? `Are you sure you want to permanently delete request ${requestToDelete.reference_number || ""} (${requestToDelete.applicant_name || requestToDelete.full_name || "Applicant"})? This will also remove its workflow history and cannot be undone.`
            : ""
        }
        onConfirm={confirmDeleteRequest}
        onCancel={() => !isDeleting && setRequestToDelete(null)}
        isLoading={isDeleting}
      />

      {/* Return to Pickup Management Modal (Admin Only) */}
      {requestToReturnToPickup && (
        <Modal
          isOpen={true}
          onClose={() => !isTableReturning && setRequestToReturnToPickup(null)}
          title="Return to Pickup Management"
          maxWidth="max-w-md"
        >
          <div className="p-5 space-y-4">
            <div className="flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-xl p-3">
              <div className="bg-amber-100 p-2 rounded-lg shrink-0">
                <RotateCcw className="w-4 h-4 text-amber-700" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-amber-950">
                  {requestToReturnToPickup.reference_number} ·{" "}
                  {requestToReturnToPickup.applicant_name ||
                    requestToReturnToPickup.full_name ||
                    "Applicant"}
                </p>
                <p className="text-[11px] text-amber-800 mt-0.5">
                  This will move the released request back to Pickup Management (Releasing Team) for editing or correction.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase text-gray-700 mb-1.5">
                Audit Note / Reason <span className="text-red-600">*</span>
              </label>
              <textarea
                rows={3}
                value={tableReturnNote}
                onChange={(e) => setTableReturnNote(e.target.value)}
                placeholder="Enter reason for returning to Pickup Management (e.g. Wrong release, need to edit details)..."
                className="w-full px-3 py-2 text-xs bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={() => {
                  setRequestToReturnToPickup(null);
                  setTableReturnNote("");
                }}
                disabled={isTableReturning}
                className="px-4 py-2 text-xs font-semibold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void confirmReturnToPickupFromTable()}
                disabled={isTableReturning || !tableReturnNote.trim()}
                className="px-4 py-2 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-lg transition-colors disabled:opacity-50"
              >
                {isTableReturning ? "Returning…" : "Confirm Return"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

RequestsPage.getLayout = (page) => (
  <Layout
    title="Certificate Requests"
    subtitle="Manage and process applications"
    mainClassName="p-2 sm:p-4 pb-24 lg:pb-4"
  >
    {page}
  </Layout>
);

// Add Comment Box Component
function AddCommentBox({ requestId, onCommentAdded }) {
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    if (!comment.trim()) return;
    setSubmitting(true);
    try {
      const token = getAuthToken();
      await fetch(`${API_URL}/workflow-assignments/add-note`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId, note: comment.trim(), stepName: 'Comment' })
      });
      setComment('');
      // Refresh history
      const res = await fetch(`${API_URL}/workflow-assignments/history/${requestId}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success && onCommentAdded) onCommentAdded(Array.isArray(data.data) ? data.data : []);
    } catch (err) {
      console.error('Failed to add comment:', err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-gray-50 rounded-xl border border-gray-200 p-4">
      <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">Add Comment / Note</p>
      <div className="flex gap-2">
        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Type a comment or note..."
          rows={2}
          className="flex-1 px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm font-medium text-gray-700 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none resize-none"
        />
        <button
          onClick={handleSubmit}
          disabled={submitting || !comment.trim()}
          className="px-4 py-2 bg-blue-600 text-white rounded-lg text-xs font-black uppercase tracking-wide hover:bg-blue-700 active:scale-95 transition-all disabled:opacity-40 self-end"
        >
          {submitting ? '...' : 'Post'}
        </button>
      </div>
    </div>
  );
}

// Request Details Modal Component
// RequestDetailsModal Component
function ResidencyPhotoPanel({ request, additionalDetails, canEditPhoto, onSavePhoto }) {
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [mirrored, setMirrored] = useState(true);
  const [countdown, setCountdown] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const fileInputRef = useRef(null);
  const cameraBoxRef = useRef(null);
  const countdownTimerRef = useRef(null);

  const currentPhoto =
    additionalDetails?.resident_photo || request?.resident_photo || null;

  const stopCamera = useCallback(() => {
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCountdown(null);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  }, []);

  useEffect(() => {
    return () => {
      if (countdownTimerRef.current) {
        clearInterval(countdownTimerRef.current);
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, []);

  const startCamera = async () => {
    setCameraError("");
    if (!navigator?.mediaDevices?.getUserMedia) {
      setCameraError("Camera is not supported in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 640 } },
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play?.().catch(() => { });
        }
        cameraBoxRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    } catch (err) {
      setCameraError("Unable to access camera. Please allow camera permission or upload an image.");
    }
  };

  const persistPhoto = async (dataUrl) => {
    setSavingPhoto(true);
    try {
      await onSavePhoto(dataUrl);
    } finally {
      setSavingPhoto(false);
    }
  };

  const captureFrameNow = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const size = Math.min(video.videoWidth, video.videoHeight);
    const sx = Math.floor((video.videoWidth - size) / 2);
    const sy = Math.floor((video.videoHeight - size) / 2);
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 400;
    const ctx = canvas.getContext("2d");
    if (mirrored) {
      ctx.translate(400, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, sx, sy, size, size, 0, 0, 400, 400);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    stopCamera();
    await persistPhoto(dataUrl);
  };

  const handleTimedCapture = () => {
    if (countdown !== null) return;
    let remaining = 3;
    setCountdown(remaining);
    countdownTimerRef.current = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
        setCountdown(null);
        captureFrameNow();
      } else {
        setCountdown(remaining);
      }
    }, 1000);
  };

  const processImageFile = (file) => {
    if (!file || !file.type?.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = async () => {
        const maxSide = 480;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
        await persistPhoto(dataUrl);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    processImageFile(file);
  };

  if (!canEditPhoto && !currentPhoto) return null;

  return (
    <div
      className={`bg-white rounded-2xl border shadow-sm p-3.5 transition-colors ${isDragging ? "border-blue-500 bg-blue-50/40" : "border-slate-200"
        }`}
      onDragOver={(e) => {
        if (!canEditPhoto) return;
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        if (!canEditPhoto) return;
        e.preventDefault();
        setIsDragging(false);
        processImageFile(e.dataTransfer.files?.[0]);
      }}
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center">
            <Camera className="w-3.5 h-3.5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-semibold text-slate-900">
                Resident Photo (Residency Certificate)
              </h3>
              {currentPhoto && (
                <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Attached
                </span>
              )}
            </div>
            <p className="text-[10px] text-slate-400">
              Appears in the upper right below the certificate title
            </p>
          </div>
        </div>
        {canEditPhoto && currentPhoto && (
          <button
            type="button"
            disabled={savingPhoto}
            onClick={() => persistPhoto(null)}
            className="px-2.5 py-1 text-[11px] font-semibold text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-lg border border-rose-200 transition-colors disabled:opacity-50"
          >
            Remove
          </button>
        )}
      </div>

      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
        <div className="w-24 h-24 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
          {currentPhoto ? (
            <img
              src={currentPhoto}
              alt="Resident"
              className="w-full h-full object-cover"
            />
          ) : (
            <User className="w-8 h-8 text-slate-300" />
          )}
        </div>

        {canEditPhoto && (
          <div className="flex flex-col gap-2 flex-1">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={savingPhoto}
                onClick={cameraOpen ? stopCamera : startCamera}
                className="px-3 py-1.5 bg-[#03254c] hover:bg-[#05366e] text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
              >
                <Camera className="w-3.5 h-3.5" />
                {cameraOpen ? "Close Camera" : currentPhoto ? "Retake with Camera" : "Use Camera"}
              </button>
              <button
                type="button"
                disabled={savingPhoto}
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                {savingPhoto ? "Saving..." : "Upload Image"}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileUpload}
                className="hidden"
              />
            </div>
            <p className="text-[10px] text-slate-400">
              Tip: You can also drag and drop a photo anywhere on this card.
            </p>
            {cameraError && (
              <p className="text-[11px] text-rose-600 font-medium">{cameraError}</p>
            )}
          </div>
        )}
      </div>

      {cameraOpen && (
        <div
          ref={cameraBoxRef}
          className="mt-3 p-4 bg-slate-900 rounded-xl flex flex-col items-center gap-3"
        >
          <div className="relative w-full max-w-[280px] aspect-square rounded-xl overflow-hidden bg-black border border-white/15">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover ${mirrored ? "scale-x-[-1]" : ""}`}
            />
            {/* Subtle face-framing guide */}
            <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
              <div className="w-40 h-48 rounded-full border-2 border-dashed border-white/35" />
            </div>
            {countdown !== null && (
              <div className="absolute inset-0 bg-black/45 flex items-center justify-center pointer-events-none">
                <span className="text-5xl font-black text-white drop-shadow">
                  {countdown}
                </span>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              disabled={countdown !== null || savingPhoto}
              onClick={captureFrameNow}
              className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Camera className="w-3.5 h-3.5" />
              Capture Now
            </button>
            <button
              type="button"
              disabled={countdown !== null || savingPhoto}
              onClick={handleTimedCapture}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold disabled:opacity-50"
            >
              3s Timer
            </button>
            <button
              type="button"
              onClick={() => setMirrored((m) => !m)}
              className="px-3 py-1.5 bg-white/15 hover:bg-white/25 text-white rounded-lg text-xs font-semibold"
            >
              {mirrored ? "Mirror: On" : "Mirror: Off"}
            </button>
            <button
              type="button"
              onClick={stopCamera}
              className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white/80 rounded-lg text-xs font-semibold"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function RequestDetailsModal({
  request,
  onClose,
  onAction,
  onUpdate,
  onRefreshRequests,
  onDelete,
  setSelectedRequest,
  getStatusColor,
  getTypeLabel,
  formatDate,
  canUserTakeAction,
  getCurrentWorkflowStep,
  workflows = {},
  history = [],
  onHistoryRefresh,
  currentUser,
  userSignature,
  openPdf = false,
  initialJobSeekerPreviewTab = null,
  initialBusinessPreviewTab = null,
  detailLoading = false,
  onEnsureFullDetail,
}) {
  useScrollLock(true);
  const currentStep = getCurrentWorkflowStep(request);
  const isWitnessReviewStep =
    String(request.status || "").toLowerCase().includes("witness") ||
    String(currentStep?.name || "").toLowerCase().includes("witness") ||
    String(currentStep?.status || "").toLowerCase().includes("witness") ||
    String(request.workflow_assignment?.step_name || "")
      .toLowerCase()
      .includes("witness");
  const workflowSteps = workflows[request.certificate_type] || [];
  const inspectionForwardStepIndex = resolveWorkflowStepIndex(
    workflowSteps,
    request,
  );
  const inspectionNextWorkflowStep =
    inspectionForwardStepIndex !== -1
      ? workflowSteps[inspectionForwardStepIndex + 1]
      : null;
  const inspectionForwardButtonLabel = (() => {
    const name = String(inspectionNextWorkflowStep?.name || "").toLowerCase();
    if (!name) return "Submit & Forward to Next Step";
    if (name.includes("captain") || name.includes("chairman")) {
      return "Submit & Forward to Chairman";
    }
    if (name.includes("finance") || name.includes("treasury")) {
      return "Submit & Forward to Finance Team";
    }
    return `Submit & Forward — ${inspectionNextWorkflowStep.name}`;
  })();
  const canAct = canUserTakeAction(request);
  const isAdminUser = ["admin", "superadmin", "super_admin"].includes(
    String(currentUser?.role || "").toLowerCase(),
  );
  const [returningToPickup, setReturningToPickup] = useState(false);
  const [confirmReturnToPickup, setConfirmReturnToPickup] = useState(false);
  const [returnToPickupNote, setReturnToPickupNote] = useState("");

  const handleReturnToPickup = async () => {
    if (!isAdminUser || request.status !== "released" || returningToPickup) return;
    const trimmedNote = returnToPickupNote.trim();
    if (!trimmedNote) {
      toast.error("Please enter a reason / note before returning to Pickup Management.");
      return;
    }
    setReturningToPickup(true);
    try {
      const token = getAuthToken();
      const response = await fetch(`${API_URL}/certificates/${request.id}/status`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "x-tenant-id": request?.tenant_id || currentUser?.tenant_id || "ibaoeste",
        },
        body: JSON.stringify({
          status: "ready",
          action: "return_to_pickup",
          comments: `Returned to Pickup Management by admin: ${trimmedNote}`,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) {
        toast.error(data.message || "Failed to return request to Pickup Management");
        return;
      }
      toast.success("Request returned to Pickup Management");
      setConfirmReturnToPickup(false);
      setReturnToPickupNote("");
      onRefreshRequests?.();
      onClose?.();
    } catch (error) {
      console.error("Return to pickup error:", error);
      toast.error("Failed to return request to Pickup Management");
    } finally {
      setReturningToPickup(false);
    }
  };
  const isGuardianship = isGuardianshipCertificate(request);
  const isMedicoLegal = isMedicoLegalCertificate(request);
  const isDeath = isNaturalDeathCertificate(request);

  // Parse details if string
  let additionalDetails = {};
  try {
    if (typeof request.details === "string") {
      additionalDetails = JSON.parse(request.details);
    } else if (typeof request.details === "object") {
      additionalDetails = request.details || {};
    }
  } catch (e) {
    console.error("Error parsing details", e);
  }

  const pickupMethodRaw = String(
    request.pickup_method ||
    additionalDetails.pickup_method ||
    additionalDetails.pickupMethod ||
    request.pickupMethod ||
    "pickup"
  ).toLowerCase().trim();
  const isOnlineDelivery = pickupMethodRaw === "online";

  // Helper to calculate age from date string
  const calculateAge = (dob) => {
    if (!dob) return null;
    const birthDate = new Date(dob);
    const today = new Date();
    if (isNaN(birthDate.getTime())) return null;
    let age = today.getFullYear() - birthDate.getFullYear();
    const m = today.getMonth() - birthDate.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
      age--;
    }
    return age;
  };

  const displayAge = calculateAge(request.date_of_birth) || request.age;
  const [showPdfPreview, setShowPdfPreview] = useState(openPdf);
  const [showResidentDb, setShowResidentDb] = useState(false);
  const [activeTab, setActiveTab] = useState("details");
  const [isEditResidentMode, setIsEditResidentMode] = useState(false);
  const [residentFormData, setResidentFormData] = useState({});
  const [isEditing, setIsEditing] = useState(false);
  const [editFormData, setEditFormData] = useState(() =>
    buildCertificateEditFormState(request),
  );

  const editFormResidentSyncKey = [
    request.id,
    request.updated_at,
    request._listView,
    request.date_of_birth,
    request.sex,
    request.email,
    request.place_of_birth,
    request.age,
    request.residents?.id,
    request.residents?.date_of_birth,
    request.residents?.gender,
    request.residents?.email,
    request.residents?.place_of_birth,
    request.residents?.age,
    request.residents?.civil_status,
    request._detailLoaded,
  ].join("|");

  useEffect(() => {
    if (isEditing) return;
    setEditFormData(buildCertificateEditFormState(request));
  }, [editFormResidentSyncKey, isEditing]);

  const handleStartEditing = async () => {
    const full = onEnsureFullDetail
      ? await onEnsureFullDetail(request)
      : request;
    setEditFormData(buildCertificateEditFormState(full));
    setIsEditing(true);
  };

  // Calculate age when date_of_birth changes
  useEffect(() => {
    if (editFormData.date_of_birth) {
      const birthDate = new Date(editFormData.date_of_birth);
      const today = new Date();
      if (!isNaN(birthDate.getTime())) {
        let age = today.getFullYear() - birthDate.getFullYear();
        const m = today.getMonth() - birthDate.getMonth();
        if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
          age--;
        }
        setEditFormData((prev) => ({ ...prev, age: age >= 0 ? age : "" }));
      }
    }
  }, [editFormData.date_of_birth]);

  // Calculate partner age when partner_date_of_birth changes
  useEffect(() => {
    if (editFormData.partner_date_of_birth) {
      const birthDate = new Date(editFormData.partner_date_of_birth);
      const today = new Date();
      if (!isNaN(birthDate.getTime())) {
        let age = today.getFullYear() - birthDate.getFullYear();
        const m = today.getMonth() - birthDate.getMonth();
        if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
          age--;
        }
        setEditFormData((prev) => ({
          ...prev,
          partner_age: age >= 0 ? age : "",
        }));
      }
    }
  }, [editFormData.partner_date_of_birth]);
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncedThisSession, setSyncedThisSession] = useState(false);
  const [showSyncConfirm, setShowSyncConfirm] = useState(false);
  const [selectedSyncFields, setSelectedSyncFields] = useState([]);
  const isBusinessPermit = request.certificate_type === "business_permit";
  const isBusinessPermitReleasingStage =
    isBusinessPermit &&
    String(request.status || "").toLowerCase() === "oic_review" &&
    (isReleasingTeamStep(currentStep) ||
      String(currentStep?.name || "").toLowerCase().includes("releasing"));
  const isBusinessPermitPreparationStage =
    isBusinessPermit &&
    String(request.status || "").toLowerCase() === "oic_review" &&
    !isBusinessPermitReleasingStage;
  const isBusinessPermitFinalCaptainStage =
    isBusinessPermit &&
    String(request.status || "").toLowerCase() === "captain_approval" &&
    String(currentStep?.name || "")
      .toLowerCase()
      .includes("business permit");
  const isClearanceWithInspection = false; // Physical inspection is business permit only
  const requiresPhysicalInspection = isBusinessPermit;
  const isFinanceReview =
    (isBusinessPermit || request.certificate_type === "business_closure") &&
    ["verifying", "finance", "finance_review", "treasury", "treasury_approval"].includes(
      String(request.status || "").toLowerCase(),
    );

  const [inspectionData, setInspectionData] = useState({
    areas: {
      "HEALTH AND SAFETY": { findings: "", date: "", remarks: "" },
      SANITATION: { findings: "", date: "", remarks: "" },
      "HEALTH HAZARD": { findings: "", date: "", remarks: "" },
      "BUILDING PERMIT": { findings: "", date: "", remarks: "" },
      "FIRE EXIT / HAZARD": { findings: "", date: "", remarks: "" },
      ENVIRONMENT: { findings: "", date: "", remarks: "" },
      "WASTE MANAGEMENT": { findings: "", date: "", remarks: "" },
      "HAZARDOUS WASTE": { findings: "", date: "", remarks: "" },
      OTHERS: { findings: "", date: "", remarks: "" },
      "COMPLAINTS, ETC.": { findings: "", date: "", remarks: "" },
    },
    visitDateTime: "",
    ownerRepresentative: "",
    recommendations: {
      HEALTH: { name: "", date: "" },
      ENVIRONMENT: { name: "", date: "" },
      INFRASTRUCTURE: { name: "", date: "" },
      "PEACE & ORDER": { name: "", date: "" },
    },
  });
  const [konsehalList, setKonsehalList] = useState(defaultOfficials.councilors);

  useEffect(() => {
    if (!requiresPhysicalInspection) return;
    let cancelled = false;
    const loadKonsehal = async () => {
      try {
        const token = getAuthToken();
        const response = await fetch(`${API_URL}/officials`, {
          headers: {
            Authorization: `Bearer ${token}`,
            "x-tenant-id": request?.tenant_id || "ibaoeste",
          },
        });
        if (!response.ok) return;
        const data = await response.json();
        const names = [
          ...new Set(
            (data.data || [])
              .filter((official) => official.position_type === "kagawad" && official.name)
              .map((official) => String(official.name).trim().toUpperCase())
              .filter(Boolean),
          ),
        ];
        if (!cancelled && names.length) setKonsehalList(names);
      } catch (error) {
        console.error("Error loading konsehal list:", error);
      }
    };
    loadKonsehal();
    return () => {
      cancelled = true;
    };
  }, [requiresPhysicalInspection, request?.tenant_id]);
  const [showInspectionStartModal, setShowInspectionStartModal] =
    useState(false);
  const [inspectionStartComment, setInspectionStartComment] = useState("");
  const [showORModal, setShowORModal] = useState(false);
  const [hasOfficialReceipt, setHasOfficialReceipt] = useState(false);
  const [orSectionRefreshKey, setOrSectionRefreshKey] = useState(0);
  const [isUpdatingInspection, setIsUpdatingInspection] = useState(false);

  useEffect(() => {
    if (request.certificate_type !== "business_permit") {
      setHasOfficialReceipt(false);
      return;
    }
    let cancelled = false;
    const loadOr = async () => {
      try {
        const token = getAuthToken();
        const response = await fetch(
          `${API_URL}/official-receipts/request/${request.id}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
              "x-tenant-id": request?.tenant_id || "ibaoeste",
            },
          },
        );
        if (!response.ok) return;
        const data = await response.json();
        if (!cancelled) {
          setHasOfficialReceipt(Boolean(data.success && data.data?.or_number));
        }
      } catch {
        if (!cancelled) setHasOfficialReceipt(false);
      }
    };
    loadOr();
    return () => {
      cancelled = true;
    };
  }, [request.id, request.certificate_type]);

  // Load inspection data from API when component mounts
  useEffect(() => {
    const loadInspectionData = async () => {
      if (requiresPhysicalInspection) {
        try {
          const token = getAuthToken();
          const response = await fetch(
            `${API_URL}/physical-inspection/request/${request.id}`,
            {
              headers: {
                Authorization: `Bearer ${token}`,
              },
            },
          );

          if (response.ok) {
            const data = await response.json();
            if (data.success && data.data) {
              setInspectionData(data.data);
            }
          }
        } catch (error) {
          console.error("Error loading inspection data:", error);
        }
      }
    };

    loadInspectionData();
  }, [request.id, request.status, requiresPhysicalInspection]);

  // Mismatch Detection Logic
  const resident = request.residents;
  const mismatches = [];
  if (resident) {
    const normalize = (val) =>
      String(val || "")
        .trim()
        .toUpperCase();
    const phoneDigits = (val) => {
      let digits = String(val || "").replace(/\D/g, "");
      if (digits.startsWith("63")) digits = `0${digits.slice(2)}`;
      if (digits.startsWith("9") && digits.length === 10) digits = `0${digits}`;
      return digits;
    };
    const addressKey = (val) =>
      normalize(val)
        .replace(/\b(BRGY|BARANGAY)\b/g, "")
        .replace(/[^A-Z0-9]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    if (
      request.first_name &&
      normalize(request.first_name) !== normalize(resident.first_name || "")
    )
      mismatches.push("First Name");
    if (
      request.middle_name &&
      normalize(request.middle_name) !== normalize(resident.middle_name || "")
    )
      mismatches.push("Middle Name");
    if (
      request.last_name &&
      normalize(request.last_name) !== normalize(resident.last_name || "")
    )
      mismatches.push("Last Name");
    if (
      request.suffix &&
      normalize(request.suffix) !== normalize(resident.suffix || "")
    )
      mismatches.push("Suffix");
    if (
      request.contact_number &&
      phoneDigits(request.contact_number) !== phoneDigits(resident.contact_number || "")
    )
      mismatches.push("Contact Number");
    if (
      request.email &&
      normalize(request.email) !== normalize(resident.email || "")
    )
      mismatches.push("Email");
    if (
      request.address &&
      !["business_closure", "business_permit"].includes(request.certificate_type) &&
      addressKey(request.address) !== addressKey(resident.residential_address || "")
    )
      mismatches.push("Address");
    if (
      request.date_of_birth &&
      String(request.date_of_birth).slice(0, 10) !== String(resident.date_of_birth || "").slice(0, 10)
    )
      mismatches.push("Date of Birth");
    if (
      request.place_of_birth &&
      normalize(request.place_of_birth) !== normalize(resident.place_of_birth || "")
    )
      mismatches.push("Place of Birth");
    if (
      request.sex &&
      formatSexFull(request.sex) !== formatSexFull(resident.gender || resident.sex || "")
    )
      mismatches.push("Gender");
    if (
      request.civil_status &&
      formatCivilStatusFull(request.civil_status) !== formatCivilStatusFull(resident.civil_status || "")
    )
      mismatches.push("Civil Status");

    // Check for deceased status mismatch
    if (request.certificate_type === "natural_death" && !resident.is_deceased) {
      mismatches.push("Deceased Status");
    }

    // Check for Second Name mismatch for Same Person certificates
    if (request.certificate_type === "certification_same_person") {
      try {
        const details =
          typeof request.details === "string"
            ? JSON.parse(request.details || "{}")
            : request.details || {};
        const requestSecondName =
          details.fullName2 || details.name_2 || details.name2;
        if (
          requestSecondName &&
          normalize(requestSecondName) !== normalize(resident.second_name)
        ) {
          mismatches.push("Second Name");
        }
      } catch (e) {
        console.error("Error detecting second name mismatch:", e);
      }
    }

    // Check for cohabitation address mismatch — compare submitted address vs both residents
    if (request.certificate_type === "barangay_cohabitation") {
      const submittedAddress = request.details?.currentAddress || request.address;
      const requestorAddress = resident?.residential_address;
      const partnerAddress = request.partner_residential_address || request.details?.partnerResidentialAddress;
      const normalize = (val) => String(val || "").trim().toUpperCase();

      if (submittedAddress && requestorAddress && normalize(submittedAddress) !== normalize(requestorAddress)) {
        mismatches.push("Address (Requestor)");
      }
      if (submittedAddress && partnerAddress && normalize(submittedAddress) !== normalize(partnerAddress)) {
        mismatches.push("Address (Partner)");
      }
      if (submittedAddress && !requestorAddress) mismatches.push("Address (Requestor — not on file)");
      if (submittedAddress && !partnerAddress) mismatches.push("Address (Partner — not on file)");
    }
  }
  const hasMismatch = mismatches.length > 0;
  const alreadySynced =
    syncedThisSession ||
    (Array.isArray(history) &&
      history.some((entry) => {
        const action = String(entry.action || "").toLowerCase();
        const step = String(entry.step_name || "").toLowerCase();
        const comments = String(entry.comments || entry.comment || "").toLowerCase();
        return (
          action === "synced" ||
          step.includes("database sync") ||
          comments.includes("synchronized with verified request")
        );
      }));
  const showMismatch = hasMismatch && !alreadySynced;

  const mismatchPair = (label) => {
    const record = request.residents || {};
    const blank = (value) => {
      const text = String(value || "").trim();
      return text || "";
    };
    const pairs = {
      "First Name": [request.first_name, record.first_name],
      "Middle Name": [request.middle_name, record.middle_name],
      "Last Name": [request.last_name, record.last_name],
      Suffix: [request.suffix, record.suffix],
      "Contact Number": [request.contact_number, record.contact_number],
      Email: [request.email, record.email],
      Address: [request.address, record.residential_address],
      "Date of Birth": [request.date_of_birth, record.date_of_birth],
      "Place of Birth": [request.place_of_birth, record.place_of_birth],
      Gender: [request.sex, record.gender],
      "Civil Status": [request.civil_status, record.civil_status],
    };
    const pair = pairs[label];
    if (!pair) return null;
    return { request: blank(pair[0]), resident: blank(pair[1]) };
  };

  const handleSyncToResident = () => {
    setSelectedSyncFields([...mismatches]);
    setShowSyncConfirm(true);
  };

  const executeSync = async () => {
    setShowSyncConfirm(false);
    setIsSyncing(true);
    try {
      const response = await fetch(
        `${API_URL}/certificates/${request.id}/sync-resident`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            adminId: request.assigned_user_id || "manual-sync",
            fields: selectedSyncFields,
          }),
        },
      );
      const result = await response.json();
      if (result.success) {
        toast.success("Resident profile successfully updated!");
        setSyncedThisSession(true);
        if (onHistoryRefresh) {
          try {
            const token = getAuthToken();
            const historyRes = await fetch(
              `${API_URL}/workflow-assignments/history/${request.id}`,
              { headers: { Authorization: `Bearer ${token}` } },
            );
            const historyData = await historyRes.json();
            if (historyData.success) {
              onHistoryRefresh(historyData.history || historyData.data || []);
            }
          } catch (historyError) {
            console.error("Error refreshing history after sync:", historyError);
          }
        }
        if (onUpdate) await onUpdate(request.id, {});
      } else {
        toast.error("Sync failed: " + result.message);
      }
    } catch (error) {
      toast.error("Error syncing data: " + error.message);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleStartInspection = async (inspectionRequest) => {
    setIsUpdatingInspection(true);
    try {
      const token = getAuthToken();
      // Use robust ID detection from props
      const requestId = inspectionRequest.id || inspectionRequest._id;
      let assignmentId =
        inspectionRequest.workflow_assignment?.id ||
        inspectionRequest.assignment_id;

      if (!requestId) {
        throw new Error(
          "Unable to identify request ID. Please refresh and try again.",
        );
      }

      // If assignmentId is missing, try to fetch it from the new recovery endpoint
      if (!assignmentId) {
        console.log(
          `[BP-INSPECTION] Fetching active assignment for ${requestId}`,
        );
        const activeRes = await fetch(
          `${API_URL}/workflow-assignments/active-assignment/${requestId}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
          },
        );

        if (!activeRes.ok) {
          const errData = await activeRes.json().catch(() => ({}));
          throw new Error(
            errData.message || "No active assignment found for your account.",
          );
        }

        const activeData = await activeRes.json();
        const foundAssignment = activeData.assignment || activeData.data;
        if (activeData.success && foundAssignment?.id) {
          assignmentId = foundAssignment.id;
        } else {
          throw new Error(activeData.message || "No active assignment found.");
        }
      }

      const url = `${API_URL}/workflow-assignments/${assignmentId}/status`;
      const response = await fetch(url, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: "physical_inspection",
          comment:
            inspectionStartComment ||
            "Initiated Physical Inspection - Forms Printed.",
        }),
      });

      const data = await response.json();
      if (data.success) {
        toast.success("Inspection phase started!");
        setShowInspectionStartModal(false);
        setInspectionStartComment("");

        console.log("[START-INSPECTION] Success! Triggering page reload...");

        // Close the main modal
        if (onClose) onClose();

        // Reload page to refresh the assignments list
        setTimeout(() => {
          console.log("[START-INSPECTION] 🔄 RELOADING PAGE NOW!");
          window.location.href = window.location.pathname + "?t=" + Date.now();
        }, 800);
      } else {
        toast.error(data.message || "Failed to start inspection");
      }
    } catch (error) {
      console.error("[BP-INSPECTION] Error:", error);
      toast.error(error.message);
    } finally {
      setIsUpdatingInspection(false);
    }
  };

  const handleInspectionChange = (area, field, value) => {
    setInspectionData((prev) => ({
      ...prev,
      areas: {
        ...prev.areas,
        [area]: {
          ...prev.areas[area],
          [field]: value,
        },
      },
    }));
  };

  const handleInspectionMetaChange = (field, value) => {
    setInspectionData((prev) => {
      if (field !== "visitDateTime") return { ...prev, [field]: value };
      const dateOnly = value ? String(value).slice(0, 10) : "";
      if (!dateOnly) return { ...prev, visitDateTime: value };
      const areas = { ...prev.areas };
      Object.keys(areas).forEach((key) => {
        if (!areas[key]?.date) {
          areas[key] = { ...areas[key], date: dateOnly };
        }
      });
      return { ...prev, visitDateTime: value, areas };
    });
    setInspectionData((prev) => ({ ...prev, [field]: value }));
  };

  const handleRecommendationChange = (committee, field, value) => {
    setInspectionData((prev) => ({
      ...prev,
      recommendations: {
        ...prev.recommendations,
        [committee]: {
          ...prev.recommendations[committee],
          [field]: value,
        },
      },
    }));
  };

  const handleSaveInspectionResults = async (andForward = false) => {
    const missingRemarks = Object.entries(inspectionData.areas || {})
      .filter(
        ([, row]) =>
          row?.findings === "FAILED" && !String(row?.remarks || "").trim(),
      )
      .map(([area]) => area);

    if (missingRemarks.length) {
      toast.error(
        `Remarks are required for failed areas: ${missingRemarks.join(", ")}`,
      );
      return;
    }

    setIsUpdatingInspection(true);
    try {
      const token = getAuthToken();

      // Save to the new physical inspection API
      const response = await fetch(
        `${API_URL}/physical-inspection/request/${request.id}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ inspectionData }),
        },
      );

      const data = await response.json();
      if (data.success) {
        if (!andForward) toast.success("Inspection results saved!");

        if (andForward) {
          await onAction(request, "approve");
        }
      } else {
        toast.error(data.message || "Failed to save results");
      }
    } catch (error) {
      toast.error("Error saving: " + error.message);
    } finally {
      setIsUpdatingInspection(false);
    }
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setEditFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handlePurposeSelect = (e) => {
    const selectedValue = e.target.value;
    if (!selectedValue) return;

    setEditFormData((prev) => {
      const currentPurpose = prev.purpose || "";
      if (currentPurpose.includes(selectedValue)) return prev;

      const newPurpose = currentPurpose
        ? `${currentPurpose}\n${selectedValue}`
        : selectedValue;

      return { ...prev, purpose: newPurpose };
    });

    // Reset the dropdown
    e.target.value = "";
  };

  const handleEditResident = () => {
    setIsEditResidentMode(true);
    setResidentFormData({
      ...request.residents,
      first_name: request.residents.first_name || "",
      middle_name: request.residents.middle_name || "",
      last_name: request.residents.last_name || "",
      suffix: request.residents.suffix || "",
      contact_number: request.residents.contact_number || "",
      age: request.residents.age || "",
      gender: request.residents.gender || request.residents.sex || "MALE",
      civil_status: request.residents.civil_status || "SINGLE",
      date_of_birth: request.residents.date_of_birth || "",
      place_of_birth: request.residents.place_of_birth || "",
      residential_address: request.residents.residential_address || "",
      pending_case: request.residents.pending_case || false,
      case_record_history: request.residents.case_record_history || "",
      is_deceased: request.residents.is_deceased || false,
      date_of_death: request.residents.date_of_death || "",
      covid_related: request.residents.covid_related || false,
      cause_of_death: request.residents.cause_of_death || "",
    });
  };

  const handleSaveResident = async (e) => {
    e.preventDefault();
    try {
      const token = getAuthToken();
      const submitData = { ...residentFormData };
      delete submitData.id;
      delete submitData.created_at;

      const response = await fetch(
        `${API_URL}/residents/${request.residents.id}`,
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(submitData),
        },
      );
      const data = await response.json();
      if (data.success) {
        toast.success("Resident profile updated successfully");
        setIsEditResidentMode(false);
        setShowResidentDb(false); // Close modal to refresh data on next open
      } else {
        toast.error(data.message || "Failed to update resident");
      }
    } catch (error) {
      console.error("Error updating resident:", error);
      toast.error("An error occurred while updating.");
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    const combinedName = joinNameParts(editFormData);

    // Sanitize: convert empty strings to null for date/timestamp fields
    const dateFields = [
      "date_of_birth",
      "date_of_death",
      "date_of_examination",
      "date_of_hearing",
      "partner_date_of_birth",
    ];

    // Sanitize: convert empty strings to null for integer fields
    const integerFields = [
      "age",
      "partner_age",
      "no_of_children",
      "living_together_years",
      "living_together_months",
    ];

    const sanitized = { ...editFormData, full_name: combinedName };
    const sinceYearFromForm = String(sanitized.resident_since_year || "").trim();
    const {
      resident_since_year: _dropSinceYear,
      businessName: businessNameFromForm,
      natureOfBusiness: natureOfBusinessFromForm,
      businessAddress: businessAddressFromForm,
      closureDate: closureDateFromForm,
      closureReason: closureReasonFromForm,
      medicines: medicinesFromForm,
      ...sanitizedWithoutSinceYear
    } = sanitized;

    let payload = { ...sanitizedWithoutSinceYear };
    if (request.certificate_type === "first_time_job_seeker") {
      const prevDetails = parseRequestDetails(request);
      payload.details = {
        ...prevDetails,
        ...(sinceYearFromForm
          ? {
            since_year: sinceYearFromForm,
            sinceYear: sinceYearFromForm,
            resident_since_year: sinceYearFromForm,
          }
          : {
            since_year: null,
            sinceYear: null,
            resident_since_year: null,
          }),
      };
    } else if (
      request.certificate_type === "business_closure" ||
      request.certificate_type === "business_permit"
    ) {
      const prevDetails = parseRequestDetails(request);
      payload.details = {
        ...prevDetails,
        ...(request.certificate_type === "business_permit"
          ? {
            ownerFullName: String(combinedName || "").trim().toUpperCase(),
            ownerAddress: String(sanitized.address || "").trim().toUpperCase(),
            contactNumber: String(sanitized.contact_number || "").trim(),
          }
          : {}),
        businessName: String(businessNameFromForm || "").trim().toUpperCase(),
        natureOfBusiness: String(natureOfBusinessFromForm || "").trim().toUpperCase(),
        businessAddress: String(businessAddressFromForm || "").trim().toUpperCase(),
        ...(request.certificate_type === "business_closure"
          ? {
            closureDate: closureDateFromForm || null,
            closureReason: String(closureReasonFromForm || "").trim(),
          }
          : {}),
      };
    } else if (request.certificate_type === "certification_same_person") {
      const prevDetails = parseRequestDetails(request);
      const normalizedAlias = String(sanitized.alias_name || "")
        .trim()
        .toUpperCase();
      payload.alias_name = normalizedAlias;
      payload.details = {
        ...prevDetails,
        alias_name: normalizedAlias,
        aliasName: normalizedAlias,
      };
    } else if (request.certificate_type === "libreng_gamot") {
      const prevDetails = parseRequestDetails(request);
      const cleanedMedicines = Array.isArray(medicinesFromForm)
        ? medicinesFromForm
            .filter((m) => m?.name && parseInt(m.quantity, 10) > 0)
            .map((m, idx) => ({
              slot: idx + 1,
              name: String(m.name).trim(),
              quantity: parseInt(m.quantity, 10) || 1,
            }))
        : [];
      payload.details = {
        ...prevDetails,
        medicines: cleanedMedicines,
      };
      payload.purpose = (
        cleanedMedicines.length > 0
          ? `LIBRENG GAMOT: ${cleanedMedicines
              .map((m) => `${m.name} (${m.quantity})`)
              .join(", ")}`
          : "LIBRENG GAMOT REQUEST"
      ).toUpperCase();
    }

    dateFields.forEach((field) => {
      if (payload[field] === "") payload[field] = null;
    });

    integerFields.forEach((field) => {
      if (payload[field] === "" || payload[field] === null) {
        payload[field] = null;
      } else {
        payload[field] = parseInt(payload[field]) || null;
      }
    });

    const success = await onUpdate(request.id, payload);
    if (success) {
      setIsEditing(false);
    }
    setIsSaving(false);
  };

  const hasComments =
    (Array.isArray(history) && history.some((h) => h.comment || h.comments)) ||
    !!request.admin_comment;

  const [detailsSlideIn, setDetailsSlideIn] = useState(false);
  const detailsCloseTimerRef = useRef(null);
  const detailsClosingRef = useRef(false);
  const DETAILS_SLIDE_MS = 280;
  const DETAILS_SLIDE_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

  const handleSmoothClose = () => {
    if (detailsClosingRef.current) return;
    detailsClosingRef.current = true;
    setDetailsSlideIn(false);
    clearTimeout(detailsCloseTimerRef.current);
    detailsCloseTimerRef.current = setTimeout(() => {
      detailsClosingRef.current = false;
      onClose();
    }, DETAILS_SLIDE_MS);
  };

  useEffect(() => {
    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setDetailsSlideIn(true));
    });
    const onKeyDown = (e) => {
      if (e.key === "Escape") handleSmoothClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      clearTimeout(detailsCloseTimerRef.current);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  if (showPdfPreview) {
    return (
      <CertificatePreviewModal
        request={request}
        onClose={() => setShowPdfPreview(false)}
        onBack={() => setShowPdfPreview(false)}
        getTypeLabel={getTypeLabel}
        currentUser={currentUser}
        userSignature={userSignature}
        orRefreshKey={orSectionRefreshKey}
        initialJobSeekerPreviewTab={initialJobSeekerPreviewTab}
        initialBusinessPreviewTab={initialBusinessPreviewTab}
        presentation="side-slide"
      />
    );
  }

  return (
    <div className="fixed inset-0 z-50">
      <div
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px]"
        style={{
          opacity: detailsSlideIn ? 1 : 0,
          transition: `opacity ${DETAILS_SLIDE_MS}ms ${DETAILS_SLIDE_EASE}`,
        }}
        onClick={handleSmoothClose}
        onTouchMove={(e) => e.preventDefault()}
      />

      <div
        className="fixed inset-y-0 right-0 z-10 bg-[#f7f9fc] rounded-none shadow-[-8px_0_28px_rgba(0,0,0,0.16)] border-l border-slate-200/90 w-full sm:w-[min(94vw,48rem)] lg:w-[min(78vw,58rem)] max-w-[100vw] h-full flex flex-col overflow-hidden font-sans uppercase [&_.font-mono]:font-sans"
        style={{
          transform: detailsSlideIn
            ? "translate3d(0, 0, 0)"
            : "translate3d(100%, 0, 0)",
          transition: `transform ${DETAILS_SLIDE_MS}ms ${DETAILS_SLIDE_EASE}`,
          willChange: "transform",
        }}
      >
        {/* Header */}
        <div className="relative bg-gradient-to-r from-[#071633] via-[#0c234f] to-[#163e86] px-3.5 sm:px-4 py-2 flex items-center justify-between shrink-0 overflow-hidden">
          <div className="pointer-events-none absolute -right-8 -top-10 h-28 w-44 rounded-full bg-blue-400/20 blur-2xl" />
          <div className="flex items-center gap-2.5 min-w-0 relative">
            <div className="bg-blue-600 p-1.5 rounded-lg shadow-lg shadow-blue-900/40 shrink-0">
              <FileText className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white tracking-tight leading-none">Request Details</h2>
              <p className="text-blue-200/90 text-[10px] sm:text-[11px] font-semibold mt-0.5 truncate">{request.reference_number}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 relative">
            {!isEditing &&
              canAct &&
              !isFinanceReview &&
              (["admin", "superadmin", "super_admin"].includes(
                String(currentUser?.role || "").toLowerCase(),
              ) ||
                !["oic_review", "ready", "ready_for_pickup"].includes(request.status)) && (
                <button
                  onClick={() => void handleStartEditing()}
                  disabled={detailLoading}
                  className="px-2.5 py-1 bg-white/10 hover:bg-white/15 text-white rounded-full text-[11px] font-semibold flex items-center gap-1 transition-colors border border-white/15 disabled:opacity-50"
                  title="Edit Request"
                >
                  <Edit className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">
                    {detailLoading ? "Loading…" : "Edit"}
                  </span>
                </button>
              )}
            {isEditing && (
              <>
                <button
                  onClick={handleSave}
                  disabled={isSaving}
                  className="px-2.5 py-1 bg-emerald-500 hover:bg-emerald-400 text-white rounded-full text-[11px] font-semibold flex items-center gap-1 transition-colors disabled:opacity-50"
                >
                  {isSaving ? <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent animate-spin rounded-full" /> : <Save className="w-3.5 h-3.5" />}
                  <span>Save</span>
                </button>
                <button
                  onClick={() => setIsEditing(false)}
                  className="px-2.5 py-1 bg-white/10 hover:bg-white/15 text-white rounded-full text-[11px] font-semibold transition-colors border border-white/15"
                >
                  Cancel
                </button>
              </>
            )}
            {request.certificate_type !== "libreng_gamot" && (
            <button
              onClick={() => setShowPdfPreview(true)}
              className="px-2.5 py-1 bg-white/10 hover:bg-white/15 text-white rounded-full text-[11px] font-semibold flex items-center gap-1 transition-colors border border-white/15"
              title={
                isBusinessPermitPreparationStage
                  ? "Preview inspection form and business permit"
                  : "Preview Certificate PDF"
              }
            >
              <Eye className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {isBusinessPermitPreparationStage
                  ? "Preview documents"
                  : "Preview PDF"}
              </span>
            </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => onDelete(request)}
                className="px-2.5 py-1 bg-rose-500/25 hover:bg-rose-500 text-rose-100 hover:text-white rounded-full text-[11px] font-semibold flex items-center gap-1 transition-colors border border-rose-400/30"
                title="Delete Request"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Delete</span>
              </button>
            )}
            <button
              onClick={handleSmoothClose}
              className="text-white/70 hover:text-white p-1.5 hover:bg-white/10 rounded-full transition-colors"
              aria-label="Close modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex border-b border-slate-200 bg-white px-4 shrink-0">
          <button
            onClick={() => setActiveTab("details")}
            className={`py-2 px-2.5 text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${activeTab === "details"
              ? "border-blue-600 text-blue-600"
              : "border-transparent text-slate-500 hover:text-slate-700"
              }`}
          >
            <FileText className="w-3.5 h-3.5" />
            Request Details
          </button>
          <button
            onClick={() => setActiveTab("history")}
            className={`py-2 px-2.5 text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${activeTab === "history"
              ? "border-blue-600 text-blue-600"
              : "border-transparent text-slate-500 hover:text-slate-700"
              }`}
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>History & Comments</span>
            {Array.isArray(history) && history.length > 0 && (
              <span className="min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold inline-flex items-center justify-center">
                {history.length}
              </span>
            )}
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto overflow-x-hidden flex-1 min-h-0 space-y-4 custom-scrollbar bg-[#f7f9fc] text-sm">
          {activeTab === "details" && (
            <>
              {/* Ready / Released Guidance Banner */}
              {(["ready", "ready_for_pickup"].includes(request.status) ||
                (request.status === "oic_review" &&
                  !isBusinessPermitPreparationStage)) && (
                  <div className="bg-emerald-600 p-2.5 rounded-xl shadow-sm border border-emerald-400 text-white">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="bg-white/20 p-1.5 rounded-lg">
                          <Printer className="w-4 h-4 text-white" />
                        </div>
                        <div className="flex-1">
                          <h4 className="text-xs font-black uppercase leading-tight">
                            READY FOR PICKUP MANAGEMENT (RELEASING TEAM)
                          </h4>
                          <p className="text-[11px] font-medium opacity-90">
                            Approved by Barangay Chairman. Release or email this certificate in Pickup Management.
                          </p>
                        </div>
                      </div>
                      <Link
                        href="/pickup-management"
                        className="px-3 py-1.5 bg-white text-emerald-700 hover:bg-emerald-50 rounded-lg text-[11px] font-bold shrink-0 text-center transition-colors"
                      >
                        Go to Pickup Management
                      </Link>
                    </div>
                  </div>
                )}

              {/* Admin Return Released Request to Pickup Management Banner */}
              {isAdminUser && request.status === "released" && (
                <div className="bg-amber-50 p-3 rounded-xl border border-amber-200 text-amber-950 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <div className="bg-amber-100 p-1.5 rounded-lg shrink-0 mt-0.5">
                        <RotateCcw className="w-4 h-4 text-amber-700" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <h4 className="text-xs font-black uppercase leading-tight text-amber-900">
                          Released Request (Admin Controls)
                        </h4>
                        <p className="text-[11px] font-medium text-amber-800 mt-0.5">
                          Need to edit or fix a wrong release? Return this request back to Pickup Management (Releasing Team).
                        </p>
                      </div>
                    </div>
                    {!confirmReturnToPickup && (
                      <button
                        type="button"
                        onClick={() => {
                          setReturnToPickupNote("");
                          setConfirmReturnToPickup(true);
                        }}
                        disabled={returningToPickup}
                        className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[11px] font-bold shrink-0 transition-colors disabled:opacity-50"
                      >
                        Return to Pickup Management
                      </button>
                    )}
                  </div>
                  {confirmReturnToPickup && (
                    <div className="pt-2 border-t border-amber-200/80 space-y-2">
                      <label className="block text-[11px] font-bold uppercase text-amber-900">
                        Audit Note / Reason <span className="text-red-600">*</span>
                      </label>
                      <textarea
                        rows={2}
                        value={returnToPickupNote}
                        onChange={(e) => setReturnToPickupNote(e.target.value)}
                        placeholder="Enter reason for returning to Pickup Management (e.g. Wrong release, need to edit details)..."
                        className="w-full px-3 py-2 text-xs bg-white border border-amber-300 rounded-lg focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 outline-none"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmReturnToPickup(false);
                            setReturnToPickupNote("");
                          }}
                          disabled={returningToPickup}
                          className="px-2.5 py-1.5 bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 rounded-lg text-[11px] font-bold transition-colors disabled:opacity-50"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleReturnToPickup()}
                          disabled={returningToPickup || !returnToPickupNote.trim()}
                          className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[11px] font-bold transition-colors disabled:opacity-50"
                        >
                          {returningToPickup ? "Returning…" : "Confirm Return"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Business Permit Preparation Guidance Banner */}
              {request.status === "oic_review" &&
                isBusinessPermitPreparationStage && (
                  <div className="bg-indigo-600 p-2.5 rounded-xl shadow-sm border border-indigo-400 text-white">
                    <div className="flex items-center gap-3">
                      <div className="bg-white/20 p-1.5 rounded-lg">
                        <Printer className="w-4 h-4 text-white" />
                      </div>
                      <div className="flex-1">
                        <h4 className="text-xs font-black uppercase leading-tight">
                          BUSINESS PERMIT PREPARATION
                        </h4>
                        <p className="text-[11px] font-medium opacity-90">
                          Assign the OR number, amount, and BC control no., preview both documents, then forward to the Barangay Chairman.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

              {/* OR assignment — Finance Team or Business Permit Preparation */}
              {(isBusinessPermitPreparationStage || isFinanceReview) && (
                <ORPreviewSection
                  request={request}
                  variant={isFinanceReview ? "finance" : "preparation"}
                  refreshKey={orSectionRefreshKey}
                  onORChange={(assigned) => {
                    setHasOfficialReceipt((prev) =>
                      prev === assigned ? prev : assigned,
                    );
                  }}
                  onOrAssigned={() =>
                    setOrSectionRefreshKey((k) => k + 1)
                  }
                />
              )}

              {isBusinessPermitPreparationStage && (
                <div className="bg-white border border-indigo-200 rounded-xl p-4 shadow-sm">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:justify-between">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="bg-indigo-100 p-2 rounded-lg shrink-0">
                        <FileCheck className="w-5 h-5 text-indigo-700" />
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-xs font-black text-indigo-900 uppercase tracking-wide">
                          Document previews
                        </h4>
                        <p className="text-[11px] text-indigo-800/90 mt-1 leading-relaxed">
                          Review both the{" "}
                          <strong>Physical Inspection Form</strong> and the{" "}
                          <strong>Business Clearance</strong> before you set the request
                          as ready.
                        </p>
                        {!hasOfficialReceipt && (
                          <p className="text-[10px] font-bold text-amber-700 mt-1.5">
                            Assign an OR number above to include payment details on the form.
                          </p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPdfPreview(true)}
                      className="shrink-0 w-full sm:w-auto px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                    >
                      <Eye className="w-4 h-4" />
                      Open both previews
                    </button>
                  </div>
                </div>
              )}
              {/* Request summary */}
              {(() => {
                const stepLabel = isBusinessPermitPreparationStage
                  ? "Business Permit Preparation"
                  : String(currentStep?.name || "").replace(/:\s*$/, "") ||
                  formatRequestStatus(
                    request.status,
                    request.certificate_type,
                  );
                const purposeText = Array.isArray(request.purpose)
                  ? request.purpose.filter(Boolean).join("\n")
                  : request.purpose || "";
                const dob =
                  request.date_of_birth ||
                  (request.residents?.date_of_birth
                    ? new Date(request.residents.date_of_birth)
                      .toISOString()
                      .split("T")[0]
                    : "");
                const deliveryLabel =
                  request.pickup_method === "online"
                    ? "Online Delivery"
                    : request.pickup_method === "pickup"
                      ? "Barangay Pickup"
                      : "";
                const summaryItems = [
                  {
                    icon: FileText,
                    iconWrap: "bg-blue-50 text-blue-600",
                    label: "Reference No.",
                    value: request.reference_number || "—",
                    copy: true,
                  },
                  {
                    icon: Briefcase,
                    iconWrap: "bg-indigo-50 text-indigo-600",
                    label: "Certificate Type",
                    value: getTypeLabel(request.certificate_type),
                  },
                  {
                    icon: RefreshCw,
                    iconWrap: "bg-emerald-50 text-emerald-600",
                    label: "Current Step",
                    value: stepLabel,
                  },
                  {
                    icon: Calendar,
                    iconWrap: "bg-sky-50 text-sky-600",
                    label: "Date Submitted",
                    value: formatDate(request.created_at),
                  },
                  ...(deliveryLabel
                    ? [
                      {
                        icon: request.pickup_method === "online" ? Mail : MapPin,
                        iconWrap:
                          request.pickup_method === "online"
                            ? "bg-blue-50 text-blue-600"
                            : "bg-slate-100 text-slate-700",
                        label: "Delivery",
                        value: deliveryLabel,
                      },
                    ]
                    : []),
                ];
                return (
                  <div className={`grid grid-cols-2 ${deliveryLabel ? "xl:grid-cols-5" : "lg:grid-cols-4"} gap-x-3 gap-y-2 px-1`}>
                    {summaryItems.map((item) => (
                      <div key={item.label} className="flex items-start gap-2 min-w-0">
                        <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${item.iconWrap}`}>
                          <item.icon className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 leading-none">
                            {item.label}
                          </p>
                          <p className="text-xs font-semibold text-slate-900 leading-snug mt-1 flex items-start gap-1">
                            <span className="break-words">{item.value}</span>
                            {item.copy && request.reference_number && (
                              <button
                                type="button"
                                className="text-slate-400 hover:text-blue-600 shrink-0 mt-0.5"
                                title="Copy reference number"
                                onClick={() => {
                                  navigator.clipboard?.writeText(request.reference_number);
                                  toast.success("Reference number copied");
                                }}
                              >
                                <Copy className="w-3 h-3" />
                              </button>
                            )}
                          </p>
                        </div>
                      </div>
                    ))}
                    {!isEditing && (
                      <div className={`col-span-2 ${deliveryLabel ? "xl:col-span-5" : "lg:col-span-4"} grid grid-cols-1 lg:grid-cols-2 gap-3 mt-1 items-stretch`}>
                        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 flex flex-col h-full">
                          <div className="flex items-center gap-2 mb-3">
                            <div className="w-6 h-6 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center">
                              <User className="w-3.5 h-3.5" />
                            </div>
                            <h3 className="text-xs font-semibold text-slate-900">Applicant Information</h3>
                            {request.residents?.pending_case && (
                              <span className="bg-red-600 text-white px-2 py-0.5 rounded-full text-[10px] font-bold uppercase">Legal Hold</span>
                            )}
                            {request.residents && (
                              <button
                                type="button"
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  try {
                                    const token = getAuthToken();
                                    const res = await fetch(
                                      `${API_URL}/certificates/${request.id}`,
                                      { headers: { Authorization: `Bearer ${token}` } },
                                    );
                                    const data = await res.json();
                                    if (data.success && data.data) {
                                      setSelectedRequest((prev) => ({ ...prev, ...data.data }));
                                    }
                                  } catch (err) { }
                                  setShowResidentDb(true);
                                }}
                                className="ml-auto p-1.5 text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-lg"
                                title="View resident record"
                              >
                                <Database className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Full Name</p>
                              <p className="text-xs font-semibold text-slate-900 uppercase mt-0.5 leading-snug">
                                {request.applicant_name || request.full_name || "Not recorded"}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Residential Address</p>
                              <p className="text-xs font-semibold text-slate-800 mt-0.5 leading-snug">
                                {resolveRequestResidentialAddress(request) || "Not recorded"}
                              </p>
                            </div>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3 pt-3 border-t border-slate-100">
                            <div>
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Date of Birth</p>
                              <p className="text-xs font-semibold text-slate-800 mt-0.5">{dob || "—"}</p>
                            </div>
                            <div>
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Age / Sex</p>
                              <p className="text-xs font-semibold text-slate-800 mt-0.5 uppercase">
                                {displayAge || "—"} / {request.sex || "—"}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Civil Status</p>
                              <p className="text-xs font-semibold text-slate-800 mt-0.5 uppercase">
                                {request.civil_status || "—"}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Place of Birth</p>
                              <p className="text-xs font-semibold text-slate-800 mt-0.5 uppercase leading-snug">
                                {request.place_of_birth || "—"}
                              </p>
                            </div>
                          </div>
                          {request.certificate_type === "first_time_job_seeker" && (
                            <p className="text-[10px] text-slate-500 mt-2">
                              Resident since {resolveResidentSinceYearFromRequest(request) || "—"}
                            </p>
                          )}
                          {showMismatch && (
                            <div className="mt-auto pt-3">
                              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 flex items-center gap-2">
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                <div className="min-w-0 flex-1">
                                  <p className="text-[11px] font-semibold text-amber-900">Information Mismatch Detected</p>
                                  <p className="text-[10px] text-amber-800 leading-snug">
                                    Request data differs from record for:{" "}
                                    <span className="font-bold">{mismatches.join(", ").toUpperCase()}</span>.
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={handleSyncToResident}
                                  disabled={isSyncing}
                                  className="shrink-0 px-2.5 py-1 rounded-full border border-amber-300 bg-white text-amber-800 text-[10px] font-semibold inline-flex items-center gap-1 hover:bg-amber-100 disabled:opacity-50"
                                >
                                  <RefreshCw className={`w-3 h-3 ${isSyncing ? "animate-spin" : ""}`} />
                                  {isSyncing ? "Syncing…" : "Sync to Resident"}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                        <div className="grid grid-rows-2 gap-3 h-full min-h-0">
                          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 flex flex-col min-h-0">
                            <div className="flex items-center gap-2 mb-2">
                              <div className="w-6 h-6 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center">
                                <Target className="w-3.5 h-3.5" />
                              </div>
                              <h3 className="text-xs font-semibold text-slate-900">Purpose of Request</h3>
                            </div>
                            <p className="text-xs font-semibold text-slate-800 uppercase leading-snug whitespace-pre-line">
                              {purposeText || "Not specified"}
                            </p>
                          </div>
                          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 flex flex-col min-h-0">
                            <div className="flex items-center gap-2 mb-2">
                              <div className="w-6 h-6 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center">
                                <Phone className="w-3.5 h-3.5" />
                              </div>
                              <h3 className="text-xs font-semibold text-slate-900">Contact Information</h3>
                            </div>
                            <div className="space-y-2">
                              <div className="flex items-start gap-2">
                                <Mail className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                                <div className="min-w-0">
                                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Email Address</p>
                                  <p className="text-xs font-semibold text-slate-800 break-all normal-case">{request.email || "—"}</p>
                                </div>
                              </div>
                              <div className="flex items-start gap-2">
                                <Phone className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                                <div>
                                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Contact Number</p>
                                  <p className="text-xs font-semibold text-slate-800">{request.contact_number || "—"}</p>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {isEditing && showMismatch && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 animate-in fade-in slide-in-from-top-2 duration-300">
                  <div className="flex flex-col sm:flex-row sm:items-start gap-3">
                    <div className="bg-amber-100 p-1.5 rounded-lg text-amber-700 shrink-0">
                      <AlertTriangle className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-xs font-bold text-amber-900">
                        Request differs from the resident record
                      </h4>
                      <p className="text-[11px] text-amber-800 mt-0.5">
                        Sync copies the request value onto the resident profile.
                      </p>
                      <div className="mt-2 space-y-1.5">
                        {mismatches.map((label) => {
                          const pair = mismatchPair(label);
                          if (!pair) {
                            return (
                              <p key={label} className="text-[11px] font-semibold text-amber-900">
                                {label}
                              </p>
                            );
                          }
                          return (
                            <div key={label} className="text-[11px] leading-snug">
                              <p className="font-bold text-amber-950">{label}</p>
                              <p className="text-amber-900">
                                Request:{" "}
                                <span className="font-semibold">{pair.request || "Blank"}</span>
                                <span className="mx-1.5 text-amber-400">·</span>
                                Resident:{" "}
                                <span className="font-semibold">{pair.resident || "Blank"}</span>
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                    <button
                      onClick={handleSyncToResident}
                      disabled={isSyncing}
                      className="self-start shrink-0 px-3 py-1.5 bg-amber-600 text-white rounded-lg text-[11px] font-bold hover:bg-amber-700 transition-all shadow-sm flex items-center gap-2 disabled:opacity-50"
                    >
                      {isSyncing ? (
                        <RefreshCw className="w-3 h-3 animate-spin" />
                      ) : (
                        <Database className="w-3 h-3" />
                      )}
                      {isSyncing ? "Syncing…" : "Sync to resident"}
                    </button>
                  </div>
                </div>
              )}

              {/* Applicant Info — edit mode */}
              {isEditing && (
                <div className="bg-white rounded-xl p-4 sm:p-5 border border-slate-200/90 shadow-sm">
                  <div className="flex justify-between items-center mb-4 border-l-[3px] border-blue-600 pl-3">
                    <h3 className="font-bold text-slate-900 flex items-center gap-2 text-xs uppercase tracking-wider">
                      <User className="w-4 h-4 text-blue-600" />
                      Applicant Information
                    </h3>
                    {isEditing && (
                      <span className="text-[10px] text-blue-600 font-bold bg-blue-50 px-2 py-0.5 rounded border border-blue-100 italic flex items-center gap-1">
                        <Info className="w-3 h-3" />
                        Master DB sync required after save
                      </span>
                    )}
                  </div>

                  {request.residents?.pending_case && (
                    <div className="mb-4 bg-red-600 border border-red-400 rounded-xl p-3 shadow-sm ring-2 ring-red-600/20">
                      <div className="flex items-start gap-3">
                        <div className="bg-white/20 p-1.5 rounded-lg border border-white/20">
                          <ShieldAlert className="w-4 h-4 text-white" />
                        </div>
                        <div className="flex-1">
                          <div className="flex items-center justify-between">
                            <h4 className="text-white font-black uppercase text-sm leading-tight tracking-wider">
                              RESTRICTED APPLICANT RECORD
                            </h4>
                            <span className="bg-black/40 text-white text-[9px] font-black px-2 py-1 rounded-lg border border-white/20 uppercase tracking-widest">
                              Legal Hold Active
                            </span>
                          </div>
                          <p className="text-red-100 text-[10px] font-bold uppercase mt-1 leading-relaxed">
                            This resident has a PENDING CASE in the Master Database. Requires immediate administrative attention.
                          </p>
                          <div className="mt-2 bg-black/30 p-2.5 rounded-lg border border-white/10 backdrop-blur-sm">
                            <p className="text-[9px] font-black text-red-200 uppercase tracking-widest mb-1">
                              OFFICIAL CASE REMARKS:
                            </p>
                            <p className="text-xs font-bold text-white italic leading-relaxed">
                              "{request.residents?.case_record_history || "No specific case details provided in record."}"
                            </p>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-2">
                            <p className="text-[10px] font-black text-white bg-black/50 px-3 py-1.5 rounded-lg border border-white/10 inline-flex items-center gap-2">
                              <XCircle className="w-3 h-3 text-red-400" />
                              BARANGAY CLEARANCE ISSUANCE IS STRONGLY PROHIBITED
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6 md:gap-8">
                    {/* LEFT COLUMN */}
                    <div className="space-y-4">
                      {isEditing ? (
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                              First Name
                            </p>
                            <input
                              type="text"
                              name="first_name"
                              value={editFormData.first_name}
                              onChange={handleInputChange}
                              className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#03254c] font-bold text-gray-900 uppercase text-xs"
                            />
                          </div>
                          <div>
                            <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                              Middle Name
                            </p>
                            <input
                              type="text"
                              name="middle_name"
                              value={editFormData.middle_name}
                              onChange={handleInputChange}
                              className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#03254c] font-bold text-gray-900 uppercase text-xs"
                            />
                          </div>
                          <div>
                            <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                              Last Name
                            </p>
                            <input
                              type="text"
                              name="last_name"
                              value={editFormData.last_name}
                              onChange={handleInputChange}
                              className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#03254c] font-bold text-gray-900 uppercase text-xs"
                            />
                          </div>
                          <div>
                            <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                              Suffix
                            </p>
                            <input
                              type="text"
                              name="suffix"
                              value={editFormData.suffix}
                              onChange={handleInputChange}
                              className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#03254c] font-bold text-gray-900 uppercase text-xs"
                            />
                          </div>
                          {request.certificate_type ===
                            "certification_same_person" && (
                            <div className="col-span-2">
                              <p className="text-[10px] font-bold text-blue-600 uppercase tracking-wider mb-1">
                                AKA / Second Name (Other Name)
                              </p>
                              <input
                                type="text"
                                name="alias_name"
                                value={editFormData.alias_name || ""}
                                onChange={handleInputChange}
                                placeholder="Enter other / alias name"
                                className="w-full px-2.5 py-1.5 bg-blue-50/40 border border-blue-200 rounded-lg focus:ring-2 focus:ring-blue-500 font-bold text-blue-900 uppercase text-xs"
                              />
                            </div>
                          )}
                        </div>
                      ) : (
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <p className="text-[11px] text-slate-400 uppercase font-bold tracking-wider">
                              Full Name
                            </p>
                            {request.residents && !isEditing && (
                              <button
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  try {
                                    const token = getAuthToken();
                                    const res = await fetch(
                                      `${API_URL}/certificates/${request.id}`,
                                      {
                                        headers: {
                                          Authorization: `Bearer ${token}`,
                                        },
                                      },
                                    );
                                    const data = await res.json();
                                    if (data.success && data.data) {
                                      setSelectedRequest((prev) => ({
                                        ...prev,
                                        ...data.data,
                                      }));
                                    }
                                  } catch (err) { }
                                  setShowResidentDb(true);
                                }}
                                className="p-1.5 text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 rounded-lg border border-blue-100/50 active:scale-90"
                                title="View Master Record"
                              >
                                <Database className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          <p className="font-bold text-slate-900 text-sm sm:text-base leading-snug tracking-tight uppercase">
                            {request.applicant_name ||
                              request.full_name ||
                              "NOT RECORDED"}
                          </p>
                          {request.certificate_type ===
                            "certification_same_person" && (
                              <div className="flex items-center gap-2 bg-blue-50 px-3 py-1.5 rounded-xl border border-blue-100 shadow-sm mt-2 w-fit">
                                <span className="text-[9px] font-black text-blue-400 uppercase tracking-widest border-r border-blue-200 pr-2">
                                  AKA / SECOND NAME
                                </span>
                                <span className="font-black text-blue-700 uppercase text-sm tracking-tight">
                                  {(() => {
                                    // Check alias_name column first
                                    if (request.alias_name) {
                                      return request.alias_name;
                                    }
                                    // Fallback to details JSON
                                    try {
                                      const d =
                                        typeof request.details === "string"
                                          ? JSON.parse(request.details || "{}")
                                          : request.details || {};
                                      return (
                                        d.alias_name ||
                                        d.aliasName ||
                                        d.fullName2 ||
                                        d.name_2 ||
                                        d.name2 ||
                                        "NOT RECORDED"
                                      );
                                    } catch (e) {
                                      return "NOT RECORDED";
                                    }
                                  })()}
                                </span>
                              </div>
                            )}
                        </div>
                      )}

                      {/* Key fields row */}
                      <div className="grid grid-cols-2 gap-x-4 gap-y-4 pt-4 border-t border-slate-100">
                        <div>
                          <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                            Date of Birth
                          </p>
                          {isEditing ? (
                            <input
                              type="date"
                              name="date_of_birth"
                              value={editFormData.date_of_birth}
                              onChange={handleInputChange}
                              className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#03254c] font-semibold text-gray-900 text-xs"
                            />
                          ) : (
                            <p className="font-semibold text-slate-800 text-xs sm:text-sm font-sans">
                              {request.date_of_birth ||
                                (request.residents?.date_of_birth
                                  ? new Date(request.residents.date_of_birth)
                                    .toISOString()
                                    .split("T")[0]
                                  : "NOT RECORDED")}
                            </p>
                          )}
                        </div>
                        <div>
                          <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                            Civil Status
                          </p>
                          {isEditing ? (
                            <select
                              name="civil_status"
                              value={editFormData.civil_status}
                              onChange={handleInputChange}
                              className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#03254c] font-bold text-gray-900 uppercase text-xs"
                            >
                              <option value="SINGLE">SINGLE</option>
                              <option value="MARRIED">MARRIED</option>
                              <option value="WIDOWED">WIDOWED</option>
                              <option value="SEPARATED">SEPARATED</option>
                            </select>
                          ) : (
                            <p className="font-semibold text-slate-800 text-xs sm:text-sm uppercase">
                              {request.civil_status || "NOT RECORDED"}
                            </p>
                          )}
                        </div>
                        <div>
                          <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                            Age / Sex
                          </p>
                          {isEditing ? (
                            <div className="flex gap-2">
                              <input
                                type="number"
                                name="age"
                                value={editFormData.age || ""}
                                onChange={handleInputChange}
                                placeholder="Age"
                                className="w-20 px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#03254c] font-bold text-gray-900 text-xs"
                              />
                              <select
                                name="sex"
                                value={editFormData.sex || ""}
                                onChange={handleInputChange}
                                className="flex-1 px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#03254c] font-bold text-gray-900 uppercase text-xs"
                              >
                                <option value="">SELECT</option>
                                <option value="MALE">MALE</option>
                                <option value="FEMALE">FEMALE</option>
                              </select>
                            </div>
                          ) : (
                            <p className="font-semibold text-slate-800 text-xs sm:text-sm uppercase">
                              {displayAge || "-"} / {request.sex || "-"}
                            </p>
                          )}
                        </div>
                        <div>
                          <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                            Contact No.
                          </p>
                          <div className="flex items-center gap-2">
                            <p className="font-semibold text-slate-800 text-xs sm:text-sm font-sans tracking-tight">
                              {request.contact_number || "NOT RECORDED"}
                            </p>
                          </div>
                        </div>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                          Place of Birth
                        </p>
                        {isEditing ? (
                          <input
                            type="text"
                            name="place_of_birth"
                            value={editFormData.place_of_birth}
                            onChange={handleInputChange}
                            className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#03254c] font-bold text-gray-900 uppercase text-xs"
                          />
                        ) : (
                          <p className="font-semibold text-slate-800 text-xs sm:text-sm uppercase">
                            {request.place_of_birth || "NOT RECORDED"}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* RIGHT COLUMN */}
                    <div className="space-y-4 md:border-l md:border-slate-100 md:pl-6">
                      <div>
                        <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                          Residential Address
                        </p>
                        {isEditing ? (
                          <textarea
                            name="address"
                            value={editFormData.address}
                            onChange={handleInputChange}
                            className="w-full min-h-[5.5rem] px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#03254c] font-bold text-gray-900 uppercase text-xs leading-relaxed resize-y"
                            rows={4}
                          />
                        ) : (
                          <p className="font-medium text-slate-800 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words">
                            {resolveRequestResidentialAddress(request) || "NOT RECORDED"}
                          </p>
                        )}
                      </div>

                      <div>
                        <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                          Email Address
                        </p>
                        {isEditing ? (
                          <input
                            type="email"
                            name="email"
                            value={editFormData.email || ""}
                            onChange={handleInputChange}
                            className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#03254c] font-semibold text-gray-900 text-xs normal-case"
                          />
                        ) : (
                          <p className="font-semibold text-slate-800 text-xs sm:text-sm font-sans tracking-tight normal-case">
                            {request.email || "NOT RECORDED"}
                          </p>
                        )}
                      </div>

                      {request.certificate_type === "first_time_job_seeker" && (
                        <div>
                          <p className="text-[11px] text-slate-400 uppercase font-bold tracking-wider mb-1.5">
                            Resident Since (Year)
                          </p>
                          {isEditing ? (
                            <select
                              name="resident_since_year"
                              value={editFormData.resident_since_year || ""}
                              onChange={handleInputChange}
                              className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 font-extrabold text-gray-900 text-sm"
                            >
                              <option value="">Select year</option>
                              {buildResidentSinceYearOptions(
                                editFormData.resident_since_year,
                              ).map((year) => (
                                <option key={year} value={String(year)}>
                                  {year}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <p className="font-semibold text-slate-800 text-xs sm:text-sm">
                              {resolveResidentSinceYearFromRequest(request) ||
                                "NOT RECORDED"}
                            </p>
                          )}
                          <p className="text-[10px] text-slate-400 mt-1">
                            Shown on certificate after the address (since YYYY).
                          </p>
                        </div>
                      )}

                      {[
                        "barangay_clearance",
                        "first_time_job_seeker",
                        "certificate_of_indigency",
                        "barangay_residency",
                      ].includes(request.certificate_type) && (
                          <div>
                            <p className="text-[11px] text-slate-400 uppercase font-bold tracking-wider mb-1.5">
                              Purpose of Request
                            </p>
                            {isEditing ? (
                              <>
                                <textarea
                                  name="purpose"
                                  value={editFormData.purpose}
                                  onChange={handleInputChange}
                                  className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 font-bold text-gray-900 uppercase text-xs sm:text-sm mb-2 transition-all resize-none"
                                  rows="3"
                                  placeholder="ENTER PURPOSE HERE..."
                                />
                                {request.certificate_type === "first_time_job_seeker" ? (
                                  <div className="grid grid-cols-1 gap-2">
                                    <select
                                      onChange={handlePurposeSelect}
                                      className="w-full text-[11px] p-2 bg-white border border-gray-200 rounded-lg font-black text-emerald-600 focus:ring-2 focus:ring-emerald-500 shadow-sm outline-none cursor-pointer uppercase"
                                    >
                                      <option value="">-- SELECT FIRST TIME JOB SEEKER REQUIREMENT (RA 11261) --</option>
                                      {FIRST_TIME_JOB_SEEKER_PURPOSES.map((p, i) => (
                                        <option key={i} value={p}>
                                          {p}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                ) : request.certificate_type === "barangay_clearance" ? (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    <select
                                      onChange={handlePurposeSelect}
                                      className="w-full text-[11px] p-2 bg-white border border-gray-200 rounded-lg font-black text-blue-600 focus:ring-2 focus:ring-blue-500 shadow-sm outline-none cursor-pointer uppercase"
                                    >
                                      <option value="">-- MAIN PURPOSE --</option>
                                      {BARANGAY_CLEARANCE_MAIN_PURPOSES.map((p) => (
                                        <option key={p} value={p}>
                                          {p}
                                        </option>
                                      ))}
                                    </select>
                                    <select
                                      onChange={handlePurposeSelect}
                                      className="w-full text-[11px] p-2 bg-white border border-sky-200 rounded-lg font-black text-sky-700 focus:ring-2 focus:ring-sky-500 shadow-sm outline-none cursor-pointer uppercase"
                                    >
                                      <option value="">-- SUB CATEGORY (UTILITY / MERALCO) --</option>
                                      {BARANGAY_CLEARANCE_UTILITY_SUB.map((p) => (
                                        <option key={p} value={p}>
                                          {p}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                ) : (
                                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                    <select
                                      onChange={handlePurposeSelect}
                                      className="w-full text-[11px] p-2 bg-white border border-gray-200 rounded-lg font-black text-blue-600 focus:ring-2 focus:ring-blue-500 shadow-sm outline-none cursor-pointer uppercase"
                                    >
                                      <option value="">-- PURPOSE 1 --</option>
                                      {PURPOSE_LIST_1.map((p, i) => (
                                        <option key={i} value={p}>
                                          {p}
                                        </option>
                                      ))}
                                    </select>
                                    <select
                                      onChange={handlePurposeSelect}
                                      className="w-full text-[11px] p-2 bg-white border border-gray-200 rounded-lg font-black text-indigo-600 focus:ring-2 focus:ring-indigo-500 shadow-sm outline-none cursor-pointer uppercase"
                                    >
                                      <option value="">-- PURPOSE 2 --</option>
                                      {PURPOSE_LIST_2.map((p, i) => (
                                        <option key={i} value={p}>
                                          {p}
                                        </option>
                                      ))}
                                    </select>
                                    <select
                                      onChange={handlePurposeSelect}
                                      className="w-full text-[11px] p-2 bg-white border border-gray-200 rounded-lg font-black text-emerald-600 focus:ring-2 focus:ring-emerald-500 shadow-sm outline-none cursor-pointer uppercase"
                                    >
                                      <option value="">-- PURPOSE 3 --</option>
                                      {PURPOSE_LIST_3.map((p, i) => (
                                        <option key={i} value={p}>
                                          {p}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                )}
                              </>
                            ) : (
                              <div className="bg-slate-50 p-3 sm:p-3.5 rounded-lg border border-slate-100">
                                <p className="font-semibold text-slate-800 text-xs sm:text-sm uppercase leading-relaxed whitespace-pre-wrap">
                                  {request.purpose || "NOT SPECIFIED"}
                                </p>
                              </div>
                            )}
                          </div>
                        )}
                    </div>
                  </div>
                </div>
              )}

              {request.certificate_type === "barangay_cohabitation" && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 mt-3">
                  <div className="flex items-center gap-2 mb-3">
                    <div className="w-6 h-6 rounded-full bg-rose-50 text-rose-500 flex items-center justify-center">
                      <Heart className="w-3.5 h-3.5 fill-rose-500" />
                    </div>
                    <h3 className="text-xs font-semibold text-slate-900">Partner Information</h3>
                  </div>
                  {isEditing ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3.5 sm:gap-4">
                      <div className="col-span-1 sm:col-span-2">
                        <p className="text-[10px] text-slate-400 uppercase font-semibold tracking-wide mb-1.5">
                          Partner Full Name
                        </p>
                        <input
                          type="text"
                          name="partner_full_name"
                          value={editFormData.partner_full_name}
                          onChange={handleInputChange}
                          className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 font-bold text-gray-900 uppercase text-xs sm:text-sm"
                        />
                      </div>
                      <div className="col-span-1">
                        <p className="text-[10px] text-slate-400 uppercase font-semibold tracking-wide mb-1.5">
                          Date of Birth
                        </p>
                        <input
                          type="date"
                          name="partner_date_of_birth"
                          value={
                            editFormData.partner_date_of_birth
                              ? new Date(editFormData.partner_date_of_birth)
                                .toISOString()
                                .split("T")[0]
                              : ""
                          }
                          onChange={handleInputChange}
                          className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 font-bold text-gray-900 text-xs sm:text-sm"
                        />
                      </div>
                      <div className="col-span-1">
                        <p className="text-[10px] text-slate-400 uppercase font-semibold tracking-wide mb-1.5">
                          Sex
                        </p>
                        <select
                          name="partner_sex"
                          value={editFormData.partner_sex}
                          onChange={handleInputChange}
                          className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 font-bold text-gray-900 uppercase text-xs sm:text-sm"
                        >
                          <option value="">SELECT...</option>
                          <option value="MALE">MALE</option>
                          <option value="FEMALE">FEMALE</option>
                        </select>
                      </div>
                      <div className="col-span-1 sm:col-span-2">
                        <p className="text-[10px] text-slate-400 uppercase font-semibold tracking-wide mb-1.5">
                          Shared Address
                        </p>
                        <input
                          type="text"
                          name="address"
                          value={editFormData.address}
                          onChange={handleInputChange}
                          className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 font-bold text-gray-900 uppercase text-xs sm:text-sm"
                        />
                      </div>
                      <div className="col-span-1">
                        <p className="text-[10px] text-slate-400 uppercase font-semibold tracking-wide mb-1.5">
                          Years Living Together
                        </p>
                        <input
                          type="number"
                          name="living_together_years"
                          value={editFormData.living_together_years}
                          onChange={handleInputChange}
                          className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg font-bold text-gray-900 text-xs sm:text-sm"
                        />
                      </div>
                      <div className="col-span-1">
                        <p className="text-[10px] text-slate-400 uppercase font-semibold tracking-wide mb-1.5">
                          Months
                        </p>
                        <input
                          type="number"
                          name="living_together_months"
                          value={editFormData.living_together_months}
                          onChange={handleInputChange}
                          className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg font-bold text-gray-900 text-xs sm:text-sm"
                        />
                      </div>
                      <div className="col-span-1 sm:col-span-2">
                        <p className="text-[10px] text-slate-400 uppercase font-semibold tracking-wide mb-1.5">
                          No. of Children
                        </p>
                        <input
                          type="number"
                          name="no_of_children"
                          value={editFormData.no_of_children}
                          onChange={handleInputChange}
                          className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg font-bold text-gray-900 text-xs sm:text-sm"
                        />
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                        <div className="sm:col-span-2">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                            Partner Name
                          </p>
                          <p className="text-xs font-semibold text-slate-900 uppercase mt-0.5 leading-snug">
                            {request.partner_full_name || "—"}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                            Date of Birth
                          </p>
                          <p className="text-xs font-semibold text-slate-800 mt-0.5">
                            {request.partner_date_of_birth || "—"}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                            Age / Sex
                          </p>
                          <p className="text-xs font-semibold text-slate-800 mt-0.5 uppercase">
                            {(calculateAge(request.partner_date_of_birth) ||
                              request.partner_age ||
                              "—") +
                              " / " +
                              (request.partner_sex || "—")}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3 pt-3 border-t border-slate-100">
                        <div className="col-span-2">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                            Partner Place of Birth
                          </p>
                          <p className="text-xs font-semibold text-slate-800 mt-0.5 uppercase leading-snug">
                            {request.partner_place_of_birth || request.details?.partnerPlaceOfBirth || "Not recorded"}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                            Partnership Length
                          </p>
                          <p className="text-xs font-semibold text-slate-800 mt-0.5 uppercase">
                            {request.living_together_years || "0"} YRS, {request.living_together_months || "0"} MOS
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                            No. of Children
                          </p>
                          <p className="text-xs font-semibold text-slate-800 mt-0.5">
                            {request.no_of_children ?? 0}
                          </p>
                        </div>
                      </div>

                      {/* Address Verification Block — Clean 3-column layout */}
                      <div className="mt-3 pt-3 border-t border-slate-100">
                        <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-3">
                          <div className="flex items-center gap-1.5 mb-2.5">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                            <p className="text-[10px] font-semibold text-amber-900 uppercase tracking-wide">
                              Address Verification — Staff Review Required
                            </p>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                            <div className="bg-white rounded-xl p-2.5 border border-slate-200/80">
                              <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">
                                Requestor Address on File
                              </p>
                              <p className="text-xs font-semibold text-slate-800 uppercase mt-0.5 leading-snug">
                                {request.residents?.residential_address || "Not recorded"}
                              </p>
                            </div>
                            <div className="bg-white rounded-xl p-2.5 border border-slate-200/80">
                              <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">
                                Partner Address on File
                              </p>
                              <p className="text-xs font-semibold text-slate-800 uppercase mt-0.5 leading-snug">
                                {request.partner_residential_address || request.details?.partnerResidentialAddress || request.partner_residential_address_injected || "Not recorded"}
                              </p>
                            </div>
                            <div className="bg-blue-50/40 rounded-xl p-2.5 border border-blue-200">
                              <p className="text-[10px] font-semibold text-blue-600 uppercase tracking-wide flex items-center gap-1">
                                <MapPin className="w-3 h-3 text-blue-600 shrink-0" />
                                New Address Submitted
                              </p>
                              <p className="text-xs font-semibold text-blue-950 uppercase mt-0.5 leading-snug">
                                {request.details?.currentAddress || request.address || "Not provided"}
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {(isBusinessPermit || request.certificate_type === "business_closure") && !isEditing && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5">
                  <div className="flex items-center gap-2 mb-3">
                    <div className="w-6 h-6 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
                      <Store className="w-3.5 h-3.5" />
                    </div>
                    <h3 className="text-xs font-semibold text-slate-900">
                      {request.certificate_type === "business_closure" ? "Business Closure Details" : "Business Details"}
                    </h3>
                    <span className="ml-auto text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-100">
                      {request.certificate_type === "business_closure"
                        ? "Closure"
                        : additionalDetails?.clearanceType === "renewal"
                          ? "Renewal"
                          : "New Clearance"}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Business Name</p>
                      <p className="text-xs font-semibold text-slate-900 uppercase mt-0.5 leading-snug">
                        {additionalDetails?.businessName || "—"}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Nature of Business</p>
                      <p className="text-xs font-semibold text-slate-800 uppercase mt-0.5 leading-snug">
                        {additionalDetails?.natureOfBusiness || "—"}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Business Address</p>
                      <p className="text-xs font-semibold text-slate-800 uppercase mt-0.5 leading-snug">
                        {additionalDetails?.businessAddress || "—"}
                      </p>
                    </div>
                    {request.certificate_type === "business_closure" ? (
                      <>
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Effective Closure Date</p>
                          <p className="text-xs font-semibold text-slate-800 mt-0.5 leading-snug">
                            {additionalDetails?.closureDate || "—"}
                          </p>
                        </div>
                        <div className="sm:col-span-2">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Reason for Closure</p>
                          <p className="text-xs font-semibold text-slate-800 mt-0.5 leading-snug">
                            {additionalDetails?.closureReason || "—"}
                          </p>
                        </div>
                      </>
                    ) : (
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Contact Person</p>
                        <p className="text-xs font-semibold text-slate-800 uppercase mt-0.5 leading-snug">
                          {additionalDetails?.contactPerson || "—"}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {request.certificate_type === "libreng_gamot" && !isEditing && (
                <div className="bg-white rounded-2xl border border-emerald-200 shadow-sm p-3.5">
                  <div className="flex items-center gap-2 mb-3">
                    <div className="w-6 h-6 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center text-xs font-bold">
                      Rx
                    </div>
                    <h3 className="text-xs font-semibold text-slate-900">
                      Libreng Gamot — Requested Medicines
                    </h3>
                  </div>
                  {Array.isArray(additionalDetails?.medicines) &&
                    additionalDetails.medicines.length > 0 ? (
                    <div className="divide-y divide-slate-100 border border-slate-100 rounded-xl overflow-hidden">
                      {additionalDetails.medicines.map((med, idx) => (
                        <div
                          key={`${med.name}-${idx}`}
                          className="flex items-center justify-between px-3 py-2 text-xs bg-slate-50/50"
                        >
                          <span className="font-semibold text-slate-800">
                            {idx + 1}. {med.name}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-bold">
                            Qty: {med.quantity}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">
                      {request.purpose || "No medicine items recorded."}
                    </p>
                  )}
                </div>
              )}

              {request.certificate_type === "libreng_gamot" && isEditing && (
                <div className="bg-white rounded-2xl border border-emerald-200 shadow-sm p-3.5">
                  <div className="flex items-center gap-2 mb-3">
                    <div className="w-6 h-6 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center text-xs font-bold">
                      Rx
                    </div>
                    <h3 className="text-xs font-semibold text-slate-900">
                      Edit Libreng Gamot — Requested Medicines
                    </h3>
                  </div>
                  <div className="grid grid-cols-12 gap-2 text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1.5 px-1">
                    <div className="col-span-8">Medicine</div>
                    <div className="col-span-4">Quantity</div>
                  </div>
                  <div className="space-y-2">
                    {(editFormData.medicines || []).map((row, idx) => {
                      const options =
                        row.name &&
                        !DEFAULT_LIBRENG_GAMOT_MEDICINES.includes(row.name)
                          ? [row.name, ...DEFAULT_LIBRENG_GAMOT_MEDICINES]
                          : DEFAULT_LIBRENG_GAMOT_MEDICINES;
                      return (
                        <div
                          key={row.slot || idx}
                          className="grid grid-cols-12 gap-2 items-center"
                        >
                          <div className="col-span-8">
                            <select
                              value={row.name || ""}
                              onChange={(e) => {
                                const val = e.target.value;
                                setEditFormData((prev) => ({
                                  ...prev,
                                  medicines: (prev.medicines || []).map(
                                    (m, i) =>
                                      i === idx
                                        ? {
                                            ...m,
                                            name: val,
                                            quantity: val
                                              ? m.quantity || "1"
                                              : "",
                                          }
                                        : m,
                                  ),
                                }));
                              }}
                              className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs font-semibold bg-white focus:ring-2 focus:ring-emerald-500"
                            >
                              <option value="">
                                -- Medicine {idx + 1} --
                              </option>
                              {options.map((med) => (
                                <option key={med} value={med}>
                                  {med}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="col-span-4">
                            <input
                              type="number"
                              min="1"
                              max="999"
                              value={row.quantity || ""}
                              disabled={!row.name}
                              onChange={(e) => {
                                const val = e.target.value.replace(
                                  /[^0-9]/g,
                                  "",
                                );
                                setEditFormData((prev) => ({
                                  ...prev,
                                  medicines: (prev.medicines || []).map(
                                    (m, i) =>
                                      i === idx ? { ...m, quantity: val } : m,
                                  ),
                                }));
                              }}
                              placeholder="Qty"
                              className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs font-bold text-center disabled:bg-gray-100 disabled:text-gray-400 focus:ring-2 focus:ring-emerald-500"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {request.certificate_type === "business_closure" && isEditing && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5">
                  <div className="flex items-center gap-2 mb-3">
                    <div className="w-6 h-6 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
                      <Store className="w-3.5 h-3.5" />
                    </div>
                    <h3 className="text-xs font-semibold text-slate-900">
                      Edit Business Closure Details
                    </h3>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
                        Business Name
                      </label>
                      <input
                        type="text"
                        value={editFormData.businessName || ""}
                        onChange={(e) =>
                          setEditFormData((prev) => ({
                            ...prev,
                            businessName: e.target.value,
                          }))
                        }
                        className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs font-bold uppercase focus:ring-2 focus:ring-[#03254c]"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
                        Nature of Business
                      </label>
                      <input
                        type="text"
                        value={editFormData.natureOfBusiness || ""}
                        onChange={(e) =>
                          setEditFormData((prev) => ({
                            ...prev,
                            natureOfBusiness: e.target.value,
                          }))
                        }
                        className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs font-bold uppercase focus:ring-2 focus:ring-[#03254c]"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
                        Business Address
                      </label>
                      <input
                        type="text"
                        value={editFormData.businessAddress || ""}
                        onChange={(e) =>
                          setEditFormData((prev) => ({
                            ...prev,
                            businessAddress: e.target.value,
                          }))
                        }
                        className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs font-bold uppercase focus:ring-2 focus:ring-[#03254c]"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
                        Effective Closure Date
                      </label>
                      <input
                        type="date"
                        value={editFormData.closureDate || ""}
                        onChange={(e) =>
                          setEditFormData((prev) => ({
                            ...prev,
                            closureDate: e.target.value,
                          }))
                        }
                        className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs font-semibold focus:ring-2 focus:ring-[#03254c]"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
                        Reason for Closure
                      </label>
                      <textarea
                        rows={2}
                        value={editFormData.closureReason || ""}
                        onChange={(e) =>
                          setEditFormData((prev) => ({
                            ...prev,
                            closureReason: e.target.value,
                          }))
                        }
                        className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs font-semibold focus:ring-2 focus:ring-[#03254c]"
                      />
                    </div>
                  </div>
                </div>
              )}

              {String(request.certificate_type || "").toLowerCase() === "barangay_residency" && (
                <ResidencyPhotoPanel
                  request={request}
                  additionalDetails={additionalDetails}
                  canEditPhoto={String(request.status || "").toLowerCase() === "staff_review"}
                  onSavePhoto={async (dataUrl) => {
                    const prevDetails = parseRequestDetails(request);
                    const nextDetails = {
                      ...prevDetails,
                      resident_photo: dataUrl || null,
                    };
                    const ok = await onUpdate(request.id, { details: nextDetails });
                    if (ok) {
                      toast.success(
                        dataUrl ? "Resident photo saved" : "Resident photo removed",
                      );
                    }
                  }}
                />
              )}

              {/* Purpose & Timeline */}
              {!["oic_review", "ready", "ready_for_pickup"].includes(
                request.status,
              ) && (
                  <div
                    className={`grid gap-4 ${isMedicoLegal ? "grid-cols-1" : "grid-cols-1 md:grid-cols-2"}`}
                  >
                    {isBusinessPermit &&
                      (request.status === "physical_inspection" ||
                        request.status === "secretary_approval") && (
                        <div className="col-span-full">
                          <div className="bg-amber-600 px-4 py-3 rounded-t-2xl flex items-center justify-between">
                            <div className="flex items-center gap-3">
                              <div className="p-1.5 bg-white/20 rounded-lg">
                                <ClipboardCheck className="w-4 h-4 text-white" />
                              </div>
                              <div>
                                <h3 className="text-white font-black uppercase tracking-widest text-xs">
                                  Physical Inspection Report
                                </h3>
                                <p className="text-white/70 text-[10px] font-bold uppercase">
                                  {isFinanceReview
                                    ? "Review the inspection result"
                                    : "Record findings from internal committee visit"}
                                </p>
                              </div>
                            </div>
                            {!isFinanceReview && (
                              <button
                                onClick={() => handleSaveInspectionResults(false)}
                                disabled={isUpdatingInspection}
                                className="bg-white/10 hover:bg-white/20 text-white px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all border border-white/20"
                              >
                                {isUpdatingInspection
                                  ? "Saving..."
                                  : "Save Draft Findings"}
                              </button>
                            )}
                          </div>
                          <div className={`bg-white rounded-b-2xl border-x border-b border-gray-100 shadow-xl p-4 ${isFinanceReview ? "pointer-events-none select-none" : ""}`}>
                            <div className="overflow-x-auto">
                              <table className="w-full text-left border-collapse">
                                <thead>
                                  <tr className="border-b border-gray-100">
                                    <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest px-2 w-[180px]">
                                      Areas
                                    </th>
                                    <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest px-2">
                                      Findings & Recommendations
                                    </th>
                                    <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest px-2 w-[170px]">
                                      Date of Inspection
                                    </th>
                                    <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest px-2">
                                      Remarks
                                    </th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-50">
                                  {Object.keys(inspectionData.areas).map(
                                    (area) => (
                                      <tr
                                        key={area}
                                        className="group hover:bg-gray-50/50 transition-colors"
                                      >
                                        <td className="py-4 px-2">
                                          <p className="text-[11px] font-black text-gray-700 uppercase leading-none">
                                            {area}
                                          </p>
                                        </td>
                                        <td className="py-3 px-2">
                                          <select
                                            className={`w-full bg-white border border-gray-200 rounded-lg py-2 px-3 text-xs font-bold focus:ring-2 focus:ring-amber-500 transition-all ${["PASSED", "YES"].includes(
                                              inspectionData.areas[area].findings,
                                            )
                                              ? "text-emerald-700"
                                              : ["FAILED", "NO"].includes(
                                                inspectionData.areas[area].findings,
                                              )
                                                ? "text-red-700"
                                                : inspectionData.areas[area].findings ===
                                                  "NOT APPLICABLE"
                                                  ? "text-blue-700"
                                                  : "text-gray-500"
                                              }`}
                                            value={
                                              inspectionData.areas[area].findings || ""
                                            }
                                            onChange={(e) =>
                                              handleInspectionChange(
                                                area,
                                                "findings",
                                                e.target.value,
                                              )
                                            }
                                          >
                                            <option value="">Select</option>
                                            {area?.trim().toUpperCase() === "BUILDING PERMIT" ? (
                                              <>
                                                <option value="YES">YES</option>
                                                <option value="NO">NO</option>
                                                <option value="NOT APPLICABLE">NOT APPLICABLE</option>
                                              </>
                                            ) : (
                                              <>
                                                <option value="PASSED">PASSED</option>
                                                <option value="FAILED">FAILED</option>
                                              </>
                                            )}
                                          </select>
                                        </td>
                                        <td className="py-3 px-2">
                                          <input
                                            type="date"
                                            className="w-full bg-white border border-gray-200 rounded-lg py-2 px-3 text-xs font-semibold focus:ring-2 focus:ring-amber-500 font-bold"
                                            value={
                                              inspectionData.areas[area].date
                                            }
                                            onChange={(e) =>
                                              handleInspectionChange(
                                                area,
                                                "date",
                                                e.target.value,
                                              )
                                            }
                                          />
                                        </td>
                                        <td className="py-3 px-2">
                                          <input
                                            type="text"
                                            required={
                                              inspectionData.areas[area].findings === "FAILED"
                                            }
                                            className={`w-full bg-white border rounded-lg py-2 px-3 text-xs font-semibold focus:ring-2 focus:ring-amber-500 font-bold ${inspectionData.areas[area].findings === "FAILED" &&
                                              !String(inspectionData.areas[area].remarks || "").trim()
                                              ? "border-red-400 placeholder:text-red-400"
                                              : "border-gray-200"
                                              }`}
                                            value={
                                              inspectionData.areas[area].remarks
                                            }
                                            onChange={(e) =>
                                              handleInspectionChange(
                                                area,
                                                "remarks",
                                                e.target.value,
                                              )
                                            }
                                            placeholder={
                                              inspectionData.areas[area].findings === "FAILED"
                                                ? "Remarks required"
                                                : "Add remarks..."
                                            }
                                          />
                                        </td>
                                      </tr>
                                    ),
                                  )}
                                </tbody>
                              </table>
                            </div>

                            <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4 py-4 border-y border-gray-100">
                              <div>
                                <p className="text-[11px] text-gray-400 uppercase font-semibold tracking-wide mb-1.5">
                                  Date and Time of Visit
                                </p>
                                <input
                                  type="datetime-local"
                                  className="w-full bg-white border border-gray-200 rounded-xl py-3 px-4 text-sm font-black text-gray-900 focus:ring-2 focus:ring-amber-500 shadow-sm"
                                  value={inspectionData.visitDateTime}
                                  onChange={(e) =>
                                    handleInspectionMetaChange(
                                      "visitDateTime",
                                      e.target.value,
                                    )
                                  }
                                />
                              </div>
                              <div>
                                <p className="text-[11px] text-gray-400 uppercase font-semibold tracking-wide mb-1.5">
                                  Name of Owner / Representative
                                </p>
                                <input
                                  type="text"
                                  className="w-full bg-white border border-gray-200 rounded-xl py-3 px-4 text-sm font-black text-gray-900 uppercase focus:ring-2 focus:ring-amber-500 shadow-sm"
                                  value={inspectionData.ownerRepresentative}
                                  onChange={(e) =>
                                    handleInspectionMetaChange(
                                      "ownerRepresentative",
                                      e.target.value,
                                    )
                                  }
                                  placeholder="Name of person met during visit"
                                />
                              </div>
                            </div>

                            <div className="mt-4 pt-3">
                              <h4 className="text-[11px] font-black text-gray-900 uppercase tracking-widest mb-3 flex items-center gap-2">
                                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                                Recommending Approval
                              </h4>
                              <div className="overflow-x-auto">
                                <table className="w-full text-left border-collapse">
                                  <thead>
                                    <tr className="border-b border-gray-100">
                                      <th className="py-3 text-[9px] font-black text-gray-400 uppercase tracking-widest px-2">
                                        Committee
                                      </th>
                                      <th className="py-3 text-[9px] font-black text-gray-400 uppercase tracking-widest px-2">
                                        Name of Signatory
                                      </th>
                                      <th className="py-3 text-[9px] font-black text-gray-400 uppercase tracking-widest px-2 w-[150px]">
                                        Date
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-gray-50 text-[11px]">
                                    {Object.keys(
                                      inspectionData.recommendations,
                                    ).map((comm) => (
                                      <tr
                                        key={comm}
                                        className="hover:bg-gray-50/50"
                                      >
                                        <td className="py-3 px-2 font-bold text-gray-700">
                                          {comm}
                                        </td>
                                        <td className="py-2 px-2">
                                          <select
                                            className="w-full bg-white border border-gray-200 rounded-lg py-2 px-3 focus:ring-2 focus:ring-emerald-500 font-bold uppercase transition-all"
                                            value={
                                              inspectionData.recommendations[comm]
                                                .name || ""
                                            }
                                            onChange={(e) =>
                                              handleRecommendationChange(
                                                comm,
                                                "name",
                                                e.target.value,
                                              )
                                            }
                                          >
                                            <option value="">Select kagawad</option>
                                            {konsehalList.map((name) => (
                                              <option key={name} value={name}>
                                                {name}
                                              </option>
                                            ))}
                                            {inspectionData.recommendations[comm].name &&
                                              !konsehalList.includes(
                                                inspectionData.recommendations[comm].name,
                                              ) && (
                                                <option
                                                  value={
                                                    inspectionData.recommendations[comm].name
                                                  }
                                                >
                                                  {inspectionData.recommendations[comm].name}
                                                </option>
                                              )}
                                          </select>
                                        </td>
                                        <td className="py-2 px-2">
                                          <input
                                            type="date"
                                            className="w-full bg-white border border-gray-200 rounded-lg py-2 px-3 focus:ring-2 focus:ring-emerald-500 font-bold"
                                            value={
                                              inspectionData.recommendations[comm]
                                                .date
                                            }
                                            onChange={(e) =>
                                              handleRecommendationChange(
                                                comm,
                                                "date",
                                                e.target.value,
                                              )
                                            }
                                          />
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </div>
                        </div>
                      )}

                    {isGuardianship && (
                      <div className="bg-white rounded-xl p-4 border border-gray-100 shadow-sm flex flex-col">
                        <div className="border-l-4 border-blue-500 pl-3 mb-3">
                          <h3 className="font-black text-gray-900 flex items-center gap-2 text-[11px] uppercase tracking-[0.2em]">
                            <User className="w-4 h-4 text-blue-500" />
                            Guardian Information
                          </h3>
                        </div>
                        <div className="space-y-3 flex-1">
                          {isEditing ? (
                            <>
                              <div>
                                <p className="text-[11px] text-gray-400 uppercase font-semibold tracking-wide mb-1.5">
                                  Guardian's Full Name
                                </p>
                                <input
                                  type="text"
                                  name="guardian_name"
                                  value={editFormData.guardian_name}
                                  onChange={handleInputChange}
                                  className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 font-extrabold text-gray-900 uppercase text-sm"
                                />
                              </div>
                              <div>
                                <p className="text-[11px] text-gray-400 uppercase font-semibold tracking-wide mb-1.5">
                                  Relationship
                                </p>
                                <select
                                  name="guardian_relationship"
                                  value={editFormData.guardian_relationship}
                                  onChange={handleInputChange}
                                  className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 font-extrabold text-gray-900 uppercase text-sm select-none"
                                >
                                  <option value="">SELECT...</option>
                                  <option value="CHILD">CHILD</option>
                                  <option value="GRANDCHILD">GRANDCHILD</option>
                                  <option value="NEPHEW/NIECE">NEPHEW/NIECE</option>
                                  <option value="SIBLING">SIBLING</option>
                                  <option value="PARENT">PARENT</option>
                                  <option value="SPOUSE">SPOUSE</option>
                                  <option value="WARD">WARD</option>
                                  <option value="OTHER RELATIVE">OTHER RELATIVE</option>
                                  <option value="GRANDPARENT">GRANDPARENT</option>
                                  <option value="AUNT/UNCLE">AUNT/UNCLE</option>
                                  <option value="COUSIN">COUSIN</option>
                                  <option value="STEP-PARENT">STEP-PARENT</option>
                                  <option value="LEGAL GUARDIAN">
                                    LEGAL GUARDIAN
                                  </option>
                                  <option value="OTHER">OTHER</option>
                                </select>
                              </div>
                            </>
                          ) : (
                            <>
                              <div>
                                <p className="text-[11px] text-gray-400 uppercase font-semibold tracking-wide mb-1">
                                  Guardian Name
                                </p>
                                <p className="font-extrabold text-gray-900 uppercase text-[15px] tracking-tight">
                                  {request.guardian_name || request.details?.guardian_name || "NOT SPECIFIED"}
                                </p>
                                {(request.details?.guardian_resident_id || request.guardian_resident_id) && (
                                  <span className="inline-flex items-center gap-1 mt-1.5 px-2 py-0.5 rounded-full text-[9px] font-black bg-green-100 text-green-700 border border-green-200 uppercase tracking-widest">
                                    <CheckCircle className="w-3 h-3" />
                                    Verified Resident
                                  </span>
                                )}
                              </div>
                              {(request.details?.guardian_resident_address || request.details?.guardian_resident_age || request.details?.guardian_resident_sex) && (
                                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-gray-100">
                                  {request.details?.guardian_resident_age && (
                                    <div>
                                      <p className="text-[9px] text-gray-400 uppercase font-bold tracking-widest mb-0.5">Age</p>
                                      <p className="text-sm font-bold text-gray-700">{request.details.guardian_resident_age}</p>
                                    </div>
                                  )}
                                  {request.details?.guardian_resident_sex && (
                                    <div>
                                      <p className="text-[9px] text-gray-400 uppercase font-bold tracking-widest mb-0.5">Sex</p>
                                      <p className="text-sm font-bold text-gray-700 uppercase">{request.details.guardian_resident_sex}</p>
                                    </div>
                                  )}
                                  {request.details?.guardian_resident_address && (
                                    <div className="col-span-2">
                                      <p className="text-[9px] text-gray-400 uppercase font-bold tracking-widest mb-0.5">Address</p>
                                      <p className="text-sm font-semibold text-gray-700">{request.details.guardian_resident_address}</p>
                                    </div>
                                  )}
                                </div>
                              )}
                              <div>
                                <p className="text-[11px] text-gray-400 uppercase font-semibold tracking-wide mb-1">
                                  Relationship
                                </p>
                                <p className="font-semibold text-gray-800 text-sm uppercase">
                                  {request.guardian_relationship || request.details?.guardian_relationship ||
                                    "NOT SPECIFIED"}
                                </p>
                              </div>
                              {additionalDetails?.wardName && (
                                <div className="pt-2 border-t border-gray-100">
                                  <p className="text-[11px] text-blue-600 uppercase font-semibold tracking-wide mb-1">
                                    Person Under Guardianship (Ward / Minor)
                                  </p>
                                  <p className="font-extrabold text-gray-900 uppercase text-sm">
                                    {additionalDetails.wardName}
                                  </p>
                                  {(additionalDetails.wardAge || additionalDetails.wardSex) && (
                                    <p className="text-xs text-gray-600 font-semibold mt-0.5 uppercase">
                                      {additionalDetails.wardAge ? `Age: ${additionalDetails.wardAge}` : ""}
                                      {additionalDetails.wardAge && additionalDetails.wardSex ? " · " : ""}
                                      {additionalDetails.wardSex ? `Sex: ${additionalDetails.wardSex}` : ""}
                                    </p>
                                  )}
                                  {additionalDetails.wardAddress && (
                                    <p className="text-xs text-gray-500 mt-0.5 uppercase">
                                      {additionalDetails.wardAddress}
                                    </p>
                                  )}
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    )}

                    {request.admin_comment && (
                      <div className="bg-orange-50 rounded-xl p-4 border border-orange-100 shadow-sm">
                        <div className="flex items-center gap-2 mb-3">
                          <div className="bg-orange-100 p-1.5 rounded-lg">
                            <FileText className="w-4 h-4 text-orange-600" />
                          </div>
                          <h3 className="font-black text-orange-900 text-[11px] uppercase tracking-[0.2em]">
                            Admin Remarks
                          </h3>
                        </div>
                        <p className="text-xs text-orange-800 italic leading-relaxed font-medium">
                          "{request.admin_comment}"
                        </p>
                      </div>
                    )}
                  </div>
                )}

              {(isDeath || isMedicoLegal) && (
                <div className="bg-white rounded-xl p-4 border border-gray-100 shadow-sm mt-4">
                  <div className="flex justify-between items-center mb-3 border-l-4 border-blue-600 pl-3">
                    <h3 className="font-black text-gray-900 flex items-center gap-2 text-[11px] uppercase tracking-[0.2em]">
                      <Activity className="w-4 h-4 text-blue-500" />
                      {isMedicoLegal
                        ? "Investigation Details"
                        : "Death Certification Details"}
                    </h3>
                  </div>

                  <div className="grid gap-4 text-sm grid-cols-2 md:grid-cols-4 lg:grid-cols-5">
                    {isEditing ? (
                      <>
                        {isDeath && (
                          <>
                            <div className="col-span-1">
                              <p className="text-[11px] text-gray-400 uppercase font-semibold tracking-wide mb-1.5">
                                Date of Death
                              </p>
                              <input
                                type="date"
                                name="date_of_death"
                                value={
                                  editFormData.date_of_death
                                    ? new Date(editFormData.date_of_death)
                                      .toISOString()
                                      .split("T")[0]
                                    : ""
                                }
                                onChange={handleInputChange}
                                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg font-black uppercase text-sm"
                              />
                            </div>
                            <div className="col-span-1">
                              <p className="text-[11px] text-gray-400 uppercase font-semibold tracking-wide mb-1.5">
                                Cause of Death
                              </p>
                              <input
                                type="text"
                                name="cause_of_death"
                                value={editFormData.cause_of_death}
                                onChange={handleInputChange}
                                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg font-black uppercase text-sm"
                              />
                            </div>
                            <div className="col-span-1">
                              <p className="text-[11px] text-gray-400 uppercase font-semibold tracking-wide mb-1.5">
                                COVID-19
                              </p>
                              <select
                                name="covid_related"
                                value={
                                  editFormData.covid_related ? "true" : "false"
                                }
                                onChange={(e) =>
                                  setEditFormData((prev) => ({
                                    ...prev,
                                    covid_related: e.target.value === "true",
                                  }))
                                }
                                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg font-black uppercase text-sm"
                              >
                                <option value="false">NO / NEGATIVE</option>
                                <option value="true">YES / POSITIVE</option>
                              </select>
                            </div>
                          </>
                        )}
                        {isMedicoLegal && (
                          <>
                            <div className="col-span-1">
                              <p className="text-[11px] text-gray-400 uppercase font-semibold tracking-wide mb-1.5">
                                Date of Exam
                              </p>
                              <input
                                type="date"
                                name="date_of_examination"
                                value={
                                  editFormData.date_of_examination
                                    ? new Date(editFormData.date_of_examination)
                                      .toISOString()
                                      .split("T")[0]
                                    : ""
                                }
                                onChange={handleInputChange}
                                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg font-black uppercase text-sm"
                              />
                            </div>
                            <div className="col-span-1">
                              <p className="text-[11px] text-gray-400 uppercase font-semibold tracking-wide mb-1.5">
                                Usaping Brgy
                              </p>
                              <input
                                type="text"
                                name="usaping_barangay"
                                value={editFormData.usaping_barangay}
                                onChange={handleInputChange}
                                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg font-black uppercase text-sm"
                              />
                            </div>
                            <div className="col-span-1">
                              <p className="text-[11px] text-gray-400 uppercase font-semibold tracking-wide mb-1.5">
                                Date of Hearing
                              </p>
                              <input
                                type="date"
                                name="date_of_hearing"
                                value={
                                  editFormData.date_of_hearing
                                    ? new Date(editFormData.date_of_hearing)
                                      .toISOString()
                                      .split("T")[0]
                                    : ""
                                }
                                onChange={handleInputChange}
                                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg font-black uppercase text-sm"
                              />
                            </div>
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        {isDeath && (
                          <div>
                            <p className="text-[11px] text-gray-400 uppercase font-semibold tracking-wide mb-1">
                              Date of Death
                            </p>
                            <p className="font-semibold text-gray-800 text-sm font-sans">
                              {request.date_of_death || request.details?.date_of_death ||
                                request.residents?.date_of_death
                                ? new Date(
                                  request.date_of_death || request.details?.date_of_death ||
                                  request.residents?.date_of_death,
                                )
                                  .toLocaleDateString("en-US", {
                                    year: "numeric",
                                    month: "long",
                                    day: "numeric",
                                  })
                                  .toUpperCase()
                                : "NOT RECORDED"}
                            </p>
                          </div>
                        )}

                        {isMedicoLegal && (
                          <>
                            <div>
                              <p className="text-[11px] text-gray-400 uppercase font-semibold tracking-wide mb-1">
                                Date of Exam
                              </p>
                              <p className="font-semibold text-gray-800 text-sm font-sans whitespace-nowrap">
                                {request.date_of_examination
                                  ? new Date(request.date_of_examination)
                                    .toLocaleDateString("en-US", {
                                      year: "numeric",
                                      month: "long",
                                      day: "numeric",
                                    })
                                    .toUpperCase()
                                  : "NOT RECORDED"}
                              </p>
                            </div>
                            <div>
                              <p className="text-[11px] text-gray-400 uppercase font-semibold tracking-wide mb-1">
                                Usaping Brgy No.
                              </p>
                              <p className="font-semibold text-gray-800 text-sm font-sans">
                                {request.usaping_barangay || "NOT RECORDED"}
                              </p>
                            </div>
                            <div>
                              <p className="text-[11px] text-gray-400 uppercase font-semibold tracking-wide mb-1">
                                Date of Hearing
                              </p>
                              <p className="font-semibold text-gray-800 text-sm font-sans whitespace-nowrap">
                                {request.date_of_hearing
                                  ? new Date(request.date_of_hearing)
                                    .toLocaleDateString("en-US", {
                                      year: "numeric",
                                      month: "long",
                                      day: "numeric",
                                    })
                                    .toUpperCase()
                                  : "NOT RECORDED"}
                              </p>
                            </div>
                          </>
                        )}

                        <div>
                          <p className="text-[11px] text-gray-400 uppercase font-semibold tracking-wide mb-1">
                            Cause / Purpose
                          </p>
                          <p
                            className="font-semibold text-gray-800 text-sm uppercase truncate"
                            title={
                              request.cause_of_death || request.details?.cause_of_death ||
                              request.purpose ||
                              "NOT STATED"
                            }
                          >
                            {request.cause_of_death || request.details?.cause_of_death ||
                              request.purpose ||
                              "NOT STATED"}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-gray-400 uppercase font-semibold tracking-wide mb-1">
                            Current Status
                          </p>
                          <div className="mt-1">
                            <span
                              className={`inline-flex items-center px-3 py-1 rounded-full text-[10px] font-black tracking-widest border ${request.status === "released" ? "bg-green-50 text-green-700 border-green-100" : "bg-blue-50 text-blue-700 border-blue-100"}`}
                            >
                              {String(
                                request.status || "PENDING",
                              ).toUpperCase()}
                            </span>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {activeTab === "history" && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-6 h-6 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Clock className="w-3.5 h-3.5" />
                </div>
                <h3 className="text-xs font-semibold text-slate-900">Activity Log & Comments</h3>
              </div>

              {Array.isArray(history) && history.length > 0 ? (
                <div className="space-y-2">
                  {history.map((entry, index) => {
                    const name = entry.users
                      ? `${entry.users.first_name || ""} ${entry.users.last_name || ""}`.trim() || entry.users.email
                      : entry.performed_by_name || entry.performed_by_email || "System";
                    const action = String(entry.action || "").toLowerCase();
                    const isReturnAction = action === "return" || action === "return_to_pickup";
                    const isPickupAction = action === "pickup" || action === "release";
                    const actionLabel =
                      action === "submitted"
                        ? "Submitted"
                        : action === "return_to_pickup"
                          ? "Returned to Pickup"
                          : action === "pickup"
                            ? "Picked Up / Released"
                            : entry.action || "Update";
                    const actionClass =
                      action === "approve" || isPickupAction
                        ? "bg-emerald-50 text-emerald-700"
                        : action === "reject"
                          ? "bg-rose-50 text-rose-700"
                          : isReturnAction
                            ? "bg-amber-50 text-amber-700"
                            : action === "note"
                              ? "bg-violet-50 text-violet-700"
                              : "bg-blue-50 text-blue-700";
                    const iconWrap =
                      action === "approve" || isPickupAction
                        ? "bg-emerald-50 text-emerald-600"
                        : action === "reject"
                          ? "bg-rose-50 text-rose-600"
                          : isReturnAction
                            ? "bg-amber-50 text-amber-600"
                            : "bg-slate-100 text-slate-500";
                    return (
                      <div key={index} className="flex gap-2.5 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
                        <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${iconWrap}`}>
                          {action === "approve" || isPickupAction ? <CheckCircle className="w-3.5 h-3.5" />
                            : action === "reject" ? <XCircle className="w-3.5 h-3.5" />
                              : isReturnAction ? <RotateCcw className="w-3.5 h-3.5" />
                                : action === "note" ? <MessageCircle className="w-3.5 h-3.5" />
                                  : <FileText className="w-3.5 h-3.5" />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-semibold text-slate-900 uppercase truncate">{name}</p>
                            <span className="text-[10px] font-medium text-slate-400 shrink-0">
                              {new Date(entry.created_at).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                            <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded uppercase ${actionClass}`}>
                              {actionLabel}
                            </span>
                            {entry.step_name && (
                              <span className="text-[10px] font-medium text-slate-500 uppercase">{entry.step_name}</span>
                            )}
                            {action === "approve" && (
                              entry.signature_data && String(entry.signature_data).trim() ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 border border-teal-200 uppercase">
                                  <PenTool className="w-2.5 h-2.5" />
                                  With Signature
                                </span>
                              ) : (
                                <span className="inline-flex items-center text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200 uppercase">
                                  No Signature
                                </span>
                              )
                            )}
                          </div>
                          {(entry.comments || entry.comment) && (
                            <p className="mt-1.5 text-xs text-slate-700 leading-snug">
                              {entry.comments || entry.comment}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-slate-400 py-6 text-center">No activity recorded yet.</p>
              )}
            </div>
          )}
        </div>

        {/* Official Resident Record Modal */}
        {showResidentDb && request.residents && (
          <Modal
            isOpen={showResidentDb}
            onClose={() => setShowResidentDb(false)}
            title={
              isEditResidentMode
                ? "Edit Resident Profile"
                : "Resident Official Profile"
            }
            size="xl"
            presentation="side-slide"
            zIndexClass="z-[60]"
          >
            {!isEditResidentMode ? (
              <div className="space-y-5">
                {/* Profile Header */}
                <div className="flex items-center gap-5 p-5 bg-gradient-to-r from-blue-600 to-indigo-700 rounded-2xl text-white shadow-xl relative overflow-hidden">
                  <div className="h-20 w-20 bg-white/10 backdrop-blur-md rounded-xl flex items-center justify-center border border-white/20 text-white text-3xl font-black shadow-lg relative z-10 shrink-0">
                    {request.residents.last_name?.charAt(0)}
                  </div>
                  <div className="space-y-1 relative z-10 flex-1">
                    <h2 className="text-3xl font-black uppercase tracking-tight leading-none mb-1">
                      {request.residents.last_name},{" "}
                      {request.residents.first_name}{" "}
                      {request.residents.middle_name} {request.residents.suffix}
                    </h2>
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="bg-white/20 backdrop-blur-md px-3 py-1 rounded-xl border border-white/20 text-[10px] font-black tracking-widest uppercase flex items-center gap-2">
                        <Shield className="w-3.5 h-3.5 text-blue-200" />{" "}
                        OFFICIAL DATABASE RECORD
                      </span>
                      {request.residents.is_deceased ? (
                        <span className="bg-rose-500 px-3 py-1 rounded-xl text-[10px] font-black tracking-widest uppercase flex items-center gap-2 shadow-lg shadow-rose-900/20">
                          <Skull className="w-3.5 h-3.5" /> DECEASED RECORD
                        </span>
                      ) : (
                        <span className="bg-emerald-500 px-3 py-1 rounded-xl text-[10px] font-black tracking-widest uppercase flex items-center gap-2 shadow-lg shadow-emerald-900/20">
                          <Activity className="w-3.5 h-3.5" /> ACTIVE RESIDENT
                        </span>
                      )}
                    </div>
                  </div>
                  {/* Decorative background icons */}
                  <Users className="absolute -bottom-8 -right-8 w-48 h-48 text-white/5 -rotate-12" />
                </div>

                {/* Info Grid */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                  <div className="space-y-3">
                    <div className="p-5 border border-gray-100 rounded-2xl bg-white shadow-sm h-full">
                      <p className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] mb-4 flex items-center gap-2 border-b border-gray-50 pb-3">
                        <User className="w-3.5 h-3.5 text-blue-500" />
                        Personal Metrics
                      </p>
                      <div className="space-y-4">
                        <div>
                          <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                            Gender & Maturity
                          </p>
                          <p className="text-[14px] font-black text-gray-800 uppercase tracking-tight">
                            {request.residents.gender || request.residents.sex}{" "}
                            •{" "}
                            {calculateAge(request.residents.date_of_birth) ||
                              request.residents.age}{" "}
                            YEARS OLD
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                            Social Status
                          </p>
                          <p className="text-[14px] font-black text-gray-800 uppercase tracking-tight">
                            {request.residents.civil_status || "SINGLE"}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                            Birth Information
                          </p>
                          <p className="text-[14px] font-black text-gray-800 font-sans tracking-tighter">
                            {request.residents.date_of_birth || "NOT RECORDED"}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div className="p-5 border border-gray-100 rounded-2xl bg-white shadow-sm h-full">
                      <p className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] mb-4 flex items-center gap-2 border-b border-gray-50 pb-3">
                        <MapPin className="w-3.5 h-3.5 text-purple-500" />
                        Location Profile
                      </p>
                      <div className="space-y-4">
                        <div>
                          <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                            Residential Address
                          </p>
                          <p className="text-[13px] font-black text-gray-800 uppercase leading-relaxed font-medium">
                            {request.residents.residential_address ||
                              request.residents.address}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                            Place of Birth
                          </p>
                          <p className="text-[13px] font-black text-gray-800 uppercase leading-relaxed font-medium">
                            {request.residents.place_of_birth ||
                              "NOT SPECIFIED"}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div
                      className={`p-5 border rounded-2xl h-full flex flex-col ${request.residents.is_deceased ? "bg-rose-50 border-rose-100" : "bg-white border-gray-100 shadow-sm"}`}
                    >
                      <p className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] mb-4 flex items-center gap-2 border-b border-gray-50 pb-3">
                        <Phone className="w-3.5 h-3.5 text-orange-500" />
                        Contact Channels
                      </p>

                      <div className="space-y-4 flex-1">
                        <div className="flex items-center gap-4">
                          <div className="h-10 w-10 rounded-xl bg-orange-100 flex items-center justify-center text-orange-600 shrink-0">
                            <Phone className="w-5 h-5" />
                          </div>
                          <div>
                            <p className="text-[10px] font-black text-gray-400 uppercase">
                              Primary Phone
                            </p>
                            <p className="text-[14px] font-black text-gray-800 font-sans tracking-tighter">
                              {request.residents.contact_number || "NONE"}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-4 opacity-40 grayscale">
                          <div className="h-10 w-10 rounded-xl bg-blue-100 flex items-center justify-center text-blue-600 shrink-0">
                            <MessageCircle className="w-5 h-5" />
                          </div>
                          <div>
                            <p className="text-[10px] font-black text-gray-400 uppercase">
                              Email Sync
                            </p>
                            <p className="text-[12px] font-bold text-gray-500 uppercase italic">
                              Not Connected
                            </p>
                          </div>
                        </div>
                      </div>

                      {!request.residents.is_deceased && (
                        <div className="mt-4 p-3 bg-emerald-50 rounded-xl border border-emerald-100 flex items-center gap-3">
                          <div className="bg-emerald-100 p-1.5 rounded-lg">
                            <Activity className="w-4 h-4 text-emerald-600" />
                          </div>
                          <span className="text-[10px] font-black text-emerald-700 uppercase tracking-[0.2em]">
                            Live Status Active
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Legal Records Section */}
                <div
                  className={`mt-6 p-5 rounded-2xl border-2 shadow-xl ${request.residents.pending_case ? "bg-rose-50/50 border-rose-200" : "bg-white border-gray-100"}`}
                >
                  <div className="flex items-center gap-3 mb-5 border-b border-gray-100 pb-3">
                    <div
                      className={`p-1.5 rounded-lg border ${request.residents.pending_case ? "bg-rose-100 border-rose-200 text-rose-600" : "bg-gray-100 border-gray-200 text-gray-400"}`}
                    >
                      <Shield className="w-5 h-5" />
                    </div>
                    <div>
                      <h3
                        className={`text-[12px] font-black uppercase tracking-[0.2em] leading-none ${request.residents.pending_case ? "text-rose-900" : "text-gray-900"}`}
                      >
                        Official Clearance Status
                      </h3>
                      <p className="text-[10px] font-bold text-gray-400 uppercase tracking-tight mt-0.5">
                        Verification against Barangay Law Records
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-4 gap-5">
                    <div className="md:col-span-1">
                      <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">
                        Electronic Tag
                      </p>
                      <div
                        className={`inline-flex items-center px-4 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest border shadow-sm ${request.residents.pending_case
                          ? "bg-rose-600 text-white border-rose-500 shadow-rose-200 animate-pulse"
                          : "bg-emerald-600 text-white border-emerald-500 shadow-emerald-200"
                          }`}
                      >
                        {request.residents.pending_case
                          ? "HOLD / PENDING CASE"
                          : "CLEARED / ACTIVE"}
                      </div>
                    </div>

                    <div className="md:col-span-3">
                      <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">
                        Case History & Administrative Remarks
                      </p>
                      <div
                        className={`p-4 rounded-xl border-2 text-[12px] font-extrabold leading-relaxed min-h-[80px] shadow-inner ${request.residents.pending_case
                          ? "bg-white border-rose-100 text-rose-900 italic"
                          : "bg-gray-50 border-gray-100 text-gray-400 border-dashed"
                          }`}
                      >
                        {request.residents.case_record_history ||
                          "NO PREVIOUS LEGAL HISTORY OR PENDING CASES REPORTED FOR THIS RESIDENT RECORD."}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Footer Actions */}
                <div className="pt-5 flex justify-end items-center border-t border-gray-100">
                  <div className="flex gap-3">
                    <button
                      onClick={handleEditResident}
                      className="px-6 py-3 bg-blue-600 text-white rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-blue-700 active:scale-95 transition-all shadow-lg shadow-blue-100 flex items-center gap-2"
                    >
                      <Edit className="w-4 h-4" /> Edit Profile
                    </button>
                    <button
                      onClick={() => setShowResidentDb(false)}
                      className="px-6 py-3 bg-gray-100 text-gray-700 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-gray-200 active:scale-95 transition-all"
                    >
                      Close Window
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleSaveResident}
                className="space-y-6 max-h-[75vh] overflow-y-auto pr-2 custom-scrollbar p-1"
              >
                <div className="bg-blue-50/50 p-6 rounded-2xl border border-blue-100 space-y-4">
                  <p className="text-[10px] font-black text-blue-600 uppercase tracking-widest">
                    Identity Details
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    <div className="md:col-span-1">
                      <label className="text-[9px] font-bold text-gray-500 uppercase block mb-1">
                        First Name
                      </label>
                      <input
                        type="text"
                        required
                        className="w-full bg-white border border-gray-200 rounded-lg px-3 py-2 text-xs font-bold uppercase focus:ring-2 focus:ring-blue-500 outline-none"
                        value={residentFormData.first_name}
                        onChange={(e) =>
                          setResidentFormData({
                            ...residentFormData,
                            first_name: e.target.value,
                          })
                        }
                      />
                    </div>
                    <div className="md:col-span-1">
                      <label className="text-[9px] font-bold text-gray-500 uppercase block mb-1">
                        Middle Name
                      </label>
                      <input
                        type="text"
                        className="w-full bg-white border border-gray-200 rounded-lg px-3 py-2 text-xs font-bold uppercase focus:ring-2 focus:ring-blue-500 outline-none"
                        value={residentFormData.middle_name}
                        onChange={(e) =>
                          setResidentFormData({
                            ...residentFormData,
                            middle_name: e.target.value,
                          })
                        }
                      />
                    </div>
                    <div className="md:col-span-1">
                      <label className="text-[9px] font-bold text-gray-500 uppercase block mb-1">
                        Last Name
                      </label>
                      <input
                        type="text"
                        required
                        className="w-full bg-white border border-gray-200 rounded-lg px-3 py-2 text-xs font-bold uppercase focus:ring-2 focus:ring-blue-500 outline-none"
                        value={residentFormData.last_name}
                        onChange={(e) =>
                          setResidentFormData({
                            ...residentFormData,
                            last_name: e.target.value,
                          })
                        }
                      />
                    </div>
                    <div className="md:col-span-1">
                      <label className="text-[9px] font-bold text-gray-500 uppercase block mb-1">
                        Suffix
                      </label>
                      <input
                        type="text"
                        className="w-full bg-white border border-gray-200 rounded-lg px-3 py-2 text-xs font-bold uppercase focus:ring-2 focus:ring-blue-500 outline-none"
                        placeholder="JR/SR"
                        value={residentFormData.suffix}
                        onChange={(e) =>
                          setResidentFormData({
                            ...residentFormData,
                            suffix: e.target.value,
                          })
                        }
                      />
                    </div>
                  </div>
                </div>

                {/* Red warning banner for pending case */}
                {request.residents?.pending_case && (
                  <div className="bg-red-50 p-4 rounded-xl border border-red-100 flex items-center gap-3">
                    <ShieldAlert className="w-5 h-5 text-red-600 shrink-0" />
                    <div>
                      <p className="text-sm font-bold text-red-800 leading-tight">
                        This resident has a PENDING CASE.
                      </p>
                      <p className="text-xs text-red-700 mt-1">
                        Please review the "Legal Records" section for more
                        details.
                      </p>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="bg-gray-50 p-6 rounded-2xl border border-gray-100 space-y-4">
                    <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest">
                      Personal Info
                    </p>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="text-[9px] font-bold text-gray-500 uppercase block mb-1">
                          Age
                        </label>
                        <input
                          type="number"
                          required
                          className="w-full bg-white border border-gray-200 rounded-lg px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-blue-500"
                          value={residentFormData.age}
                          onChange={(e) =>
                            setResidentFormData({
                              ...residentFormData,
                              age: e.target.value,
                            })
                          }
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-gray-500 uppercase block mb-1">
                          Gender
                        </label>
                        <select
                          className="w-full bg-white border border-gray-200 rounded-lg px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                          value={residentFormData.gender}
                          onChange={(e) =>
                            setResidentFormData({
                              ...residentFormData,
                              gender: e.target.value,
                            })
                          }
                        >
                          <option value="MALE">MALE</option>
                          <option value="FEMALE">FEMALE</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="text-[9px] font-bold text-gray-500 uppercase block mb-1">
                        Civil Status
                      </label>
                      <select
                        className="w-full bg-white border border-gray-200 rounded-lg px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                        value={residentFormData.civil_status}
                        onChange={(e) =>
                          setResidentFormData({
                            ...residentFormData,
                            civil_status: e.target.value,
                          })
                        }
                      >
                        <option value="SINGLE">SINGLE</option>
                        <option value="MARRIED">MARRIED</option>
                        <option value="WIDOWED">WIDOWED</option>
                        <option value="SEPARATED">SEPARATED</option>
                      </select>
                    </div>
                    {/* Address */}
                    <div>
                      <label className="text-[9px] font-bold text-gray-500 uppercase block mb-1">
                        Residential Address
                      </label>
                      <textarea
                        className="w-full bg-white border border-gray-200 rounded-lg px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-blue-500 uppercase resize-none"
                        rows="2"
                        value={residentFormData.residential_address}
                        onChange={(e) =>
                          setResidentFormData({
                            ...residentFormData,
                            residential_address: e.target.value,
                          })
                        }
                      />
                    </div>
                  </div>

                  <div className="bg-gray-50 p-6 rounded-2xl border border-gray-100 space-y-4">
                    <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest">
                      Birth & Contact
                    </p>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="text-[9px] font-bold text-gray-500 uppercase block mb-1">
                          Birth Date
                        </label>
                        <input
                          type="date"
                          className="w-full bg-white border border-gray-200 rounded-lg px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-blue-500"
                          value={residentFormData.date_of_birth}
                          onChange={(e) =>
                            setResidentFormData({
                              ...residentFormData,
                              date_of_birth: e.target.value,
                            })
                          }
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-gray-500 uppercase block mb-1">
                          Contact No.
                        </label>
                        <input
                          type="text"
                          className="w-full bg-white border border-gray-200 rounded-lg px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-blue-500"
                          placeholder="09..."
                          value={residentFormData.contact_number}
                          onChange={(e) =>
                            setResidentFormData({
                              ...residentFormData,
                              contact_number: e.target.value,
                            })
                          }
                        />
                      </div>
                    </div>
                    <div>
                      <label className="text-[9px] font-bold text-gray-500 uppercase block mb-1">
                        Birth Place
                      </label>
                      <input
                        type="text"
                        className="w-full bg-white border border-gray-200 rounded-lg px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-blue-500 uppercase"
                        value={residentFormData.place_of_birth}
                        onChange={(e) =>
                          setResidentFormData({
                            ...residentFormData,
                            place_of_birth: e.target.value,
                          })
                        }
                      />
                    </div>
                  </div>
                </div>

                {/* Legal Status Section */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                  <div className="bg-red-50 p-6 rounded-2xl border border-red-100 space-y-4">
                    <div className="flex items-center justify-between">
                      <p className="text-[10px] font-black text-red-500 uppercase tracking-widest">
                        Legal Status
                      </p>
                      <label className="relative inline-flex items-center cursor-pointer">
                        <input
                          type="checkbox"
                          className="sr-only peer"
                          checked={residentFormData.pending_case}
                          onChange={(e) =>
                            setResidentFormData({
                              ...residentFormData,
                              pending_case: e.target.checked,
                            })
                          }
                        />
                        <div className="w-9 h-5 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-red-600"></div>
                        <span className="ml-2 text-[10px] font-bold text-red-700 uppercase">
                          With Case
                        </span>
                      </label>
                    </div>
                    {residentFormData.pending_case ? (
                      <PendingCaseRecordsEditor
                        residentName={residentFormData.full_name || ""}
                        value={residentFormData.case_record_history}
                        onChange={(case_record_history) =>
                          setResidentFormData({
                            ...residentFormData,
                            case_record_history,
                          })
                        }
                      />
                    ) : (
                      <p className="text-[10px] text-red-400/80">
                        Enable &quot;With Case&quot; to add pending cases.
                      </p>
                    )}
                  </div>

                  <div
                    className={`p-6 rounded-2xl border transition-all space-y-4 ${residentFormData.is_deceased ? "bg-[#FFE6E6] border-red-200 shadow-sm" : "bg-gray-50 border-gray-100"}`}
                  >
                    <div className="flex items-center justify-between">
                      <p
                        className={`text-[10px] font-black uppercase tracking-widest ${residentFormData.is_deceased ? "text-red-500" : "text-gray-500"}`}
                      >
                        Deceased Status
                      </p>
                      <label className="relative inline-flex items-center cursor-pointer">
                        <input
                          type="checkbox"
                          className="sr-only peer"
                          checked={residentFormData.is_deceased}
                          onChange={(e) =>
                            setResidentFormData({
                              ...residentFormData,
                              is_deceased: e.target.checked,
                            })
                          }
                        />
                        <div className="w-9 h-5 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-gray-600"></div>
                        <span
                          className={`ml-2 text-[10px] font-bold uppercase ${residentFormData.is_deceased ? "text-gray-900" : "text-gray-700"}`}
                        >
                          Deceased
                        </span>
                      </label>
                    </div>
                    {residentFormData.is_deceased && (
                      <div className="space-y-4 animate-in fade-in slide-in-from-top-2">
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="text-[9px] font-bold text-red-500 uppercase block mb-1">
                              Date of Death
                            </label>
                            <input
                              type="date"
                              className="w-full bg-white border border-red-200 text-gray-900 rounded-lg px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-red-500"
                              value={residentFormData.date_of_death}
                              onChange={(e) =>
                                setResidentFormData({
                                  ...residentFormData,
                                  date_of_death: e.target.value,
                                })
                              }
                            />
                          </div>
                          <div className="flex items-end pb-1">
                            <label className="flex items-center gap-2 cursor-pointer group">
                              <input
                                type="checkbox"
                                className="w-4 h-4 rounded border-red-200 bg-white text-red-600 focus:ring-red-500"
                                checked={residentFormData.covid_related}
                                onChange={(e) =>
                                  setResidentFormData({
                                    ...residentFormData,
                                    covid_related: e.target.checked,
                                  })
                                }
                              />
                              <span className="text-[10px] font-black text-red-600 uppercase group-hover:text-red-500 transition-colors">
                                COVID-19 Related
                              </span>
                            </label>
                          </div>
                        </div>
                        <div>
                          <label className="text-[9px] font-bold text-red-500 uppercase block mb-1">
                            Cause of Death
                          </label>
                          <input
                            type="text"
                            className="w-full bg-white border border-red-200 text-gray-900 rounded-lg px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-red-500 uppercase"
                            placeholder="Enter cause..."
                            value={residentFormData.cause_of_death}
                            onChange={(e) =>
                              setResidentFormData({
                                ...residentFormData,
                                cause_of_death: e.target.value,
                              })
                            }
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-5 flex justify-end gap-3 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => setIsEditResidentMode(false)}
                    className="px-6 py-3 bg-gray-100 text-gray-700 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-gray-200 active:scale-95 transition-all"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-8 py-3 bg-blue-600 text-white rounded-xl text-[10px] font-black uppercase tracking-widest shadow-lg shadow-blue-100 hover:bg-blue-700 active:scale-95 transition-all flex items-center gap-2"
                  >
                    <Save className="w-4 h-4" /> Save Changes
                  </button>
                </div>
              </form>
            )}
          </Modal>
        )}

        {/* Sync Confirmation Modal */}
        {showSyncConfirm && (
          <Modal
            isOpen={showSyncConfirm}
            onClose={() => setShowSyncConfirm(false)}
            title="Review & Sync Resident Data"
            size="lg"
            presentation="side-slide"
            zIndexClass="z-[60]"
          >
            <div className="space-y-4">
              <div className="p-4 bg-amber-50 rounded-xl flex gap-3 items-start border border-amber-100">
                <RefreshCw className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-amber-900 leading-tight">
                    Sync information to Master Database?
                  </p>
                  <p className="text-xs text-amber-700 mt-2 leading-relaxed">
                    {request.certificate_type === "barangay_cohabitation" ? (
                      <>
                        This will update the residential address for both{" "}
                        <span className="font-bold underline">{request.full_name || request.applicant_name}</span>
                        {" "}and{" "}
                        <span className="font-bold underline">{request.partner_full_name || request.details?.partnerFullName || "Partner"}</span>
                        {" "}with the new address submitted in this request.
                      </>
                    ) : (
                      <>
                        This will update the permanent Resident Profile for{" "}
                        <span className="font-bold underline">
                          {request.full_name || request.applicant_name}
                        </span>{" "}
                        with the information from this certificate request.
                      </>
                    )}
                  </p>
                  <div className="mt-3 bg-white rounded border border-amber-100 overflow-hidden">
                    <table className="w-full text-[10px]">
                      <thead>
                        <tr className="bg-amber-100/50 text-amber-900 border-b border-amber-100">
                          <th className="px-2 py-1.5 text-left font-black uppercase w-1/4">Field</th>
                          <th className="px-2 py-1.5 text-left font-black uppercase w-1/3">Current Record</th>
                          <th className="px-2 py-1.5 text-left font-black uppercase w-1/3">New Input</th>
                          <th className="px-2 py-1.5 text-center font-black uppercase w-12">Sync</th>
                        </tr>
                      </thead>
                      <tbody>
                        {mismatches.map((m, i) => {
                          const diff = (() => {
                            const safe = (v) => String(v || "(not set)").trim() || "(not set)";
                            switch (m) {
                              case "First Name":
                                return { current: safe(resident.first_name), new: safe(request.first_name) };
                              case "Middle Name":
                                return { current: safe(resident.middle_name), new: safe(request.middle_name) };
                              case "Last Name":
                                return { current: safe(resident.last_name), new: safe(request.last_name) };
                              case "Suffix":
                                return { current: safe(resident.suffix), new: safe(request.suffix) };
                              case "Contact Number":
                                return { current: safe(resident.contact_number), new: safe(request.contact_number) };
                              case "Email":
                                return { current: safe(resident.email), new: safe(request.email) };
                              case "Address":
                              case "Address (Requestor)":
                                return { current: safe(resident.residential_address), new: safe(request.address) };
                              case "Address (Partner)":
                                return { current: safe(request.partner_residential_address || request.details?.partnerResidentialAddress), new: safe(request.address || request.details?.currentAddress) };
                              case "Date of Birth":
                                return { current: safe(resident.date_of_birth), new: safe(request.date_of_birth) };
                              case "Place of Birth":
                                return { current: safe(resident.place_of_birth), new: safe(request.place_of_birth) };
                              case "Gender":
                                return { current: safe(resident.gender || resident.sex), new: safe(request.sex) };
                              case "Civil Status":
                                return { current: safe(resident.civil_status), new: safe(request.civil_status) };
                              case "Deceased Status":
                                return { current: safe(resident.is_deceased ? "Yes" : "No"), new: safe("Yes") };
                              case "Second Name":
                                return { current: safe(resident.second_name), new: safe(request.details?.fullName2 || request.details?.name_2 || request.details?.name2) };
                              default:
                                return { current: safe(resident[m]), new: safe(request[m]) };
                            }
                          })();
                          const isChanged = diff.current !== diff.new;
                          return (
                            <tr key={i} className={`border-b border-amber-50 last:border-b-0 ${isChanged ? "bg-white" : "bg-amber-50/20"}`}>
                              <td className="px-2 py-1.5 font-bold text-amber-900 align-top">{m}</td>
                              <td className={`px-2 py-1.5 align-top ${isChanged ? "text-gray-500 line-through" : "text-gray-700"}`}>
                                {diff.current}
                              </td>
                              <td className="px-2 py-1.5 align-top font-semibold text-amber-800">
                                {diff.new}
                              </td>
                              <td className="px-2 py-1.5 align-middle text-center">
                                <input
                                  type="checkbox"
                                  checked={selectedSyncFields.includes(m)}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setSelectedSyncFields([...selectedSyncFields, m]);
                                    } else {
                                      setSelectedSyncFields(selectedSyncFields.filter((f) => f !== m));
                                    }
                                  }}
                                  className="w-3.5 h-3.5 rounded border-amber-300 text-amber-600 focus:ring-amber-400"
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    <div className="flex gap-3 px-3 py-2 bg-amber-50/50 border-t border-amber-100">
                      <button
                        onClick={() => setSelectedSyncFields([...mismatches])}
                        className="text-[9px] font-bold text-amber-700 hover:text-amber-900 underline"
                      >
                        Select All
                      </button>
                      <button
                        onClick={() => setSelectedSyncFields([])}
                        className="text-[9px] font-bold text-amber-700 hover:text-amber-900 underline"
                      >
                        Clear All
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  onClick={() => setShowSyncConfirm(false)}
                  className="px-4 py-2 text-sm font-bold text-gray-500 hover:text-gray-700"
                >
                  Cancel
                </button>
                <button
                  onClick={executeSync}
                  disabled={selectedSyncFields.length === 0}
                  className="px-6 py-2 bg-amber-600 text-white rounded-xl font-bold text-sm hover:bg-amber-700 transition-all flex items-center gap-2 shadow-lg shadow-amber-100 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Database className="w-4 h-4" />
                  {selectedSyncFields.length > 0
                    ? `SYNC ${selectedSyncFields.length} FIELD${selectedSyncFields.length > 1 ? "S" : ""}`
                    : "SELECT FIELDS TO SYNC"}
                </button>
              </div>
            </div>
          </Modal>
        )}

        {/* Footer Actions */}
        {canAct &&
          ([
            "pending",
            "processing",
            "staff_review",
            "physical_inspection",
            "verifying",
            "secretary_approval",
            "witness_verification",
            "witness verification",
            "captain_approval",
            "Treasury",
            "oic_review",
            "returned",
          ].includes(String(request.status || "").toLowerCase()) ||
            request.status === "Treasury" ||
            (request.status === "ready_for_pickup" &&
              isUserAssignedToRequest(request))) && (
            <div className="border-t border-slate-200 bg-white px-3.5 sm:px-4 py-2 shrink-0 flex flex-col items-stretch gap-2 w-full">
              {request.residents?.pending_case && (
                <div className="bg-red-600 p-2 rounded-lg shadow-sm border border-red-400 text-white mb-2">
                  <div className="flex items-start gap-3">
                    <div className="bg-white/20 p-1.5 rounded-lg">
                      <ShieldAlert className="w-4 h-4 text-white" />
                    </div>
                    <div className="flex-1">
                      <p className="text-[10px] font-black uppercase tracking-widest opacity-80 mb-1">
                        Legal Hold Notification
                      </p>
                      <h4 className="text-sm font-black uppercase leading-tight">
                        This applicant has a PENDING CASE
                      </h4>
                      <div className="mt-2 p-2.5 bg-black/20 rounded-lg border border-white/20">
                        <p className="text-[9px] font-bold uppercase mb-1 opacity-70">
                          Official Record History / Remarks:
                        </p>
                        <p className="text-xs font-semibold italic">
                          "
                          {request.residents.case_record_history ||
                            "No detail remarks provided."}
                          "
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {currentStep?.status === "staff_review" ? (
                <div className="flex flex-col-reverse sm:flex-row gap-2 items-stretch sm:items-center sm:justify-end">
                  {request.status === "physical_inspection" ? (
                    <button
                      onClick={() => handleSaveInspectionResults(true)}
                      disabled={isUpdatingInspection}
                      className={`w-full sm:w-auto px-3 py-1.5 bg-blue-600 text-white rounded-full text-[11px] font-semibold flex items-center justify-center gap-1.5 ${isUpdatingInspection ? "opacity-30 cursor-not-allowed" : "hover:bg-blue-700"}`}
                    >
                      <CheckCircle className="w-3.5 h-3.5" />
                      Submit Inspection Result & Forward
                    </button>
                  ) : !isBusinessPermit ? (
                    <>
                      <button
                        onClick={() => onAction(request, "reject")}
                        disabled={isEditing}
                        className={`w-full sm:w-auto px-3 py-1.5 bg-white border border-rose-200 text-rose-600 rounded-full text-[11px] font-semibold flex items-center justify-center gap-1.5 ${isEditing ? "opacity-30 cursor-not-allowed" : "hover:bg-rose-50"}`}
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Mark as Ineligible
                      </button>
                      <button
                        onClick={() => onAction(request, "approve")}
                        disabled={isEditing}
                        className={`w-full sm:w-auto px-3 py-1.5 bg-blue-600 text-white rounded-full text-[11px] font-semibold flex items-center justify-center gap-1.5 ${isEditing ? "opacity-30 cursor-not-allowed" : "hover:bg-blue-700"}`}
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        Verify & Forward
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        onClick={() => onAction(request, "reject")}
                        disabled={isEditing}
                        className={`w-full sm:w-auto px-3 py-1.5 bg-white border border-rose-200 text-rose-600 rounded-full text-[11px] font-semibold flex items-center justify-center gap-1.5 ${isEditing ? "opacity-30 cursor-not-allowed" : "hover:bg-rose-50"}`}
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject Application
                      </button>
                      {isBusinessPermit &&
                        request.status !== "physical_inspection" && (
                          <button
                            onClick={() => setShowInspectionStartModal(true)}
                            disabled={isEditing}
                            className={`w-full sm:w-auto px-3 py-1.5 bg-amber-600 text-white rounded-full text-[11px] font-semibold flex items-center justify-center gap-1.5 ${isEditing ? "opacity-30 cursor-not-allowed" : "hover:bg-amber-700"}`}
                          >
                            <ClipboardCheck className="w-3.5 h-3.5" />
                            Proceed to Physical Inspection
                          </button>
                        )}
                    </>
                  )}
                </div>
              ) : currentStep?.status === "physical_inspection" ||
                request.status === "physical_inspection" ? (
                <div className="flex flex-col-reverse sm:flex-row gap-2 sm:gap-2.5 items-stretch sm:items-center sm:justify-end pt-3 mt-3 border-t border-gray-100">
                  <button
                    onClick={() => handleSaveInspectionResults(false)}
                    disabled={isUpdatingInspection}
                    className={`w-full sm:w-auto px-4 py-2.5 sm:py-2 bg-white border border-amber-200 text-amber-600 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-sm ${isUpdatingInspection ? "opacity-30 cursor-not-allowed" : "hover:bg-amber-50 hover:border-amber-300"}`}
                  >
                    <Database className="w-4 h-4" />
                    Save Draft
                  </button>
                  <button
                    onClick={() => onAction(request, "reject")}
                    disabled={isEditing}
                    className={`w-full sm:w-auto px-4 py-2.5 sm:py-2 bg-white border border-red-200 text-red-600 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all hover:bg-red-50 active:scale-95 ${isEditing ? "opacity-30 grayscale cursor-not-allowed" : "hover:bg-red-50 hover:border-red-300"}`}
                  >
                    <XCircle className="w-4 h-4" />
                    Reject Application
                  </button>
                  <button
                    onClick={() => onAction(request, "return")}
                    disabled={isEditing}
                    className={`w-full sm:w-auto px-4 py-2.5 sm:py-2 bg-white border border-orange-200 text-orange-600 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-sm ${isEditing ? "opacity-30 grayscale cursor-not-allowed" : "hover:bg-orange-50 hover:border-orange-300"}`}
                  >
                    <RotateCcw className="w-4 h-4" />
                    Send Back
                  </button>
                  <button
                    onClick={() => handleSaveInspectionResults(true)}
                    disabled={isUpdatingInspection}
                    className={`w-full sm:w-auto px-4 py-2.5 sm:py-2 bg-blue-600 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-sm hover:bg-blue-700 active:scale-95 ${isUpdatingInspection ? "opacity-30 cursor-not-allowed" : "hover:bg-blue-700 hover:shadow-blue-300"}`}
                  >
                    <CheckCircle className="w-4 h-4" />
                    {inspectionForwardButtonLabel}
                  </button>
                </div>
              ) : isFinanceReview ||
                String(request.status || "").toLowerCase() === "verifying" ||
                String(currentStep?.status || "").toLowerCase() === "verifying" ? (
                <div className="pt-3 mt-3 border-t border-gray-100 space-y-2">
                  {!hasOfficialReceipt && !isEditing && (
                    <p className="text-[11px] text-slate-500 text-right">
                      Assign the OR above to enable{" "}
                      <span className="font-semibold">Mark as Paid & Forward</span>.
                    </p>
                  )}
                  <div className="flex flex-col-reverse sm:flex-row gap-2 sm:gap-2.5 items-stretch sm:items-center sm:justify-end">
                    <button
                      onClick={() => onAction(request, "reject")}
                      disabled={isEditing}
                      className="w-full sm:w-auto px-4 py-2.5 sm:py-2 bg-white border border-red-200 text-red-600 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all hover:bg-red-50 active:scale-95"
                    >
                      <XCircle className="w-4 h-4" />
                      Reject
                    </button>
                    <button
                      onClick={() => onAction(request, "return")}
                      disabled={isEditing}
                      className="w-full sm:w-auto px-4 py-2.5 sm:py-2 bg-white border border-orange-200 text-orange-600 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-sm hover:bg-orange-50"
                    >
                      <RotateCcw className="w-4 h-4" />
                      Send Back
                    </button>
                    <button
                      onClick={() => {
                        if (!hasOfficialReceipt) {
                          toast.error(
                            "Assign the OR number, amount, and BC control number above before forwarding.",
                          );
                          return;
                        }
                        onAction(request, "approve");
                      }}
                      disabled={isEditing || !hasOfficialReceipt}
                      title={
                        !hasOfficialReceipt
                          ? "Assign OR above first"
                          : undefined
                      }
                      className={`w-full sm:w-auto px-4 py-2.5 sm:py-2 bg-green-600 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-sm ${isEditing || !hasOfficialReceipt ? "opacity-50 cursor-not-allowed" : "hover:bg-green-700 hover:shadow-green-300"}`}
                    >
                      <CheckCircle className="w-4 h-4" />
                      Mark as Paid & Forward
                    </button>
                  </div>
                </div>
              ) : currentStep?.status === "Treasury" ||
                request.status === "Treasury" ? (
                <div className="flex flex-col-reverse sm:flex-row gap-2 sm:gap-2.5 items-stretch sm:items-center sm:justify-end pt-3 mt-3 border-t border-gray-100">
                  <button
                    onClick={() => onAction(request, "return")}
                    disabled={isEditing}
                    className={`w-full sm:w-auto px-4 py-2.5 sm:py-2 bg-white border border-amber-200 text-amber-600 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-sm ${isEditing ? "opacity-30 grayscale cursor-not-allowed" : "hover:bg-amber-50 hover:border-amber-300"}`}
                  >
                    <RotateCcw className="w-4 h-4" />
                    Send Back
                  </button>
                  <button
                    onClick={() => setShowORModal(true)}
                    disabled={isEditing}
                    className={`w-full sm:w-auto px-4 py-2.5 sm:py-2 bg-green-600 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-sm ${isEditing ? "opacity-30 cursor-not-allowed" : "hover:bg-green-700 hover:shadow-green-300"}`}
                  >
                    <CheckCircle className="w-4 h-4" />
                    Mark as Paid & Generate OR
                  </button>
                </div>
              ) : (
                <div className="flex flex-col-reverse sm:flex-row gap-2 items-stretch sm:items-center sm:justify-end w-full">
                  {["ready", "ready_for_pickup"].includes(request.status) ? (
                    <button
                      onClick={() => onAction(request, "approve")}
                      disabled={isEditing}
                      className={`w-full sm:w-auto px-3 py-1.5 bg-emerald-600 text-white rounded-full text-[11px] font-semibold flex items-center justify-center gap-1.5 ${isEditing ? "opacity-30 cursor-not-allowed" : "hover:bg-emerald-700"}`}
                    >
                      <CheckCircle className="w-3.5 h-3.5" />
                      Confirm Official Release
                    </button>
                  ) : (
                    <>
                      {!["ready", "ready_for_pickup"].includes(
                        request.status,
                      ) && (
                          <>
                            <button
                              onClick={() =>
                                onAction(
                                  request,
                                  request.status === "oic_review"
                                    ? "send_back_to_start"
                                    : "return",
                                )
                              }
                              disabled={isEditing}
                              className={`w-full sm:w-auto px-3 py-1.5 bg-white border border-slate-200 text-slate-600 rounded-full text-[11px] font-semibold flex items-center justify-center gap-1.5 ${isEditing ? "opacity-30 cursor-not-allowed" : "hover:bg-slate-50"}`}
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Send Back
                            </button>
                            <button
                              onClick={() => onAction(request, "reject")}
                              disabled={isEditing}
                              className={`w-full sm:w-auto px-3 py-1.5 bg-white border border-rose-200 text-rose-600 rounded-full text-[11px] font-semibold flex items-center justify-center gap-1.5 ${isEditing ? "opacity-30 cursor-not-allowed" : "hover:bg-rose-50"}`}
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Reject
                            </button>
                          </>
                        )}
                      <button
                        onClick={() => {
                          if (
                            isBusinessPermitPreparationStage &&
                            !hasOfficialReceipt
                          ) {
                            toast.error(
                              "Assign or generate an Official Receipt (OR) before forwarding to the Barangay Chairman.",
                            );
                            return;
                          }
                          onAction(request, "approve");
                        }}
                        disabled={
                          isEditing ||
                          (isBusinessPermitPreparationStage && !hasOfficialReceipt)
                        }
                        title={
                          isBusinessPermitPreparationStage && !hasOfficialReceipt
                            ? "Assign an OR number first"
                            : undefined
                        }
                        className={`w-full sm:w-auto px-3 py-1.5 bg-blue-600 text-white rounded-full text-[11px] font-semibold flex items-center justify-center gap-1.5 shadow-sm ${isEditing || (isBusinessPermitPreparationStage && !hasOfficialReceipt) ? "opacity-40 cursor-not-allowed" : "hover:bg-blue-700"}`}
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                        {request.status === "Treasury"
                          ? "Mark as Paid & Generate OR"
                          : isBusinessPermitFinalCaptainStage
                            ? "Approve Business Clearance"
                            : request.status === "captain_approval"
                              ? "Official Approval"
                              : isBusinessPermitPreparationStage
                                ? "Forward to Barangay Chairman"
                                : isBusinessPermitReleasingStage
                                  ? "Set as Ready"
                                  : isWitnessReviewStep
                                    ? "Witness & Forward"
                                    : "Forward to Next"}
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

        {/* OR Generation Modal */}
        {showORModal && (
          <ORGenerationModal
            request={request}
            onClose={() => {
              setShowORModal(false);
            }}
            onSuccess={() => {
              setShowORModal(false);
              onClose(); // Close the request details modal
            }}
          />
        )}

        {/* Physical Inspection Start Modal */}
        {showInspectionStartModal && (
          <div className="fixed inset-0 z-[60]">
            <div
              className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px]"
              onClick={() => {
                setShowInspectionStartModal(false);
                setInspectionStartComment("");
              }}
            />
            <div className="fixed inset-y-0 right-0 z-10 w-full sm:w-[min(94vw,40rem)] max-w-[100vw] h-full bg-[#f7f9fc] shadow-[-8px_0_28px_rgba(0,0,0,0.16)] border-l border-slate-200/90 flex flex-col overflow-hidden">
              {/* Header */}
              <div className="bg-white border-b border-slate-200 px-5 py-3.5 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center shrink-0">
                    <ClipboardCheck className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide leading-tight">
                      Initiate Physical Inspection
                    </h3>
                    <p className="text-[11px] font-medium text-slate-500 mt-0.5 truncate">
                      Print required forms and forward to the Inspection Team.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowInspectionStartModal(false);
                    setInspectionStartComment("");
                  }}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
                  aria-label="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Body */}
              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {/* Request Summary Strip */}
                <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      Reference No.
                    </p>
                    <p className="text-xs font-extrabold text-blue-600 mt-0.5">
                      {request.reference_number}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      Applicant
                    </p>
                    <p className="text-xs font-bold text-slate-900 uppercase mt-0.5 truncate">
                      {request.applicant_name || request.full_name}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      Business Name
                    </p>
                    <p className="text-xs font-bold text-slate-800 uppercase mt-0.5 truncate">
                      {additionalDetails?.businessName || "—"}
                    </p>
                  </div>
                </div>

                {/* Step 1: Print Official Forms */}
                <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-amber-100 text-amber-700 text-[11px] font-bold flex items-center justify-center shrink-0">
                      1
                    </span>
                    <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                      Print Required Documents
                    </h4>
                  </div>
                  <div className="rounded-xl bg-amber-50/90 border border-amber-200/80 px-3.5 py-2.5 flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <p className="text-xs text-amber-900 leading-relaxed">
                      Print the{" "}
                      <span className="font-semibold">
                        Business Permit Application &amp; Inspection Form
                      </span>{" "}
                      first so the inspection committee can record their on-site findings.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPdfPreview(true)}
                    className="w-full flex items-center justify-between p-3.5 bg-slate-50 hover:bg-blue-50/70 border border-slate-200 hover:border-blue-400 rounded-xl transition-all group"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-lg bg-white border border-slate-200 group-hover:border-blue-200 group-hover:bg-blue-600 text-slate-600 group-hover:text-white flex items-center justify-center transition-colors">
                        <Printer className="w-4 h-4" />
                      </div>
                      <div className="text-left">
                        <p className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                          Preview &amp; Print PDF
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Open the official application &amp; inspection forms
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600 group-hover:translate-x-0.5 transition-all" />
                  </button>
                </div>

                {/* Step 2: Optional Notes */}
                <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold flex items-center justify-center shrink-0">
                      2
                    </span>
                    <label className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                      Notes for Inspection Team{" "}
                      <span className="text-slate-400 font-semibold">(Optional)</span>
                    </label>
                  </div>
                  <textarea
                    value={inspectionStartComment}
                    onChange={(e) => setInspectionStartComment(e.target.value)}
                    placeholder="Add any notes, landmarks, or instructions for the inspection team..."
                    className="w-full px-3.5 py-2.5 bg-slate-50/60 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 text-xs sm:text-sm font-medium text-slate-800 outline-none resize-none transition-colors"
                    rows="4"
                  />
                </div>
              </div>

              {/* Sticky Footer */}
              <div className="px-5 py-3 bg-white border-t border-slate-200 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setShowInspectionStartModal(false);
                    setInspectionStartComment("");
                  }}
                  className="px-4 py-2 rounded-lg text-xs font-bold text-slate-500 uppercase tracking-wider hover:bg-slate-100 transition-colors text-center"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleStartInspection(request)}
                  disabled={isUpdatingInspection}
                  className="px-6 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider shadow-sm active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isUpdatingInspection ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <ClipboardCheck className="w-4 h-4" />
                  )}
                  <span>
                    {isUpdatingInspection
                      ? "Updating Status..."
                      : "I Have Printed, Start Inspection"}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}

// Action Modal Component
function ActionModal({
  request,
  actionType,
  comment,
  setComment,
  onSubmit,
  onClose,
  processing,
  currentStep,
  userSignature,
  history = [],
}) {
  // Dynamic config based on current step
  const isReviewStep =
    currentStep?.status === "staff_review" ||
    ["staff_review", "pending", "submitted", "returned"].includes(
      request.status,
    );

  const isEsignRole =
    currentStep &&
    currentStep.officialRole &&
    currentStep.officialRole !== "None";
  const canUseEsign =
    actionType === "approve" &&
    !isReviewStep &&
    ![
      "oic_review",
      "ready",
      "ready_for_pickup",
      "Treasury",
      "physical_inspection",
      "verifying",
    ].includes(request.status);

  const parsedDetails = (() => {
    try {
      if (typeof request.details === "string") return JSON.parse(request.details);
      if (request.details && typeof request.details === "object") return request.details;
    } catch { }
    return {};
  })();
  const isOnlineDelivery =
    String(
      request.pickup_method ||
      parsedDetails.pickup_method ||
      parsedDetails.pickupMethod ||
      request.pickupMethod ||
      "pickup",
    )
      .toLowerCase()
      .trim() === "online";

  const config = {
    approve: request.status === "physical_inspection"
      ? {
        title: "Submit Inspection",
        description:
          "Submit the physical inspection result and send it to the next step.",
        icon: ClipboardCheck,
        iconBg: "bg-amber-100",
        iconColor: "text-amber-600",
        buttonBg: "bg-amber-600 hover:bg-amber-700",
        buttonText: "Submit",
      }
      : isReviewStep
        ? {
          title: "Verify & Forward Request",
          description:
            "I confirm that the resident is legitimate and the request is valid.",
          icon: CheckCircle,
          iconBg: "bg-blue-100",
          iconColor: "text-blue-600",
          buttonBg: "bg-blue-600 hover:bg-blue-700",
          buttonText: "Verify",
        }
        : request.status === "oic_review"
          ? {
            title: "Ready for Pickup",
            description:
              "Mark this certificate as ready for the resident to collect.",
            icon: CheckCircle,
            iconBg: "bg-indigo-100",
            iconColor: "text-indigo-600",
            buttonBg: "bg-indigo-600 hover:bg-indigo-700",
            buttonText: "Ready to Pickup",
          }
          : ["ready", "ready_for_pickup"].includes(request.status)
            ? {
              title: "Release Certificate",
              description:
                "Confirm that this certificate has been officially released to the resident.",
              icon: CheckCircle,
              iconBg: "bg-green-100",
              iconColor: "text-green-600",
              buttonBg: "bg-green-600 hover:bg-green-700",
              buttonText: "Confirm Release",
            }
            : {
              title:
                String(request.status || "").toLowerCase() === "verifying"
                  ? "Verify Inspection"
                  : (String(request.status || "").toLowerCase().includes("witness") ||
                    String(currentStep?.name || "").toLowerCase().includes("witness") ||
                    String(request.workflow_assignment?.step_name || "").toLowerCase().includes("witness"))
                    ? "Witness & Sign Request"
                    : "Approve Request",
              description:
                String(request.status || "").toLowerCase() === "verifying"
                  ? "Confirm the physical inspection result and sign to forward this request."
                  : (String(request.status || "").toLowerCase().includes("witness") ||
                    String(currentStep?.name || "").toLowerCase().includes("witness") ||
                    String(request.workflow_assignment?.step_name || "").toLowerCase().includes("witness"))
                    ? "Confirm you witnessed the Oath of Undertaking and sign to forward this request to the Barangay Chairman."
                    : "Are you sure you want to approve this certificate request?",
              icon: CheckCircle,
              iconBg: "bg-green-100",
              iconColor: "text-green-600",
              buttonBg: "bg-green-600 hover:bg-green-700",
              buttonText:
                String(request.status || "").toLowerCase() === "verifying"
                  ? "Verified"
                  : (String(request.status || "").toLowerCase().includes("witness") ||
                    String(currentStep?.name || "").toLowerCase().includes("witness") ||
                    String(request.workflow_assignment?.step_name || "").toLowerCase().includes("witness"))
                    ? "Witness"
                    : currentStep?.status === "Treasury" ||
                      request.status === "Treasury"
                      ? "Mark as Paid & Generate OR"
                      : currentStep?.status === "captain_approval" ||
                        request.status === "captain_approval"
                        ? "Approve Request"
                        : "Forward Request",
            },
    reject: isReviewStep
      ? {
        title: "Mark as Not Legitimate",
        description:
          "Please provide a reason why this request is not legitimate.",
        icon: XCircle,
        iconBg: "bg-red-100",
        iconColor: "text-red-600",
        buttonBg: "bg-red-600 hover:bg-red-700",
        buttonText: "Reject Request",
      }
      : {
        title: "Reject Request",
        description: "Please provide a reason for rejecting this request.",
        icon: XCircle,
        iconBg: "bg-red-100",
        iconColor: "text-red-600",
        buttonBg: "bg-red-600 hover:bg-red-700",
        buttonText: "Reject Request",
      },
    return: {
      title: "Send Back for Revision",
      description: "Please specify what needs to be corrected or updated.",
      icon: RotateCcw,
      iconBg: "bg-orange-100",
      iconColor: "text-orange-600",
      buttonBg: "bg-orange-600 hover:bg-orange-700",
      buttonText: "Send Back",
    },
    send_back_to_start: {
      title: "Send Back to Staff",
      description:
        "This will reset the approval workflow and send it back to the first stage (Staff Review).",
      icon: RotateCcw,
      iconBg: "bg-red-50",
      iconColor: "text-red-700",
      buttonBg: "bg-red-700 hover:bg-red-800",
      buttonText: "Send Back",
    },
  };

  const cfg = config[actionType];
  const Icon = cfg.icon;
  useScrollLock(true);

  const ACTION_SLIDE_MS = 280;
  const ACTION_SLIDE_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
  const [actionSlideIn, setActionSlideIn] = useState(false);
  const actionClosingRef = useRef(false);
  const actionCloseTimerRef = useRef(null);

  const handleSmoothClose = () => {
    if (processing || actionClosingRef.current) return;
    actionClosingRef.current = true;
    setActionSlideIn(false);
    actionCloseTimerRef.current = setTimeout(() => {
      actionClosingRef.current = false;
      onClose();
    }, ACTION_SLIDE_MS);
  };

  useEffect(() => {
    actionClosingRef.current = false;
    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setActionSlideIn(true));
    });
    const onKeyDown = (e) => {
      if (e.key === "Escape") handleSmoothClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      clearTimeout(actionCloseTimerRef.current);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[60] overflow-hidden">
      <div
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px]"
        style={{
          opacity: actionSlideIn ? 1 : 0,
          transition: `opacity ${ACTION_SLIDE_MS}ms ${ACTION_SLIDE_EASE}`,
        }}
        onClick={handleSmoothClose}
        onTouchMove={(e) => e.preventDefault()}
      />

      <div
        className="fixed inset-y-0 right-0 z-10 h-full w-full sm:w-[min(96vw,54rem)] lg:w-[min(78vw,60rem)] max-w-[100vw] bg-white rounded-none shadow-[-8px_0_28px_rgba(0,0,0,0.16)] border-l border-slate-200/90 flex flex-col overflow-hidden font-sans uppercase [&_.font-mono]:font-sans"
        style={{
          transform: actionSlideIn ? "translate3d(0, 0, 0)" : "translate3d(100%, 0, 0)",
          transition: `transform ${ACTION_SLIDE_MS}ms ${ACTION_SLIDE_EASE}`,
          willChange: "transform",
        }}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-2.5 border-b border-gray-100 flex items-center justify-between gap-3 bg-white shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`w-8 h-8 sm:w-9 sm:h-9 ${cfg.iconBg} rounded-lg flex items-center justify-center shrink-0`}>
              <Icon className={`w-4 h-4 sm:w-5 sm:h-5 ${cfg.iconColor}`} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-gray-900 tracking-tight leading-tight truncate">{cfg.title}</h2>
              <p className="text-[11px] font-medium text-gray-500 leading-tight truncate">{cfg.description}</p>
            </div>
          </div>
          <button
            onClick={handleSmoothClose}
            className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors shrink-0"
            aria-label="Close"
          >
            <X className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>

        {/* Body - Split Grid */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-50/50">
          <div className="flex flex-col md:grid md:grid-cols-12 gap-4 sm:gap-6">
            {/* LEFT COLUMN: Context (Span 4) */}
            <div className="w-full md:col-span-4 flex flex-col gap-3 sm:gap-4">
              <div className="bg-white rounded-2xl p-4 sm:p-5 border border-gray-100 shadow-sm">
                <div className="flex items-center gap-2 pb-2.5 sm:pb-3 border-b border-gray-100 mb-3 sm:mb-4">
                  <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse"></span>
                  <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Request Context</p>
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                  <div className="col-span-2">
                    <p className="text-[9px] text-gray-400 uppercase font-bold tracking-wider mb-1">Reference No</p>
                    <p className="font-mono font-bold text-blue-600 text-sm sm:text-base tracking-tight">{request.reference_number}</p>
                  </div>
                  <div className="col-span-2">
                    <p className="text-[9px] text-gray-400 uppercase font-bold tracking-wider mb-1">Applicant</p>
                    <p className="font-bold text-gray-900 uppercase text-xs sm:text-sm tracking-tight">{request.applicant_name || request.full_name}</p>
                  </div>
                  <div>
                    <p className="text-[9px] text-gray-400 uppercase font-bold tracking-wider mb-1">Stage</p>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-gray-100 border border-gray-200 text-[10px] font-bold text-gray-600 uppercase">
                      {formatRequestStatus(
                        request.status,
                        request.certificate_type,
                        currentStep?.name ||
                        request.workflow_assignment?.step_name,
                      )}
                    </span>
                  </div>
                  <div>
                    <p className="text-[9px] text-gray-400 uppercase font-bold tracking-wider mb-1">Type</p>
                    <p className="font-bold text-gray-700 text-xs uppercase truncate">{request.certificate_type?.replace(/_/g, " ")}</p>
                  </div>
                  {request.contact_number && (
                    <div className="col-span-2">
                      <p className="text-[9px] text-gray-400 uppercase font-bold tracking-wider mb-1">Contact No.</p>
                      <p className="font-bold text-gray-900 text-xs sm:text-sm font-sans">{request.contact_number}</p>
                    </div>
                  )}
                  {request.purpose && (
                    <div className="col-span-2">
                      <p className="text-[9px] text-gray-400 uppercase font-bold tracking-wider mb-1">Purpose</p>
                      <p className="font-medium text-gray-700 text-xs uppercase leading-relaxed">{request.purpose}</p>
                    </div>
                  )}
                </div>
              </div>

              <div className="p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-blue-50 border border-blue-100">
                <p className="text-[10px] font-semibold text-blue-800 uppercase leading-relaxed opacity-85">
                  This action will be logged in the official audit trail and cannot be undone.
                </p>
              </div>
            </div>

            {/* RIGHT COLUMN: Actions (Span 8) */}
            <div className="w-full md:col-span-8 flex flex-col gap-3 sm:gap-4">
              {/* Comments Section */}
              <div className="bg-white rounded-xl sm:rounded-2xl border border-gray-200 shadow-sm p-1 transition-all focus-within:ring-2 focus-within:ring-blue-500 focus-within:border-blue-500 min-h-[120px] md:min-h-[160px] flex-1">
                <textarea
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  className="w-full h-full min-h-[110px] p-3.5 sm:p-5 bg-transparent border-none focus:ring-0 text-xs sm:text-sm font-medium text-gray-700 placeholder:text-gray-400 resize-none rounded-xl"
                  placeholder={actionType === "approve"
                    ? "Add optional notes, remarks, or specific instructions for the next step..."
                    : "REQUIRED: Please provide a detailed justification for this decision..."}
                />
              </div>

              {/* Signature Preview (Conditional) */}
              {canUseEsign && (
                <div className="border-t-2 border-dashed border-gray-200 pt-3 sm:pt-4 shrink-0">
                  <div className="flex items-center justify-between mb-2 sm:mb-3">
                    <div className="flex items-center gap-2">
                      <div className="p-1.5 bg-blue-50 rounded-lg text-blue-600"><Shield className="w-4 h-4" /></div>
                      <p className="text-[10px] font-bold text-gray-900 uppercase tracking-wider">Digital Authorization</p>
                    </div>
                    <p className="text-[9px] font-bold text-gray-400 uppercase">{isEsignRole ? currentStep.officialRole : "Official Sign"}</p>
                  </div>
                  {userSignature ? (
                    <div className="bg-white rounded-xl border border-blue-200 p-1 shadow-sm">
                      <div className="relative h-24 sm:h-28 flex items-center justify-center rounded-xl bg-emerald-50/30 border-2 border-dashed border-emerald-500/20 overflow-hidden">
                        <img
                          src={userSignature}
                          className="h-full object-contain p-3 mix-blend-multiply"
                          alt="Signature Preview"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-center gap-3">
                      <div className="p-1.5 bg-amber-100 rounded-lg text-amber-600 shrink-0">
                        <AlertTriangle className="w-4 h-4" />
                      </div>
                      <p className="text-[11px] font-bold text-amber-800 uppercase leading-relaxed">
                        No saved signature found. Please upload your signature in Settings to use this option.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-2.5 bg-white border-t border-gray-100 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2 shrink-0">
          <button
            onClick={handleSmoothClose}
            disabled={processing}
            className="w-full sm:w-auto px-4 py-2 rounded-lg text-xs font-bold text-gray-500 uppercase tracking-wider hover:bg-gray-100 transition-colors text-center"
          >
            Cancel
          </button>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3">
            {actionType === "approve" && canUseEsign ? (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3">
                {!isOnlineDelivery && (
                  <button
                    onClick={() => onSubmit(null, null, null, comment)}
                    disabled={processing}
                    className="w-full sm:w-auto px-5 sm:px-6 py-2.5 sm:py-3 rounded-xl border border-gray-200 text-xs font-bold text-gray-600 uppercase tracking-wider hover:border-emerald-300 hover:text-emerald-700 hover:bg-emerald-50/50 transition-all disabled:opacity-50 text-center"
                  >
                    {cfg.buttonText} Without Signature
                  </button>
                )}

                <div className="relative group w-full sm:w-auto">
                  <button
                    onClick={() => {
                      if (!userSignature) {
                        toast.error("Please upload your signature in Settings to use this option.");
                        return;
                      }
                      onSubmit(userSignature, null, null, comment);
                    }}
                    disabled={processing || !userSignature}
                    className={`w-full sm:w-auto px-6 sm:px-8 py-2.5 sm:py-3 bg-emerald-600 text-white rounded-xl text-xs font-bold uppercase tracking-wider shadow-md hover:bg-emerald-700 active:scale-95 transition-all flex items-center justify-center gap-2 ${!userSignature ? "opacity-30 cursor-not-allowed grayscale" : ""
                      }`}
                  >
                    {processing ? (
                      <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <PenTool className="w-4 h-4" />
                    )}
                    <span>{cfg.buttonText} With Signature</span>
                  </button>

                  {isEsignRole && !userSignature && (
                    <p className="absolute -top-9 right-0 text-[10px] font-bold text-rose-500 uppercase animate-pulse whitespace-nowrap bg-white/95 px-2.5 py-1 rounded-lg border border-rose-100 shadow-sm pointer-events-none">
                      ⚠️ Upload signature in Settings
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <button
                onClick={() => onSubmit(null, null, null, comment)}
                disabled={
                  processing ||
                  (["reject", "return"].includes(actionType) && !comment.trim())
                }
                className={`w-full sm:w-auto px-6 sm:px-8 py-2.5 sm:py-3 ${cfg.buttonBg} text-white rounded-xl text-xs font-bold uppercase tracking-wider shadow-md active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed`}
              >
                {processing ? (
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <cfg.icon className="w-4 h-4" />
                )}
                <span>{cfg.buttonText}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// Default officials data (fallback) - Same as BarangayClearanceModal
const defaultOfficials = {
  chairman: "ALEXANDER C. MANIO",
  secretary: "ROYCE ANN C. GALVEZ",
  treasurer: "MA. LUZ S. REYES",
  skChairman: "JOHN RUZZEL C. SANTOS",
  councilors: [
    "JOELITO C. MANIO",
    "ENGELBERT M. INDUCTIVO",
    "NORMANDO T. SANTOS",
    "JOPHET M. TURLA",
    "JOHN BRYAN C. CRUZ",
    "ARNEL D. BERNARDINO",
    "LORENA G. LOPEZ",
  ],
  administrator: "ROBERT D. SANTOS",
  assistantSecretary: "PERLITA C. DE JESUS",
  assistantAdministrator: "KHINZ JANZL V. BARROGA",
  recordKeeper: "EMIL D. ROBLES",
  clerk: "CIELITO B. DE LEON",
  contactInfo: {
    address: "Purok 2 (Sitio Banawe) Barangay Iba O' Este, Calumpit, Bulacan",
    contactPerson: "Sec. Royce Ann C. Galvez",
    telephone: "0967 631 9168",
    email: "anneseriousme@gmail.com",
  },
  headerInfo: {
    country: "Republic of the Philippines",
    province: "Province of Bulacan",
    municipality: "Municipality of Calumpit",
    barangayName: "BARANGAY IBA O' ESTE",
    officeName: "Office of the Punong Barangay",
  },
  logos: {
    leftLogo: "/iba-o-este.png",
    rightLogo: "/calumpit.png",
    logoSize: 115,
    captainImage: "/images/brgycaptain.png",
  },
  headerStyle: {
    bgColor: "#ffffff",
    borderColor: "#1e40af",
    fontFamily: "default",
  },
  countryStyle: {
    color: "#4b5563",
    size: 12,
    fontWeight: "normal",
    fontFamily: "default",
  },
  provinceStyle: {
    color: "#4b5563",
    size: 12,
    fontWeight: "normal",
    fontFamily: "default",
  },
  municipalityStyle: {
    color: "#4b5563",
    size: 12,
    fontWeight: "normal",
    fontFamily: "default",
  },
  barangayNameStyle: {
    color: "#1e40af",
    size: 20,
    fontWeight: "bold",
    fontFamily: "default",
  },
  officeNameStyle: {
    color: "#6b7280",
    size: 11,
    fontWeight: "normal",
    fontFamily: "default",
  },
  sidebarStyle: {
    bgColor: "#1e40af",
    gradientEnd: "#1e3a8a",
    textColor: "#ffffff",
    labelColor: "#fde047",
    titleSize: 14,
    textSize: 11,
    fontFamily: "default",
  },
  bodyStyle: {
    bgColor: "#ffffff",
    textColor: "#1f2937",
    titleColor: "#1e3a8a",
    titleSize: 24,
    textSize: 14,
    fontFamily: "default",
  },
  footerStyle: {
    bgColor: "#f9fafb",
    textColor: "#374151",
    borderColor: "#d1d5db",
    textSize: 9,
    fontFamily: "default",
  },
};

// Certificate Preview Modal Component
/** Wait for certificate images (signatures, logos) before html2canvas capture. */
function waitForDocumentImages(root, timeoutMs = 2000) {
  if (!root) return Promise.resolve();
  const imgs = Array.from(root.querySelectorAll("img"));
  return Promise.all(
    imgs.map(
      (img) =>
        new Promise((resolve) => {
          if (img.complete && img.naturalWidth > 0) return resolve();
          const done = () => resolve();
          img.addEventListener("load", done, { once: true });
          img.addEventListener("error", done, { once: true });
          setTimeout(done, timeoutMs);
        }),
    ),
  );
}

/** Inline live img sources so print/PDF windows keep signatures (data URLs). */
async function cloneCertificateWithEmbeddedImages(sourceEl) {
  const clone = sourceEl.cloneNode(true);
  const liveImgs = sourceEl.querySelectorAll("img");
  const cloneImgs = clone.querySelectorAll("img");

  await Promise.all(
    Array.from(cloneImgs).map(async (img, idx) => {
      const live = liveImgs[idx];
      if (!live) return;
      if (live.naturalWidth > 0 && live.naturalHeight > 0) {
        img.dataset.nw = String(live.naturalWidth);
        img.dataset.nh = String(live.naturalHeight);
      }
      const src = live.currentSrc || live.src;
      if (!src) return;

      if (src.startsWith("data:")) {
        img.setAttribute("src", src);
        return;
      }

      try {
        if (live.complete && live.naturalWidth > 0) {
          const canvas = document.createElement("canvas");
          canvas.width = live.naturalWidth;
          canvas.height = live.naturalHeight;
          canvas.getContext("2d").drawImage(live, 0, 0);
          img.setAttribute("src", canvas.toDataURL("image/png"));
          return;
        }
        const resp = await fetch(src);
        const blob = await resp.blob();
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        img.setAttribute("src", dataUrl);
      } catch {
        img.setAttribute("src", src);
      }
    }),
  );

  return clone;
}

/** html2canvas often drops mix-blend-mode signatures on white backgrounds and ignores CSS object-fit: contain. */
function normalizeCloneForCanvasCapture(clonedDoc) {
  if (!clonedDoc) return;
  clonedDoc.querySelectorAll(".mix-blend-multiply, [style*='mix-blend-mode']").forEach((el) => {
    el.classList.remove("mix-blend-multiply");
    el.style.mixBlendMode = "normal";
  });
  clonedDoc.querySelectorAll(".certificate-container, html, body").forEach((el) => {
    el.style.overflow = "visible";
  });
  clonedDoc.querySelectorAll("img.object-contain, img[style*='object-fit']").forEach((img) => {
    if (img.dataset.containApplied === "1") return;
    const nw = Number(img.dataset.nw) || img.naturalWidth;
    const nh = Number(img.dataset.nh) || img.naturalHeight;
    if (!nw || !nh) return;
    const rect = img.getBoundingClientRect();
    const boxW = rect.width || img.clientWidth || img.offsetWidth;
    const boxH = rect.height || img.clientHeight || img.offsetHeight;
    if (!boxW || !boxH) return;
    const scale = Math.min(boxW / nw, boxH / nh);
    const fitW = Math.round(nw * scale * 100) / 100;
    const fitH = Math.round(nh * scale * 100) / 100;
    const parent = img.parentElement;
    const isFlexCentered =
      parent &&
      parent.classList.contains("flex") &&
      parent.classList.contains("items-center") &&
      parent.classList.contains("justify-center");
    img.dataset.containApplied = "1";
    img.classList.remove("w-full", "h-full");
    img.style.width = `${fitW}px`;
    img.style.height = `${fitH}px`;
    img.style.maxWidth = `${fitW}px`;
    img.style.maxHeight = `${fitH}px`;
    if (!isFlexCentered) {
      const padX = Math.max(0, (boxW - fitW) / 2);
      const padY = Math.max(0, (boxH - fitH) / 2);
      if (padX > 0.5) {
        img.style.marginLeft = `${padX}px`;
        img.style.marginRight = `${padX}px`;
      }
      if (padY > 0.5) {
        img.style.marginTop = `${padY}px`;
        img.style.marginBottom = `${padY}px`;
      }
    }
  });
}

const CAPTAIN_SIGNATURE_ROLES = [
  "BRGY. CHAIRMAN",
  "BRGY. CHAIRMAN",
  "CHAIRMAN",
  "BARANGAY CHAIRMAN",
  "PUNONG BARANGAY",
  "CAPTAIN",
  "PUNONG",
];

function computeLastReturnTimeFromHistory(history) {
  const PROGRESS_ACTIONS = [
    "create",
    "submitted",
    "submit",
    "approve",
    "forward",
    "physical_inspection",
    "pickup",
    "release",
    "return_to_pickup",
  ];
  const returnEvents = (history || []).filter((h) => {
    const action = (h.action || "").toLowerCase();
    const newStatus = (h.new_status || "").toLowerCase();
    if (PROGRESS_ACTIONS.includes(action)) return false;
    if (
      [
        "reject",
        "return",
        "send_back_to_start",
        "send_back",
        "sent_back",
        "cancel",
        "reset",
      ].some((a) => action.includes(a))
    ) {
      return true;
    }
    if (["rejected", "returned", "cancelled"].includes(newStatus)) return true;
    return false;
  });
  return returnEvents.length > 0
    ? Math.max(...returnEvents.map((h) => new Date(h.created_at).getTime()))
    : 0;
}

function splitPurposesList(purpose) {
  if (!purpose) return [];
  if (Array.isArray(purpose)) {
    return purpose.flatMap((p) => splitPurposesList(p));
  }
  const raw = String(purpose).trim();
  if (!raw) return [];

  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const items = [];
  for (const line of lines) {
    // Do not split on " / " — official purpose labels use slashes (e.g. WORK / JOB APPLICATION).
    // Multiple purposes are separated by newlines (or semicolons below).
    if (line.includes(" ; ")) {
      items.push(...line.split(/\s*;\s*/).map((p) => p.trim()).filter(Boolean));
    } else {
      items.push(line);
    }
  }

  return items
    .map((item) => item.replace(/^(\d+[\.\)]\s*|[•\-\*]\s*)/, "").trim())
    .filter(Boolean);
}

/** Letter for standard certs & business clearance. Legal for the physical inspection form and Job Seeker B. */
const CERT_PAGE_SIZES = {
  a4: {
    id: "a4",
    widthMm: 210,
    heightMm: 297,
    widthPx: 794,
    heightPx: 1123,
    jsPdfFormat: "a4",
  },
  letter: {
    id: "letter",
    widthMm: 215.9,
    heightMm: 279.4,
    widthPx: 816,
    heightPx: 1056,
    jsPdfFormat: "letter",
  },
  legal: {
    id: "legal",
    widthMm: 215.9,
    heightMm: 355.6,
    widthPx: 816,
    heightPx: 1344,
    jsPdfFormat: "legal",
  },
};

function getCertificatePageSpec({
  certificateType,
  businessPreviewVariant = "default",
  jobSeekerVariant = null,
} = {}) {
  const type = String(certificateType || "").toLowerCase();
  if (type === "business_permit") {
    if (businessPreviewVariant === "inspection") {
      return CERT_PAGE_SIZES.legal;
    }
    return CERT_PAGE_SIZES.letter;
  }
  if (type === "first_time_job_seeker") {
    if (jobSeekerVariant === "JOB SEEKER B") {
      return CERT_PAGE_SIZES.legal;
    }
    return CERT_PAGE_SIZES.letter;
  }
  return CERT_PAGE_SIZES.letter;
}

/** Capture certificate DOM into one canvas per page (shared by PDF + JPG export). */
async function captureCertificateCanvasesFromElement(
  certificateEl,
  pageSpec = CERT_PAGE_SIZES.a4,
  captureScale = 2,
) {
  const spec = pageSpec?.widthMm ? pageSpec : CERT_PAGE_SIZES.a4;
  const { default: html2canvas } = await import("html2canvas");

  const element = await cloneCertificateWithEmbeddedImages(certificateEl);

  let allCSS = "";
  Array.from(document.styleSheets).forEach((sheet) => {
    try {
      Array.from(sheet.cssRules || []).forEach((rule) => {
        allCSS += rule.cssText + "\n";
      });
    } catch (_e) { }
  });

  const linkHrefs = Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
    .map((l) => l.href)
    .filter(Boolean);

  const iframe = document.createElement("iframe");
  iframe.style.visibility = "hidden";
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = `${spec.widthMm}mm`;
  iframe.style.height = `${spec.heightMm}mm`;
  iframe.style.border = "none";
  iframe.style.zIndex = "-9999";
  document.body.appendChild(iframe);

  const iframeDoc = iframe.contentWindow.document;

  iframeDoc.write(`<!DOCTYPE html>
      <html>
        <head>
          <meta charset="UTF-8" />
          ${linkHrefs.map((href) => `<link rel="stylesheet" href="${href}" />`).join("\n")}
          <style>
            ${allCSS}
            html, body {
              margin: 0;
              padding: 0;
              width: ${spec.widthMm}mm;
              min-height: ${spec.heightMm}mm;
              background: white;
              overflow: visible;
            }
            .certificate-container {
              width: ${spec.widthMm}mm !important;
              min-height: ${spec.id === "business_permit" ? "0 !important" : `${spec.heightMm}mm !important`};
              height: ${spec.id === "business_permit" ? "auto !important" : `${spec.heightMm}mm !important`};
              max-height: ${spec.id === "business_permit" ? "none !important" : `${spec.heightMm}mm !important`};
              box-sizing: border-box !important;
              margin: 0 !important;
              box-shadow: none !important;
              overflow: hidden !important;
              display: flex !important;
              flex-direction: column !important;
            }
            .certificate-container .cert-header-section {
              flex-shrink: 0 !important;
            }
            .certificate-container .cert-main-content {
              flex: 1 1 0% !important;
              min-height: 0 !important;
            }
            .certificate-container .cert-doc-body {
              flex: 1 1 0% !important;
              min-height: 0 !important;
            }
            .certificate-container:not([data-inspection="1"]) .cert-footer-anchor {
              margin-top: auto !important;
              flex-shrink: 0 !important;
            }
            .certificate-container[data-inspection="1"] {
              height: ${spec.heightMm}mm !important;
              min-height: ${spec.heightMm}mm !important;
            }
            .certificate-container[data-inspection="1"] .cert-footer-anchor {
              margin-top: auto !important;
              flex-shrink: 0 !important;
            }
            .certificate-container[data-inspection="1"] .inspection-page-bottom-spacer {
              flex: 1 1 auto !important;
              min-height: 0 !important;
            }
            .certificate-container[data-inspection="1"] .inspection-approval-receipt-section {
              margin-top: 0 !important;
              flex-shrink: 0 !important;
            }
            .certificate-container[data-inspection="1"] .inspection-official-receipt-table {
              margin-bottom: 0 !important;
            }
            .cert-header-section {
              border-bottom: 2px solid #111827 !important;
            }
            @page { size: ${spec.widthMm}mm ${spec.heightMm}mm; margin: 0; }
            .mix-blend-multiply {
              mix-blend-mode: normal !important;
            }
            * {
              letter-spacing: normal !important;
            }
          </style>
        </head>
        <body>
          ${element.outerHTML}
        </body>
      </html>`);
  iframeDoc.close();

  await new Promise((resolve) => {
    iframe.onload = () => setTimeout(resolve, 150);
    setTimeout(resolve, 350);
  });

  const containers = Array.from(
    iframeDoc.querySelectorAll(".certificate-container"),
  );

  const canvases = [];
  const targets = containers.length > 1 ? containers : [containers[0] || iframeDoc.body];
  for (const target of targets) {
    await waitForDocumentImages(target);
    normalizeCloneForCanvasCapture(iframeDoc);
    const canvas = await html2canvas(target, {
      scale: captureScale,
      useCORS: true,
      allowTaint: true,
      backgroundColor: "#ffffff",
      logging: false,
      windowWidth: iframe.offsetWidth,
      windowHeight: iframe.offsetHeight,
      onclone: (_el, clonedDoc) => normalizeCloneForCanvasCapture(clonedDoc),
    });
    canvases.push(canvas);
  }

  document.body.removeChild(iframe);
  return canvases;
}

/** Build certificate JPG data URLs from DOM (one per page). */
async function buildCertificateJpgDataUrlsFromElement(
  certificateEl,
  pageSpec = CERT_PAGE_SIZES.a4,
  { captureScale = 2, quality = 0.95 } = {},
) {
  const canvases = await captureCertificateCanvasesFromElement(
    certificateEl,
    pageSpec,
    captureScale,
  );
  return canvases.map((canvas) => canvas.toDataURL("image/jpeg", quality));
}

/** Build certificate PDF from DOM (shared by Download + Print). */
async function buildCertificatePdfFromElement(
  certificateEl,
  pageSpec = CERT_PAGE_SIZES.a4,
  {
    captureScale = 2,
    imageMime = "image/png",
    imageQuality = 1.0,
  } = {},
) {
  const spec = pageSpec?.widthMm ? pageSpec : CERT_PAGE_SIZES.a4;
  const pdfImageFormat = imageMime === "image/jpeg" ? "JPEG" : "PNG";
  const toImageData = (canvas) =>
    imageMime === "image/jpeg"
      ? canvas.toDataURL("image/jpeg", imageQuality)
      : canvas.toDataURL("image/png", imageQuality);

  const [{ default: jsPDF }, canvases] = await Promise.all([
    import("jspdf"),
    captureCertificateCanvasesFromElement(certificateEl, spec, captureScale),
  ]);

  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: spec.jsPdfFormat,
    compress: true,
  });

  const pdfW = spec.widthMm;
  const pdfH = spec.heightMm;

  canvases.forEach((canvas, idx) => {
    if (idx > 0) {
      pdf.addPage(spec.jsPdfFormat, "portrait");
    }
    const imgData = toImageData(canvas);
    const imgWidthMm = pdfW;
    const imgHeightMm = (canvas.height * pdfW) / canvas.width;

    if (imgHeightMm <= pdfH) {
      pdf.addImage(imgData, pdfImageFormat, 0, 0, imgWidthMm, imgHeightMm, undefined, "FAST");
    } else {
      const scale = pdfH / imgHeightMm;
      const scaledWidth = imgWidthMm * scale;
      const xOffset = (pdfW - scaledWidth) / 2;
      pdf.addImage(imgData, pdfImageFormat, xOffset, 0, scaledWidth, pdfH, undefined, "FAST");
    }
  });

  return pdf;
}

/** Final chairman step for business clearance (not physical-inspection captain). */
function isBusinessPermitFinalCaptainStepName(stepName) {
  const step = String(stepName || "").toLowerCase();
  if (!step) return false;
  if (step.includes("physical") || step.includes("inspection")) return false;
  if (step.includes("preparation") || step.includes("releasing")) return false;
  return (
    step.includes("business permit") &&
    (step.includes("captain") ||
      step.includes("chairman") ||
      step.includes("punong"))
  );
}

function findBusinessPermitFinalCaptainApproval(history, lastReturnTime = 0) {
  if (!history?.length) return null;
  return (
    [...history]
      .filter((h) => {
        if (new Date(h.created_at).getTime() <= lastReturnTime) return false;
        if (h.action !== "approve" && h.action !== "forward") return false;
        return isBusinessPermitFinalCaptainStepName(h.step_name);
      })
      .sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      )[0] || null
  );
}

function isOrTreasuryWorkflowStep(stepName = "") {
  const step = String(stepName || "").toLowerCase();
  return (
    step.includes("finance") ||
    step.includes("treasury") ||
    step.includes("treasurer") ||
    step.includes("or prep")
  );
}

function isFinanceTreasurerHistoryEntry(h) {
  const prev = String(h.previous_status || "").toLowerCase();
  const step = String(h.step_name || "").toLowerCase();
  const role = String(h.official_role || h.officialRole || "").toLowerCase();
  const uRole = String(h.users?.role || "").toLowerCase();
  return (
    prev === "verifying" ||
    prev === "treasury" ||
    isOrTreasuryWorkflowStep(step) ||
    role.includes("treasurer") ||
    role.includes("finance") ||
    uRole.includes("treasurer")
  );
}

function pickFinanceTreasurerSignatureFromHistory(history, lastReturnTime = 0) {
  if (!history?.length) return null;
  const entry = [...history]
    .filter((h) => {
      if (!h.signature_data) return false;
      if (new Date(h.created_at).getTime() <= lastReturnTime) return false;
      if (!(h.action === "approve" || h.action === "forward")) return false;
      return isFinanceTreasurerHistoryEntry(h);
    })
    .sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    )[0];
  return entry?.signature_data || null;
}

function pickCaptainSignatureFromHistory(history, lastReturnTime = 0) {
  if (!history?.length) return null;
  const entry = [...history]
    .filter((h) => {
      if (!h.signature_data) return false;
      if (new Date(h.created_at).getTime() <= lastReturnTime) return false;
      if (!isCaptainWorkflowHistoryEntry(h)) return false;
      const uRole = (h.users?.role || "").toUpperCase();
      const hRole = (
        h.official_role ||
        h.officialRole ||
        h.privilege_role ||
        h.privilegeRole ||
        ""
      ).toUpperCase();
      if (CAPTAIN_SIGNATURE_ROLES.some((r) => hRole.includes(r) || uRole.includes(r))) {
        return true;
      }
      const sName = (h.step_name || "").toUpperCase();
      if (
        sName.includes("CAPTAIN") ||
        sName.includes("CHAIRMAN") ||
        sName.includes("PUNONG") ||
        hRole.includes("CAPTAIN") ||
        hRole.includes("CHAIRMAN") ||
        hRole.includes("PUNONG")
      ) {
        return true;
      }
      return (h.previous_status || "").toLowerCase() === "captain_approval";
    })
    .sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    )[0];
  return entry?.signature_data || null;
}

function CertificatePreviewModal({
  request,
  onClose,
  onBack,
  getTypeLabel,
  currentUser,
  userSignature,
  orRefreshKey = 0,
  initialJobSeekerPreviewTab = null,
  initialBusinessPreviewTab = null,
  presentation = "modal",
  enableDeliveryPublish = false,
  onDeliveryPublished,
}) {
  useScrollLock(true);
  const isSideSlide =
    presentation === "sideslide" ||
    presentation === "sideslide-compact" ||
    presentation === "side-slide";
  const isCompactSideSlide = presentation === "sideslide-compact";
  const SIDESLIDE_ANIM_MS = 320;
  const [sideSlidePhase, setSideSlidePhase] = useState(
    isSideSlide ? "entering" : "open",
  );
  const sideSlideClosingRef = useRef(false);

  useEffect(() => {
    if (!isSideSlide) return;
    sideSlideClosingRef.current = false;
    setSideSlidePhase("entering");
    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setSideSlidePhase("open"));
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [isSideSlide, request.id]);

  const dismissPreview = useCallback(() => {
    if (!isSideSlide) {
      onClose();
      return;
    }
    if (sideSlideClosingRef.current) return;
    sideSlideClosingRef.current = true;
    setSideSlidePhase("closing");
    window.setTimeout(() => {
      sideSlideClosingRef.current = false;
      onClose();
    }, SIDESLIDE_ANIM_MS);
  }, [isSideSlide, onClose]);

  const handlePreviewBack = useCallback(() => {
    if (isSideSlide) dismissPreview();
    else onBack();
  }, [isSideSlide, dismissPreview, onBack]);

  const sideSlideOpen = sideSlidePhase === "open";
  const sideSlideEasing = "cubic-bezier(0.32, 0.72, 0, 1)";
  const certificateRef = useRef(null);
  const businessPermitCertRef = useRef(null);
  const containerRef = useRef(null);
  const isBusinessPermitRequest =
    String(request.certificate_type || "").toLowerCase() === "business_permit";
  const isJobSeekerRequest =
    String(request.certificate_type || "").toLowerCase() === "first_time_job_seeker";
  const isCompletedOrReady = ["ready", "ready_for_pickup", "released", "oic_review"].includes(
    String(request.status || "").toLowerCase(),
  );
  const [businessPreviewTab, setBusinessPreviewTab] = useState(() => {
    if (
      initialBusinessPreviewTab === "inspection" ||
      initialBusinessPreviewTab === "permit"
    ) {
      return initialBusinessPreviewTab;
    }
    if (isBusinessPermitRequest && isCompletedOrReady) {
      return "permit";
    }
    return "inspection";
  });
  const [jobSeekerPreviewTab, setJobSeekerPreviewTab] = useState(
    () => initialJobSeekerPreviewTab || "FIRST TIME JOB SEEKER",
  );
  const jobSeekerACertRef = useRef(null);
  const jobSeekerBCertRef = useRef(null);

  const activeCertificateRef = isBusinessPermitRequest
    ? businessPreviewTab === "permit"
      ? businessPermitCertRef
      : certificateRef
    : isJobSeekerRequest
      ? jobSeekerPreviewTab === "JOB SEEKER A"
        ? jobSeekerACertRef
        : jobSeekerPreviewTab === "JOB SEEKER B"
          ? jobSeekerBCertRef
          : certificateRef
      : certificateRef;
  const [officials, setOfficials] = useState(() => {
    if (typeof window === "undefined") return defaultOfficials;
    try {
      const saved = localStorage.getItem("barangayOfficials");
      if (saved) return mergeOfficialsConfig(defaultOfficials, JSON.parse(saved));
    } catch { }
    return defaultOfficials;
  });
  const [isDownloading, setIsDownloading] = useState(false);
  const [isPublishingDelivery, setIsPublishingDelivery] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [history, setHistory] = useState([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [requestLoaded, setRequestLoaded] = useState(false);
  useEffect(() => {
    if (initialJobSeekerPreviewTab) {
      setJobSeekerPreviewTab(initialJobSeekerPreviewTab);
    }
  }, [initialJobSeekerPreviewTab, request.id]);
  useEffect(() => {
    if (
      initialBusinessPreviewTab === "inspection" ||
      initialBusinessPreviewTab === "permit"
    ) {
      setBusinessPreviewTab(initialBusinessPreviewTab);
    }
  }, [initialBusinessPreviewTab, request.id]);
  const [workflowAssignments, setWorkflowAssignments] = useState([]);
  const [tenantUsers, setTenantUsers] = useState([]);
  const [financeTeamUsers, setFinanceTeamUsers] = useState([]);
  const [previewRequest, setPreviewRequest] = useState(request);
  const [currentDate, setCurrentDate] = useState("");
  const [inspectionData, setInspectionData] = useState(null);
  const [selectedJobSeekerPurposeIndex, setSelectedJobSeekerPurposeIndex] = useState("all");

  const jobSeekerPurposes = useMemo(() => {
    if (!isJobSeekerRequest) return [];
    const p = previewRequest?.purpose || request?.purpose;
    const list = splitPurposesList(p);
    return list.length > 0 ? list : (p ? [p] : []);
  }, [isJobSeekerRequest, previewRequest?.purpose, request?.purpose]);
  // Responsive auto-fit to preview pane width
  const [containerWidth, setContainerWidth] = useState(0);
  const [docHeight, setDocHeight] = useState(1056);

  const previewPageSpec = getCertificatePageSpec({
    certificateType: request.certificate_type,
    businessPreviewVariant: isBusinessPermitRequest
      ? businessPreviewTab === "permit"
        ? "permit"
        : "inspection"
      : "default",
    jobSeekerVariant: isJobSeekerRequest ? jobSeekerPreviewTab : null,
  });
  const PREVIEW_WIDTH_PX = previewPageSpec.widthPx;
  const PREVIEW_HEIGHT_PX = previewPageSpec.heightPx;

  // Measure container width on resize / orientation change
  useEffect(() => {
    if (!containerRef.current) return;
    const updateWidth = () => {
      if (containerRef.current) {
        setContainerWidth(containerRef.current.clientWidth);
      }
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(containerRef.current);
    window.addEventListener("resize", updateWidth);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateWidth);
    };
  }, []);

  // Measure document height dynamically when content changes
  useEffect(() => {
    const targetRef = isBusinessPermitRequest
      ? businessPreviewTab === "permit"
        ? businessPermitCertRef
        : certificateRef
      : isJobSeekerRequest
        ? jobSeekerPreviewTab === "JOB SEEKER A"
          ? jobSeekerACertRef
          : jobSeekerPreviewTab === "JOB SEEKER B"
            ? jobSeekerBCertRef
            : certificateRef
        : certificateRef;

    const targetEl = targetRef?.current || certificateRef.current;
    if (!targetEl) return;
    const updateDocHeight = () => {
      if (targetEl) {
        const h = targetEl.offsetHeight || targetEl.scrollHeight || PREVIEW_HEIGHT_PX;
        setDocHeight(h);
      }
    };
    updateDocHeight();
    const observer = new ResizeObserver(updateDocHeight);
    observer.observe(targetEl);
    return () => observer.disconnect();
  }, [officials, request, businessPreviewTab, jobSeekerPreviewTab, selectedJobSeekerPurposeIndex, PREVIEW_HEIGHT_PX, isBusinessPermitRequest, isJobSeekerRequest]);

  // Compute scale factor
  const isMobileView = containerWidth > 0 && containerWidth < 840;
  const padding = isMobileView ? 12 : isSideSlide ? 20 : 32;
  const availableWidth = containerWidth > 0 ? Math.max(280, containerWidth - padding) : PREVIEW_WIDTH_PX;
  const fitScale = Math.min(1, Math.max(0.35, availableWidth / PREVIEW_WIDTH_PX));
  const currentScale = fitScale;

  const fetchPreviewRequest = async () => {
    try {
      const token = getAuthToken();
      const response = await fetch(
        certificateDetailUrl(API_URL, request.id, {
          view: "pdf",
          includeHistory: true,
        }),
        {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
        },
      );
      if (!response.ok) return;
      const data = await response.json();
      if (data.success && data.data) {
        setPreviewRequest({ ...request, ...data.data });
      }
      if (data.workflowHistory) {
        const rows = data.workflowHistory.history || [];
        setHistory(rows);
        setWorkflowAssignments(data.workflowHistory.assignments || []);
        await healCaptainSignatureOnRequest(rows, data.data);
        setHistoryLoaded(true);
      } else {
        await fetchHistory();
      }
    } catch (error) {
      console.error("Error refreshing certificate for preview:", error);
    } finally {
      setRequestLoaded(true);
    }
  };

  const fetchHistory = async () => {
    try {
      const token = getAuthToken();
      const response = await fetch(
        workflowHistoryUrl(API_URL, request.id, { view: "pdf" }),
        {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
        },
      );
      if (!response.ok) return;
      const data = await response.json();
      if (data.success) {
        const rows = data.history || [];
        setHistory(rows);
        setWorkflowAssignments(data.assignments || []);
        await healCaptainSignatureOnRequest(rows, data.data);
      }
    } catch (error) {
      console.error("Error fetching history:", error);
    } finally {
      setHistoryLoaded(true);
    }
  };

  const healCaptainSignatureOnRequest = async (historyRows, latestRow = null) => {
    const lastReturnTime = computeLastReturnTimeFromHistory(historyRows);
    const sig = pickCaptainSignatureFromHistory(historyRows, lastReturnTime);
    if (!sig) return;

    const rawDetails =
      latestRow?.details ?? previewRequest?.details ?? request?.details;
    if (rawDetails === undefined) return;
    let details = rawDetails;
    if (typeof details === "string") {
      try {
        details = JSON.parse(details);
      } catch {
        details = {};
      }
    }
    if (!details || typeof details !== "object") details = {};
    const storedAt = details.captain_signed_at
      ? new Date(details.captain_signed_at).getTime()
      : 0;
    if (
      details.captain_signature === sig &&
      storedAt > lastReturnTime
    ) {
      return;
    }

    try {
      const token = getAuthToken();
      const captainEntry = [...historyRows]
        .filter(
          (h) =>
            isCaptainWorkflowHistoryEntry(h) &&
            h.signature_data &&
            (h.signature_data === sig ||
              (h.previous_status || "").toLowerCase() === "captain_approval"),
        )
        .sort(
          (a, b) =>
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
        )[0];
      const merged = {
        ...details,
        captain_signature: sig,
        captain_signed_at:
          captainEntry?.created_at || new Date().toISOString(),
      };
      const response = await fetch(`${API_URL}/certificates/${request.id}`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ details: merged }),
      });
      if (!response.ok) return;
      const payload = await response.json();
      if (payload.success && payload.data) {
        setPreviewRequest((prev) => ({ ...prev, ...payload.data }));
      }
    } catch (error) {
      console.error("Could not backfill captain signature on request:", error);
    }
  };

  const fetchInspectionData = async () => {
    // Only fetch inspection data for business permits
    if (request.certificate_type !== "business_permit") return;

    try {
      const token = getAuthToken();
      const response = await fetch(
        `${API_URL}/physical-inspection/request/${request.id}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
        },
      );
      if (!response.ok) return;
      const data = await response.json();
      if (data.success) {
        setInspectionData(data.data);
      }
    } catch (error) {
      console.error("Error fetching inspection data:", error);
    }
  };

  const [orData, setOrData] = useState(null);
  const fetchORData = async () => {
    if (
      request.certificate_type !== "business_permit" &&
      request.certificate_type !== "business_closure"
    )
      return;
    try {
      const token = getAuthToken();
      const response = await fetch(
        `${API_URL}/official-receipts/request/${request.id}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            "x-tenant-id": request?.tenant_id || "ibaoeste",
          },
        },
      );
      if (!response.ok) return;
      const data = await response.json();
      if (data.success) {
        setOrData(data.data);
      }
    } catch (error) {
      console.error("Error fetching OR data:", error);
    }
  };

  useEffect(() => {
    if (request.certificate_type !== "business_permit") return;

    const loadPreviewSupportData = async () => {
      try {
        const token = getAuthToken();
        const headers = {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "x-tenant-id": request?.tenant_id || "ibaoeste",
        };
        const [usersRes, workflowsRes] = await Promise.all([
          fetch(`${API_URL}/users`, { headers }),
          fetch(`${API_URL}/workflows`, { headers }),
        ]);
        let userRows = [];
        if (usersRes.ok) {
          const usersPayload = await usersRes.json();
          userRows = usersPayload.data || usersPayload.users || [];
          setTenantUsers(Array.isArray(userRows) ? userRows : []);
        }
        if (workflowsRes.ok) {
          const wfPayload = await workflowsRes.json();
          const bpSteps =
            wfPayload.data?.business_permit ||
            wfPayload.workflows?.business_permit ||
            [];
          const financeStep = (Array.isArray(bpSteps) ? bpSteps : []).find(
            (step) =>
              String(step.name || "")
                .toLowerCase()
                .includes("finance"),
          );
          const financeIds = financeStep?.assignedUsers || [];
          const mapped = financeIds
            .map((id) =>
              (Array.isArray(userRows) ? userRows : []).find(
                (u) => String(u.id || u._id) === String(id),
              ),
            )
            .filter(Boolean);
          setFinanceTeamUsers(mapped);
        }
      } catch (error) {
        console.error("Error loading preview support data:", error);
      }
    };
    loadPreviewSupportData();
  }, [request?.tenant_id, request.certificate_type]);

  useEffect(() => {
    // Fetch officials from API for real-time sync
    const fetchOfficials = async () => {
      try {
        const token = getAuthToken();
        const response = await fetch(`${API_URL}/officials/config`, {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            "x-tenant-id": request?.tenant_id || "ibaoeste",
          },
        });
        if (!response.ok) {
          loadFromLocalStorage();
          return;
        }
        const data = await response.json();

        if (data.success && data.data) {
          const merged = mergeOfficialsConfig(defaultOfficials, data.data);
          setOfficials(merged);
          localStorage.setItem("barangayOfficials", JSON.stringify(merged));
        } else {
          loadFromLocalStorage();
        }
      } catch (error) {
        console.error("Error fetching officials config:", error);
        loadFromLocalStorage();
      }
    };

    const loadFromLocalStorage = () => {
      const savedOfficials = localStorage.getItem("barangayOfficials");
      if (savedOfficials) {
        try {
          const parsed = JSON.parse(savedOfficials);
          setOfficials(mergeOfficialsConfig(defaultOfficials, parsed));
        } catch (e) {
          console.error("Error parsing saved officials", e);
          setOfficials(defaultOfficials); // last resort fallback
        }
      } else {
        setOfficials(defaultOfficials); // last resort fallback
      }
    };

    fetchOfficials();
    let cancelled = false;
    (async () => {
      setRequestLoaded(false);
      setHistoryLoaded(false);
      await fetchPreviewRequest();
      if (cancelled) return;
    })();
    fetchInspectionData();
    fetchORData();

    // Set current date
    const now = new Date();
    setCurrentDate(
      now.toLocaleDateString("en-US", {
        year: "numeric",
        month: "long",
        day: "numeric",
      }),
    );

    return () => {
      cancelled = true;
    };
  }, [request.id, orRefreshKey]);

  const isChairmanApproved = useMemo(() => {
    const st = String(previewRequest?.status || request?.status || "").toLowerCase();
    if (["rejected", "cancelled", "returned"].includes(st)) return false;

    const lastReturnMs = computeLastReturnTimeFromHistory(history);

    if (isBusinessPermitRequest && businessPreviewTab === "permit") {
      if (["ready", "ready_for_pickup", "released", "completed", "approved"].includes(st)) {
        return true;
      }
      return Boolean(findBusinessPermitFinalCaptainApproval(history, lastReturnMs));
    }

    if (["ready", "ready_for_pickup", "released", "completed", "approved"].includes(st)) {
      return true;
    }

    const hasCaptainHistoryApproval = (history || []).some((h) => {
      if (h.action !== "approve" && h.action !== "forward") return false;
      if (new Date(h.created_at).getTime() <= lastReturnMs) return false;
      const step = String(h.step_name || "").toUpperCase();
      const role = String(h.official_role || h.officialRole || h.users?.role || "").toUpperCase();
      const prev = String(h.previous_status || "").toLowerCase();
      if (step.includes("SECRETARY") || role.includes("SECRETARY")) return false;
      return (
        prev === "captain_approval" ||
        step.includes("CAPTAIN") ||
        step.includes("CHAIRMAN") ||
        step.includes("PUNONG") ||
        role.includes("CAPTAIN") ||
        role.includes("CHAIRMAN") ||
        role.includes("PUNONG")
      );
    });
    if (hasCaptainHistoryApproval) return true;

    let detailsObj = previewRequest?.details || request?.details || {};
    if (typeof detailsObj === "string") {
      try { detailsObj = JSON.parse(detailsObj); } catch { detailsObj = {}; }
    }
    const signedAtMs = detailsObj?.captain_signed_at
      ? new Date(detailsObj.captain_signed_at).getTime()
      : 0;
    if (
      (detailsObj?.captain_signature || detailsObj?.captainSignature) &&
      (!lastReturnMs || signedAtMs > lastReturnMs)
    ) {
      return true;
    }

    return false;
  }, [previewRequest, request, history, isBusinessPermitRequest, businessPreviewTab]);

  const canPrintOrDownloadPreview =
    isChairmanApproved ||
    (isBusinessPermitRequest && businessPreviewTab === "inspection");

  const handlePrintPDF = async () => {
    if (!canPrintOrDownloadPreview) {
      toast.error("Cannot print until approved by the Barangay Chairman.");
      return;
    }
    if (!activeCertificateRef.current || isDownloading || isPrinting) return;
    setIsPrinting(true);

    try {
      const pdf = await buildCertificatePdfFromElement(
        activeCertificateRef.current,
        previewPageSpec,
      );
      pdf.autoPrint();
      const blobUrl = pdf.output("bloburl");
      const printWindow = window.open(blobUrl, "_blank");
      if (!printWindow) {
        alert("Pop-up blocked. Allow pop-ups to print, or use Download PDF.");
        return;
      }
      const triggerPrint = () => {
        try {
          printWindow.focus();
          printWindow.print();
        } catch (_e) { }
      };
      printWindow.onload = triggerPrint;
      setTimeout(triggerPrint, 1200);
    } catch (error) {
      console.error("PDF print error:", error);
      alert("Could not prepare print. Try Download PDF, then print that file.");
    } finally {
      setIsPrinting(false);
    }
  };

  const getCertificateDownloadBaseName = () => {
    let baseName = `${request.reference_number}`;
    if (isJobSeekerRequest) {
      if (jobSeekerPreviewTab === "FIRST TIME JOB SEEKER") {
        baseName =
          jobSeekerPurposes.length > 1 && selectedJobSeekerPurposeIndex === "all"
            ? `FIRST TIME JOB SEEKER (All ${jobSeekerPurposes.length} Clearances) - ${request.reference_number}`
            : jobSeekerPurposes.length > 1
              ? `FIRST TIME JOB SEEKER (Clearance ${Number(selectedJobSeekerPurposeIndex) + 1}) - ${request.reference_number}`
              : `FIRST TIME JOB SEEKER - ${request.reference_number}`;
      } else {
        baseName = `${jobSeekerPreviewTab} - ${request.reference_number}`;
      }
    }
    return baseName;
  };

  const handleDownloadPDF = async () => {
    if (!canPrintOrDownloadPreview) {
      toast.error("Cannot download until approved by the Barangay Chairman.");
      return;
    }
    if (!activeCertificateRef.current || isDownloading || isPrinting) return;
    setIsDownloading(true);

    try {
      const pdf = await buildCertificatePdfFromElement(
        activeCertificateRef.current,
        previewPageSpec,
      );
      pdf.save(`${getCertificateDownloadBaseName()}.pdf`);
    } catch (error) {
      console.error("PDF download error:", error);
      alert("Could not generate PDF. Please try again.");
    } finally {
      setIsDownloading(false);
    }
  };

  const handlePublishAndSendDelivery = async () => {
    if (
      !enableDeliveryPublish ||
      !activeCertificateRef.current ||
      isPublishingDelivery ||
      isDownloading ||
      isPrinting
    ) {
      return;
    }

    setIsPublishingDelivery(true);
    try {
      const pdf = await buildCertificatePdfFromElement(
        activeCertificateRef.current,
        previewPageSpec,
      );
      let downloadName = `${request.reference_number}.pdf`;
      if (isJobSeekerRequest && jobSeekerPreviewTab !== "FIRST TIME JOB SEEKER") {
        downloadName = `${jobSeekerPreviewTab} - ${request.reference_number}.pdf`;
      }
      const blob = pdf.output("blob");
      const arrayBuffer = await blob.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      let binary = "";
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      const pdfBase64 = btoa(binary);

      const token = getAuthToken();
      let tenantId = null;
      try {
        const storedUser = localStorage.getItem("user");
        if (storedUser) {
          tenantId = JSON.parse(storedUser)?.tenant_id || null;
        }
      } catch {
        /* ignore */
      }

      const response = await fetch(
        `/api/certificates/${request.id}/publish-delivery`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
            ...(tenantId ? { "x-tenant-id": String(tenantId).toLowerCase() } : {}),
          },
          body: JSON.stringify({
            pdfBase64,
            fileName: downloadName,
            sendEmail: true,
          }),
        },
      );

      let data = {};
      try {
        data = await response.json();
      } catch {
        notifyPublishDeliveryFailure(
          {
            message:
              "Server error while publishing. Try Download PDF, then publish again.",
          },
          response.status,
        );
        return;
      }

      if (!response.ok || !data.success) {
        notifyPublishDeliveryFailure(data, response.status);
        return;
      }

      if (!data.emailSent && data.published) {
        notifyPublishDeliveryFailure({
          ...data,
          code: data.code || "EMAIL_SEND_FAILED",
          message:
            data.message ||
            "Certificate was published but the download email was not confirmed.",
        });
        return;
      }

      notifyPublishDeliverySuccess(data);

      if (typeof onDeliveryPublished === "function") {
        onDeliveryPublished(data);
      }
    } catch (error) {
      console.error("Publish delivery error:", error);
      notifyPublishDeliveryFailure({
        message:
          error?.message ||
          "Could not publish certificate. Try Download PDF, then try again.",
      });
    } finally {
      setIsPublishingDelivery(false);
    }
  };

  return (
    <div
      className={
        isSideSlide
          ? "fixed inset-0 z-[60]"
          : "fixed inset-0 z-50 flex items-center justify-center p-2 bg-gray-900/80"
      }
      onTouchMove={(e) => e.target === e.currentTarget && e.preventDefault()}
    >
      {isSideSlide && (
        <button
          type="button"
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px] cursor-default"
          style={{
            opacity: sideSlideOpen ? 1 : 0,
            transition: `opacity ${SIDESLIDE_ANIM_MS}ms ${sideSlideEasing}`,
          }}
          onClick={dismissPreview}
          aria-label="Close preview"
        />
      )}
      <div
        className={
          isSideSlide
            ? "fixed inset-y-0 right-0 z-10 h-full w-full sm:w-[min(94vw,48rem)] lg:w-[min(78vw,58rem)] xl:w-[min(70vw,62rem)] max-w-[100vw]"
            : "relative w-full max-w-5xl"
        }
        style={
          isSideSlide
            ? {
              transform: sideSlideOpen ? "translate3d(0,0,0)" : "translate3d(100%,0,0)",
              transition: `transform ${SIDESLIDE_ANIM_MS}ms ${sideSlideEasing}`,
              willChange: "transform",
            }
            : undefined
        }
      >
        <div
          className={
            isSideSlide
              ? "relative bg-white rounded-none shadow-[-8px_0_28px_rgba(0,0,0,0.16)] flex flex-col overflow-hidden h-full w-full border-l border-slate-200/90"
              : "relative bg-white rounded-2xl shadow-2xl w-full flex flex-col overflow-hidden max-h-[96dvh] sm:max-h-[96vh] h-[96dvh] sm:h-[96vh]"
          }
        >
          {/* Header */}
          <div className="bg-slate-900 border-b border-slate-800 px-3.5 sm:px-5 py-2 flex items-center justify-between shrink-0 z-10 font-sans uppercase [&_.font-mono]:font-sans">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                onClick={handlePreviewBack}
                className="text-slate-400 hover:text-white p-1.5 hover:bg-slate-800 rounded-lg shrink-0 transition-colors"
                title="Back"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <div className="bg-white/10 p-1.5 rounded-lg border border-white/10 shrink-0">
                <FileText className="w-4 h-4 text-blue-400" />
              </div>
              <div className="min-w-0">
                <h2 className="text-xs sm:text-base font-bold text-white tracking-tight leading-none truncate">
                  {isBusinessPermitRequest
                    ? businessPreviewTab === "permit"
                      ? "Business Clearance Preview"
                      : "Inspection & Preparation Preview"
                    : isJobSeekerRequest
                      ? jobSeekerPreviewTab === "JOB SEEKER B"
                        ? "JOB SEEKER B (Oath of Undertaking)"
                        : jobSeekerPreviewTab === "JOB SEEKER A"
                          ? "JOB SEEKER A (Barangay Certification)"
                          : selectedJobSeekerPurposeIndex === "all"
                            ? `Barangay Clearance (All ${jobSeekerPurposes.length} Clearances)`
                            : `Barangay Clearance (Clearance ${Number(selectedJobSeekerPurposeIndex) + 1} of ${jobSeekerPurposes.length})`
                      : "Certificate Preview"}
                </h2>
                <p className="text-slate-400 font-mono text-[10px] sm:text-xs font-bold truncate mt-0.5">
                  {request.reference_number}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {isChairmanApproved || (isBusinessPermitRequest && businessPreviewTab === "inspection") ? (
                <>
                  {/* Print button — opens print window (perfect fidelity) */}
                  <button
                    onClick={handlePrintPDF}
                    disabled={isPrinting || isDownloading}
                    className="flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 bg-slate-800 text-slate-200 hover:text-white rounded-lg hover:bg-slate-700 transition-all font-semibold text-xs border border-slate-700 disabled:opacity-50"
                  >
                    {isPrinting ? (
                      <div className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                    ) : (
                      <Printer className="w-3.5 h-3.5 text-blue-400" />
                    )}
                    <span className="hidden sm:inline">{isPrinting ? "Preparing…" : "Print"}</span>
                  </button>
                  {/* Download button — saves PDF directly */}
                  <button
                    onClick={handleDownloadPDF}
                    disabled={isDownloading || isPrinting || isPublishingDelivery}
                    className="flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-all font-semibold text-xs disabled:opacity-50"
                  >
                    {isDownloading ? (
                      <div className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    <span className="hidden sm:inline">Download PDF</span>
                    <span className="sm:hidden">PDF</span>
                  </button>
                </>
              ) : (
                <span
                  className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-amber-500/15 text-amber-300 border border-amber-500/30 rounded-lg text-[11px] font-semibold"
                  title="Print and Download PDF are available once approved by the Barangay Chairman"
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Pending Chairman Approval</span>
                  <span className="sm:hidden">Pending Approval</span>
                </span>
              )}
              {enableDeliveryPublish ? (
                <button
                  type="button"
                  onClick={handlePublishAndSendDelivery}
                  disabled={
                    isPublishingDelivery || isDownloading || isPrinting
                  }
                  className="flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-all font-semibold text-xs disabled:opacity-50"
                  title="Save PDF to storage and email a secure download link"
                >
                  {isPublishingDelivery ? (
                    <div className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                  ) : (
                    <Mail className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden lg:inline">
                    {isPublishingDelivery ? "Publishing…" : "Publish & send link"}
                  </span>
                  <span className="lg:hidden">Send link</span>
                </button>
              ) : null}
              <button
                onClick={isSideSlide ? dismissPreview : onClose}
                className="text-slate-400 hover:text-white p-1.5 hover:bg-slate-800 rounded-lg transition-colors ml-0.5"
                aria-label="Close"
              >
                <X className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
            </div>
          </div>

          {isBusinessPermitRequest && (
            <div className="flex border-b border-slate-200 bg-slate-50 px-3 sm:px-6 shrink-0">
              <button
                type="button"
                onClick={() => setBusinessPreviewTab("inspection")}
                className={`px-3 sm:px-4 py-2.5 text-[11px] sm:text-xs font-bold border-b-2 transition-colors ${businessPreviewTab === "inspection"
                  ? "border-indigo-600 text-indigo-700"
                  : "border-transparent text-slate-500 hover:text-slate-700"
                  }`}
              >
                Physical Inspection Form
              </button>
              <button
                type="button"
                onClick={() => setBusinessPreviewTab("permit")}
                className={`px-3 sm:px-4 py-2.5 text-[11px] sm:text-xs font-bold border-b-2 transition-colors ${businessPreviewTab === "permit"
                  ? "border-indigo-600 text-indigo-700"
                  : "border-transparent text-slate-500 hover:text-slate-700"
                  }`}
              >
                Business Clearance
              </button>
            </div>
          )}

          {isJobSeekerRequest && (
            <div className="flex border-b border-slate-200 bg-slate-50 px-3 sm:px-6 shrink-0">
              <button
                type="button"
                onClick={() => setJobSeekerPreviewTab("FIRST TIME JOB SEEKER")}
                className={`px-3 sm:px-4 py-2.5 text-[11px] sm:text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 ${jobSeekerPreviewTab === "FIRST TIME JOB SEEKER"
                  ? "border-emerald-600 text-emerald-700 bg-emerald-50/50"
                  : "border-transparent text-slate-500 hover:text-slate-700"
                  }`}
              >
                <span>BARANGAY CLEARANCE</span>
                {jobSeekerPurposes.length > 1 && (
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${jobSeekerPreviewTab === "FIRST TIME JOB SEEKER"
                      ? "bg-emerald-600 text-white"
                      : "bg-slate-200 text-slate-600"
                      }`}
                  >
                    {jobSeekerPurposes.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setJobSeekerPreviewTab("JOB SEEKER A")}
                className={`px-3 sm:px-4 py-2.5 text-[11px] sm:text-xs font-bold border-b-2 transition-colors ${jobSeekerPreviewTab === "JOB SEEKER A"
                  ? "border-emerald-600 text-emerald-700 bg-emerald-50/50"
                  : "border-transparent text-slate-500 hover:text-slate-700"
                  }`}
              >
                JOB SEEKER A (Certification)
              </button>
              <button
                type="button"
                onClick={() => setJobSeekerPreviewTab("JOB SEEKER B")}
                className={`px-3 sm:px-4 py-2.5 text-[11px] sm:text-xs font-bold border-b-2 transition-colors ${jobSeekerPreviewTab === "JOB SEEKER B"
                  ? "border-emerald-600 text-emerald-700 bg-emerald-50/50"
                  : "border-transparent text-slate-500 hover:text-slate-700"
                  }`}
              >
                JOB SEEKER B (Oath)
              </button>
            </div>
          )}

          {isJobSeekerRequest && jobSeekerPreviewTab === "FIRST TIME JOB SEEKER" && jobSeekerPurposes.length > 1 && (
            <div className="bg-slate-100/95 border-b border-slate-200 px-3.5 sm:px-6 py-2 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                {/* Left Side: Segmented Quick Navigation */}
                <div className="flex items-center gap-1 sm:gap-1.5 flex-wrap">
                  <span className="text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider mr-1 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block animate-pulse" />
                    Clearance:
                  </span>

                  {/* All Clearances Button */}
                  <button
                    type="button"
                    onClick={() => setSelectedJobSeekerPurposeIndex("all")}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all flex items-center gap-1.5 ${selectedJobSeekerPurposeIndex === "all"
                      ? "bg-emerald-600 text-white shadow-sm ring-1 ring-emerald-600"
                      : "bg-white text-slate-700 hover:bg-slate-200 border border-slate-300"
                      }`}
                    title={`View all ${jobSeekerPurposes.length} clearances in continuous scroll`}
                  >
                    <span>All Pages</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${selectedJobSeekerPurposeIndex === "all"
                        ? "bg-emerald-700 text-white"
                        : "bg-slate-200 text-slate-700"
                        }`}
                    >
                      {jobSeekerPurposes.length}
                    </span>
                  </button>

                  <div className="h-4 w-px bg-slate-300 mx-0.5" />

                  {/* Previous Clearance Button */}
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedJobSeekerPurposeIndex === "all") {
                        setSelectedJobSeekerPurposeIndex(0);
                      } else {
                        const prev = Number(selectedJobSeekerPurposeIndex) - 1;
                        setSelectedJobSeekerPurposeIndex(prev >= 0 ? prev : jobSeekerPurposes.length - 1);
                      }
                    }}
                    title="Previous clearance"
                    className="w-7 h-7 rounded-md text-xs font-bold bg-white text-slate-700 hover:bg-slate-200 border border-slate-300 flex items-center justify-center transition-colors shadow-sm"
                  >
                    ‹
                  </button>

                  {/* Compact Numbered Pills (#1, #2, #3, ...) */}
                  {jobSeekerPurposes.map((p, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setSelectedJobSeekerPurposeIndex(idx)}
                      className={`w-7 h-7 rounded-md text-[11px] font-bold transition-all flex items-center justify-center ${selectedJobSeekerPurposeIndex === idx
                        ? "bg-emerald-600 text-white shadow-sm ring-1 ring-emerald-600 scale-105"
                        : "bg-white text-slate-700 hover:bg-slate-200 border border-slate-300"
                        }`}
                      title={`Clearance #${idx + 1}: ${p}`}
                    >
                      {idx + 1}
                    </button>
                  ))}

                  {/* Next Clearance Button */}
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedJobSeekerPurposeIndex === "all") {
                        setSelectedJobSeekerPurposeIndex(0);
                      } else {
                        const next = Number(selectedJobSeekerPurposeIndex) + 1;
                        setSelectedJobSeekerPurposeIndex(next < jobSeekerPurposes.length ? next : 0);
                      }
                    }}
                    title="Next clearance"
                    className="w-7 h-7 rounded-md text-xs font-bold bg-white text-slate-700 hover:bg-slate-200 border border-slate-300 flex items-center justify-center transition-colors shadow-sm"
                  >
                    ›
                  </button>
                </div>

                {/* Right Side: Purpose Dropdown Selector */}
                <div className="flex items-center gap-1.5 min-w-[220px] max-w-full sm:max-w-md">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider shrink-0 hidden sm:inline">
                    Purpose:
                  </span>
                  <select
                    value={selectedJobSeekerPurposeIndex}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedJobSeekerPurposeIndex(val === "all" ? "all" : Number(val));
                    }}
                    className="w-full text-[11px] font-medium bg-white border border-slate-300 text-slate-800 rounded-md px-2.5 py-1 shadow-sm focus:outline-none focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500 cursor-pointer truncate"
                    title={
                      selectedJobSeekerPurposeIndex === "all"
                        ? `All Clearances (${jobSeekerPurposes.length} Pages)`
                        : `Clearance #${Number(selectedJobSeekerPurposeIndex) + 1}: ${jobSeekerPurposes[selectedJobSeekerPurposeIndex]}`
                    }
                  >
                    <option value="all">
                      📄 All Clearances ({jobSeekerPurposes.length} Pages)
                    </option>
                    {jobSeekerPurposes.map((p, idx) => (
                      <option key={idx} value={idx}>
                        #{idx + 1}: {p}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Active Purpose Banner for the Selected Clearance */}
              {selectedJobSeekerPurposeIndex !== "all" && jobSeekerPurposes[selectedJobSeekerPurposeIndex] && (
                <div className="mt-1.5 pt-1.5 border-t border-slate-200/80 flex items-center gap-2 text-[11px]">
                  <span className="bg-emerald-100 text-emerald-800 font-bold px-1.5 py-0.5 rounded text-[10px] shrink-0">
                    Clearance {Number(selectedJobSeekerPurposeIndex) + 1} of {jobSeekerPurposes.length}
                  </span>
                  <span className="font-semibold text-slate-700 truncate">
                    {jobSeekerPurposes[selectedJobSeekerPurposeIndex]}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Certificate Preview — auto-fit width */}
          <div
            ref={containerRef}
            className={`flex-1 overflow-auto bg-slate-900/5 flex flex-col items-center relative ${isBusinessPermitRequest && businessPreviewTab === "permit"
              ? "p-4 sm:p-6 md:p-8"
              : "p-2 sm:p-4"
              }`}
          >
            {!officials ? (
              <div className="flex items-center justify-center h-64">
                <div className="flex flex-col items-center gap-3">
                  <div className="w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" />
                  <p className="text-sm font-medium text-gray-500">Loading certificate template...</p>
                </div>
              </div>
            ) : (
              <div
                className="flex justify-center transition-all duration-150 ease-out"
                style={{
                  width: `${PREVIEW_WIDTH_PX * currentScale}px`,
                  height: `${docHeight * currentScale}px`,
                  position: "relative",
                  flexShrink: 0,
                }}
              >
                <div
                  style={{
                    transform: `scale(${currentScale})`,
                    transformOrigin: "top left",
                    width: `${previewPageSpec.widthMm}mm`,
                    position: "absolute",
                    top: 0,
                    left: 0,
                  }}
                >
                  {isBusinessPermitRequest && businessPreviewTab === "permit" ? (
                    <ClearancePreviewForRequests
                      request={previewRequest}
                      currentDate={currentDate}
                      officials={officials}
                      certificateRef={businessPermitCertRef}
                      history={history}
                      inspectionData={inspectionData}
                      orData={orData}
                      currentUser={currentUser}
                      userSignature={userSignature}
                      tenantUsers={tenantUsers}
                      workflowAssignments={workflowAssignments}
                      financeTeamUsers={financeTeamUsers}
                      businessPreviewVariant="permit"
                    />
                  ) : isJobSeekerRequest && jobSeekerPreviewTab === "JOB SEEKER A" ? (
                    <ClearancePreviewForRequests
                      request={previewRequest}
                      currentDate={currentDate}
                      officials={officials}
                      certificateRef={jobSeekerACertRef}
                      history={history}
                      inspectionData={inspectionData}
                      orData={orData}
                      currentUser={currentUser}
                      userSignature={userSignature}
                      tenantUsers={tenantUsers}
                      workflowAssignments={workflowAssignments}
                      financeTeamUsers={financeTeamUsers}
                      jobSeekerVariant="JOB SEEKER A"
                    />
                  ) : isJobSeekerRequest && jobSeekerPreviewTab === "JOB SEEKER B" ? (
                    <ClearancePreviewForRequests
                      request={previewRequest}
                      currentDate={currentDate}
                      officials={officials}
                      certificateRef={jobSeekerBCertRef}
                      history={history}
                      inspectionData={inspectionData}
                      orData={orData}
                      currentUser={currentUser}
                      userSignature={userSignature}
                      tenantUsers={tenantUsers}
                      workflowAssignments={workflowAssignments}
                      financeTeamUsers={financeTeamUsers}
                      jobSeekerVariant="JOB SEEKER B"
                    />
                  ) : (
                    <div ref={certificateRef} className="flex flex-col items-center w-full">
                      {isJobSeekerRequest && jobSeekerPurposes.length > 1 ? (
                        selectedJobSeekerPurposeIndex === "all" ? (
                          <div className="flex flex-col gap-10 items-center w-full">
                            {jobSeekerPurposes.map((singlePurpose, idx) => (
                              <div key={idx} className="flex flex-col items-center w-full">
                                <div className="w-full max-w-[816px] mb-2 px-1 flex items-center justify-between text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                  <span className="bg-slate-800 text-white px-2 py-0.5 rounded text-[10px]">
                                    Clearance {idx + 1} of {jobSeekerPurposes.length}
                                  </span>
                                  <span className="text-slate-600 truncate max-w-[450px]">
                                    {singlePurpose}
                                  </span>
                                </div>
                                <ClearancePreviewForRequests
                                  request={previewRequest}
                                  currentDate={currentDate}
                                  officials={officials}
                                  history={history}
                                  inspectionData={inspectionData}
                                  orData={orData}
                                  currentUser={currentUser}
                                  userSignature={userSignature}
                                  tenantUsers={tenantUsers}
                                  workflowAssignments={workflowAssignments}
                                  financeTeamUsers={financeTeamUsers}
                                  jobSeekerVariant="FIRST TIME JOB SEEKER"
                                  specificPurpose={singlePurpose}
                                />
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="flex flex-col items-center w-full">
                            <div className="w-full max-w-[816px] mb-2 px-1 flex items-center justify-between text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                              <span className="bg-slate-800 text-white px-2 py-0.5 rounded text-[10px]">
                                Clearance {Number(selectedJobSeekerPurposeIndex) + 1} of {jobSeekerPurposes.length}
                              </span>
                              <span className="text-slate-600 truncate max-w-[450px]">
                                {jobSeekerPurposes[selectedJobSeekerPurposeIndex]}
                              </span>
                            </div>
                            <ClearancePreviewForRequests
                              request={previewRequest}
                              currentDate={currentDate}
                              officials={officials}
                              history={history}
                              inspectionData={inspectionData}
                              orData={orData}
                              currentUser={currentUser}
                              userSignature={userSignature}
                              tenantUsers={tenantUsers}
                              workflowAssignments={workflowAssignments}
                              financeTeamUsers={financeTeamUsers}
                              jobSeekerVariant="FIRST TIME JOB SEEKER"
                              specificPurpose={jobSeekerPurposes[selectedJobSeekerPurposeIndex]}
                            />
                          </div>
                        )
                      ) : (
                        <ClearancePreviewForRequests
                          request={previewRequest}
                          currentDate={currentDate}
                          officials={officials}
                          history={history}
                          inspectionData={inspectionData}
                          orData={orData}
                          currentUser={currentUser}
                          userSignature={userSignature}
                          tenantUsers={tenantUsers}
                          workflowAssignments={workflowAssignments}
                          financeTeamUsers={financeTeamUsers}
                          businessPreviewVariant={
                            isBusinessPermitRequest ? "inspection" : "default"
                          }
                          jobSeekerVariant={
                            isJobSeekerRequest ? "FIRST TIME JOB SEEKER" : null
                          }
                        />
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export { CertificatePreviewModal, buildCertificatePdfFromElement };

// Certificate Preview Component - Exact copy from BarangayClearanceModal
function ClearancePreviewForRequests({
  request,
  currentDate,
  officials,
  certificateRef,
  history = [],
  inspectionData = null,
  orData = null,
  currentUser,
  userSignature,
  tenantUsers = [],
  workflowAssignments = [],
  financeTeamUsers = [],
  businessPreviewVariant = "default",
  jobSeekerVariant = null,
  specificPurpose = null,
}) {
  const requestRow = mergeResidentDemographicsOntoCertificate(request);
  const certGeo = officials.headerInfo || {};
  const certificateAddress = formatCertificateResidentialAddress(
    stripProvinceOf(
      resolveRequestResidentialAddress(requestRow, { forCertificate: true }),
    ),
    certGeo,
  );
  const logos = officials.logos || {};
  const headerStyle = officials.headerStyle || {};
  const countryStyle = officials.countryStyle || {};
  const provinceStyle = officials.provinceStyle || {};
  const municipalityStyle = officials.municipalityStyle || {};
  const barangayNameStyle = officials.barangayNameStyle || {};
  const officeNameStyle = officials.officeNameStyle || {};
  const sidebarStyle = officials.sidebarStyle || {};
  const bodyStyle = officials.bodyStyle || {};
  const footerStyle = officials.footerStyle || {};

  const getFontClass = (font) =>
    ({
      default: "",
      serif: "font-serif",
      sans: "font-sans",
      mono: "font-sans",
    })[font] || "";

  // Parse details before formData — API often returns details as a JSON string.
  let additionalDetails = {};
  try {
    if (typeof request.details === "string") {
      additionalDetails = JSON.parse(request.details);
    } else if (typeof request.details === "object") {
      additionalDetails = request.details || {};
    }
  } catch (e) {
    console.error("Error parsing details", e);
  }

  const computeAgeFromDob = (dob) => {
    if (!dob) return "";
    const birthDate = new Date(dob);
    if (isNaN(birthDate.getTime())) return "";
    const today = new Date();
    let years = today.getFullYear() - birthDate.getFullYear();
    const m = today.getMonth() - birthDate.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
      years--;
    }
    return years >= 0 ? String(years) : "";
  };

  const resolvedApplicantDob =
    requestRow.date_of_birth ||
    additionalDetails.date_of_birth ||
    additionalDetails.dateOfBirth ||
    request.residents?.date_of_birth ||
    "";
  const resolvedPartnerDob =
    request.partner_date_of_birth ||
    additionalDetails.partnerDateOfBirth ||
    additionalDetails.partner_date_of_birth ||
    "";
  const pickDefinedValue = (...vals) => {
    for (const v of vals) {
      if (v !== undefined && v !== null && String(v).trim() !== "") {
        return String(v).trim();
      }
    }
    return "";
  };

  const isGuardianshipWithWard =
    isGuardianshipCertificate(request) &&
    Boolean(
      additionalDetails.wardName ||
        additionalDetails.guardianshipRole === "guardian_requestor",
    );
  const wardResolvedDob =
    additionalDetails.wardDateOfBirth || resolvedApplicantDob;

  // Map request data to formData format
  const formData = {
    fullName: isGuardianshipWithWard
      ? additionalDetails.wardName || ""
      : requestRow.applicant_name || requestRow.full_name || "",
    age: isGuardianshipWithWard
      ? pickDefinedValue(
          computeAgeFromDob(wardResolvedDob),
          additionalDetails.wardAge,
          requestRow.age,
        ) || ""
      : pickDefinedValue(
          computeAgeFromDob(resolvedApplicantDob),
          requestRow.age,
          additionalDetails.age,
          request.residents?.age,
        ) || "",
    sex: formatSexFull(
      isGuardianshipWithWard
        ? additionalDetails.wardSex || ""
        : requestRow.sex || "",
    ),
    civilStatus: formatCivilStatusFull(
      isGuardianshipWithWard
        ? additionalDetails.wardCivilStatus || ""
        : requestRow.civil_status || "",
    ),
    address: isGuardianshipWithWard
      ? additionalDetails.wardAddress || certificateAddress
      : certificateAddress,
    dateOfBirth: isGuardianshipWithWard ? wardResolvedDob : resolvedApplicantDob,
    placeOfBirth:
      requestRow.place_of_birth ||
      additionalDetails.place_of_birth ||
      additionalDetails.placeOfBirth ||
      request.residents?.place_of_birth ||
      "",
    dateOfDeath:
      request.date_of_death || additionalDetails.date_of_death || request.residents?.date_of_death || "",
    causeOfDeath:
      request.cause_of_death || additionalDetails.cause_of_death || request.residents?.cause_of_death || "",
    covidRelated:
      (request.covid_related ?? additionalDetails.covid_related ?? request.residents?.covid_related)
        ? "Yes"
        : "No",
    requestorName: request.requestor_name || "",
    guardianName: isGuardianshipWithWard
      ? request.guardian_name ||
        additionalDetails.guardian_name ||
        additionalDetails.guardianName ||
        requestRow.applicant_name ||
        requestRow.full_name ||
        ""
      : request.guardian_name ||
        additionalDetails.guardian_name ||
        additionalDetails.guardianName ||
        "",
    guardianRelationship:
      request.guardian_relationship ||
      additionalDetails.guardian_relationship ||
      additionalDetails.guardianRelationship ||
      "",
    partnerFullName: request.partner_full_name || additionalDetails.partnerFullName || additionalDetails.partner_name || "",
    partnerAge:
      pickDefinedValue(
        computeAgeFromDob(resolvedPartnerDob),
        request.partner_age,
        additionalDetails.partnerAge,
        additionalDetails.partner_age,
      ) || "",
    partnerSex: formatSexFull(request.partner_sex || additionalDetails.partnerSex || additionalDetails.partner_sex || ""),
    partnerDateOfBirth: resolvedPartnerDob,
    noOfChildren:
      pickDefinedValue(
        request.no_of_children,
        additionalDetails.noOfChildren,
        additionalDetails.no_of_children,
      ) || "0",
    livingTogetherYears:
      pickDefinedValue(
        request.living_together_years,
        additionalDetails.livingTogetherYears,
        additionalDetails.living_together_years,
      ) || "0",
    livingTogetherMonths:
      pickDefinedValue(
        request.living_together_months,
        additionalDetails.livingTogetherMonths,
        additionalDetails.living_together_months,
      ) || "0",
    dateOfExamination: request.date_of_examination || "",
    usapingBarangay: request.usaping_barangay || "",
    dateOfHearing: request.date_of_hearing || "",
    purpose: Array.isArray(request.purpose)
      ? request.purpose.join("\n")
      : request.purpose || "",
  };

  const isNaturalDeath = isNaturalDeathCertificate(request);
  const isGuardianship = isGuardianshipCertificate(request);
  const isCohabitation = isCohabitationCertificate(request);
  const isMedicoLegal = isMedicoLegalCertificate(request);
  const isSamePerson = isSamePersonCertificate(request);

  const isBusinessPermit =
    String(request.certificate_type || "").toLowerCase() === "business_permit";
  const isBusinessClosure =
    String(request.certificate_type || "").toLowerCase() === "business_closure";
  const isResidencyCert =
    String(request.certificate_type || "").toLowerCase() === "barangay_residency";
  const residencyPhoto = isResidencyCert
    ? additionalDetails?.resident_photo || request.resident_photo || null
    : null;
  const isIndigencyCert =
    String(request.certificate_type || "").toLowerCase() ===
    "certificate_of_indigency";
  const isBusinessClearanceDoc =
    isBusinessPermit && businessPreviewVariant === "permit";
  const isInspectionForm =
    isBusinessPermit && businessPreviewVariant === "inspection";

  const isJobSeeker =
    String(request.certificate_type || "").toLowerCase() === "first_time_job_seeker";
  const isJobSeekerDocA = isJobSeeker && jobSeekerVariant === "JOB SEEKER A";
  const isJobSeekerDocB = isJobSeeker && jobSeekerVariant === "JOB SEEKER B";

  const useCompactCertFonts = !isJobSeekerDocB && !isBusinessPermit && !isBusinessClosure;
  const certBodyFontPx = useCompactCertFonts ? "12px" : "14px";
  const certToWhomClass = useCompactCertFonts
    ? "font-bold text-[13px]"
    : "font-bold text-[15px]";
  const certHeaderLinePx = useCompactCertFonts ? "12px" : "13px";
  const certBarangayNamePx = useCompactCertFonts ? "16px" : "18px";
  const certOfficeLinePx = useCompactCertFonts ? "14px" : "16px";
  const certDefaultTitlePx = useCompactCertFonts ? 20 : 24;

  const pageSpec = getCertificatePageSpec({
    certificateType: request.certificate_type,
    businessPreviewVariant,
    jobSeekerVariant,
  });
  const isLetterPage = pageSpec.id === "letter";

  const applicantAgeYears = ageYearsFromForm(
    formData.age,
    formData.dateOfBirth,
  );
  const certTypeLower = String(request.certificate_type || "").toLowerCase();
  const showGuardianOnMinorCertPreview =
    (MINOR_GUARDIAN_CERT_TYPES.includes(certTypeLower) ||
      certTypeLower === "barangay_guardianship") &&
    applicantAgeYears !== null &&
    applicantAgeYears < 18 &&
    String(formData.guardianName || "").trim().length > 0;

  const pickupMethodRaw = String(
    request.pickup_method ||
    additionalDetails.pickup_method ||
    additionalDetails.pickupMethod ||
    request.pickupMethod ||
    "pickup"
  ).toLowerCase().trim();
  const isOnlineDelivery = pickupMethodRaw === "online";

  const residentYears =
    request.years_of_residency ||
    additionalDetails.years_of_residency ||
    additionalDetails.yearsOfResidency ||
    additionalDetails.residency_years ||
    "";
  const currentCalendarYear = new Date().getFullYear();
  const displaySinceYear = residentYears
    ? currentCalendarYear - parseInt(residentYears, 10)
    : additionalDetails.since_year ||
    additionalDetails.sinceYear ||
    (request.age
      ? currentCalendarYear - Math.min(parseInt(request.age, 10) || 1, 15)
      : currentCalendarYear);
  const displayYearsOfResidency =
    residentYears ||
    (displaySinceYear
      ? currentCalendarYear - parseInt(displaySinceYear, 10)
      : request.age || "-");

  const councilorWitnessName =
    officials.councilors?.[3] || officials.councilors?.[0] || "JOPHET M. TURLA";

  const name1 =
    request.name_1 ||
    additionalDetails.name_1 ||
    additionalDetails.fullName1 ||
    formData.fullName;
  const name2 =
    request.alias_name ||
    request.name_2 ||
    additionalDetails.name_2 ||
    additionalDetails.fullName2 ||
    additionalDetails.alias_name ||
    additionalDetails.aliasName ||
    "";

  // Find the timestamp of the last "return", "reject", or reset event to clear signatures/initials
  const PROGRESS_ACTIONS = ['create', 'submitted', 'submit', 'approve', 'forward', 'physical_inspection'];
  const lastReturnTime = computeLastReturnTimeFromHistory(history);

  // Determine Issued Date (Final Approval Date or Current Date)
  const CAPTAIN_ROLES = [
    "BRGY. CHAIRMAN",
    "BRGY. CHAIRMAN",
    "CHAIRMAN",
    "BARANGAY CHAIRMAN",
    "PUNONG BARANGAY",
    "CAPTAIN",
    "PUNONG",
  ];
  const captainApproval = !history ? null : [...history]
    .filter(h => {
      const hasAction = h.action === 'approve' || h.action === 'forward' || h.action === 'create';
      if (!hasAction || !h.signature_data) return false;

      // Ignore anything explicitly marked as secretary
      const sName = (h.step_name || '').toUpperCase();
      const hRole = (h.officialRole || h.official_role || h.privilegeRole || h.privilege_role || '').toUpperCase();
      const uRole = (h.users?.role || '').toUpperCase();
      if (sName.includes('SECRETARY') || hRole.includes('SECRETARY') || uRole.includes('SECRETARY')) return false;

      // Check timing
      if (new Date(h.created_at).getTime() <= lastReturnTime) return false;

      // Check Step Name
      if (sName.includes('CAPTAIN') || sName.includes('CHAIRMAN') || sName.includes('PUNONG')) return true;

      // Check official role / privilege role
      if (CAPTAIN_ROLES.some(r => hRole.includes(r))) return true;

      // Check user role from joined users table
      if (CAPTAIN_ROLES.some(r => uRole.includes(r))) return true;

      // Check Status — captain approve moves request to OIC / treasury
      const prevStatus = (h.previous_status || '').toLowerCase();
      const newStatus = (h.new_status || '').toLowerCase();
      if (prevStatus === 'captain_approval') return true;
      if (
        (newStatus === 'oic_review' ||
          newStatus === 'treasury' ||
          newStatus === 'ready' ||
          newStatus === 'ready_for_pickup') &&
        (CAPTAIN_ROLES.some((r) => hRole.includes(r)) ||
          sName.includes('CAPTAIN') ||
          sName.includes('CHAIRMAN') ||
          sName.includes('PUNONG'))
      ) {
        return true;
      }

      // Check name match with configured chairman
      const pName = h.users ? `${h.users.first_name || ''} ${h.users.last_name || ''}`.trim().toUpperCase() : (h.performed_by_name || '').toUpperCase();
      const cName = (officials?.chairman || '').toUpperCase();
      if (pName && cName && (pName.includes(cName) || cName.includes(pName))) return true;

      return false;
    })
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0] || null;

  const fallbackCaptain = !history ? null : [...history]
    .filter(h => h.signature_data && (h.action === 'approve' || h.action === 'forward') &&
      new Date(h.created_at).getTime() > lastReturnTime &&
      !((h.step_name || '').toUpperCase().includes('SECRETARY')) &&
      !((h.step_name || '').toUpperCase().includes('WITNESS')) &&
      !((h.step_name || '').toUpperCase().includes('COUNCILOR')) &&
      !((h.officialRole || h.official_role || '').toUpperCase().includes('SECRETARY')) &&
      !((h.officialRole || h.official_role || '').toUpperCase().includes('WITNESS')) &&
      !((h.officialRole || h.official_role || '').toUpperCase().includes('COUNCILOR')) &&
      !((h.users?.role || '').toUpperCase().includes('SECRETARY')) &&
      !((h.users?.role || '').toUpperCase().includes('WITNESS')))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0] || null;

  const effectiveCaptain = captainApproval || fallbackCaptain;

  const secretaryApproval = !history
    ? null
    : [...history]
      .filter((h) => {
        const hasAction = h.action === "approve" || h.action === "forward";
        if (!hasAction || !h.signature_data) return false;
        if (new Date(h.created_at).getTime() <= lastReturnTime) return false;
        return isSecretaryApprovalHistoryEntry(h, request.certificate_type);
      })
      .sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      )[0] || null;

  const currentUserFullName = currentUser ? `${currentUser.first_name || ''} ${currentUser.last_name || ''}`.trim() : '';
  const isCurrentUserCaptain = currentUserFullName && officials?.chairman &&
    (currentUserFullName.toUpperCase() === (officials.chairman).toUpperCase() ||
      (officials.chairman).toUpperCase().includes(currentUserFullName.toUpperCase()));

  const storedSignedAtMs = additionalDetails.captain_signed_at
    ? new Date(additionalDetails.captain_signed_at).getTime()
    : 0;
  const storedCaptainSignatureRaw =
    additionalDetails.captain_signature ||
    additionalDetails.captainSignature ||
    null;

  const directCaptainSignature = pickCaptainSignatureFromHistory(
    history,
    lastReturnTime,
  );

  const storedCaptainSignature = (() => {
    if (!storedCaptainSignatureRaw) return null;
    if (lastReturnTime && storedSignedAtMs <= lastReturnTime) return null;
    if (directCaptainSignature) {
      return storedCaptainSignatureRaw === directCaptainSignature
        ? storedCaptainSignatureRaw
        : null;
    }
    return null;
  })();

  const effectiveSignature =
    directCaptainSignature ||
    effectiveCaptain?.signature_data ||
    storedCaptainSignature ||
    (lastReturnTime === 0 && isCurrentUserCaptain ? userSignature : null) ||
    null;

  const businessPermitFinalCaptainApproval = isBusinessPermit
    ? findBusinessPermitFinalCaptainApproval(history, lastReturnTime)
    : null;
  const hasBusinessPermitClearanceChairmanApproval = Boolean(
    businessPermitFinalCaptainApproval,
  );
  const businessClearanceChairmanSignature = hasBusinessPermitClearanceChairmanApproval
    ? businessPermitFinalCaptainApproval?.signature_data ||
    storedCaptainSignature ||
    null
    : null;
  const signatureOnBusinessClearance = isBusinessClearanceDoc
    ? businessClearanceChairmanSignature
    : effectiveSignature;

  // Determine the display name and role for the Captain/Chairman section
  const captainMiddleInitial = effectiveCaptain?.users?.middle_name
    ? `${effectiveCaptain.users.middle_name.trim().charAt(0).toUpperCase()}.`
    : "";
  const captainSignerFromHistory = effectiveCaptain?.users
    ? `${effectiveCaptain.users.first_name || ""}${captainMiddleInitial ? ` ${captainMiddleInitial} ` : " "}${effectiveCaptain.users.last_name || ""}`.trim()
    : effectiveCaptain?.performed_by_name || "";
  // Printed certificates show the configured Punong Barangay / Chairman name.
  const captainName =
    String(officials?.chairman || "").trim() || captainSignerFromHistory || "";

  const secretaryName = secretaryApproval?.users
    ? `${secretaryApproval.users.first_name || ''} ${secretaryApproval.users.last_name || ''}`.trim()
    : secretaryApproval?.performed_by_name || officials?.secretary || '';

  const isFinanceVerificationEntry = (h) => isFinanceTreasurerHistoryEntry(h);

  const financeApproval = !history
    ? null
    : [...history]
      .filter((h) => {
        if (!(h.action === "approve" || h.action === "forward")) return false;
        if (new Date(h.created_at).getTime() <= lastReturnTime) return false;
        return isFinanceVerificationEntry(h);
      })
      .sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      )[0] || null;

  const financeName = financeApproval?.users
    ? `${financeApproval.users.first_name || ""} ${financeApproval.users.last_name || ""}`.trim()
    : financeApproval?.performed_by_name || "";

  const storedFinanceSignedAtMs = additionalDetails.finance_signed_at
    ? new Date(additionalDetails.finance_signed_at).getTime()
    : 0;
  const storedFinanceSignatureRaw =
    additionalDetails.finance_signature ||
    additionalDetails.financeSignature ||
    null;
  const storedFinanceSignature =
    storedFinanceSignatureRaw &&
      (!lastReturnTime || storedFinanceSignedAtMs > lastReturnTime)
      ? storedFinanceSignatureRaw
      : null;

  const financeEmployeeCode =
    financeApproval?.users?.employee_code ||
    financeApproval?.users?.employeeCode ||
    additionalDetails.finance_employee_code ||
    additionalDetails.financeEmployeeCode ||
    "";

  const financeSignatureFromHistory = pickFinanceTreasurerSignatureFromHistory(
    history,
    lastReturnTime,
  );
  const financeSignatureData =
    financeApproval?.signature_data ||
    storedFinanceSignature ||
    financeSignatureFromHistory ||
    null;

  const witnessApproval = !history
    ? null
    : [...history]
      .filter((h) => {
        if (!(h.action === "approve" || h.action === "forward")) return false;
        if (!h.signature_data) return false;
        if (new Date(h.created_at).getTime() <= lastReturnTime) return false;
        return isWitnessVerificationHistoryEntry(h, request.certificate_type);
      })
      .sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      )[0] || null;

  const isCurrentUserWitness =
    currentUserFullName &&
    (currentUserFullName.toUpperCase().includes("JOPHET") ||
      currentUserFullName.toUpperCase().includes("TURLA") ||
      (councilorWitnessName &&
        currentUserFullName.toUpperCase() === councilorWitnessName.toUpperCase()));

  const storedWitnessSignedAtMs = additionalDetails.witness_signed_at
    ? new Date(additionalDetails.witness_signed_at).getTime()
    : 0;
  const storedWitnessSignatureRaw =
    additionalDetails.witness_signature ||
    additionalDetails.witnessSignature ||
    null;
  const storedWitnessSignature =
    storedWitnessSignatureRaw &&
      (!lastReturnTime || storedWitnessSignedAtMs > lastReturnTime)
      ? storedWitnessSignatureRaw
      : null;

  const effectiveWitnessSignature =
    witnessApproval?.signature_data ||
    storedWitnessSignature ||
    null;

  const witnessMiddleInitial = witnessApproval?.users?.middle_name
    ? `${witnessApproval.users.middle_name.trim().charAt(0).toUpperCase()}. `
    : "";
  const witnessSignerName = witnessApproval?.users
    ? `${witnessApproval.users.first_name || ""} ${witnessMiddleInitial}${witnessApproval.users.last_name || ""}`.trim()
    : witnessApproval?.performed_by_name || councilorWitnessName;

  const detectedRole = "BARANGAY CHAIRMAN";

  const financeAssignmentEntry = (workflowAssignments || [])
    .filter((row) => isOrTreasuryWorkflowStep(row.step_name))
    .filter((row) =>
      ["approved", "completed"].includes(String(row.status || "").toLowerCase()),
    )
    .sort(
      (a, b) =>
        new Date(b.updated_at || b.completed_at || 0).getTime() -
        new Date(a.updated_at || a.completed_at || 0).getTime(),
    )[0];

  const financeConfigFallback =
    (financeTeamUsers || []).find((userRow) => {
      const code = userEmployeeCode(userRow);
      if (!code) return false;
      return !signatoryNamesMatch(userDisplayName(userRow), captainName);
    }) ||
    (financeTeamUsers || []).find((userRow) => userEmployeeCode(userRow)) ||
    (financeTeamUsers || [])[0] ||
    null;

  const effectiveFinanceUser =
    financeApproval?.users ||
    financeAssignmentEntry?.users ||
    financeConfigFallback;

  const financeDisplayName =
    (financeApproval?.users
      ? userDisplayName(financeApproval.users)
      : financeApproval?.performed_by_name ||
      userDisplayName(effectiveFinanceUser)) ||
    officials?.treasurer ||
    "";

  const financeDisplayCode =
    financeEmployeeCode ||
    userEmployeeCode(effectiveFinanceUser) ||
    "";

  // Collect all unique employee codes from previous processors in chronological order, AFTER the most recent return
  const getEmployeeCodeForHistory = (h) => {
    if (h.users?.employee_code) return String(h.users.employee_code).trim().toUpperCase();
    if (h.performed_by && Array.isArray(tenantUsers)) {
      const match = tenantUsers.find((u) => String(u.id || u._id) === String(h.performed_by));
      if (match?.employee_code) return String(match.employee_code).trim().toUpperCase();
    }
    return null;
  };

  const previousProcessors = (history || [])
    .filter((h) => {
      const code = getEmployeeCodeForHistory(h);
      if (!code) return false;
      if (new Date(h.created_at).getTime() <= lastReturnTime) return false;
      if (
        ["create", "submitted", "approve", "forward", "physical_inspection"].includes(
          h.action,
        )
      ) {
        return true;
      }
      return (
        (h.action === "approve" || h.action === "forward") &&
        isFinanceVerificationEntry(h)
      );
    })
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
    .map((h) => getEmployeeCodeForHistory(h));

  const processorCodeList = [...new Set(previousProcessors.filter(Boolean))];

  // Fallback: If no codes found in history, check completed workflowAssignments
  if (processorCodeList.length === 0 && Array.isArray(workflowAssignments)) {
    for (const wa of workflowAssignments) {
      if (["approved", "completed"].includes(String(wa.status || "").toLowerCase())) {
        const code =
          wa.users?.employee_code ||
          (Array.isArray(tenantUsers) &&
            tenantUsers.find((u) => String(u.id || u._id) === String(wa.assigned_user_id))?.employee_code);
        if (code && !processorCodeList.includes(String(code).trim().toUpperCase())) {
          processorCodeList.push(String(code).trim().toUpperCase());
        }
      }
    }
  }

  if (
    isBusinessClearanceDoc &&
    (financeApproval || financeAssignmentEntry) &&
    financeDisplayCode &&
    !processorCodeList.includes(financeDisplayCode)
  ) {
    processorCodeList.push(financeDisplayCode);
  }
  const uniqueProcessorCodes = processorCodeList.join(" / ");

  const issuedDateSource = isBusinessClearanceDoc
    ? businessPermitFinalCaptainApproval
    : effectiveCaptain;
  const issuedDate = issuedDateSource?.created_at
    ? new Date(issuedDateSource.created_at).toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    })
    : new Date().toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });

  const targetDateJobSeeker = issuedDateSource?.created_at
    ? new Date(issuedDateSource.created_at)
    : new Date();
  const getJobSeekerOrdinal = (n) => {
    const s = ["th", "st", "nd", "rd"];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  };
  const jsDay = targetDateJobSeeker.getDate();
  const jsDayOrdinal = getJobSeekerOrdinal(jsDay);
  const jsMonthName = targetDateJobSeeker.toLocaleDateString("en-US", { month: "long" });
  const jsYear = targetDateJobSeeker.getFullYear();

  const jsExpiryDate = new Date(targetDateJobSeeker);
  jsExpiryDate.setFullYear(targetDateJobSeeker.getFullYear() + 1);
  const jsExpiryMonth = jsExpiryDate.toLocaleDateString("en-US", { month: "long" });
  const jsExpiryDay = jsExpiryDate.getDate();
  const jsExpiryYear = jsExpiryDate.getFullYear();

  return (
    <div className="flex justify-center print:p-0">
      {/* Certificate page — Letter, A4, or Legal from getCertificatePageSpec */}
      <div
        ref={certificateRef}
        data-page={pageSpec.id}
        data-inspection={isInspectionForm ? "1" : undefined}
        className={`certificate-container bg-white shadow-lg print:shadow-none flex flex-col ${getFontClass(bodyStyle.fontFamily)}`}
        style={{
          width: `${pageSpec.widthMm}mm`,
          minHeight: isInspectionForm
            ? `${pageSpec.heightMm}mm`
            : isBusinessClearanceDoc
              ? "auto"
              : `${pageSpec.heightMm}mm`,
          height: isInspectionForm
            ? `${pageSpec.heightMm}mm`
            : isBusinessClearanceDoc
              ? undefined
              : `${pageSpec.heightMm}mm`,
          padding: "0",
          paddingTop: isIndigencyCert ? "5mm" : isJobSeekerDocB ? "16mm" : "0",
          paddingBottom: isJobSeekerDocB ? "16mm" : "0",
          paddingLeft: isJobSeekerDocB ? "18mm" : "0",
          paddingRight: isJobSeekerDocB ? "18mm" : "0",
          boxSizing: "border-box",
        }}
      >
        {/* Header Section */}
        {!isJobSeekerDocB && (
          <div
            className={`cert-header-section w-full border-b-2 flex justify-center items-center flex-shrink-0 ${getFontClass(headerStyle.fontFamily)} ${isInspectionForm
              ? "pt-1 pb-1 px-6"
              : isBusinessClearanceDoc
                ? "pt-2 pb-3 px-10 sm:px-12"
                : isIndigencyCert
                  ? "pt-2 pb-4 px-7"
                  : isLetterPage
                    ? "pt-3 pb-4 px-7"
                    : "pt-4 pb-6 px-8"
              }`}
            style={{
              backgroundColor: headerStyle.bgColor,
              borderColor: headerStyle.borderColor || "#111827",
              borderBottom: "2px solid #111827",
            }}
          >
            {/* Left Logo */}
            <div
              style={{
                width: `${isInspectionForm ? 72 : logos.logoSize && logos.logoSize > 80 ? logos.logoSize : 130}px`,
                height: `${isInspectionForm ? 72 : logos.logoSize && logos.logoSize > 80 ? logos.logoSize : 130}px`,
                marginRight: `${headerStyle.logoSpacing || 0}px`,
              }}
              className="flex-shrink-0"
            >
              {logos.leftLogo && (
                <img
                  src={logos.leftLogo}
                  className="w-full h-full object-contain"
                  alt="Left"
                />
              )}
            </div>

            {/* Text Content */}
            <div className="text-center flex flex-col justify-center">
              <p
                className={getFontClass(countryStyle.fontFamily)}
                style={{
                  color: countryStyle.color,
                  fontSize: isInspectionForm ? "10px" : certHeaderLinePx,
                  fontWeight: countryStyle.fontWeight,
                  lineHeight: "1.2",
                }}
              >
                {officials.headerInfo?.country || "Republic of the Philippines"}
              </p>
              <p
                className={getFontClass(provinceStyle.fontFamily)}
                style={{
                  color: provinceStyle.color,
                  fontSize: isInspectionForm ? "10px" : certHeaderLinePx,
                  fontWeight: provinceStyle.fontWeight,
                  lineHeight: "1.2",
                }}
              >
                {officials.headerInfo?.province || "Province of Bulacan"}
              </p>
              <p
                className={getFontClass(municipalityStyle.fontFamily)}
                style={{
                  color: municipalityStyle.color,
                  fontSize: isInspectionForm ? "10px" : certHeaderLinePx,
                  fontWeight: municipalityStyle.fontWeight,
                  lineHeight: "1.2",
                }}
              >
                {officials.headerInfo?.municipality || "Municipality of Calumpit"}
              </p>
              <p
                className="mt-1 uppercase"
                style={{
                  color: barangayNameStyle.color || "#1e40af",
                  fontSize: isInspectionForm ? "13px" : certBarangayNamePx,
                  fontWeight: "bold",
                  lineHeight: "1.2",
                }}
              >
                {officials.headerInfo?.barangayName || "BARANGAY IBA O' ESTE"}
              </p>
              <p
                className="mt-2 text-red-700 font-bold uppercase tracking-wider"
                style={{ fontSize: isInspectionForm ? "11px" : certOfficeLinePx }}
              >
                OFFICE OF THE BARANGAY CHAIRMAN
              </p>
            </div>

            {/* Right Logo */}
            <div
              style={{
                width: `${isInspectionForm ? 72 : logos.logoSize && logos.logoSize > 80 ? logos.logoSize : 130}px`,
                height: `${isInspectionForm ? 72 : logos.logoSize && logos.logoSize > 80 ? logos.logoSize : 130}px`,
                marginLeft: `${headerStyle.logoSpacing || 0}px`,
              }}
              className="flex-shrink-0"
            >
              {logos.rightLogo && (
                <img
                  src={logos.rightLogo}
                  className="w-full h-full object-contain"
                  alt="Right"
                />
              )}
            </div>
          </div>
        )}

        {/* Main Content Area */}
        <div className="cert-main-content flex flex-1 relative min-h-0 w-full">
          {/* Sidebar (Conditional) - Only show if enabled AND content exists AND not Medico Legal AND not Business Permit AND not Job Seeker A/B */}
          {sidebarStyle.showSidebar && !isMedicoLegal && !isBusinessPermit && !isBusinessClosure && !isJobSeekerDocA && !isJobSeekerDocB && (
            <div
              className={`w-64 p-6 flex flex-col text-center flex-shrink-0 ${getFontClass(sidebarStyle.fontFamily)}`}
              style={{
                background: `linear-gradient(to bottom, ${sidebarStyle.bgColor || "#1e40af"}, ${sidebarStyle.gradientEnd || "#1e3a8a"})`,
                color: sidebarStyle.textColor || "#ffffff",
              }}
            >
              {/* Reuse existing sidebar structure if needed, or simplify to match layout. Keeping simple consistency. */}
              <div className="text-center mb-4">
                <p
                  className="font-bold"
                  style={{
                    fontSize: `${(sidebarStyle.titleSize || 16) + 4}px`,
                  }}
                >
                  BARANGAY
                </p>
                <p
                  className="font-bold"
                  style={{
                    fontSize: `${(sidebarStyle.titleSize || 16) + 4}px`,
                  }}
                >
                  IBA O' ESTE
                </p>
              </div>
              {/* ... officials list preserved in simplified form or assume existing structure matches ... */}
              {/* For brevity in this large replacement, I'll render the key officials similar to before */}
              <div
                className="border-t pt-3"
                style={{ borderColor: "rgba(255,255,255,0.2)" }}
              >
                <p
                  className="font-bold mb-3"
                  style={{
                    fontSize: `${(sidebarStyle.titleSize || 13) + 2}px`,
                    color: sidebarStyle.labelColor,
                  }}
                >
                  BARANGAY COUNCIL
                </p>
                <div className="mb-3">
                  <div className="mb-2 w-24 h-32 mx-auto bg-black/10 rounded overflow-hidden">
                    {logos.captainImage && (
                      <img
                        src={logos.captainImage}
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                  <p className="text-xs opacity-80">Punong Barangay</p>
                  <p className="font-semibold text-sm">{officials.chairman}</p>
                </div>
                {officials.councilors?.slice(0, 7).map((c, i) => (
                  <p key={i} className="text-xs leading-snug">
                    {c}
                  </p>
                ))}
              </div>
            </div>
          )}

          {/* Document Body */}
          <div
            className={`cert-doc-body flex-1 relative flex flex-col w-full ${isInspectionForm
              ? "px-5 pt-1 pb-2 justify-start min-h-0 flex-1"
              : isBusinessClearanceDoc || isBusinessClosure
                ? "px-12 sm:px-14 pt-3 pb-4"
                : isJobSeekerDocB
                  ? "p-0"
                  : isJobSeekerDocA
                    ? "px-10 sm:px-12 pt-4 pb-6"
                    : isLetterPage
                      ? "px-14 pt-3 pb-6"
                      : "px-20 pt-6 pb-3"
              }`}
            style={{
              backgroundColor: bodyStyle.bgColor || "#ffffff",
              color: bodyStyle.textColor || "#000000",
              fontFamily: bodyStyle.fontFamily,
            }}
          >
            {/* Watermark */}
            {logos.leftLogo && !isJobSeekerDocB && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-[0.06]">
                <img
                  src={logos.leftLogo}
                  className="w-3/4 object-contain"
                  alt="Watermark"
                  style={{ filter: "grayscale(100%)" }}
                />
              </div>
            )}

            <div
              className={`relative z-10 flex flex-col w-full ${isInspectionForm
                ? "flex-1 min-h-0 justify-start items-stretch"
                : isBusinessClearanceDoc || isBusinessClosure || isJobSeekerDocA || isJobSeekerDocB
                  ? "flex-1 h-full min-h-0 items-stretch"
                  : "flex-1 h-full min-h-0 items-stretch justify-between"
                }`}
            >
              {!isBusinessPermit && !isBusinessClosure && !isJobSeekerDocA && !isJobSeekerDocB && (
                <h2
                  className={`text-center font-bold ${isLetterPage ? "mb-3" : isCohabitation ? "mb-5" : "mb-7"} w-full pb-1 px-4 uppercase leading-snug ${isSamePerson ? "block whitespace-nowrap" : "inline-block"}`}
                  style={{
                    color: isMedicoLegal ? "#000000" : "#004d40",
                    fontSize: isCohabitation
                      ? "18px"
                      : isSamePerson
                        ? useCompactCertFonts
                          ? "17px"
                          : "20px"
                        : isLetterPage
                          ? useCompactCertFonts
                            ? "19px"
                            : "22px"
                          : `${bodyStyle.titleSize || certDefaultTitlePx}px`,
                  }}
                >
                  {isNaturalDeath
                    ? "NATURAL DEATH CERTIFICATION"
                    : isGuardianship
                      ? "BARANGAY CERTIFICATION FOR GUARDIANSHIP"
                      : isCohabitation
                        ? "BARANGAY CERTIFICATION OF CO-HABITATION"
                        : isSamePerson
                          ? "BARANGAY CERTIFICATION BEING THE SAME PERSON"
                          : isMedicoLegal
                            ? "REQUEST FOR MEDICO LEGAL (COPY)"
                            : request.certificate_type === "first_time_job_seeker" ||
                              request.certificate_type === "barangay_clearance"
                              ? "BARANGAY CLEARANCE CERTIFICATE"
                              : request.certificate_type ===
                                "certificate_of_indigency"
                                ? "CERTIFICATE OF INDIGENCY"
                                : request.certificate_type ===
                                  "barangay_residency"
                                  ? "BARANGAY RESIDENCY CERTIFICATE"
                                  : "CERTIFICATE"}
                </h2>
              )}

              {isBusinessClosure ? (
                <div className="w-full max-w-full text-[13px] text-left leading-snug px-1 sm:px-2">
                  <h2
                    className="text-center font-bold uppercase mb-5 tracking-tight"
                    style={{ color: "#008000", fontSize: "22px" }}
                  >
                    <span className="inline-flex flex-col items-center">
                      <span>BARANGAY BUSINESS CLOSURE</span>
                      <span className="h-[2px] w-full bg-[#008000] mt-1" />
                    </span>
                  </h2>

                  <div className="mb-5 font-bold text-gray-900 text-[13.5px]">
                    To Whom It May Concern:
                  </div>

                  <div className="mb-4 leading-relaxed text-black font-normal text-[13px] text-justify">
                    This is to certify that below business / trade name as
                    described herein has ceased its business activity in this
                    barangay with effect from{" "}
                    {additionalDetails?.closureDate
                      ? new Date(additionalDetails.closureDate).toLocaleDateString("en-US", {
                        year: "numeric",
                        month: "long",
                        day: "numeric",
                      })
                      : issuedDate}{" "}
                    due to following reason(s):
                  </div>

                  <div className="mb-10 font-bold text-gray-900 text-[13px]">
                    1. {additionalDetails?.closureReason || "Financial Difficulty / Incapability (Bankruptcy)"}
                  </div>

                  <div className="space-y-2 mb-7">
                    {[
                      [
                        "Name of Owner",
                        request.ownerFullName ||
                        additionalDetails.ownerFullName ||
                        formData.fullName,
                        true,
                      ],
                      [
                        "Owner's Address",
                        request.ownerAddress ||
                        additionalDetails.ownerAddress ||
                        stripProvinceOf(formData.address),
                        false,
                      ],
                      [
                        "Business / Trade Name",
                        request.businessName ||
                        additionalDetails.businessName ||
                        "N/A",
                        true,
                      ],
                      [
                        "Business Address",
                        request.businessAddress ||
                        additionalDetails.businessAddress ||
                        "N/A",
                        false,
                      ],
                      [
                        "Nature of Business",
                        request.natureOfBusiness ||
                        additionalDetails.natureOfBusiness ||
                        "N/A",
                        false,
                      ],
                    ].map(([label, value, isBoldRow], idx) => (
                      <div key={idx} className={`flex items-start ${idx === 2 ? "pt-2 pb-2" : ""}`}>
                        <div className={`w-48 shrink-0 whitespace-nowrap ${isBoldRow ? "font-bold text-gray-900" : "font-normal text-gray-900"}`}>
                          {label}
                        </div>
                        <span className="font-bold mr-4">:</span>
                        <span
                          className={`flex-1 ${isBoldRow
                            ? "font-bold uppercase text-black"
                            : "font-normal text-black"
                            }`}
                        >
                          {isBoldRow
                            ? String(value || "").toUpperCase()
                            : String(value || "")}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="mb-8 leading-relaxed text-black font-normal text-[13px] text-justify">
                    Issued upon the request of above business owner this{" "}
                    {issuedDate} at Barangay Iba O&apos; Este, Calumpit, Bulacan
                    for any legal purposes it may serve.
                  </div>

                  <div className="grid grid-cols-2 gap-6 mt-6 items-end">
                    <div className="text-left pt-2 cert-captain-signature-block">
                      <div className="relative flex items-start justify-between gap-4 mb-24">
                        <p className="font-bold text-[14px] shrink-0 relative top-[2.5em] text-gray-900">
                          TRULY YOURS,
                        </p>
                      </div>
                      <div className="relative inline-block">
                        <div className="flex items-center gap-1 relative z-10">
                          <div className="relative">
                            {effectiveSignature && (
                              <>
                                <div
                                  className="absolute left-1/2 top-1/2 -translate-x-[58%] -translate-y-[64%] w-[26rem] h-56 pointer-events-none flex items-center justify-center z-20"
                                  style={{ mixBlendMode: "multiply" }}
                                >
                                  <img
                                    src={effectiveSignature}
                                    className="w-full h-full object-contain"
                                    alt="Chairman signature"
                                  />
                                </div>
                                <div className="absolute left-[70%] top-0 -translate-y-[140%] text-[5px] text-gray-400 whitespace-nowrap opacity-70 font-medium z-30 flex flex-col leading-tight border-l border-gray-300 pl-1">
                                  <span className="font-bold text-gray-500">
                                    {captainName}
                                  </span>
                                  <span>
                                    {new Date(
                                      effectiveCaptain?.created_at || Date.now(),
                                    ).toLocaleDateString("en-US")}
                                  </span>
                                </div>
                              </>
                            )}
                            <p
                              className="uppercase font-bold mb-0 whitespace-nowrap relative z-10 text-black"
                              style={{ fontSize: "18px" }}
                            >
                              {captainName}
                            </p>
                          </div>
                        </div>
                            <div className="relative flex items-center z-10 w-full mb-2 mt-1">
                              <div className="flex flex-col">
                                <p className="text-[13px] font-bold shrink-0 leading-tight text-gray-900 uppercase tracking-tight">
                                  {detectedRole || "BARANGAY CHAIRMAN"}
                                </p>
                                {uniqueProcessorCodes && (
                                  <p className="text-[9px] font-bold text-gray-500 mt-0.5 shrink-0 leading-tight">
                                    {uniqueProcessorCodes}
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="text-right flex flex-col items-end pb-2">
                          <div className="px-4 py-2 text-left min-w-[215px]">
                            <p className="font-semibold text-center text-gray-900 text-[12px] mb-1">
                              Details of Payment:
                            </p>
                            <div className="grid grid-cols-[95px_10px_1fr] gap-y-0.5 text-[12px] text-black">
                              <span>OR No.</span>
                              <span>:</span>
                              <span className="font-medium">
                                {orData?.or_number || additionalDetails?.or_number || ""}
                              </span>
                              <span>Amount Paid</span>
                              <span>:</span>
                              <span className="font-medium">
                                {(() => {
                                  const rawAmount =
                                    orData?.amount != null && orData?.amount !== ""
                                      ? orData.amount
                                      : additionalDetails?.or_amount ??
                                      additionalDetails?.amount;
                                  return rawAmount != null && rawAmount !== ""
                                    ? `Php. ${Number(rawAmount).toLocaleString(
                                      undefined,
                                      {
                                        minimumFractionDigits: 0,
                                        maximumFractionDigits: 2,
                                      },
                                    )}`
                                    : "";
                                })()}
                              </span>
                              <span>BC Control No.</span>
                              <span>:</span>
                              <span className="font-medium">
                                {orData?.control_number || additionalDetails?.bc_control_number || ""}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                    ) : isBusinessClearanceDoc ? (
                    <div className="w-full max-w-full text-[13px] text-left leading-snug px-1 sm:px-2">
                      <h2
                        className="text-center font-bold uppercase mb-3.5 tracking-tight"
                        style={{ color: "#000000", fontSize: "23px" }}
                      >
                        <span>BARANGAY BUSINESS CLEARANCE</span>
                      </h2>

                      <div className="mb-4 font-bold text-gray-900 uppercase text-[14px]">
                        TO WHOM IT MAY CONCERN:
                      </div>

                      <div className="mb-5 leading-relaxed text-gray-800">
                        This is to certify that below business / trade name as
                        described herein applying for:
                      </div>

                      <div className="flex gap-14 justify-start mb-5 font-bold">
                        <div className="flex items-center gap-2.5">
                          <span className="w-5 h-5 border-2 border-black flex items-center justify-center shrink-0 text-black">
                            {additionalDetails.clearanceType !== "renewal" ? (
                              <svg
                                viewBox="0 0 24 24"
                                className="w-3.5 h-3.5"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="3.2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            ) : null}
                          </span>
                          <span className="text-[13px]">New Business Clearance</span>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <span className="w-5 h-5 border-2 border-black flex items-center justify-center shrink-0 text-black">
                            {additionalDetails.clearanceType === "renewal" ? (
                              <svg
                                viewBox="0 0 24 24"
                                className="w-3.5 h-3.5"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="3.2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            ) : null}
                          </span>
                          <span className="text-[13px]">
                            Renewal of Existing Business Clearance
                          </span>
                        </div>
                      </div>

                      <div className="space-y-2 mb-6">
                        {[
                          [
                            "Name of Owner",
                            request.ownerFullName ||
                            additionalDetails.ownerFullName ||
                            formData.fullName,
                          ],
                          [
                            "Owner's Address",
                            request.ownerAddress ||
                            additionalDetails.ownerAddress ||
                            stripProvinceOf(formData.address),
                          ],
                          [
                            "Business / Trade Name",
                            request.businessName ||
                            additionalDetails.businessName ||
                            "N/A",
                          ],
                          [
                            "Business Address",
                            request.businessAddress ||
                            additionalDetails.businessAddress ||
                            "N/A",
                          ],
                          [
                            "Nature of Business",
                            request.natureOfBusiness ||
                            additionalDetails.natureOfBusiness ||
                            "N/A",
                          ],
                        ].map(([label, value], idx) => (
                          <div key={idx} className="flex items-start">
                            <div className="w-48 shrink-0 font-bold text-gray-900 whitespace-nowrap">
                              {label}
                            </div>
                            <span className="font-bold mr-4">:</span>
                            <span className="flex-1 font-bold uppercase text-black">
                              {String(value || "").toUpperCase()}
                            </span>
                          </div>
                        ))}
                      </div>

                      <div className="mb-5 leading-relaxed text-black font-normal text-[13px] text-justify">
                        The subject business establishment upon occular visit /
                        inspection conducted by this office jointly with Sangguniang
                        Barangay Committees on Health, Environment and Finance and
                        Barangay Treasurer found to be compliant and in confirmity
                        with the existing barangay ordinances, rules and regulations
                        as applicable for this nature of business being applied for
                        clearance.
                      </div>

                      <div className="mb-5 leading-relaxed text-black font-normal text-[13px] text-justify">
                        In view of the above, this office poses no objection for the
                        issuance of further permits as necessary for the conduct of
                        above business activity including Mayor&apos;s Permit, etc.
                      </div>

                      <div className="mb-4 leading-relaxed text-black font-normal text-[13px]">
                        Issued this {issuedDate} at Barangay Iba O&apos; Este,
                        Calumpit, Bulacan.
                      </div>

                      <div className="grid grid-cols-2 gap-6 mt-6 items-start">
                        <div className="text-left pt-2 cert-captain-signature-block">
                          <div className="relative flex items-start justify-between gap-4 mb-24">
                            <p className="font-bold text-[14px] shrink-0 relative top-[2.5em] text-gray-900">
                              TRULY YOURS,
                            </p>
                          </div>
                          <div className="relative inline-block">
                            <div className="flex items-center gap-1 relative z-10">
                              <div className="relative">
                                {signatureOnBusinessClearance && (
                                  <>
                                    <div
                                      className="absolute left-1/2 top-1/2 -translate-x-[58%] -translate-y-[64%] w-[26rem] h-56 pointer-events-none flex items-center justify-center z-20"
                                      style={{ mixBlendMode: "multiply" }}
                                    >
                                      <img
                                        src={signatureOnBusinessClearance}
                                        className="w-full h-full object-contain"
                                        alt="Chairman signature"
                                      />
                                    </div>
                                    <div className="absolute left-[70%] top-0 -translate-y-[140%] text-[5px] text-gray-400 whitespace-nowrap opacity-70 font-medium z-30 flex flex-col leading-tight border-l border-gray-300 pl-1">
                                      <span className="font-bold text-gray-500">
                                        {captainName}
                                      </span>
                                      <span>
                                        {new Date(
                                          businessPermitFinalCaptainApproval?.created_at ||
                                          effectiveCaptain?.created_at ||
                                          Date.now(),
                                        ).toLocaleDateString("en-US")}
                                      </span>
                                      <span>
                                        {new Date(
                                          businessPermitFinalCaptainApproval?.created_at ||
                                          effectiveCaptain?.created_at ||
                                          Date.now(),
                                        ).toLocaleTimeString("en-US", {
                                          hour: "2-digit",
                                          minute: "2-digit",
                                          hour12: true,
                                        })}
                                      </span>
                                    </div>
                                  </>
                                )}
                                <p
                                  className="uppercase font-bold mb-0 whitespace-nowrap relative z-10 text-black"
                                  style={{ fontSize: "18px" }}
                                >
                                  {captainName}
                                </p>
                              </div>
                            </div>
                            <div className="relative flex items-center z-10 w-full mb-2 mt-1">
                              <div className="flex flex-col">
                                <p className="text-[13px] font-bold shrink-0 leading-tight text-gray-900 uppercase tracking-tight">
                                  {detectedRole || "BARANGAY CHAIRMAN"}
                                </p>
                                {hasBusinessPermitClearanceChairmanApproval &&
                                  uniqueProcessorCodes && (
                                    <p className="text-[9px] font-bold text-gray-500 mt-0.5 shrink-0 leading-tight">
                                      {uniqueProcessorCodes}
                                    </p>
                                  )}
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="text-right flex flex-col items-end">
                          <p className="font-bold mb-3 text-black uppercase tracking-tight text-[14px]">
                            <span className="inline-flex flex-col items-end">
                              <span>DETAILS OF PAYMENT</span>
                              <span className="h-[2px] w-full bg-black mt-1" />
                            </span>
                          </p>
                          <div className="grid grid-cols-[135px_10px_115px] gap-x-1 gap-y-1.5 text-right text-black font-normal text-[13px]">
                            <span>OR NO.</span>
                            <span>:</span>
                            <span className="text-left pl-2 font-bold">
                              {orData?.or_number ||
                                additionalDetails?.or_number ||
                                ""}
                            </span>

                            <span>Amount Paid</span>
                            <span>:</span>
                            <span className="text-left pl-2 font-bold">
                              {orData?.amount != null && orData?.amount !== ""
                                ? `₱${Number(orData.amount).toLocaleString(
                                  undefined,
                                  {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  },
                                )}`
                                : ""}
                            </span>

                            <span>BC Control No.</span>
                            <span>:</span>
                            <span className="text-left pl-2 font-bold">
                              {orData?.control_number ||
                                additionalDetails?.bc_control_number ||
                                ""}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                    ) : isBusinessPermit ? (
                    <div className="inspection-legal-sheet w-full text-[11px] leading-snug">
                      <h2
                        className="text-center font-bold uppercase mb-1 tracking-wide"
                        style={{
                          color: "#880000",
                          fontSize: "13px",
                          letterSpacing: "0.04em",
                        }}
                      >
                        PHYSICAL INSPECTION &amp; PREPARATION FORM
                      </h2>

                      {/* Application Info Table */}
                      <table className="w-full border-collapse border border-black mb-4 font-bold">
                        <tbody>
                          <tr>
                            <td className="border border-black p-1.5 w-[35%]">
                              TYPE OF PERMIT
                            </td>
                            <td
                              className="border border-black p-1.5 text-center font-bold text-red-700 uppercase"
                              colSpan="2"
                            >
                              {additionalDetails?.clearanceType === "renewal"
                                ? "RENEWAL"
                                : "NEW PERMIT"}
                            </td>
                          </tr>
                          <tr>
                            <td className="border border-black p-1.5 w-[35%]">
                              DATE OF APPLICATION AND NO.
                            </td>
                            <td className="border border-black p-1.5 w-[35%] font-normal">
                              {request.applicationDate
                                ? new Date(
                                  request.applicationDate,
                                ).toLocaleDateString("en-US")
                                : request.created_at
                                  ? new Date(
                                    request.created_at,
                                  ).toLocaleDateString("en-US")
                                  : ""}
                            </td>
                            <td className="border border-black p-1.5 w-[30%] text-center text-red-700 font-bold">
                              {request.reference_number ||
                                request.applicationNo ||
                                additionalDetails?.applicationNo ||
                                ""}
                            </td>
                          </tr>
                          <tr>
                            <td className="border border-black p-1.5" colSpan="3">
                              OWNER'S DETAILS
                            </td>
                          </tr>
                          <tr>
                            <td className="border border-black p-1.5 font-normal">
                              FULL NAME
                            </td>
                            <td
                              className="border border-black p-1.5 font-bold"
                              colSpan="2"
                            >
                              {formData.fullName ||
                                request.ownerFullName ||
                                additionalDetails.ownerFullName}
                            </td>
                          </tr>
                          <tr>
                            <td className="border border-black p-1.5 font-normal">
                              COMPLETE ADDRESS
                            </td>
                            <td
                              className="border border-black p-1.5 font-bold"
                              colSpan="2"
                            >
                              {stripProvinceOf(formData.address) ||
                                request.ownerAddress ||
                                additionalDetails.ownerAddress}
                            </td>
                          </tr>
                          <tr>
                            <td className="border border-black p-1.5 font-normal">
                              BUSINESS NAME
                            </td>
                            <td
                              className="border border-black p-1.5 font-bold"
                              colSpan="2"
                            >
                              {request.businessName ||
                                additionalDetails.businessName ||
                                ""}
                            </td>
                          </tr>
                          <tr>
                            <td className="border border-black p-1.5 font-normal">
                              NATURE OF BUSINESS
                            </td>
                            <td
                              className="border border-black p-1.5 font-bold"
                              colSpan="2"
                            >
                              {request.natureOfBusiness ||
                                additionalDetails.natureOfBusiness ||
                                ""}
                            </td>
                          </tr>
                          <tr>
                            <td className="border border-black p-1.5 font-normal">
                              BUSINESS COMPLETE ADDRESS
                            </td>
                            <td
                              className="border border-black p-1.5 font-bold"
                              colSpan="2"
                            >
                              {request.businessAddress ||
                                additionalDetails.businessAddress ||
                                ""}
                            </td>
                          </tr>
                          <tr>
                            <td className="border border-black p-1.5 font-normal">
                              CONTACT PERSON / NUMBER
                            </td>
                            <td
                              className="border border-black p-1.5 font-bold"
                              colSpan="2"
                            >
                              {request.contactPerson ||
                                additionalDetails.contactPerson ||
                                formData.fullName ||
                                request.ownerFullName ||
                                additionalDetails.ownerFullName}{" "}
                              /{" "}
                              {request.contact_number ||
                                request.contactNumber ||
                                additionalDetails.contactNumber ||
                                ""}
                            </td>
                          </tr>
                        </tbody>
                      </table>

                      <p className="font-bold mb-1">
                        A. ACTIONS TAKEN BY INSPECTION COMMITTEE:
                      </p>
                      <table className="w-full border-collapse border border-black text-center mb-4">
                        <thead>
                          <tr className="font-bold">
                            <td className="border border-black p-1.5 w-[25%]">
                              AREAS
                            </td>
                            <td className="border border-black p-1.5 w-[35%]">
                              FINDINGS AND RECOMMENDATIONS
                            </td>
                            <td className="border border-black p-1.5 w-[20%]">
                              DATE OF INSPECTION
                            </td>
                            <td className="border border-black p-1.5 w-[20%]">
                              REMARKS
                            </td>
                          </tr>
                        </thead>
                        <tbody className="font-bold text-left">
                          {[
                            "HEALTH AND SAFETY",
                            "SANITATION",
                            "HEALTH HAZARD",
                            "BUILDING PERMIT",
                            "FIRE EXIT / HAZARD",
                            "ENVIRONMENT",
                            "WASTE MANAGEMENT",
                            "HAZARDOUS WASTE",
                            "OTHERS",
                            "COMPLAINTS, ETC.",
                          ].map((area, idx) => (
                            <tr key={idx} className="h-6">
                              <td className="border border-black p-1 pl-2 text-[10px]">
                                {area}
                              </td>
                              <td className="border border-black p-1 text-[10px] font-normal uppercase">
                                {inspectionData?.areas?.[area]?.findings || ""}
                              </td>
                              <td className="border border-black p-1 text-[10px] font-normal">
                                {inspectionData?.areas?.[area]?.date || ""}
                              </td>
                              <td className="border border-black p-1 text-[10px] font-normal uppercase">
                                {inspectionData?.areas?.[area]?.remarks || ""}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>

                      <table className="w-full border-collapse border border-black mb-4 font-bold">
                        <tbody>
                          <tr>
                            <td className="border border-black p-2 w-[40%] align-middle leading-snug">
                              DATE AND TIME OF VISIT:
                            </td>
                            <td className="border border-black p-2 font-normal align-middle">
                              {inspectionData?.visitDateTime
                                ? new Date(
                                  inspectionData.visitDateTime,
                                ).toLocaleString("en-US", {
                                  month: "2-digit",
                                  day: "2-digit",
                                  year: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                  hour12: true,
                                })
                                : ""}
                            </td>
                          </tr>
                          <tr>
                            <td className="border border-black p-2 align-top leading-snug">
                              NAME OF OWNER / REPRESENTATIVE AND SIGNATURE:
                            </td>
                            <td className="border border-black p-2 min-h-[2.25rem] align-middle font-normal uppercase">
                              {inspectionData?.ownerRepresentative || ""}
                            </td>
                          </tr>
                        </tbody>
                      </table>

                      <p className="font-bold mb-1">B. RECOMMENDING APPROVAL</p>
                      <table className="w-full border-collapse border border-black text-center mb-8">
                        <thead>
                          <tr className="font-bold">
                            <td className="border border-black p-1.5 w-[30%]">
                              NAME
                            </td>
                            <td className="border border-black p-1.5 w-[30%]">
                              COMMITTEE
                            </td>
                            <td className="border border-black p-1.5 w-[15%]">
                              DATE
                            </td>
                            <td className="border border-black p-1.5 w-[25%]">
                              SIGNATURE
                            </td>
                          </tr>
                        </thead>
                        <tbody className="font-bold">
                          {[
                            "HEALTH",
                            "ENVIRONMENT",
                            "INFRASTRUCTURE",
                            "PEACE & ORDER",
                          ].map((committee, idx) => (
                            <tr key={idx} className="h-8">
                              <td className="border border-black p-1 text-left pl-2 text-[10px] font-normal">
                                {inspectionData?.recommendations?.[committee]
                                  ?.name || ""}
                              </td>
                              <td className="border border-black p-1 text-[10px]">
                                {committee}
                              </td>
                              <td className="border border-black p-1 text-[10px] font-normal">
                                {inspectionData?.recommendations?.[committee]
                                  ?.date || ""}
                              </td>
                              <td className="border border-black p-1 align-middle">
                                <div
                                  className="min-h-[1.75rem] w-full"
                                  aria-label="Manual signature"
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>

                      <div className="inspection-gap-after-b" aria-hidden />

                      <div className="inspection-approval-receipt-section shrink-0">
                        <p className="font-bold mb-1">C. APPROVAL</p>
                        <div className="inspection-gap-after-c-heading" aria-hidden />
                        <div className="inspection-signatory-receipt-block">
                          <div className="text-left mb-1 ml-2">
                            <div className="flex flex-wrap items-end gap-10 relative z-10">
                              <div className="relative inline-block min-w-[12rem]">
                                {effectiveSignature && (
                                  <>
                                    <div
                                      className="absolute left-1/2 top-0 -translate-x-[58%] -translate-y-[65%] w-48 h-14 pointer-events-none flex items-center justify-center z-20"
                                      style={{ mixBlendMode: "multiply" }}
                                    >
                                      <img
                                        src={effectiveSignature}
                                        className="w-full h-full object-contain"
                                        alt="Chairman signature"
                                      />
                                    </div>
                                    <div className="absolute left-[78%] top-0 -translate-y-[125%] text-[5px] text-gray-400 whitespace-nowrap opacity-70 font-medium z-30 flex flex-col leading-tight border-l border-gray-300 pl-1">
                                      <span className="font-bold text-gray-500">{captainName}</span>
                                      <span>
                                        {new Date(
                                          effectiveCaptain?.created_at || Date.now(),
                                        ).toLocaleDateString("en-US")}
                                      </span>
                                      <span>
                                        {new Date(
                                          effectiveCaptain?.created_at || Date.now(),
                                        ).toLocaleTimeString("en-US", {
                                          hour: "2-digit",
                                          minute: "2-digit",
                                          hour12: true,
                                        })}
                                      </span>
                                    </div>
                                  </>
                                )}
                                <p
                                  className="uppercase font-bold mb-0 whitespace-nowrap relative z-10"
                                  style={{ fontSize: "15px" }}
                                >
                                  {captainName}
                                </p>
                                <p
                                  className="font-bold leading-tight relative z-10 mt-0.5"
                                  style={{ fontSize: "12px" }}
                                >
                                  {detectedRole || "BARANGAY CHAIRMAN"}
                                </p>
                                {uniqueProcessorCodes && (
                                  <p className="text-[9px] font-bold text-gray-500 mt-0.5 leading-tight">
                                    {uniqueProcessorCodes}
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="inspection-gap-before-d-receipt" aria-hidden />

                          <p className="font-bold mb-1 mt-3 inspection-receipt-heading">
                            D. OFFICIAL RECEIPT
                          </p>
                          <table className="w-full border-collapse border border-black mb-0 inspection-official-receipt-table">
                            <tbody>
                              <tr>
                                <td className="border border-black p-1.5 w-[18%] font-bold whitespace-nowrap">
                                  OR NO.
                                </td>
                                <td className="border border-black p-1.5 w-[27%] font-bold text-red-700">
                                  {orData?.or_number ||
                                    additionalDetails?.or_number ||
                                    "_____________"}
                                </td>
                                <td className="border border-black p-1.5 w-[32%] font-bold leading-tight">
                                  REFERENCE / CONTROL NO.
                                </td>
                                <td className="border border-black p-1.5 font-bold">
                                  {orData?.control_number ||
                                    additionalDetails?.bc_control_number ||
                                    "_____________"}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                    ) : isJobSeekerDocA ? (
                    <div
                      className={`w-full max-w-full text-left px-2 sm:px-4 flex flex-col flex-1 justify-between text-gray-900 leading-relaxed ${getFontClass(bodyStyle.fontFamily)}`}
                      style={{ fontFamily: bodyStyle.fontFamily || "inherit" }}
                    >
                      <div>
                        <div className="mb-7 text-[14px]">
                          <p className={`mb-4 ${certToWhomClass}`}>
                            TO WHOM IT MAY CONCERN:
                          </p>
                          <p className="text-center font-bold text-[14px] tracking-wide">
                            RE: BARANGAY CERTIFICATION
                          </p>
                        </div>

                        <p className="mb-7 text-justify indent-10 text-[14px] leading-relaxed">
                          This is to certify that <strong className="uppercase">{formData.fullName}</strong>, <strong>{formData.age || "-"}</strong> years old, resident of <strong>{formData.address}</strong>, since <strong>{displaySinceYear}</strong> is a qualified beneficiary of RA 11261 or known First Time Jobseekers Assistance Act of 2019.
                        </p>

                        <p className="mb-7 text-justify indent-10 text-[14px] leading-relaxed">
                          I further certify that the bearer has been informed of his / her rights including the duties and responsibilities accorded by RA 11261 through the Oath of Undertaking executed and signed in the presence of Barangay Official.
                        </p>

                        <p className="mb-10 text-justify text-[14px] leading-relaxed">
                          Signed and given this <strong>{jsDayOrdinal} day of {jsMonthName}, {jsYear}</strong> at Barangay Iba O' Este, Calumpit, Bulacan valid until <strong>{jsExpiryMonth} {jsExpiryDay}, {jsExpiryYear}</strong> i. e. one (1) year from date of issuance.
                        </p>

                        <div className="mt-6 space-y-8 text-left text-[14px]">
                          <div className="text-left cert-captain-signature-block relative">
                            <div className="flex items-start justify-between gap-4 mb-14">
                              <p className="font-bold text-[14px] shrink-0 text-gray-900">
                                TRULY YOURS,
                              </p>
                            </div>
                            <div className="relative inline-block">
                              <div className="flex items-center gap-1 relative z-10">
                                <div className="relative">
                                  {effectiveSignature && (
                                    <div
                                      className="absolute left-1/2 top-1/2 -translate-x-[58%] -translate-y-[55%] w-[30rem] h-64 pointer-events-none flex items-center justify-center z-20"
                                      style={{ mixBlendMode: "multiply" }}
                                    >
                                      <img
                                        src={effectiveSignature}
                                        className="w-full h-full object-contain"
                                        alt="Chairman signature"
                                      />
                                    </div>
                                  )}
                                  <p
                                    className="uppercase font-bold mb-0 whitespace-nowrap"
                                    style={{ fontSize: "20px" }}
                                  >
                                    {captainName || officials.chairman}
                                  </p>
                                </div>
                                {secretaryApproval?.signature_data &&
                                  secretaryApproval.signature_data !==
                                  effectiveWitnessSignature && (
                                    <div className="h-12 w-28 pointer-events-none mb-1 -ml-3 flex items-center gap-1">
                                      <img
                                        src={secretaryApproval.signature_data}
                                        className="h-full w-full object-contain mix-blend-multiply"
                                        alt="Secretary signature"
                                      />
                                      <div className="text-[5px] text-gray-400 whitespace-nowrap leading-tight flex flex-col self-end mb-2 opacity-70 font-medium border-l border-gray-300 pl-1">
                                        <span className="font-bold text-gray-500">
                                          {secretaryName}
                                        </span>
                                        <span>
                                          {new Date(
                                            secretaryApproval.created_at,
                                          ).toLocaleDateString("en-US")}
                                        </span>
                                        <span>
                                          {new Date(
                                            secretaryApproval.created_at,
                                          ).toLocaleTimeString("en-US", {
                                            hour: "2-digit",
                                            minute: "2-digit",
                                            hour12: true,
                                          })}
                                        </span>
                                      </div>
                                    </div>
                                  )}
                              </div>
                              <div className="relative flex items-center z-10 w-full mb-2 -mt-1.5">
                                <p className="text-[14px] font-bold shrink-0 leading-tight uppercase text-gray-900">
                                  BARANGAY CHAIRMAN
                                </p>
                              </div>
                            </div>
                          </div>

                          {/* WITNESSED BY: */}
                          <div className="text-left w-full">
                            <p className="font-bold text-[14px] mb-4">WITNESSED BY:</p>
                            <div className="inline-flex flex-col items-start gap-0">
                              <div className="inline-flex flex-col items-center">
                                {effectiveWitnessSignature && (
                                  <img
                                    src={effectiveWitnessSignature}
                                    alt="Witness Signature"
                                    className="w-56 h-28 object-contain mix-blend-multiply pointer-events-none mb-0.5"
                                  />
                                )}
                                <p className="font-bold uppercase text-[14px] leading-snug whitespace-nowrap">
                                  {witnessSignerName || councilorWitnessName}
                                </p>
                              </div>
                              <p className="font-bold uppercase text-[14px] leading-snug text-gray-900">
                                BARANGAY COUNCILOR
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                    ) : isJobSeekerDocB ? (
                    <div
                      className={`w-full max-w-full text-left flex flex-col flex-1 text-gray-900 text-[12px] leading-normal ${getFontClass(bodyStyle.fontFamily)}`}
                      style={{ fontFamily: bodyStyle.fontFamily || "inherit" }}
                    >
                      <div>
                        <div className="text-right text-[10.5px] text-gray-700 mb-2">
                          Revised as of 16 June 2021
                        </div>

                        <div className="text-center mb-4">
                          <h1 className="text-[16px] font-bold uppercase tracking-wide text-gray-900 mb-0.5">
                            OATH OF UNDERTAKING
                          </h1>
                          <p className="text-[12px] font-semibold text-gray-800">
                            Republic Act 11261 &ndash; First Jobseekers Assistance Act
                          </p>
                        </div>

                        <p className="text-justify mb-3 text-[12px] leading-relaxed">
                          I, <strong className="uppercase">{formData.fullName}</strong>, <strong>{formData.age || "-"}</strong> years of age, resident of <strong>{formData.address}</strong> for <strong>{displayYearsOfResidency}</strong> years, availing the benefits of Republic Act 11261, otherwise known as the First Jobseekers Act of 2019, do hereby declare, agree and undertake to abide and be bound by the following:
                        </p>

                        <ol className="list-decimal pl-5 space-y-1 text-[11.5px] leading-relaxed text-justify mb-4">
                          <li>That this is the first time that I will actively look for a job, and therefore requesting that a Barangay Certification be issued in my favor to avail the benefits of the law.</li>
                          <li>That I am aware that the benefit and privileges under the said law shall be valid only for one (1) year from the date that the Barangay certification is issued.</li>
                          <li>That I can avail the benefits of the law only once.</li>
                          <li>That I understand that my personal information shall be included in the Roster/List of First Time Jobseekers and will not be used for any unlawful purpose.</li>
                          <li>That I will inform and/or report to the Barangay personally, through text or other means or through my family relatives once I get employed.</li>
                          <li>That I am not a beneficiary of the Job Start Program under RA No. 10869 and other laws that give similar exemptions for the documents or transactions exempted under RA no. 11261.</li>
                          <li>That if issued the requested Certification, I will not use the same in any fraud, neither falsifies nor help and/or assist in the fabrication of the said certification.</li>
                          <li>That this undertaking is made solely for the purpose of obtaining a Barangay Certification consistent with the objective of RA No. 11261 and not for any other purpose and</li>
                          <li>That I consent to the use of my personal information pursuant to the Data Privacy Act and other applicable laws, rules, and regulations.</li>
                        </ol>

                        <p className="text-[12px] mb-4">
                          Signed this <strong>{jsDayOrdinal} day of {jsMonthName}, {jsYear}</strong> in the City / Municipality of Calumpit.
                        </p>

                        <div className="flex justify-between items-start mt-12 mb-4 px-4">
                          <div className="min-w-[250px]">
                            <p className="text-[13px] font-semibold mb-20">Signed:</p>
                            <div className="relative inline-block text-left">
                              {request.applicant_signature && (
                                <div className="absolute left-0 bottom-4 w-48 h-20 pointer-events-none">
                                  <img
                                    src={request.applicant_signature}
                                    alt="Applicant Signature"
                                    className="w-full h-full object-contain mix-blend-multiply"
                                  />
                                </div>
                              )}
                              <p className="font-bold uppercase text-[15px] text-gray-900 tracking-wide">{formData.fullName}</p>
                              <p className="font-bold text-[12px] text-gray-800 tracking-normal">FIRST TIME JOBSEEKER</p>
                            </div>
                          </div>
                          <div className="min-w-[250px]">
                            <p className="text-[13px] font-semibold mb-20">Witnessed by:</p>
                            <div className="relative inline-block text-left">
                              {effectiveWitnessSignature && (
                                <div className="absolute left-1/2 -translate-x-1/2 bottom-1 w-56 h-28 pointer-events-none">
                                  <img
                                    src={effectiveWitnessSignature}
                                    alt="Witness Signature"
                                    className="w-full h-full object-contain mix-blend-multiply"
                                  />
                                </div>
                              )}
                              <p className="font-bold uppercase text-[15px] text-gray-900 tracking-wide">{witnessSignerName || councilorWitnessName}</p>
                              <p className="font-bold text-[12px] text-gray-800 tracking-normal">BARANGAY COUNCILOR</p>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                    ) : (
                    <div
                      className={`w-full ${residencyPhoto ? "space-y-3" : isCohabitation ? "space-y-4" : "space-y-5"} text-justify leading-snug`}
                      style={{
                        fontSize: isCohabitation
                          ? "12px"
                          : bodyStyle.textSize
                            ? `${bodyStyle.textSize}px`
                            : certBodyFontPx,
                      }}
                    >
                      {residencyPhoto ? (
                        <div className="relative mb-3">
                          <div className="pr-[152px]">
                            <p className={`${certToWhomClass} mb-2`}>
                              TO WHOM IT MAY CONCERN:
                            </p>
                            <p className="text-left leading-relaxed">
                              This is to certify that below mentioned person is a bona fide resident of this barangay as detailed below:
                            </p>
                          </div>
                          <div className="absolute right-0 -top-5 w-[136px] h-[136px] rounded-sm overflow-hidden bg-white">
                            <img
                              src={residencyPhoto}
                              alt="Resident"
                              className="w-full h-full object-cover"
                            />
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex justify-between items-center mb-3">
                            <p className={isCohabitation ? "font-bold text-[13px]" : certToWhomClass}>TO WHOM IT MAY CONCERN:</p>
                          </div>{" "}
                          {/* Date removed for Indigency as per new layout */}
                        </>
                      )}
                      <>
                        {!residencyPhoto && (
                          <div className="text-left mb-4 leading-relaxed">
                            {isNaturalDeath ? (
                              <p>
                                This is to certify that below mentioned person, a bona
                                fide resident of this barangay has died at his
                                residence and classified as "Natural Death":
                              </p>
                            ) : isGuardianship ? (
                              <p className="uppercase">
                                THIS IS TO CERTIFY THAT BELOW PERSON IS UNDER THE
                                GUARDIANSHIP OF{" "}
                                <span className="font-bold">
                                  {formData.guardianName?.toUpperCase() ||
                                    "_________________________________"}
                                </span>
                                , BOTH BONA FIDE RESIDENTS OF THIS BARANGAY:
                              </p>
                            ) : isCohabitation ? (
                              <p className="uppercase">
                                THIS IS TO CERTIFY THAT BELOW MENTIONED PERSONS, BONA
                                FIDE RESIDENTS OF THIS BARANGAY AT{" "}
                                <span className="font-bold">
                                  {stripProvinceOf(formData.address)?.toUpperCase() ||
                                    "____________________"}
                                </span>
                                , ARE LIVING TOGETHER IN COMMON HOUSE (YET TO UNDERGO
                                CHURCH / CIVIL WEDDING) AS DETAILED BELOW:
                              </p>
                            ) : isMedicoLegal ? (
                              <div className="space-y-6">
                                <p className="font-bold uppercase">GREETINGS!</p>
                                <p className="uppercase">
                                  KINDLY REQUESTING YOUR GOOD OFFICE TO FURNISH US A
                                  COPY OF "MEDICO LEGAL" OF YOUR BELOW MENTIONED
                                  PATIENT IN AIDE OF RECONCILIATORY MEETING / HEARING
                                  OF INVOLVED INDIVIDUALS TO BE HELD IN THIS BARANGAY
                                  AS DETAILED BELOW:
                                </p>
                              </div>
                            ) : isSamePerson ? (
                              <p>
                                This is to certify that below names belongs to one and
                                the same person, bona fide resident of this barangay
                                as described herein:
                              </p>
                            ) : (
                              <p>
                                {request.certificate_type === "barangay_clearance" ||
                                  request.certificate_type === "first_time_job_seeker"
                                  ? "This is to certify that below mentioned person is a bona fide resident of this barangay and has no derogatory record as of date mentioned below:"
                                  : request.certificate_type ===
                                    "certificate_of_indigency"
                                    ? 'This is to certify that below mentioned person is a bona fide resident and their family belongs to the "Indigent Families" of this barangay as of date mentioned below. Further certifying that their income is not enough to sustain and support their basic needs:'
                                    : "This is to certify that below mentioned person is a bona fide resident of this barangay as detailed below:"}
                              </p>
                            )}
                          </div>
                        )}

                        <div className={`${residencyPhoto ? "mb-3" : "mb-6"} space-y-1`}>
                          {(() => {
                            const getLabels = () => {
                              if (isMedicoLegal) {
                                return [
                                  ["REQUEST DATE", issuedDate.toUpperCase()],
                                  ["NAME", formData.fullName?.toUpperCase()],
                                  ["AGE", formData.age],
                                  [
                                    "SEX",
                                    formatSexFull(
                                      request.sex ||
                                      formData.sex ||
                                      "N/A"
                                    ),
                                  ],
                                  [
                                    "RESIDENTIAL ADDRESS",
                                    stripProvinceOf(formData.address)?.toUpperCase(),
                                  ],
                                  [
                                    "DATE OF BIRTH",
                                    formData.dateOfBirth
                                      ? new Date(formData.dateOfBirth)
                                        .toLocaleDateString("en-US", {
                                          year: "numeric",
                                          month: "long",
                                          day: "numeric",
                                        })
                                        .toUpperCase()
                                      : "N/A",
                                  ],
                                  [
                                    "DATE OF EXAMINATION",
                                    formData.date_of_examination ||
                                      formData.dateOfExamination
                                      ? new Date(
                                        formData.date_of_examination ||
                                        formData.dateOfExamination,
                                      )
                                        .toLocaleDateString("en-US", {
                                          year: "numeric",
                                          month: "long",
                                          day: "numeric",
                                        })
                                        .toUpperCase()
                                      : "NOT RECORDED",
                                  ],
                                  [
                                    "USAPING BARANGAY NO.",
                                    formData.usaping_barangay ||
                                    formData.usapingBarangay ||
                                    "NOT RECORDED",
                                  ],
                                  [
                                    "DATE OF HEARING",
                                    formData.date_of_hearing ||
                                      formData.dateOfHearing
                                      ? new Date(
                                        formData.date_of_hearing ||
                                        formData.dateOfHearing,
                                      )
                                        .toLocaleDateString("en-US", {
                                          year: "numeric",
                                          month: "long",
                                          day: "numeric",
                                        })
                                        .toUpperCase()
                                      : "NOT RECORDED",
                                  ],
                                ];
                              }

                              const formatCohabDob = (dob) =>
                                dob
                                  ? new Date(dob)
                                    .toLocaleDateString("en-US", {
                                      year: "numeric",
                                      month: "long",
                                      day: "numeric",
                                    })
                                    .toUpperCase()
                                  : "";
                              const cohabPersonA = {
                                name: formData.fullName?.toUpperCase(),
                                age: formData.age,
                                sex: formatSexFull(formData.sex),
                                dob: formatCohabDob(formData.dateOfBirth),
                              };
                              const cohabPersonB = {
                                name: formData.partnerFullName?.toUpperCase(),
                                age: formData.partnerAge,
                                sex: formatSexFull(formData.partnerSex),
                                dob: formatCohabDob(formData.partnerDateOfBirth),
                              };
                              const shouldSwapCohabOrder =
                                isCohabitation &&
                                String(cohabPersonA.sex || "").toUpperCase() !== "MALE" &&
                                String(cohabPersonB.sex || "").toUpperCase() === "MALE";
                              const firstCohabPerson = shouldSwapCohabOrder
                                ? cohabPersonB
                                : cohabPersonA;
                              const secondCohabPerson = shouldSwapCohabOrder
                                ? cohabPersonA
                                : cohabPersonB;

                              let baseLabels = isCohabitation
                                ? [
                                  ["NAME", firstCohabPerson.name],
                                  ["AGE", firstCohabPerson.age],
                                  ["SEX", firstCohabPerson.sex],
                                  ["DATE OF BIRTH", firstCohabPerson.dob],
                                ]
                                : [
                                  ["NAME", formData.fullName?.toUpperCase()],
                                  ["AGE", formData.age],
                                  ["SEX", formatSexFull(formData.sex)],
                                  [
                                    "CIVIL STATUS",
                                    formatCivilStatusFull(formData.civilStatus),
                                  ],
                                  [
                                    "RESIDENTIAL ADDRESS",
                                    stripProvinceOf(formData.address)?.toUpperCase(),
                                  ],
                                ];

                              let extraLabels = [];
                              if (isNaturalDeath) {
                                extraLabels = [
                                  [
                                    "DATE OF DEATH",
                                    formData.dateOfDeath
                                      ? new Date(formData.dateOfDeath)
                                        .toLocaleDateString("en-US", {
                                          year: "numeric",
                                          month: "long",
                                          day: "numeric",
                                        })
                                        .toUpperCase()
                                      : "",
                                  ],
                                  [
                                    "CAUSE OF DEATH",
                                    formData.causeOfDeath?.toUpperCase(),
                                  ],
                                  [
                                    "COVID-19 RELATED",
                                    formData.covidRelated?.toUpperCase(),
                                  ],
                                ];
                              } else if (isGuardianship) {
                                extraLabels = [
                                  [
                                    "DATE OF BIRTH",
                                    formData.dateOfBirth
                                      ? new Date(formData.dateOfBirth)
                                        .toLocaleDateString("en-US", {
                                          year: "numeric",
                                          month: "long",
                                          day: "numeric",
                                        })
                                        .toUpperCase()
                                      : "",
                                  ],
                                  [
                                    "GUARDIAN'S RELATIONSHIP",
                                    formData.guardianRelationship?.toUpperCase(),
                                  ],
                                ];
                              } else if (isCohabitation) {
                                extraLabels = [
                                  ["NAME", secondCohabPerson.name],
                                  ["AGE", secondCohabPerson.age],
                                  ["SEX", secondCohabPerson.sex],
                                  ["DATE OF BIRTH", secondCohabPerson.dob],
                                  ["NO. OF CHILDREN", formData.noOfChildren],
                                  [
                                    "DURATION",
                                    `${formData.livingTogetherYears} YEAR(S) AND ${formData.livingTogetherMonths} MONTH(S)`,
                                  ],
                                ];
                              } else {
                                extraLabels = [
                                  [
                                    "DATE OF BIRTH",
                                    formData.dateOfBirth
                                      ? new Date(formData.dateOfBirth)
                                        .toLocaleDateString("en-US", {
                                          year: "numeric",
                                          month: "long",
                                          day: "numeric",
                                        })
                                        .toUpperCase()
                                      : "",
                                  ],
                                  [
                                    "PLACE OF BIRTH",
                                    formData.placeOfBirth?.toUpperCase(),
                                  ],
                                ];
                              }

                              if (isSamePerson) {
                                // Override entirely for same person
                                return [
                                  ["Name (1)", name1?.toUpperCase()],
                                  ["Name (2)", name2?.toUpperCase()],
                                  [
                                    "Residential Address",
                                    stripProvinceOf(formData.address)?.toUpperCase(),
                                  ],
                                  ["Age", formData.age],
                                  ["Sex", formatSexFull(formData.sex)],
                                  [
                                    "Civil Status",
                                    formatCivilStatusFull(formData.civilStatus),
                                  ],
                                  [
                                    "Date of Birth",
                                    formData.dateOfBirth
                                      ? new Date(formData.dateOfBirth)
                                        .toLocaleDateString("en-US", {
                                          year: "numeric",
                                          month: "long",
                                          day: "numeric",
                                        })
                                        .toUpperCase()
                                      : "",
                                  ],
                                ];
                              }

                              return baseLabels.concat(extraLabels);
                            };

                            return getLabels().map(([label, value], idx) => {
                              const isPartnerSeparator =
                                isCohabitation && idx === 4;
                              const isCohabChildrenSeparator =
                                isCohabitation && idx === 8;
                              const isMedicoExam =
                                isMedicoLegal && label === "DATE OF EXAMINATION";
                              const isBoldRow =
                                isMedicoLegal &&
                                (label === "USAPING BARANGAY NO." ||
                                  label === "DATE OF HEARING");

                              return (
                                <div
                                  key={`${label}-${idx}`}
                                  className={`grid grid-cols-[180px_10px_1fr] items-baseline text-black ${isBoldRow ? "font-bold" : ""}`}
                                  style={{
                                    marginTop:
                                      isPartnerSeparator || isCohabChildrenSeparator
                                        ? "16px"
                                        : "0",
                                  }}
                                >
                                  <span
                                    className={
                                      isSamePerson ? "font-bold" : "font-normal"
                                    }
                                  >
                                    {isMedicoExam ? (
                                      <div className="flex flex-col">
                                        <span>DATE OF EXAMINATION /</span>
                                        <span>CONFINEMENT</span>
                                      </div>
                                    ) : (
                                      label
                                    )}
                                  </span>
                                  <span className="font-normal">:</span>
                                  <span
                                    className={
                                      label === "NAME" ||
                                        label === "Name" ||
                                        isBoldRow ||
                                        isSamePerson
                                        ? "font-bold"
                                        : "font-normal"
                                    }
                                  >
                                    {String(
                                      value || "_________________",
                                    ).toUpperCase()}
                                  </span>
                                </div>
                              );
                            });
                          })()}
                        </div>

                        {isNaturalDeath ||
                          isGuardianship ||
                          isCohabitation ||
                          isSamePerson ? (
                          <p
                            className={`${isSamePerson ? "mb-6" : isCohabitation ? "mb-4" : "mb-10"} text-left leading-relaxed ${isGuardianship || isCohabitation ? "uppercase" : ""}`}
                          >
                            Issued this{" "}
                            {isSamePerson ? issuedDate : issuedDate.toUpperCase()}{" "}
                            at Barangay Iba O' Este, Calumpit, Bulacan upon the
                            request of{" "}
                            <span
                              className={
                                isGuardianship || isCohabitation || isSamePerson
                                  ? ""
                                  : "font-bold"
                              }
                            >
                              {isGuardianship || isCohabitation || isSamePerson
                                ? isSamePerson
                                  ? "above mentioned persons"
                                  : "ABOVE MENTIONED PERSONS"
                                : formData.requestorName
                                  ? formData.requestorName.toUpperCase()
                                  : "THE ABOVE PERSON'S RELATIVES"}
                            </span>{" "}
                            for any legal purposes it may serve.
                          </p>
                        ) : isMedicoLegal ? (
                          <div className="space-y-6">
                            <p className="text-left leading-relaxed uppercase">
                              YOU MAY PLEASE HANDOVER THE REQUESTED "MEDICO LEGAL"
                              TO YOUR ABOVE PATIENT DIRECTLY. PRAYING FOR YOUR
                              FAVORABLE RESPONSE AND ASSISTANCE. KEEP SAFE AND GOD
                              BLESS!
                            </p>
                          </div>
                        ) : (
                          <>
                            <div className="mb-3">
                              <p className="mb-2">
                                Being issued upon the request of above mentioned
                                person for below purpose(s):
                              </p>
                              <div className="pl-8 space-y-1 font-bold">
                                {(() => {
                                  const purposes = splitPurposesList(specificPurpose || formData.purpose);
                                  if (purposes.length === 0) {
                                    return <p>• PURPOSE NOT SPECIFIED</p>;
                                  }
                                  return purposes.map((item, idx) => (
                                    <div key={idx} className="flex gap-2">
                                      <span>{idx + 1}.</span>
                                      <span>{item.toUpperCase()}</span>
                                    </div>
                                  ));
                                })()}
                              </div>
                            </div>

                            <p className={`${request.residents?.pending_case ? "mb-3" : "mb-4"} text-left`}>
                              Issued this {issuedDate} at Barangay Iba O' Este,
                              Calumpit, Bulacan.
                            </p>
                            {request.residents?.pending_case && (
                              <div className="flex justify-end mb-8">
                                <table className="border-collapse text-left text-[14px] leading-snug text-red-700 w-1/2">
                                  <thead>
                                    <tr>
                                      <th className="border border-red-700 px-2 py-1 font-bold w-[72px]">
                                        Item
                                      </th>
                                      <th className="border border-red-700 px-2 py-1 font-bold w-[150px]">
                                        Usaping Barangay Blg.
                                      </th>
                                      <th className="border border-red-700 px-2 py-1 font-bold">
                                        Case Description
                                      </th>
                                      <th className="border border-red-700 px-2 py-1 font-bold w-[100px]">
                                        Status
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {pendingCaseRows(request.residents.case_record_history).map((row) => (
                                      <tr key={row.sn}>
                                        <td className="border border-red-700 px-2 py-1 align-top whitespace-nowrap">
                                          {row.sn}
                                        </td>
                                        <td className="border border-red-700 px-2 py-1 align-top whitespace-nowrap">
                                          {row.caseNo}
                                        </td>
                                        <td className="border border-red-700 px-2 py-1 align-top">
                                          {row.description}
                                        </td>
                                        <td className="border border-red-700 px-2 py-1 align-top font-bold whitespace-nowrap">
                                          {row.status}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </>
                        )}

                        {/* Unified Signature Section (Left Aligned for All) */}
                        <div
                          className="relative text-left"
                          style={{
                            marginTop: isCohabitation
                              ? "28px"
                              : isSamePerson
                                ? "60px"
                                : isGuardianship || isMedicoLegal
                                  ? "80px"
                                  : request.certificate_type ===
                                    "certificate_of_indigency"
                                    ? "34px"
                                    : "40px",
                            // One line (~14px) higher than default clearance layout.
                            top:
                              isSamePerson ||
                                isGuardianship ||
                                isCohabitation ||
                                isMedicoLegal ||
                                request.certificate_type === "certificate_of_indigency"
                                ? undefined
                                : "26px",
                          }}
                        >
                          {isNaturalDeath && <div className="h-6"></div>}
                          {!isNaturalDeath &&
                            !isGuardianship &&
                            !isCohabitation &&
                            !isMedicoLegal &&
                            !isSamePerson &&
                            request.certificate_type !== "certificate_of_indigency" && (
                              <div className="mb-4">
                                <div className="border-t border-black w-64 pt-1">
                                  <p className="text-[14px]">
                                    Resident's Signature / Thumb Mark
                                  </p>
                                </div>
                              </div>
                            )}

                          <div
                            className="text-left mb-2 self-start cert-captain-signature-block relative"
                            style={{ top: "24px" }}
                          >
                            <div
                              className={`flex items-start justify-between gap-4 ${isSamePerson ? "mb-24" : request.certificate_type === "certificate_of_indigency" ? "mb-14" : "mb-14"}`}
                            >
                              <p
                                className={`font-bold text-[14px] shrink-0 text-gray-900 ${isIndigencyCert && showGuardianOnMinorCertPreview ? "m-0" : ""}`}
                              >
                                TRULY YOURS,
                              </p>
                              {showGuardianOnMinorCertPreview && (
                                <div
                                  className={`text-right max-w-[320px] min-w-[240px] shrink-0 ml-auto ${isIndigencyCert && showGuardianOnMinorCertPreview ? "mt-[2.8em]" : "-mt-7"}`}
                                >
                                  <div className="border-b border-black w-full pb-0 mb-1" />
                                  <p className="text-[14px] text-gray-900 leading-snug break-words mb-0.5 mt-0 font-normal">
                                    {String(formData.guardianName || "").trim()}
                                  </p>
                                  <p className="text-[14px] text-gray-900 leading-snug mt-0 font-normal whitespace-nowrap">
                                    {formData.guardianRelationship
                                      ? labelForGuardianRelationshipToApplicant(
                                        formData.guardianRelationship,
                                        "en",
                                      )
                                      : "____________"}{" "}
                                    / Guardian&apos;s Signature
                                  </p>
                                </div>
                              )}
                            </div>

                            <div className="relative inline-block">
                              <div className="flex items-center gap-1 relative z-10">
                                <div className="relative">
                                  {effectiveSignature && (
                                    <>
                                      <div
                                        className="absolute left-1/2 top-1/2 -translate-x-[58%] -translate-y-[55%] w-[30rem] h-64 pointer-events-none flex items-center justify-center z-20"
                                        style={{ mixBlendMode: "multiply" }}
                                      >
                                        <img
                                          src={effectiveSignature}
                                          className="w-full h-full object-contain"
                                          alt="Chairman signature"
                                        />
                                      </div>
                                      <div className="absolute left-[78%] top-0 -translate-y-[140%] text-[5px] text-gray-400 whitespace-nowrap opacity-70 font-medium z-30 flex flex-col leading-tight border-l border-gray-300 pl-1">
                                        <span className="font-bold text-gray-500">{captainName}</span>
                                        <span>
                                          {new Date(
                                            effectiveCaptain?.created_at || Date.now(),
                                          ).toLocaleDateString("en-US")}
                                        </span>
                                        <span>
                                          {new Date(
                                            effectiveCaptain?.created_at || Date.now(),
                                          ).toLocaleTimeString("en-US", {
                                            hour: "2-digit",
                                            minute: "2-digit",
                                            hour12: true,
                                          })}
                                        </span>
                                      </div>
                                    </>
                                  )}
                                  <p
                                    className="uppercase font-bold mb-0 whitespace-nowrap"
                                    style={{ fontSize: "20px" }}
                                  >
                                    {captainName}
                                  </p>
                                </div>
                                {secretaryApproval?.signature_data &&
                                  secretaryApproval.signature_data !==
                                  effectiveWitnessSignature && (
                                    <div className="h-12 w-28 pointer-events-none mb-1 -ml-3 flex items-center gap-1">
                                      <img
                                        src={secretaryApproval.signature_data}
                                        className="h-full w-full object-contain mix-blend-multiply"
                                        alt="Sec Sig"
                                      />
                                      <div className="text-[5px] text-gray-400 whitespace-nowrap leading-tight flex flex-col self-end mb-2 opacity-70 font-medium border-l border-gray-300 pl-1">
                                        <span className="font-bold text-gray-500">{secretaryName}</span>
                                        <span>
                                          {new Date(
                                            secretaryApproval.created_at,
                                          ).toLocaleDateString("en-US")}
                                        </span>
                                        <span>
                                          {new Date(
                                            secretaryApproval.created_at,
                                          ).toLocaleTimeString("en-US", {
                                            hour: "2-digit",
                                            minute: "2-digit",
                                            hour12: true,
                                          })}
                                        </span>
                                      </div>
                                    </div>
                                  )}
                              </div>

                              <div className="relative flex items-center z-10 w-full mb-2 -mt-1.5">
                                <div className="flex flex-col">
                                  <p className="text-[14px] font-bold shrink-0 leading-tight">
                                    {detectedRole || "BARANGAY CHAIRMAN"}
                                  </p>
                                  {uniqueProcessorCodes && (
                                    <p className="text-[9px] font-bold text-gray-500 mt-0.5 shrink-0 leading-tight">
                                      {uniqueProcessorCodes}
                                    </p>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </>
                    </div>
              )}

                    {isInspectionForm && (
                      <div
                        className="inspection-page-bottom-spacer flex-1 min-h-0"
                        aria-hidden
                      />
                    )}

                    {/* Bottom Anchored Footer Block (QR Code on right, Address/Contact at bottom) */}
                    <div
                      className={`cert-footer-anchor w-full shrink-0 pt-0 ${isInspectionForm ? "mt-auto inspection-cert-footer" : "mt-auto"
                        }`}
                    >
                      <div
                        className={`w-full flex items-end gap-4 mb-1 ${isInspectionForm ? "" : "justify-between"
                          }`}
                      >
                        <div className="text-left flex-1 min-w-0">
                          {isOnlineDelivery && !isInspectionForm && (
                            <p className="italic text-gray-500 text-[10px] leading-snug">
                              This is a computer-generated document. The dry seal is replaced with a system-generated QR code—scan it to verify.
                            </p>
                          )}
                        </div>
                        {!isInspectionForm && (
                          <CertificateVerifyQR
                            request={request}
                            tenantId={request.tenant_id}
                            qrSize={64}
                            className="shrink-0 print:shrink-0"
                          />
                        )}
                      </div>

                      {/* Footer Divider and info */}
                      <div
                        className={`w-full border-t border-gray-400 pt-1 leading-tight pb-0.5 shrink-0 ${isInspectionForm ? "text-[10px]" : "text-[11px]"
                          }`}
                      >
                        <div className="flex flex-col items-start text-gray-700 gap-0.5">
                          <p>
                            <strong>Address:</strong> {officials.contactInfo?.address}
                          </p>
                          <p>
                            <strong>Contact:</strong>{" "}
                            {officials.contactInfo?.contactPerson} Tel No.:{" "}
                            {officials.contactInfo?.telephone} email: {" "}
                            {officials.contactInfo?.email}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
        </div>
          </div>
        </div>
        );
}

        // Confirm Pickup Modal Component
        function ConfirmPickupModal({
          certificate,
          onClose,
          onConfirm,
          pickupName,
          setPickupName,
          confirming,
          getTypeLabel,
}) {
          useScrollLock(true);
        const isOnlineDelivery = certificate.pickup_method === "online";
        const recipientEmail = certificate.email || certificate.residents?.email || "";
        const [deliveryMode, setDeliveryMode] = useState(isOnlineDelivery ? "email" : "pickup");

        const PICKUP_SLIDE_MS = 280;
        const PICKUP_SLIDE_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
        const [pickupSlideIn, setPickupSlideIn] = useState(false);
        const pickupClosingRef = useRef(false);
        const pickupCloseTimerRef = useRef(null);

  const handleSmoothPickupClose = () => {
    if (confirming || pickupClosingRef.current) return;
        pickupClosingRef.current = true;
        setPickupSlideIn(false);
    pickupCloseTimerRef.current = setTimeout(() => {
          pickupClosingRef.current = false;
        onClose();
    }, PICKUP_SLIDE_MS);
  };

  useEffect(() => {
          pickupClosingRef.current = false;
        let raf1 = 0;
        let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
          raf2 = requestAnimationFrame(() => setPickupSlideIn(true));
    });
    const onKeyDown = (e) => {
      if (e.key === "Escape") handleSmoothPickupClose();
    };
        document.addEventListener("keydown", onKeyDown);
    return () => {
          cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
        clearTimeout(pickupCloseTimerRef.current);
        document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const handleConfirm = () => {
    if (deliveryMode === "email") {
          onConfirm("email");
    } else {
      if (!pickupName.trim()) return;
        onConfirm("pickup");
    }
  };

        return (
        <div className="fixed inset-0 z-[60] overflow-hidden">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px]"
            style={{
              opacity: pickupSlideIn ? 1 : 0,
              transition: `opacity ${PICKUP_SLIDE_MS}ms ${PICKUP_SLIDE_EASE}`,
            }}
            onClick={handleSmoothPickupClose}
            onTouchMove={(e) => e.preventDefault()}
          />

          <div
            className="fixed inset-y-0 right-0 z-10 h-full w-full sm:w-[min(96vw,34rem)] max-w-[100vw] bg-white rounded-none shadow-[-8px_0_28px_rgba(0,0,0,0.16)] border-l border-slate-200/90 flex flex-col overflow-hidden font-sans uppercase [&_.font-mono]:font-sans"
            style={{
              transform: pickupSlideIn ? "translate3d(0, 0, 0)" : "translate3d(100%, 0, 0)",
              transition: `transform ${PICKUP_SLIDE_MS}ms ${PICKUP_SLIDE_EASE}`,
              willChange: "transform",
            }}
          >
            <div className={`px-5 py-3 flex items-center justify-between shrink-0 ${isOnlineDelivery ? "bg-gradient-to-r from-blue-600 to-blue-700" : "bg-gradient-to-r from-green-600 to-green-700"}`}>
              <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2.5">
                {isOnlineDelivery ? <Mail className="w-5 h-5" /> : <CheckCircle className="w-5 h-5" />}
                {isOnlineDelivery ? "Send Certificate via Email" : "Confirm Certificate Pickup"}
              </h3>
              <button
                onClick={handleSmoothPickupClose}
                className="text-white/80 hover:text-white transition-colors p-1 rounded-lg hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div className={`rounded-2xl p-5 border ${isOnlineDelivery ? "bg-blue-50 border-blue-100" : "bg-green-50 border-green-100"}`}>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className={`text-xs uppercase font-black tracking-wider mb-1 ${isOnlineDelivery ? "text-blue-600" : "text-green-600"}`}>
                      Reference No.
                    </p>
                    <p className={`text-lg font-sans font-bold ${isOnlineDelivery ? "text-blue-900" : "text-green-900"}`}>
                      {certificate.reference_number}
                    </p>
                  </div>
                  <div>
                    <p className={`text-xs uppercase font-black tracking-wider mb-1 ${isOnlineDelivery ? "text-blue-600" : "text-green-600"}`}>
                      Certificate Type
                    </p>
                    <p className={`text-sm font-bold ${isOnlineDelivery ? "text-blue-800" : "text-green-800"}`}>
                      {getTypeLabel(certificate.certificate_type)}
                    </p>
                  </div>
                  <div className={`col-span-2 pt-3 border-t ${isOnlineDelivery ? "border-blue-200" : "border-green-200"}`}>
                    <p className={`text-xs uppercase font-black tracking-wider mb-1 ${isOnlineDelivery ? "text-blue-600" : "text-green-600"}`}>
                      Registered Applicant
                    </p>
                    <p className={`text-2xl font-black uppercase tracking-tight ${isOnlineDelivery ? "text-blue-900" : "text-green-900"}`}>
                      {certificate.full_name || certificate.applicant_name}
                    </p>
                  </div>
                  {isOnlineDelivery && recipientEmail && (
                    <div className="col-span-2 pt-3 border-t border-blue-200">
                      <p className="text-xs text-blue-600 uppercase font-black tracking-wider mb-1">
                        Email Address
                      </p>
                      <p className="text-sm font-bold text-blue-900 font-sans normal-case">
                        {recipientEmail}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Delivery Mode Toggle */}
              <div className="space-y-2">
                <label className="block text-sm font-bold text-gray-700 uppercase tracking-wide">
                  Delivery Method
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setDeliveryMode("pickup")}
                    className={`p-3 rounded-xl border-2 text-left transition-all ${deliveryMode === "pickup" ? "border-green-500 bg-green-50" : "border-gray-200 bg-white hover:border-gray-300"}`}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <MapPin className={`w-4 h-4 ${deliveryMode === "pickup" ? "text-green-600" : "text-gray-400"}`} />
                      <p className={`text-sm font-bold ${deliveryMode === "pickup" ? "text-green-700" : "text-gray-700"}`}>Pickup at Barangay</p>
                    </div>
                    <p className="text-xs text-gray-500">Claim in person with valid ID</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeliveryMode("email")}
                    className={`p-3 rounded-xl border-2 text-left transition-all ${deliveryMode === "email" ? "border-blue-500 bg-blue-50" : "border-gray-200 bg-white hover:border-gray-300"}`}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <Mail className={`w-4 h-4 ${deliveryMode === "email" ? "text-blue-600" : "text-gray-400"}`} />
                      <p className={`text-sm font-bold ${deliveryMode === "email" ? "text-blue-700" : "text-gray-700"}`}>Send via Email</p>
                    </div>
                    <p className="text-xs text-gray-500">PDF sent to applicant's email</p>
                  </button>
                </div>
              </div>

              {deliveryMode === "pickup" ? (
                <div className="space-y-2">
                  <label className="block text-sm font-bold text-gray-700 uppercase tracking-wide">
                    Name of Person Picking Up *
                  </label>
                  <div className="relative">
                    <User className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
                    <input
                      type="text"
                      value={pickupName}
                      onChange={(e) => setPickupName(e.target.value)}
                      placeholder="Enter receiver's full name"
                      className="w-full pl-10 pr-4 py-3.5 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-green-500 transition-all outline-none font-bold text-base"
                      autoFocus
                      onKeyPress={(e) =>
                        e.key === "Enter" && pickupName.trim() && handleConfirm()
                      }
                    />
                  </div>
                  <p className="text-xs text-gray-500 italic">
                    Please verify the ID of the person picking up the certificate.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {recipientEmail ? (
                    <div className="p-4 bg-blue-50 rounded-xl border border-blue-100">
                      <p className="text-xs text-blue-700 font-bold uppercase tracking-wide mb-1">
                        The certificate notification will be sent to:
                      </p>
                      <p className="text-sm font-bold text-blue-900 font-sans normal-case">
                        {recipientEmail}
                      </p>
                    </div>
                  ) : (
                    <div className="p-4 bg-amber-50 rounded-xl border border-amber-100">
                      <p className="text-xs text-amber-700 font-bold">
                        No email address on file. Please switch to pickup mode or update the requestor's email.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-gray-100 bg-white flex gap-2.5 shrink-0">
              <button
                onClick={handleSmoothPickupClose}
                className="flex-1 px-4 py-2.5 border border-gray-300 text-gray-700 rounded-lg font-semibold text-xs hover:bg-gray-50 transition-colors"
                disabled={confirming}
              >
                Cancel
              </button>
              <button
                onClick={handleConfirm}
                disabled={confirming || (deliveryMode === "pickup" ? !pickupName.trim() : !recipientEmail)}
                className={`flex-[2] px-4 py-2.5 text-white rounded-lg font-bold text-xs active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 shadow-sm transition-all ${deliveryMode === "email" ? "bg-blue-600 hover:bg-blue-700" : "bg-green-600 hover:bg-green-700"}`}
              >
                {confirming ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    Processing...
                  </>
                ) : deliveryMode === "email" ? (
                  <>
                    <Mail className="w-4 h-4" />
                    Send to Email
                  </>
                ) : (
                  <>
                    <CheckCircle className="w-4 h-4" />
                    Confirm Pickup
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
        );
}

        // OR Generation Modal Component
        function ORGenerationModal({request, onClose, onSuccess}) {
  const [amount, setAmount] = useState(100);
        const [isGenerating, setIsGenerating] = useState(false);
        const [showORPreview, setShowORPreview] = useState(false);
        const [orContent, setORContent] = useState("");
        const [orNumber, setORNumber] = useState("");

  const handleGenerateOR = async () => {
          setIsGenerating(true);
        try {
      const token = getAuthToken();
        const response = await fetch(
        `${API_URL}/official-receipts/generate/${request.id}`,
        {
          method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
          },
        body: JSON.stringify({amount}),
        },
        );

        const data = await response.json();

        if (data.success) {
          toast.success(
            `Official Receipt ${data.orNumber} generated successfully!`,
          );
        setORNumber(data.orNumber);

        // Fetch the OR content to display in modal
        if (data.filePath) {
          console.log(
            "Fetching OR content from:",
            `${API_URL}/official-receipts/files/${data.filePath}`,
          );
        const orResponse = await fetch(
        `${API_URL}/official-receipts/files/${data.filePath}`,
        );
        console.log("OR fetch response status:", orResponse.status);

        if (orResponse.ok) {
            const content = await orResponse.text();
        console.log("OR content length:", content.length);
        setORContent(content);
        setShowORPreview(true);
        console.log("OR preview modal should now be visible");
          } else {
          console.error(
            "Failed to fetch OR content, status:",
            orResponse.status,
          );
        toast.error("OR generated but failed to display preview");
        onSuccess(); // Call onSuccess if preview fails
          }
        } else {
          console.error("No filePath in OR response:", data);
        toast.error("OR generated but no file path provided");
        onSuccess(); // Call onSuccess if no filePath
        }
        // Don't call onSuccess() here - it will be called when OR preview is closed
      } else {
          toast.error(data.message || "Failed to generate Official Receipt");
      }
    } catch (error) {
          console.error("Error generating OR:", error);
        toast.error("Failed to generate Official Receipt");
    } finally {
          setIsGenerating(false);
    }
  };

  const handlePrintOR = () => {
    const printWindow = window.open("", "_blank");
        printWindow.document.write(orContent);
        printWindow.document.close();
        printWindow.print();
  };

  const handleDownloadOR = () => {
    const blob = new Blob([orContent], {type: "text/html" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `OR_${orNumber}.html`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
  };

  const handleCloseORPreview = async () => {
    const statusKey = String(request.status || "").toLowerCase();
        const atTreasury = statusKey === "treasury";
        const atFinance = statusKey === "verifying";
        if (!atTreasury && !atFinance) {
          setShowORPreview(false);
        onSuccess();
        return;
    }

        if (atFinance) {
          setShowORPreview(false);
        onSuccess();
        return;
    }

        try {
      const token = getAuthToken();
        const response = await fetch(
        `${API_URL}/official-receipts/forward/${request.id}`,
        {
          method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
          },
        },
        );

        const data = await response.json();
        if (data.success) {
          toast.success("Request forwarded to Releasing Team successfully");
        setShowORPreview(false);
        onSuccess();
        onClose();
      } else {
          toast.error(data.message || "Failed to forward request");
      }
    } catch (error) {
          console.error("Error forwarding request:", error);
        toast.error("Failed to forward request");
    }
  };

        if (showORPreview) {
    return (
        <Modal
          isOpen={true}
          onClose={handleCloseORPreview}
          title=""
          maxWidth="max-w-[700px]"
          presentation="side-slide"
          zIndexClass="z-[60]"
        >
          <div className="p-4 md:p-5">
            <div className="mb-4 flex flex-col sm:flex-row justify-between items-center bg-green-50 p-3 md:p-4 rounded-xl border border-green-200 gap-3">
              <div className="flex-1">
                <h3 className="text-base sm:text-lg font-black text-green-800 uppercase tracking-tight flex items-center gap-2">
                  <CheckCircle className="w-5 h-5 text-green-600" />
                  OR Generated
                </h3>
                <p className="text-green-700 text-xs font-medium mt-0.5 ml-7 hidden sm:block">
                  Please verify before forwarding to the Releasing Team.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handlePrintOR}
                  className="px-3 py-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors flex items-center justify-center gap-1.5 text-xs font-bold"
                  title="Print OR"
                >
                  <Printer className="w-4 h-4" />
                  <span className="hidden sm:inline">Print</span>
                </button>
                <button
                  onClick={handleDownloadOR}
                  className="px-3 py-1.5 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors flex items-center justify-center gap-1.5 text-xs font-bold"
                  title="Download OR"
                >
                  <Download className="w-4 h-4" />
                  <span className="hidden sm:inline">Save</span>
                </button>
                <button
                  onClick={handleCloseORPreview}
                  className="px-4 py-1.5 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors flex items-center gap-1.5 text-xs font-black tracking-wide ml-1 shrink-0"
                >
                  Forward <span className="hidden sm:inline">Request</span> &rarr;
                </button>
              </div>
            </div>

            <div className="border border-gray-300 rounded-xl overflow-hidden h-[45vh] min-h-[350px] bg-gray-100 relative">
              <iframe
                title="Official Receipt Preview"
                srcDoc={orContent}
                className="w-full h-full border-0 bg-white"
              />
            </div>
          </div>
        </Modal>
        );
  }

        return (
        <Modal
          isOpen={true}
          onClose={onClose}
          title="Generate Official Receipt"
          maxWidth="max-w-2xl"
          presentation="side-slide"
          zIndexClass="z-[60]"
        >
          <div className="p-6">
            <div className="bg-green-50 border border-green-200 rounded-2xl p-6 mb-6">
              <div className="flex items-start gap-4">
                <div className="bg-green-100 p-3 rounded-xl text-green-600">
                  <CheckCircle className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-green-800 mb-2">
                    Payment Confirmation
                  </h3>
                  <p className="text-green-700 mb-4">
                    Generate an Official Receipt for the business permit processing
                    fee. You can review the OR before forwarding the request to the
                    Releasing Team.
                  </p>

                  <div className="bg-white rounded-lg p-4 border border-green-200">
                    <h4 className="font-bold text-gray-800 mb-2">
                      Request Details:
                    </h4>
                    <div className="grid grid-cols-2 gap-4 text-sm">
                      <div>
                        <span className="text-gray-600">Reference:</span>
                        <span className="font-medium ml-2">
                          {request.reference_number}
                        </span>
                      </div>
                      <div>
                        <span className="text-gray-600">Applicant:</span>
                        <span className="font-medium ml-2">
                          {request.full_name || request.applicant_name}
                        </span>
                      </div>
                      <div className="col-span-2">
                        <span className="text-gray-600">Business:</span>
                        <span className="font-medium ml-2">
                          {(() => {
                            try {
                              const details =
                                typeof request.details === "string"
                                  ? JSON.parse(request.details)
                                  : request.details;
                              return details?.businessName || "N/A";
                            } catch (e) {
                              return "N/A";
                            }
                          })()}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="mb-6">
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Processing Fee Amount
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-500">
                  ₱
                </span>
                <input
                  type="number"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full pl-8 pr-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-green-500"
                  min="0"
                  step="0.01"
                />
              </div>
              <p className="text-xs text-gray-500 mt-1">
                Standard business permit processing fee is ₱100.00
              </p>
            </div>

            <div className="flex gap-3 justify-end pt-4 mt-2 border-t border-blue-50">
              <button
                onClick={onClose}
                disabled={isGenerating}
                className="px-6 py-3 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={handleGenerateOR}
                disabled={isGenerating || amount <= 0}
                className="px-8 py-3 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors disabled:opacity-50 flex items-center gap-2"
              >
                {isGenerating ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Generating OR...
                  </>
                ) : (
                  <>
                    <CheckCircle className="w-4 h-4" />
                    Generate OR
                  </>
                )}
              </button>
            </div>
          </div>
        </Modal>
        );
}

        // OR Preview / assignment during Business Permit Preparation
        function ORPreviewSection({
          request,
          variant = "preparation",
          refreshKey = 0,
          onORChange,
          onOrAssigned,
}) {
  const isFinanceVariant = variant === "finance";
        const [orData, setORData] = useState(null);
        const [orContent, setORContent] = useState("");
        const [loading, setLoading] = useState(true);
        const reportedHasOrRef = useRef(null);
        const [orNumberInput, setOrNumberInput] = useState("");
        const [amountInput, setAmountInput] = useState(isFinanceVariant ? "100" : "");
        const [bcControlInput, setBcControlInput] = useState("");
        const [saving, setSaving] = useState(false);
        const [isEditingOR, setIsEditingOR] = useState(false);
        const [showFullOR, setShowFullOR] = useState(false);

  const loadOrContent = async (record) => {
    if (!record) {
          setORContent("");
        return;
    }
        if (record.html_content) {
          setORContent(record.html_content);
        return;
    }
        const fileRef = record.file_path || `OR_${record.or_number}.html`;
        try {
      const orResponse = await fetch(
        `${API_URL}/official-receipts/files/${encodeURIComponent(fileRef)}`,
        );
        if (orResponse.ok) {
          setORContent(await orResponse.text());
      } else {
          setORContent("");
      }
    } catch {
          setORContent("");
    }
  };

  useEffect(() => {
          let cancelled = false;
    const fetchORData = async () => {
      try {
          setLoading((prev) => (orData ? prev : true));
        const token = getAuthToken();
        const response = await fetch(
        `${API_URL}/official-receipts/request/${request.id}`,
        {
          headers: {
          Authorization: `Bearer ${token}`,
        "x-tenant-id": request?.tenant_id || "ibaoeste",
            },
          },
        );

        const data = await response.json();
        if (cancelled) return;

        const hasOr = Boolean(data.success && data.data);
        if (reportedHasOrRef.current !== hasOr) {
          reportedHasOrRef.current = hasOr;
        onORChange?.(hasOr);
        }

        if (hasOr) {
          setORData(data.data);
        await loadOrContent(data.data);
        } else {
          setORData(null);
        setORContent("");
        }
      } catch (err) {
          console.error("Error fetching OR data:", err);
        if (cancelled) return;
        setORData(null);
        setORContent("");
        if (reportedHasOrRef.current !== false) {
          reportedHasOrRef.current = false;
        onORChange?.(false);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

        fetchORData();
    return () => {
          cancelled = true;
    };
  }, [request.id, refreshKey]);

  const handleAssignOr = async () => {
          setSaving(true);
        try {
      const token = getAuthToken();
        const trimmedOr = orNumberInput.trim();
        const trimmedAmount = String(amountInput ?? "").trim();
        const trimmedCtrl = bcControlInput.trim();
        const isClearingAll =
        (isEditingOR || Boolean(orData)) &&
        !trimmedOr &&
        !trimmedAmount &&
        !trimmedCtrl;

        if (!trimmedOr && !isClearingAll) {
          toast.error(
            isEditingOR || orData
              ? "Clear all fields (OR, Amount, BC Control No.) to remove the OR, or enter an OR number."
              : "Enter the Official Receipt (OR) number.",
          );
        setSaving(false);
        return;
      }

        const body = isClearingAll
        ? {clear: true }
        : {
          or_number: trimmedOr,
        amount:
        trimmedAmount !== "" && !Number.isNaN(Number(trimmedAmount))
        ? Number(trimmedAmount)
        : undefined,
        control_number: trimmedCtrl || undefined,
          };

        const response = await fetch(
        `${API_URL}/official-receipts/generate/${request.id}`,
        {
          method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "x-tenant-id": request?.tenant_id || "ibaoeste",
          },
        body: JSON.stringify(body),
        },
        );
        const raw = await response.text();
        let data;
        try {
          data = raw ? JSON.parse(raw) : {};
      } catch {
          console.error("[OR] Non-JSON response:", raw?.slice(0, 200));
        toast.error(
        response.ok
        ? "Invalid server response while assigning OR"
        : `Failed to assign Official Receipt (${response.status})`,
        );
        return;
      }
        if (!response.ok || !data.success) {
          toast.error(data.message || "Failed to assign Official Receipt");
        return;
      }

        if (data.cleared) {
          setORData(null);
        setORContent("");
        setOrNumberInput("");
        setAmountInput("");
        setBcControlInput("");
        setIsEditingOR(false);
        if (reportedHasOrRef.current !== false) {
          reportedHasOrRef.current = false;
        onORChange?.(false);
        }
        toast.success("Official Receipt details cleared");
        return;
      }

        toast.success(`OR ${data.orNumber} assigned successfully`);

        const recordRes = await fetch(
        `${API_URL}/official-receipts/request/${request.id}`,
        {
          headers: {
          Authorization: `Bearer ${token}`,
        "x-tenant-id": request?.tenant_id || "ibaoeste",
          },
        },
        );
        const recordPayload = await recordRes.json();
        if (recordPayload.success && recordPayload.data) {
          setORData(recordPayload.data);
        await loadOrContent(recordPayload.data);
        if (reportedHasOrRef.current !== true) {
          reportedHasOrRef.current = true;
        onORChange?.(true);
        }
        setIsEditingOR(false);
        onOrAssigned?.();
      }
    } catch (err) {
          console.error("Error assigning OR:", err);
        toast.error("Failed to assign Official Receipt");
    } finally {
          setSaving(false);
    }
  };

  const handlePrintOR = () => {
    if (orContent) {
      const printWindow = window.open("", "_blank");
        printWindow.document.write(orContent);
        printWindow.document.close();
        printWindow.print();
    } else {
          toast.error("OR file not available for printing");
    }
  };

  const handleDownloadOR = () => {
    if (orContent && orData) {
      const blob = new Blob([orContent], {type: "text/html" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `OR_${orData.or_number}.html`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    } else {
          toast.error("OR file not available for download");
    }
  };

        if (loading) {
    return (
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-6 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
            <span className="text-blue-800 font-medium">
              Loading Official Receipt...
            </span>
          </div>
        </div>
        );
  }

        if (!loading && (!orData || isEditingOR)) {
    const shell = isFinanceVariant
        ? "bg-slate-50 border border-slate-200"
        : "bg-amber-50 border border-amber-200";
        const iconWrap = isFinanceVariant
        ? "bg-teal-100 text-teal-700"
        : "bg-amber-100 text-amber-700";
        const titleClr = isFinanceVariant ? "text-slate-900" : "text-amber-900";
        const bodyClr = isFinanceVariant ? "text-slate-600" : "text-amber-800";
        const labelClr = isFinanceVariant
        ? "text-slate-700"
        : "text-amber-900";
        const inputBorder = isFinanceVariant
        ? "border-slate-200 focus:border-teal-500"
        : "border-amber-200";
        const assignBtn = isFinanceVariant
        ? "bg-teal-600 hover:bg-teal-700"
        : "bg-amber-600 hover:bg-amber-700";

        return (
        <div className={`${shell} rounded-xl p-5 mb-4`}>
          <div className="flex items-start gap-3 mb-4">
            <div className={`p-2 rounded-lg ${iconWrap}`}>
              <Receipt className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <h4
                className={`text-sm font-black uppercase tracking-wide ${titleClr}`}
              >
                {isFinanceVariant
                  ? "Finance Team — Official Receipt"
                  : "Official Receipt (OR)"}
              </h4>
              <p className={`text-xs mt-1 ${bodyClr}`}>
                {isFinanceVariant
                  ? "Record payment from the treasurer's OR book, then forward to the Barangay Captain (Business Permit)."
                  : "Enter the OR number from the treasurer's receipt book before you set this request as ready."}
              </p>
              {isFinanceVariant && (
                <p className="text-[11px] text-slate-500 mt-2 font-medium">
                  1. Assign OR → 2. Mark as Paid & Forward
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
            <div className="sm:col-span-1">
              <label className={`text-[11px] font-bold uppercase ${labelClr}`}>
                OR Number <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                value={orNumberInput}
                onChange={(e) => setOrNumberInput(e.target.value)}
                placeholder="e.g. 26-000007"
                className={`mt-1 w-full rounded-lg border ${inputBorder} px-3 py-2 text-sm font-mono bg-white`}
                autoCapitalize="characters"
              />
            </div>
            <div>
              <label className={`text-[11px] font-bold uppercase ${labelClr}`}>
                Amount (₱)
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="e.g. 100.00"
                className={`mt-1 w-full rounded-lg border ${inputBorder} px-3 py-2 text-sm bg-white`}
              />
            </div>
            <div>
              <label className={`text-[11px] font-bold uppercase ${labelClr}`}>
                BC Control No.
              </label>
              <input
                type="text"
                value={bcControlInput}
                onChange={(e) => setBcControlInput(e.target.value)}
                placeholder="Control number"
                className={`mt-1 w-full rounded-lg border ${inputBorder} px-3 py-2 text-sm font-mono bg-white`}
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:justify-end gap-2">
            {isEditingOR && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setOrNumberInput("");
                    setAmountInput("");
                    setBcControlInput("");
                  }}
                  disabled={saving}
                  className="w-full sm:w-auto px-4 py-2.5 bg-white border border-rose-200 text-rose-600 rounded-lg text-xs font-bold hover:bg-rose-50 transition-colors disabled:opacity-50"
                >
                  Clear Fields
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditingOR(false)}
                  disabled={saving}
                  className="w-full sm:w-auto px-4 py-2.5 bg-white border border-slate-200 text-slate-700 rounded-lg text-xs font-bold hover:bg-slate-100 transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
              </>
            )}
            <button
              type="button"
              onClick={handleAssignOr}
              disabled={saving || (!isEditingOR && !orNumberInput.trim())}
              className={`w-full sm:w-auto sm:min-w-[11rem] px-5 py-2.5 ${assignBtn} text-white rounded-lg text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50`}
            >
              {saving ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Receipt className="w-4 h-4" />
              )}
              {isEditingOR ? "Save OR Changes" : "Assign OR Number"}
            </button>
          </div>
        </div>
        );
  }

        if (!orData) {
    return null;
  }

        const amountDisplay =
        orData.amount != null && orData.amount !== ""
        ? Number(orData.amount).toLocaleString(undefined, {
          minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
        : "—";

        return (
        <>
          {isFinanceVariant ? (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 mb-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="bg-teal-100 p-2 rounded-lg shrink-0">
                    <Receipt className="w-5 h-5 text-teal-700" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase text-slate-500 tracking-wide">
                      Official receipt recorded
                    </p>
                    <p className="text-sm font-bold text-slate-900 mt-0.5 truncate">
                      OR {orData.or_number}
                      <span className="text-slate-500 font-semibold">
                        {" "}
                        · ₱{amountDisplay}
                        {(orData.control_number || request.reference_number) && (
                          <>
                            {" "}
                            · BC{" "}
                            {orData.control_number || request.reference_number}
                          </>
                        )}
                      </span>
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setOrNumberInput(orData.or_number || "");
                      setAmountInput(
                        orData.amount != null && orData.amount !== ""
                          ? String(orData.amount)
                          : "100",
                      );
                      setBcControlInput(
                        orData.control_number || request.reference_number || "",
                      );
                      setIsEditingOR(true);
                    }}
                    className="px-3 py-1.5 bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-100 transition-colors flex items-center gap-1.5 text-xs font-bold"
                  >
                    <Edit className="w-3.5 h-3.5" />
                    Edit
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-6 mb-6">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3">
                  <div className="bg-blue-100 p-2 rounded-lg">
                    <Receipt className="w-6 h-6 text-blue-600" />
                  </div>
                  <div>
                    <h4 className="text-lg font-bold text-blue-900">
                      Official Receipt
                    </h4>
                    <p className="text-blue-700 text-sm">
                      Linked to this business permit request
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setOrNumberInput(orData.or_number || "");
                      setAmountInput(
                        orData.amount != null && orData.amount !== ""
                          ? String(orData.amount)
                          : "",
                      );
                      setBcControlInput(
                        orData.control_number || request.reference_number || "",
                      );
                      setIsEditingOR(true);
                    }}
                    className="px-4 py-2 bg-white border border-blue-200 text-blue-700 rounded-lg hover:bg-blue-100 transition-colors flex items-center gap-2 text-sm font-medium"
                  >
                    <Edit className="w-4 h-4" />
                    Edit OR
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 bg-white rounded-lg p-4 border border-blue-100">
                <div>
                  <p className="text-xs text-gray-500 uppercase font-bold mb-1">
                    OR Number
                  </p>
                  <p className="font-bold text-gray-900">{orData.or_number}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 uppercase font-bold mb-1">
                    Amount (₱)
                  </p>
                  <p className="font-bold text-gray-900">{amountDisplay}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 uppercase font-bold mb-1">
                    BC Control No.
                  </p>
                  <p className="font-bold text-gray-900 font-mono text-sm">
                    {orData.control_number || request.reference_number || "—"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 uppercase font-bold mb-1">
                    Date Assigned
                  </p>
                  <p className="font-bold text-gray-900">
                    {new Date(orData.created_at).toLocaleDateString()}
                  </p>
                </div>
                <div className="col-span-2">
                  <p className="text-xs text-gray-500 uppercase font-bold mb-1">
                    Payor Name
                  </p>
                  <p className="font-bold text-gray-900">
                    {orData.payer_name || orData.payor_name}
                  </p>
                </div>
                <div className="col-span-2">
                  <p className="text-xs text-gray-500 uppercase font-bold mb-1">
                    Business Name
                  </p>
                  <p className="font-bold text-gray-900">
                    {orData.business_name || "N/A"}
                  </p>
                </div>
              </div>
            </div>
          )}
        </>
        );
}





