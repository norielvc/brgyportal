import { useState, useEffect } from "react";
import { useRouter } from "next/router";
import Layout from "@/components/Layout/Layout";
import {
  GitBranch,
  Plus,
  Edit2,
  Trash2,
  Save,
  X,
  ChevronRight,
  CheckCircle,
  Clock,
  UserCheck,
  FileText,
  AlertCircle,
  ArrowUp,
  ArrowDown,
  GripVertical,
  Settings,
  Eye,
  Users,
  Mail,
  Shield,
  Briefcase,
  MessageCircle,
  Pill,
} from "lucide-react";
import { isAuthenticated, getUserData, getAuthToken } from "@/lib/auth";
import useScrollLock from "@/lib/useScrollLock";
import { DEFAULT_LIBRENG_GAMOT_MEDICINES } from "@/lib/librengGamotConfig";
import {
  isChairmanOfficialRole,
  normalizeWorkflowsRecord,
  normalizeWorkflowStepsForSave,
  WORKFLOW_CHAIRMAN_OFFICIAL_ROLE,
} from "@/lib/workflowStatus";
// API Configuration
const API_URL = "/api";
const MASTER_WORKFLOW_ID = "master_certificate_flow";
const ESUMBONG_SETTINGS_ID = "esumbong_help_desk";
const KAPCHAT_SETTINGS_ID = "kapchat_help_desk";

// Certificate types
const certificateTypes = [
  {
    id: "barangay_clearance",
    name: "Barangay Clearance",
    color: "blue",
    isUnified: true,
  },
  {
    id: "first_time_job_seeker",
    name: "First Time Job Seeker",
    color: "emerald",
    isUnified: false,
  },
  {
    id: "certificate_of_indigency",
    name: "Certificate of Indigency",
    color: "green",
    isUnified: true,
  },
  {
    id: "barangay_residency",
    name: "Barangay Residency",
    color: "orange",
    isUnified: true,
  },
  {
    id: "business_permit",
    name: "Business Permit",
    color: "purple",
    isUnified: false,
  },
  { id: "natural_death", name: "Natural Death", color: "red", isUnified: true },
  { id: "medico_legal", name: "Medico Legal", color: "pink", isUnified: true },
  {
    id: "barangay_guardianship",
    name: "Barangay Guardianship",
    color: "indigo",
    isUnified: true,
  },
  {
    id: "barangay_cohabitation",
    name: "Barangay Cohabitation",
    color: "teal",
    isUnified: true,
  },
  {
    id: "certification_same_person",
    name: "Certify Same Person",
    color: "yellow",
    isUnified: true,
  },
  {
    id: "business_closure",
    name: "Business Closure",
    color: "indigo",
    isUnified: false,
  },
  {
    id: "libreng_gamot",
    name: "Libreng Gamot",
    color: "emerald",
    isUnified: false,
  },
];

// Default workflow steps
const defaultSteps = [
  {
    id: 111,
    name: "Review Request",
    description: "Initial review of submitted requests",
    status: "staff_review",
    icon: "Eye",
    autoApprove: false,
    assignedUsers: [],
    requiresApproval: true,
    sendEmail: true,
  },
  {
    id: 2,
    name: "Barangay Secretary Approval",
    description: "Awaiting Barangay Secretary approval",
    status: "secretary_approval",
    icon: "Clock",
    autoApprove: false,
    assignedUsers: [],
    requiresApproval: true,
    sendEmail: true,
    officialRole: "Brgy. Secretary",
  },
  {
    id: 3,
    name: "Barangay Chairman Approval",
    description: "Awaiting Barangay Chairman approval",
    status: "captain_approval",
    icon: "UserCheck",
    autoApprove: false,
    assignedUsers: [],
    requiresApproval: true,
    sendEmail: true,
    officialRole: "Barangay Chairman",
  },
  {
    id: 999,
    name: "Releasing Team",
    description: "Releasing team reviews and sets certificate as ready for pickup",
    status: "oic_review",
    icon: "CheckCircle",
    autoApprove: false,
    assignedUsers: [],
    requiresApproval: true,
    sendEmail: true,
  },
];

const defaultLibrengGamotSteps = [
  {
    id: 1,
    name: "Review Request",
    description: "Review Libreng Gamot request and verify resident details",
    status: "staff_review",
    icon: "Clock",
    autoApprove: false,
    assignedUsers: [],
    requiresApproval: true,
    sendEmail: false,
  },
  {
    id: 999,
    name: "Releasing Team",
    description: "Releasing team dispenses medicine and marks request as ready/released",
    status: "oic_review",
    icon: "CheckCircle",
    autoApprove: false,
    assignedUsers: [],
    requiresApproval: true,
    sendEmail: true,
  },
];

const iconOptions = [
  { name: "FileText", icon: FileText },
  { name: "Clock", icon: Clock },
  { name: "UserCheck", icon: UserCheck },
  { name: "CheckCircle", icon: CheckCircle },
  { name: "AlertCircle", icon: AlertCircle },
  { name: "Settings", icon: Settings },
  { name: "Eye", icon: Eye },
];

const getIcon = (iconName) => {
  const found = iconOptions.find((i) => i.name === iconName);
  return found ? found.icon : FileText;
};

export default function WorkflowsPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [selectedCertificate, setSelectedCertificate] =
    useState(MASTER_WORKFLOW_ID);
  const [workflows, setWorkflows] = useState({});
  const [editingStep, setEditingStep] = useState(null);
  const [showAddStep, setShowAddStep] = useState(false);
  const [notification, setNotification] = useState(null);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [librengGamotMedicines, setLibrengGamotMedicines] = useState(
    DEFAULT_LIBRENG_GAMOT_MEDICINES,
  );
  const [newMedicineName, setNewMedicineName] = useState("");
  const [savingMedicines, setSavingMedicines] = useState(false);
  const [newStep, setNewStep] = useState({
    name: "",
    description: "",
    status: "",
    icon: "FileText",
    autoApprove: false,
    assignedUsers: [],
    requiresApproval: false,
    sendEmail: false,
    officialRole: "",
  });
  const [users, setUsers] = useState([]);
  const [showAssignModal, setShowAssignModal] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [esumbongSettings, setEsumbongSettings] = useState({
    notificationReceiverIds: [],
    accessUserIds: [],
  });
  const [savingEsumbong, setSavingEsumbong] = useState(false);
  const [kapchatSettings, setKapchatSettings] = useState({
    notificationReceiverIds: [],
    accessUserIds: [],
  });
  const [savingKapchat, setSavingKapchat] = useState(false);

  useEffect(() => {
    if (!isAuthenticated()) {
      router.push("/login");
      return;
    }
    const user = getUserData();
    const role = user?.role?.toLowerCase();
    const adminRoles = [
      "superadmin",
      "super_admin",
      "admin",
      "captain",
      "secretary",
      "staff",
    ];

    if (!role || !adminRoles.includes(role)) {
      router.push("/dashboard");
      return;
    }
    loadWorkflows();
    loadUsers();
    loadEsumbongSettings();
    loadKapchatSettings();
    loadLibrengGamotSettings();
    setLoading(false);
  }, []);

  const loadLibrengGamotSettings = async () => {
    try {
      const token = getAuthToken();
      if (!token) return;
      const response = await fetch(
        `${API_URL}/workflows/libreng-gamot-settings`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
        },
      );
      const data = await response.json();
      if (data.success && Array.isArray(data.data?.medicines)) {
        setLibrengGamotMedicines(data.data.medicines);
      }
    } catch (error) {
      console.error("Error loading Libreng Gamot settings:", error);
    }
  };

  const saveLibrengGamotSettings = async (listToSave) => {
    setSavingMedicines(true);
    try {
      const token = getAuthToken();
      const response = await fetch(
        `${API_URL}/workflows/libreng-gamot-settings`,
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            settings: { medicines: listToSave ?? librengGamotMedicines },
          }),
        },
      );
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || "Failed to save medicines");
      }
      if (Array.isArray(data.data?.medicines)) {
        setLibrengGamotMedicines(data.data.medicines);
      }
      showNotificationMsg("success", "Libreng Gamot medicine list saved");
    } catch (error) {
      showNotificationMsg(
        "error",
        error.message || "Failed to save Libreng Gamot medicines",
      );
    } finally {
      setSavingMedicines(false);
    }
  };

  const loadKapchatSettings = async () => {
    try {
      const token = getAuthToken();
      if (!token) return;
      const response = await fetch(`${API_URL}/workflows/kapchat-settings`, {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      });
      const data = await response.json();
      if (data.success && data.data) {
        setKapchatSettings({
          notificationReceiverIds: data.data.notificationReceiverIds || [],
          accessUserIds: data.data.accessUserIds || [],
        });
      }
    } catch (error) {
      console.error("Error loading KapChat settings:", error);
    }
  };

  const saveKapchatSettings = async () => {
    setSavingKapchat(true);
    try {
      const token = getAuthToken();
      const response = await fetch(`${API_URL}/workflows/kapchat-settings`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ settings: kapchatSettings }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        showNotificationMsg("error", data.message || "Failed to save KapChat settings");
        return;
      }
      setKapchatSettings(data.data || kapchatSettings);
      showNotificationMsg("success", "KapChat access and email receivers saved.");
    } catch (error) {
      showNotificationMsg("error", error.message || "Failed to save KapChat settings");
    } finally {
      setSavingKapchat(false);
    }
  };

  const toggleKapchatUser = (field, userId) => {
    const id = String(userId);
    setKapchatSettings((prev) => {
      const list = prev[field] || [];
      const next = list.includes(id)
        ? list.filter((x) => x !== id)
        : [...list, id];
      return { ...prev, [field]: next };
    });
  };

  const loadEsumbongSettings = async () => {
    try {
      const token = getAuthToken();
      if (!token) return;
      const response = await fetch(`${API_URL}/workflows/esumbong-settings`, {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      });
      const data = await response.json();
      if (data.success && data.data) {
        setEsumbongSettings({
          notificationReceiverIds: data.data.notificationReceiverIds || [],
          accessUserIds: data.data.accessUserIds || [],
        });
      }
    } catch (error) {
      console.error("Error loading E-Sumbong settings:", error);
    }
  };

  const saveEsumbongSettings = async () => {
    setSavingEsumbong(true);
    try {
      const token = getAuthToken();
      const response = await fetch(`${API_URL}/workflows/esumbong-settings`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ settings: esumbongSettings }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        showNotificationMsg("error", data.message || "Failed to save E-Sumbong settings");
        return;
      }
      setEsumbongSettings(data.data || esumbongSettings);
      showNotificationMsg("success", "E-Sumbong access and email receivers saved.");
    } catch (error) {
      showNotificationMsg("error", error.message || "Failed to save E-Sumbong settings");
    } finally {
      setSavingEsumbong(false);
    }
  };

  const toggleEsumbongUser = (field, userId) => {
    const id = String(userId);
    setEsumbongSettings((prev) => {
      const list = prev[field] || [];
      const next = list.includes(id)
        ? list.filter((x) => x !== id)
        : [...list, id];
      return { ...prev, [field]: next };
    });
  };

  const loadUsers = async () => {
    try {
      const token = getAuthToken();
      if (!token) {
        console.error("No auth token found");
        return;
      }
      const currentUser = getUserData();
      const headers = {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      };
      if (currentUser?.tenant_id) {
        headers["x-tenant-id"] = currentUser.tenant_id;
      }
      const response = await fetch(`${API_URL}/users`, { headers });
      const data = await response.json();
      if (response.ok && data.success) {
        setUsers(data.data || []);
      } else {
        console.error("Failed to load users:", data.message || response.status);
      }
    } catch (error) {
      console.error("Error loading users:", error);
    }
  };

  const loadWorkflows = async () => {
    // First try to load from API (database)
    try {
      const token = getAuthToken();
      const response = await fetch(`${API_URL}/workflows`, {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      });
      const data = await response.json();
      if (data.success && data.data && Object.keys(data.data).length > 0) {
        const data_workflows = normalizeWorkflowsRecord(data.data);
        if (data_workflows[MASTER_WORKFLOW_ID]) {
          const initial = { ...data_workflows };
          if (!initial["first_time_job_seeker"]) {
            initial["first_time_job_seeker"] =
              data_workflows["first_time_job_seeker"] ||
              data_workflows["barangay_clearance"] ||
              initial[MASTER_WORKFLOW_ID] ||
              defaultSteps;
          }
          if (!initial["business_closure"]) {
            initial["business_closure"] =
              data_workflows["business_closure"] ||
              JSON.parse(JSON.stringify(defaultSteps));
          }
          if (!initial["libreng_gamot"]) {
            initial["libreng_gamot"] =
              data_workflows["libreng_gamot"] ||
              JSON.parse(JSON.stringify(defaultLibrengGamotSteps));
          }
          setWorkflows(initial);
          localStorage.setItem(
            "certificateWorkflows",
            JSON.stringify(initial),
          );
        } else {
          // Migration/Initialization
          const initial = { ...data_workflows };
          if (!initial[MASTER_WORKFLOW_ID]) {
            initial[MASTER_WORKFLOW_ID] =
              data_workflows["barangay_clearance"] || defaultSteps;
          }
          if (!initial["business_permit"]) {
            initial["business_permit"] =
              data_workflows["business_permit"] || defaultSteps;
          }
          if (!initial["first_time_job_seeker"]) {
            initial["first_time_job_seeker"] =
              data_workflows["first_time_job_seeker"] ||
              data_workflows["barangay_clearance"] ||
              initial[MASTER_WORKFLOW_ID] ||
              defaultSteps;
          }
          if (!initial["business_closure"]) {
            initial["business_closure"] =
              data_workflows["business_closure"] ||
              JSON.parse(JSON.stringify(defaultSteps));
          }
          if (!initial["libreng_gamot"]) {
            initial["libreng_gamot"] =
              data_workflows["libreng_gamot"] ||
              JSON.parse(JSON.stringify(defaultLibrengGamotSteps));
          }
          setWorkflows(initial);
          localStorage.setItem(
            "certificateWorkflows",
            JSON.stringify(initial),
          );
        }
        console.log("Workflows loaded from database");
        return;
      }
    } catch (error) {
      console.log(
        "Could not load workflows from API, falling back to localStorage",
      );
    }

    // Fallback to localStorage
    const saved = localStorage.getItem("certificateWorkflows");
    if (saved) {
      const parsed = normalizeWorkflowsRecord(JSON.parse(saved));
      // If saved workflows are still per-certificate (old format), migrate to master format
      if (parsed[MASTER_WORKFLOW_ID]) {
        setWorkflows(parsed);
      } else {
        const firstCertId = certificateTypes[0].id;
        const masterWorkflow = parsed[firstCertId] || defaultSteps;
        const initial = { [MASTER_WORKFLOW_ID]: masterWorkflow };
        setWorkflows(initial);
        localStorage.setItem("certificateWorkflows", JSON.stringify(initial));
      }
    } else {
      // Create initial state using default steps
      const initial = {
        [MASTER_WORKFLOW_ID]: JSON.parse(JSON.stringify(defaultSteps)),
      };
      setWorkflows(initial);
      localStorage.setItem("certificateWorkflows", JSON.stringify(initial));
    }
  };

  const saveWorkflows = async (updated) => {
    // Determine which workflow we are actually editing
    const certId = updated[selectedCertificate]
      ? selectedCertificate
      : updated[MASTER_WORKFLOW_ID]
        ? MASTER_WORKFLOW_ID
        : selectedCertificate;
    let targetSteps =
      updated[certId] ||
      workflows[certId] ||
      JSON.parse(JSON.stringify(defaultSteps));

    // 🛡️ RE-ORDERING LOGIC - ENSURE SEQUENTIAL FLOW
    const staffReview = targetSteps.find((s) => s.status === "staff_review");
    const oicReview = targetSteps.find(
      (s) =>
        s.status === "oic_review" ||
        s.name?.toLowerCase().includes("releasing"),
    );
    const middleSteps = targetSteps.filter(
      (s) =>
        s.status !== "staff_review" &&
        s.status !== "oic_review" &&
        !s.name?.toLowerCase().includes("releasing"),
    );

    const orderedSteps = [];
    if (staffReview) {
      const stepName =
        certId === MASTER_WORKFLOW_ID
          ? "Review Request Team"
          : staffReview.name || "Initial Review";
      orderedSteps.push({
        ...staffReview,
        name: stepName,
        requiresApproval: true,
      });
    }

    if (certId !== "libreng_gamot") {
      orderedSteps.push(...middleSteps);
    }

    if (oicReview) {
      const stepName =
        certId === MASTER_WORKFLOW_ID
          ? "Releasing Team"
          : oicReview.name || "Final Releasing";
      orderedSteps.push({
        ...oicReview,
        name: stepName,
        requiresApproval: true,
      });
    }

    const stepsToPersist = normalizeWorkflowStepsForSave(orderedSteps, certId);

    // Prepare the final state
    const unifiedWorkflows = {
      ...workflows,
      ...updated,
      [certId]: stepsToPersist,
    };

    // Sync master steps ALWAYS to unified certificates
    if (certId === MASTER_WORKFLOW_ID) {
      certificateTypes
        .filter((c) => c.isUnified)
        .forEach((cert) => {
          unifiedWorkflows[cert.id] = JSON.parse(
            JSON.stringify(stepsToPersist),
          );
        });
    }

    // Update local state and storage
    setWorkflows(unifiedWorkflows);
    localStorage.setItem(
      "certificateWorkflows",
      JSON.stringify(unifiedWorkflows),
    );

    // Save to API (database)
    try {
      const token = getAuthToken();
      const validCertTypes = certificateTypes.map((c) => c.id);
      const filteredWorkflows = {};
      Object.keys(unifiedWorkflows).forEach((key) => {
        if (validCertTypes.includes(key)) {
          filteredWorkflows[key] = unifiedWorkflows[key];
        }
      });

      console.log("[DEBUG] Saving to database:", filteredWorkflows);

      const response = await fetch(`${API_URL}/workflows`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ workflows: filteredWorkflows }),
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        console.error("[EROR] API Save failed:", data);
        showNotificationMsg(
          "error",
          data.message ||
            "Database error: " + (data.details || "Check console"),
        );
        return;
      }

      showNotificationMsg(
        "success",
        "Workflow successfully saved to database!",
      );
    } catch (error) {
      console.error("[ERROR] Network error saving to API:", error);
      showNotificationMsg(
        "success",
        "Workflow saved locally (network error for database sync)",
      );
    }
  };

  const syncWorkflowAssignments = async () => {
    setSyncing(true);
    try {
      const token = getAuthToken();

      // FIRST: Save the current workflows to database (including assignedUsers)
      const unifiedWorkflows = JSON.parse(JSON.stringify(workflows));

      // Force master steps to unified certs before sync
      const masterSteps = workflows[MASTER_WORKFLOW_ID] || [];
      certificateTypes
        .filter((c) => c.isUnified)
        .forEach((cert) => {
          unifiedWorkflows[cert.id] = JSON.parse(JSON.stringify(masterSteps));
        });

      // Ensure standalone workflows (like business_permit) have proper status fields
      certificateTypes
        .filter((c) => !c.isUnified)
        .forEach((cert) => {
          const steps = unifiedWorkflows[cert.id];
          if (!steps || steps.length === 0) return;
          // Find and tag the first approval step as staff_review
          const firstApproval = steps.find((s) => s.requiresApproval === true);
          if (firstApproval && !firstApproval.status)
            firstApproval.status = "staff_review";
          // Find and tag the last step as oic_review
          const lastApproval = [...steps]
            .reverse()
            .find((s) => s.requiresApproval === true);
          if (
            lastApproval &&
            lastApproval !== firstApproval &&
            !lastApproval.status
          )
            lastApproval.status = "oic_review";
          unifiedWorkflows[cert.id] = steps;
        });

      // Save workflows to DB first
      const saveResponse = await fetch(`${API_URL}/workflows`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ workflows: unifiedWorkflows }),
      });

      if (!saveResponse.ok) {
        throw new Error("Failed to save workflows to database");
      }

      console.log("Workflows saved to DB, now syncing assignments...");

      // THEN: Sync assignments (reads from DB)
      const response = await fetch(`${API_URL}/workflows/sync-assignments`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      });

      const data = await response.json();
      if (data.success) {
        showNotificationMsg(
          "success",
          `Workflow assignments synced! Created ${data.data.totalAssignments} assignments across ${data.data.updatedSteps} steps.`,
        );
        if (data.data.errors && data.data.errors.length > 0) {
          console.warn("Sync completed with errors:", data.data.errors);
          showNotificationMsg(
            "warning",
            `Sync completed with ${data.data.errors.length} warnings. Check console for details.`,
          );
        }
      } else {
        showNotificationMsg(
          "error",
          data.message || "Failed to sync workflow assignments",
        );
      }
    } catch (error) {
      console.error("Error syncing workflow assignments:", error);
      showNotificationMsg("error", "Failed to sync workflow assignments");
    } finally {
      setSyncing(false);
    }
  };

  const showNotificationMsg = (type, message) => {
    setNotification({ type, message });
    setTimeout(() => setNotification(null), type === "success" ? 5000 : 3000);
  };

  const getCurrentSteps = () => workflows[selectedCertificate] || defaultSteps;

  const isReleasingStep = (s) =>
    s?.status === "oic_review" ||
    (s?.status === "ready" &&
      String(s?.name || "").toLowerCase().includes("releasing")) ||
    String(s?.name || "").toLowerCase().trim() === "releasing team";

  // Filter out the automatic Releasing Team and Review Team steps from the main management list
  const getVisibleSteps = () =>
    getCurrentSteps().filter(
      (s) => !isReleasingStep(s) && s.status !== "staff_review",
    );

  const handleAddStep = () => {
    if (!newStep.name || !newStep.status) {
      showNotificationMsg("error", "Please fill in step name and status");
      return;
    }
    const steps = getCurrentSteps();
    const updated = {
      ...workflows,
      [selectedCertificate]: [
        ...steps,
        { ...newStep, id: Date.now(), assignedUsers: [] },
      ],
    };
    saveWorkflows(updated);
    setNewStep({
      name: "",
      description: "",
      status: "",
      icon: "FileText",
      autoApprove: false,
      assignedUsers: [],
      requiresApproval: false,
      sendEmail: false,
      officialRole: "",
    });
    setShowAddStep(false);
  };

  const handleAssignUsers = (stepId, selectedUserIds) => {
    const steps = getCurrentSteps();
    const updated = {
      ...workflows,
      [selectedCertificate]: steps.map((s) =>
        s.id === stepId ? { ...s, assignedUsers: selectedUserIds } : s,
      ),
    };
    saveWorkflows(updated);
    setShowAssignModal(null);
  };

  const handleAssignReleasingTeam = (certId, stepId, selectedUserIds) => {
    let certSteps = workflows[certId] || [];

    // Check if the releasing step exists
    const releasingStepIndex = certSteps.findIndex((s) => isReleasingStep(s));

    let updatedSteps;
    if (releasingStepIndex !== -1) {
      // Update existing step
      updatedSteps = certSteps.map((s) =>
        isReleasingStep(s) ? { ...s, assignedUsers: selectedUserIds } : s,
      );
    } else {
      // Step missing (user might have deleted it), recreate it as the automatic last step
      const newReleasingStep = {
        id: Date.now(),
        name: "Releasing Team",
        description: "Processing approved certificate",
        status: "oic_review",
        icon: "Settings",
        autoApprove: false,
        assignedUsers: selectedUserIds,
        requiresApproval: true,
        sendEmail: true,
      };
      updatedSteps = [...certSteps, newReleasingStep];
    }

    const updated = {
      ...workflows,
      [certId]: updatedSteps,
    };
    saveWorkflows(updated);
    setShowAssignModal(null);
  };

  const handleAssignReviewTeam = (certId, stepId, selectedUserIds) => {
    let certSteps = workflows[certId] || [];

    // Check if the review step exists
    const reviewStepIndex = certSteps.findIndex(
      (s) => s.status === "staff_review",
    );

    let updatedSteps;
    if (reviewStepIndex !== -1) {
      // Update existing step
      updatedSteps = certSteps.map((s) =>
        s.status === "staff_review"
          ? { ...s, assignedUsers: selectedUserIds }
          : s,
      );
    } else {
      // Create new review step at the beginning
      const newReviewStep = {
        id: Date.now(),
        name: "Review Request Team",
        description: "Initial review of submitted requests",
        status: "staff_review",
        icon: "Eye",
        autoApprove: false,
        assignedUsers: selectedUserIds,
        requiresApproval: true,
        sendEmail: true,
      };
      updatedSteps = [newReviewStep, ...certSteps];
    }

    const updated = {
      ...workflows,
      [certId]: updatedSteps,
    };
    saveWorkflows(updated);
    setShowAssignModal(null);
  };

  const handleUpdateStep = (stepId, updates) => {
    const steps = getCurrentSteps();
    const updated = {
      ...workflows,
      [selectedCertificate]: steps.map((s) =>
        s.id === stepId ? { ...s, ...updates } : s,
      ),
    };
    saveWorkflows(updated);
    setEditingStep(null);
  };

  const handleDeleteStep = (stepId) => {
    const stepToDelete = getCurrentSteps().find((s) => s.id === stepId);
    setConfirmDialog({
      title: "Delete Workflow Step",
      message: `Are you sure you want to delete "${stepToDelete?.name || "this step"}"?`,
      confirmLabel: "Delete Step",
      onConfirm: () => {
        const steps = getCurrentSteps();
        const updated = {
          ...workflows,
          [selectedCertificate]: steps.filter((s) => s.id !== stepId),
        };
        saveWorkflows(updated);
      },
    });
  };

  const handleMoveStep = (stepId, direction) => {
    const allSteps = [...getCurrentSteps()];
    const visibleSteps = allSteps.filter(
      (s) => s.status !== "staff_review" && !isReleasingStep(s),
    );
    const index = visibleSteps.findIndex((s) => s.id === stepId);

    if (index === -1) return; // Cannot move staff_review or oic_review via this method
    if (
      (direction === "up" && index === 0) ||
      (direction === "down" && index === visibleSteps.length - 1)
    )
      return;

    const newIndex = direction === "up" ? index - 1 : index + 1;
    [visibleSteps[index], visibleSteps[newIndex]] = [
      visibleSteps[newIndex],
      visibleSteps[index],
    ];

    // Reconstruct allSteps with the new middle order
    const staffReview = allSteps.find((s) => s.status === "staff_review");
    const oicReview = allSteps.find((s) => isReleasingStep(s));

    const updatedSteps = [];
    if (staffReview) updatedSteps.push(staffReview);
    updatedSteps.push(...visibleSteps);
    if (oicReview) updatedSteps.push(oicReview);

    const updated = { ...workflows, [selectedCertificate]: updatedSteps };
    saveWorkflows(updated);
  };

  const handleResetToDefault = () => {
    setConfirmDialog({
      title: "Reset Workflow to Default",
      message:
        "Reset workflow to default? This will remove all custom steps and assignments.",
      confirmLabel: "Reset Workflow",
      onConfirm: () => {
        const updated = {
          ...workflows,
          [selectedCertificate]: JSON.parse(JSON.stringify(defaultSteps)),
        };
        saveWorkflows(updated);
      },
    });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  const currentCert = certificateTypes.find(
    (c) => c.id === selectedCertificate,
  );
  const visibleSteps = getVisibleSteps();
  const allSteps = getCurrentSteps();
  // Ensure preview always shows Releasing Team at the end if it exists
  const previewSteps = [...allSteps].sort((a, b) => {
    if (a.status === "staff_review") return -1;
    if (b.status === "staff_review") return 1;
    if (a.status === "oic_review") return 1;
    if (b.status === "oic_review") return -1;
    return 0;
  });

  return (
    <div className="space-y-2.5 text-[13px]">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center justify-between">
        <div className="flex p-0.5 bg-gray-100 rounded-md w-full sm:w-fit gap-0.5 border border-gray-200">
          <button
            onClick={() => setSelectedCertificate(MASTER_WORKFLOW_ID)}
            className={`flex-1 sm:flex-none px-2.5 py-1.5 rounded-[5px] font-semibold text-[11px] transition-colors ${
              selectedCertificate === MASTER_WORKFLOW_ID
                ? "bg-[#03254c] text-white"
                : "text-gray-600 hover:text-gray-900 hover:bg-white/80"
            }`}
          >
            Unified Flow
          </button>
          <button
            onClick={() => setSelectedCertificate("first_time_job_seeker")}
            className={`flex-1 sm:flex-none px-2.5 py-1.5 rounded-[5px] font-semibold text-[11px] transition-colors ${
              selectedCertificate === "first_time_job_seeker"
                ? "bg-emerald-700 text-white"
                : "text-gray-600 hover:text-gray-900 hover:bg-white/80"
            }`}
          >
            First Time Job Seeker
          </button>
          <button
            onClick={() => setSelectedCertificate("business_permit")}
            className={`flex-1 sm:flex-none px-2.5 py-1.5 rounded-[5px] font-semibold text-[11px] transition-colors ${
              selectedCertificate === "business_permit"
                ? "bg-purple-700 text-white"
                : "text-gray-600 hover:text-gray-900 hover:bg-white/80"
            }`}
          >
            Business Permit
          </button>
          <button
            onClick={() => setSelectedCertificate("business_closure")}
            className={`flex-1 sm:flex-none px-2.5 py-1.5 rounded-[5px] font-semibold text-[11px] transition-colors ${
              selectedCertificate === "business_closure"
                ? "bg-indigo-700 text-white"
                : "text-gray-600 hover:text-gray-900 hover:bg-white/80"
            }`}
          >
            Business Closure
          </button>
          <button
            onClick={() => setSelectedCertificate("libreng_gamot")}
            className={`flex-1 sm:flex-none px-2.5 py-1.5 rounded-[5px] font-semibold text-[11px] transition-colors ${
              selectedCertificate === "libreng_gamot"
                ? "bg-emerald-700 text-white"
                : "text-gray-600 hover:text-gray-900 hover:bg-white/80"
            }`}
          >
            Libreng Gamot
          </button>
          <button
            onClick={() => setSelectedCertificate(ESUMBONG_SETTINGS_ID)}
            className={`flex-1 sm:flex-none px-2.5 py-1.5 rounded-[5px] font-semibold text-[11px] transition-colors ${
              selectedCertificate === ESUMBONG_SETTINGS_ID
                ? "bg-red-700 text-white"
                : "text-gray-600 hover:text-gray-900 hover:bg-white/80"
            }`}
          >
            E-Sumbong
          </button>
          <button
            onClick={() => setSelectedCertificate(KAPCHAT_SETTINGS_ID)}
            className={`flex-1 sm:flex-none px-2.5 py-1.5 rounded-[5px] font-semibold text-[11px] transition-colors ${
              selectedCertificate === KAPCHAT_SETTINGS_ID
                ? "bg-blue-700 text-white"
                : "text-gray-600 hover:text-gray-900 hover:bg-white/80"
            }`}
          >
            KapChat
          </button>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {selectedCertificate === ESUMBONG_SETTINGS_ID ? (
            <button
              onClick={saveEsumbongSettings}
              disabled={savingEsumbong}
              className="flex-1 sm:flex-initial justify-center px-2.5 py-1.5 bg-red-700 text-white rounded-md hover:bg-red-800 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5 text-[11px] font-semibold transition-colors"
            >
              {savingEsumbong ? (
                <>
                  <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Saving…
                </>
              ) : (
                <>
                  <Save className="w-3.5 h-3.5 shrink-0" />
                  Save E-Sumbong
                </>
              )}
            </button>
          ) : selectedCertificate === KAPCHAT_SETTINGS_ID ? (
            <button
              onClick={saveKapchatSettings}
              disabled={savingKapchat}
              className="flex-1 sm:flex-initial justify-center px-2.5 py-1.5 bg-blue-700 text-white rounded-md hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5 text-[11px] font-semibold transition-colors"
            >
              {savingKapchat ? (
                <>
                  <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Saving…
                </>
              ) : (
                <>
                  <Save className="w-3.5 h-3.5 shrink-0" />
                  Save KapChat
                </>
              )}
            </button>
          ) : (
            <>
              <button
                onClick={syncWorkflowAssignments}
                disabled={syncing}
                className="flex-1 sm:flex-initial justify-center px-2.5 py-1.5 bg-emerald-600 text-white rounded-md hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5 text-[11px] font-semibold transition-colors"
              >
                {syncing ? (
                  <>
                    <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    Syncing…
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5 shrink-0" />
                    Save & Sync
                  </>
                )}
              </button>
              <button
                onClick={handleResetToDefault}
                className="flex-1 sm:flex-initial justify-center px-2.5 py-1.5 text-[11px] font-semibold text-gray-700 bg-white border border-gray-200 rounded-md hover:bg-gray-50 transition-colors"
              >
                Reset
              </button>
            </>
          )}
        </div>
      </div>

      {/* Notification */}
      {notification && (
        <div
          className={`p-2 rounded-md flex items-center gap-2 text-[11px] ${
            notification.type === "success"
              ? "bg-green-50 text-green-800 border border-green-200"
              : notification.type === "warning"
                ? "bg-yellow-50 text-yellow-800 border border-yellow-200"
                : "bg-red-50 text-red-800 border border-red-200"
          }`}
        >
          {notification.type === "success" ? (
            <CheckCircle className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{notification.message}</span>
        </div>
      )}

      {/* Flow scope note */}
      {selectedCertificate === ESUMBONG_SETTINGS_ID ? (
        <div className="flex items-start gap-2 px-2.5 py-2 rounded-md border border-red-200/80 bg-red-50/80">
          <AlertCircle className="w-3.5 h-3.5 text-red-700 shrink-0 mt-px" />
          <p className="text-[10px] text-red-900 leading-snug">
            <span className="font-bold">E-Sumbong (Help Desk)</span>
            {" — "}
            choose who gets email when a new blotter is filed and who may open the E-Sumbong tab. Only checked staff receive email alerts (resident always gets confirmation). If empty, no staff emails are sent.
          </p>
        </div>
      ) : selectedCertificate === KAPCHAT_SETTINGS_ID ? (
        <div className="flex items-start gap-2 px-2.5 py-2 rounded-md border border-blue-200/80 bg-blue-50/80">
          <MessageCircle className="w-3.5 h-3.5 text-blue-700 shrink-0 mt-px" />
          <p className="text-[10px] text-blue-900 leading-snug">
            <span className="font-bold">KapChat (Help Desk)</span>
            {" — "}
            choose who gets email when a resident sends a message in KapChat and who may open the KapChat tab. Only checked staff receive email alerts. If empty, no staff emails are sent.
          </p>
        </div>
      ) : selectedCertificate === MASTER_WORKFLOW_ID ? (
        <div className="flex items-start gap-2 px-2.5 py-2 rounded-md border border-blue-200/80 bg-blue-50/80">
          <Settings className="w-3.5 h-3.5 text-blue-700 shrink-0 mt-px" />
          <p className="text-[10px] text-blue-900 leading-snug">
            <span className="font-bold">Unified workflow</span>
            {" — "}
            applies to guardianship, clearance, death, and other general certificates.
          </p>
        </div>
      ) : selectedCertificate === "first_time_job_seeker" ? (
        <div className="flex items-start gap-2 px-2.5 py-2 rounded-md border border-emerald-200/80 bg-emerald-50/80">
          <UserCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-px" />
          <p className="text-[10px] text-emerald-900 leading-snug">
            <span className="font-bold">First Time Job Seeker only</span>
            {" — "}
            independent workflow for First Time Job Seeker (RA 11261) certificate requests.
          </p>
        </div>
      ) : selectedCertificate === "business_closure" ? (
        <div className="flex items-start gap-2 px-2.5 py-2 rounded-md border border-indigo-200/80 bg-indigo-50/80">
          <Briefcase className="w-3.5 h-3.5 text-indigo-700 shrink-0 mt-px" />
          <p className="text-[10px] text-indigo-900 leading-snug">
            <span className="font-bold">Business closure only</span>
            {" — "}
            does not affect other certificate types.
          </p>
        </div>
      ) : selectedCertificate === "libreng_gamot" ? (
        <div className="flex items-start gap-2 px-2.5 py-2 rounded-md border border-emerald-200/80 bg-emerald-50/80">
          <Pill className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-px" />
          <p className="text-[10px] text-emerald-900 leading-snug">
            <span className="font-bold">Libreng Gamot only</span>
            {" — "}
            separate workflow and medicine dropdown list for resident free medicine requests.
          </p>
        </div>
      ) : (
        <div className="flex items-start gap-2 px-2.5 py-2 rounded-md border border-purple-200/80 bg-purple-50/80">
          <Briefcase className="w-3.5 h-3.5 text-purple-700 shrink-0 mt-px" />
          <p className="text-[10px] text-purple-900 leading-snug">
            <span className="font-bold">Business permit only</span>
            {" — "}
            does not affect other certificate types.
          </p>
        </div>
      )}

      {selectedCertificate === ESUMBONG_SETTINGS_ID ? (
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
            <div className="px-3 py-2 border-b border-gray-100 bg-gray-50 flex items-center gap-2">
              <Mail className="w-3.5 h-3.5 text-red-700" />
              <h2 className="text-[11px] font-bold text-gray-800 uppercase tracking-wide">
                New report email receivers
              </h2>
            </div>
            <p className="px-3 pt-2 text-[10px] text-gray-500 leading-snug">
              Staff who receive email when a resident submits E-Sumbong (resident always gets confirmation). Leave empty if you do not want to send staff emails.
            </p>
            <div className="p-3 max-h-[420px] overflow-y-auto space-y-1">
              {users.map((u) => {
                const uid = String(u.id);
                const checked = esumbongSettings.notificationReceiverIds.includes(uid);
                const label =
                  `${u.first_name || ""} ${u.last_name || ""}`.trim() || u.email;
                return (
                  <label
                    key={`notify-${uid}`}
                    className={`flex items-center gap-2 p-2 rounded-md border cursor-pointer text-[11px] ${
                      checked ? "border-red-300 bg-red-50" : "border-gray-200 hover:bg-gray-50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleEsumbongUser("notificationReceiverIds", uid)}
                      className="rounded border-gray-300 text-red-600 focus:ring-red-500"
                    />
                    <span className="flex-1 min-w-0">
                      <span className="font-semibold text-gray-900 block truncate">{label}</span>
                      <span className="text-gray-500 truncate block">{u.email}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
            <div className="px-3 py-2 border-b border-gray-100 bg-gray-50 flex items-center gap-2">
              <Shield className="w-3.5 h-3.5 text-red-700" />
              <h2 className="text-[11px] font-bold text-gray-800 uppercase tracking-wide">
                Who can access E-Sumbong
              </h2>
            </div>
            <p className="px-3 pt-2 text-[10px] text-gray-500 leading-snug">
              Help Desk → E-Sumbong tab and blotter API. Admin and superadmin always have access. Leave empty to allow all help-desk staff roles (captain, secretary, staff, etc.).
            </p>
            <div className="p-3 max-h-[420px] overflow-y-auto space-y-1">
              {users.map((u) => {
                const uid = String(u.id);
                const checked = esumbongSettings.accessUserIds.includes(uid);
                const label =
                  `${u.first_name || ""} ${u.last_name || ""}`.trim() || u.email;
                return (
                  <label
                    key={`access-${uid}`}
                    className={`flex items-center gap-2 p-2 rounded-md border cursor-pointer text-[11px] ${
                      checked ? "border-red-300 bg-red-50" : "border-gray-200 hover:bg-gray-50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleEsumbongUser("accessUserIds", uid)}
                      className="rounded border-gray-300 text-red-600 focus:ring-red-500"
                    />
                    <span className="flex-1 min-w-0">
                      <span className="font-semibold text-gray-900 block truncate">{label}</span>
                      <span className="text-gray-500 truncate block">
                        {u.role}{u.position ? ` · ${u.position}` : ""}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      ) : selectedCertificate === KAPCHAT_SETTINGS_ID ? (
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
            <div className="px-3 py-2 border-b border-gray-100 bg-gray-50 flex items-center gap-2">
              <Mail className="w-3.5 h-3.5 text-blue-700" />
              <h2 className="text-[11px] font-bold text-gray-800 uppercase tracking-wide">
                New message email receivers
              </h2>
            </div>
            <p className="px-3 pt-2 text-[10px] text-gray-500 leading-snug">
              Staff who receive email when a resident sends a message in KapChat. Leave empty if you do not want to send staff emails.
            </p>
            <div className="p-3 max-h-[420px] overflow-y-auto space-y-1">
              {users.map((u) => {
                const uid = String(u.id);
                const checked = kapchatSettings.notificationReceiverIds.includes(uid);
                const label =
                  `${u.first_name || ""} ${u.last_name || ""}`.trim() || u.email;
                return (
                  <label
                    key={`kapchat-notify-${uid}`}
                    className={`flex items-center gap-2 p-2 rounded-md border cursor-pointer text-[11px] ${
                      checked ? "border-blue-300 bg-blue-50" : "border-gray-200 hover:bg-gray-50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleKapchatUser("notificationReceiverIds", uid)}
                      className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span className="flex-1 min-w-0">
                      <span className="font-semibold text-gray-900 block truncate">{label}</span>
                      <span className="text-gray-500 truncate block">{u.email}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
            <div className="px-3 py-2 border-b border-gray-100 bg-gray-50 flex items-center gap-2">
              <Shield className="w-3.5 h-3.5 text-blue-700" />
              <h2 className="text-[11px] font-bold text-gray-800 uppercase tracking-wide">
                Who can access KapChat
              </h2>
            </div>
            <p className="px-3 pt-2 text-[10px] text-gray-500 leading-snug">
              Help Desk → KapChat tab and sidebar link. Admin and superadmin always have access. Leave empty to allow all help-desk staff roles (captain, secretary, staff, etc.).
            </p>
            <div className="p-3 max-h-[420px] overflow-y-auto space-y-1">
              {users.map((u) => {
                const uid = String(u.id);
                const checked = kapchatSettings.accessUserIds.includes(uid);
                const label =
                  `${u.first_name || ""} ${u.last_name || ""}`.trim() || u.email;
                return (
                  <label
                    key={`kapchat-access-${uid}`}
                    className={`flex items-center gap-2 p-2 rounded-md border cursor-pointer text-[11px] ${
                      checked ? "border-blue-300 bg-blue-50" : "border-gray-200 hover:bg-gray-50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleKapchatUser("accessUserIds", uid)}
                      className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span className="flex-1 min-w-0">
                      <span className="font-semibold text-gray-900 block truncate">{label}</span>
                      <span className="text-gray-500 truncate block">
                        {u.role}{u.position ? ` · ${u.position}` : ""}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <>
      {/* Review Request Team */}
      <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
        <div
          className={`px-2.5 py-1.5 border-b flex items-center gap-1.5 ${
            selectedCertificate === MASTER_WORKFLOW_ID
              ? "bg-gray-50 border-gray-100"
              : "bg-gray-50 border-gray-100"
          }`}
        >
          <Eye className={`w-3.5 h-3.5 shrink-0 ${
            selectedCertificate === MASTER_WORKFLOW_ID
              ? "text-emerald-700"
              : selectedCertificate === "first_time_job_seeker"
                ? "text-teal-700"
                : selectedCertificate === "business_closure"
                  ? "text-indigo-700"
                  : "text-purple-700"
          }`} />
          <div className="min-w-0">
            <h2 className="text-[10px] font-bold text-gray-700 uppercase tracking-wide leading-none">
              Review request team
              <span className="font-semibold normal-case tracking-normal text-gray-500">
                {" "}
                ({selectedCertificate === MASTER_WORKFLOW_ID ? "global" : "exclusive"})
              </span>
            </h2>
            <p className="text-[9px] text-gray-400 mt-0.5 leading-snug">
              Initial review for{" "}
              {selectedCertificate === MASTER_WORKFLOW_ID
                ? "all unified"
                : selectedCertificate === "first_time_job_seeker"
                  ? "first time job seeker"
                  : selectedCertificate === "business_closure"
                    ? "business closure"
                    : selectedCertificate === "libreng_gamot"
                      ? "Libreng Gamot"
                      : "business permit"}{" "}
              requests.
            </p>
          </div>
        </div>
        <div className="p-2.5">
          {(() => {
            const allSteps = getCurrentSteps();
            const reviewStep = allSteps.find(
              (s) => s.status === "staff_review",
            );

            return (
              <div className="flex flex-col lg:flex-row lg:items-center gap-2">
                <div className="min-w-0 lg:w-44 shrink-0">
                  <h4 className="text-[10px] font-bold text-gray-500 uppercase tracking-wide">
                    Assigned officers
                  </h4>
                </div>

                <div className="flex-1 min-w-0">
                  {reviewStep &&
                  reviewStep.assignedUsers &&
                  reviewStep.assignedUsers.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {reviewStep.assignedUsers.map((userId) => {
                        const user = users.find(
                          (u) => u._id === userId || u.id === userId,
                        );
                        return user ? (
                          <span
                            key={userId}
                            className="inline-flex items-center gap-1 px-1.5 py-px bg-emerald-50 text-emerald-900 rounded border border-emerald-200/80 text-[10px] font-medium"
                          >
                            <span className="w-4 h-4 bg-emerald-600 rounded-full flex items-center justify-center text-white text-[8px] font-bold shrink-0">
                              {user.firstName?.charAt(0)}
                            </span>
                            {user.firstName} {user.lastName}
                          </span>
                        ) : null;
                      })}
                    </div>
                  ) : (
                    <span className="text-[10px] text-gray-400 italic">No members assigned</span>
                  )}
                </div>

                <button
                  onClick={() =>
                    setShowAssignModal({
                      certId: selectedCertificate,
                      stepId: reviewStep?.id || "new_review",
                      type: "review",
                    })
                  }
                  className={`w-full lg:w-auto shrink-0 px-2.5 py-1.5 text-white rounded-md text-[11px] font-semibold transition-colors ${
                    selectedCertificate === MASTER_WORKFLOW_ID
                      ? "bg-emerald-600 hover:bg-emerald-700"
                      : selectedCertificate === "first_time_job_seeker"
                        ? "bg-teal-600 hover:bg-teal-700"
                        : selectedCertificate === "business_closure"
                          ? "bg-indigo-600 hover:bg-indigo-700"
                          : selectedCertificate === "libreng_gamot"
                            ? "bg-emerald-600 hover:bg-emerald-700"
                            : "bg-purple-600 hover:bg-purple-700"
                  }`}
                >
                  Assign members
                </button>
              </div>
            );
          })()}
        </div>
      </div>

      {/* Approval steps (hidden for Libreng Gamot — Review then Release only) */}
      {selectedCertificate !== "libreng_gamot" && (
      <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
        <div className="px-2.5 py-1.5 border-b border-gray-100 bg-gray-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-start gap-1.5 min-w-0">
            <Shield className="w-3.5 h-3.5 text-[#03254c] shrink-0 mt-px" />
            <div>
              <h2 className="text-[10px] font-bold text-gray-700 uppercase tracking-wide leading-none">
                {selectedCertificate === MASTER_WORKFLOW_ID
                  ? "Master workflow steps"
                  : selectedCertificate === "first_time_job_seeker"
                    ? "First time job seeker steps"
                    : selectedCertificate === "business_closure"
                      ? "Business closure steps"
                      : "Business permit steps"}
              </h2>
              <p className="text-[9px] text-gray-400 mt-0.5">
                Review + {visibleSteps.length} approval step{visibleSteps.length === 1 ? "" : "s"} + releasing
              </p>
            </div>
          </div>
          <button
            onClick={() => setShowAddStep(true)}
            className="flex items-center justify-center gap-1 px-2.5 py-1.5 bg-[#03254c] text-white rounded-md hover:opacity-90 text-[11px] font-semibold shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> Add step
          </button>
        </div>

        <div className="p-2.5 space-y-2">
          {visibleSteps.map((step, index) => {
            const StepIcon = getIcon(step.icon);
            const isEditing = editingStep === step.id;

            return (
              <div key={step.id} className="relative">
                <div
                  className={`flex items-start gap-2 p-2 rounded-md border transition-colors ${
                    isEditing
                      ? "border-blue-400 bg-blue-50/50"
                      : "border-gray-200 hover:border-gray-300 bg-white"
                  }`}
                >
                  <div className="flex flex-col gap-0.5 shrink-0">
                    <button
                      onClick={() => handleMoveStep(step.id, "up")}
                      disabled={index === 0}
                      className="p-1 bg-gray-50 hover:bg-gray-100 rounded border border-gray-200 disabled:opacity-30 disabled:cursor-not-allowed"
                      title="Move Up"
                    >
                      <ArrowUp className="w-3 h-3 text-gray-600" />
                    </button>
                    <button
                      onClick={() => handleMoveStep(step.id, "down")}
                      disabled={index === visibleSteps.length - 1}
                      className="p-1 bg-gray-50 hover:bg-gray-100 rounded border border-gray-200 disabled:opacity-30 disabled:cursor-not-allowed"
                      title="Move Down"
                    >
                      <ArrowDown className="w-3 h-3 text-gray-600" />
                    </button>
                  </div>

                  <div className="flex flex-col items-center gap-0.5 shrink-0">
                    <div className="w-7 h-7 rounded-full bg-[#03254c] flex items-center justify-center text-white text-[11px] font-bold">
                      {index + 1}
                    </div>
                    <StepIcon className="w-3.5 h-3.5 text-gray-400" />
                  </div>

                  {/* Step Content */}
                  <div className="flex-1">
                    {isEditing ? (
                      <EditStepForm
                        step={step}
                        onSave={(updates) => handleUpdateStep(step.id, updates)}
                        onCancel={() => setEditingStep(null)}
                      />
                    ) : (
                      <div className="min-w-0">
                        <div className="flex items-center gap-1 flex-wrap">
                          <h3 className="text-xs font-semibold text-gray-900">
                            {step.name}
                          </h3>
                          <span className="px-1.5 py-px text-[9px] font-semibold bg-gray-100 text-gray-600 rounded border border-gray-200">
                            {step.status}
                          </span>
                          {step.requiresApproval && (
                            <span className="px-1.5 py-px text-[9px] font-semibold bg-orange-50 text-orange-800 rounded border border-orange-200">
                              Approval
                            </span>
                          )}
                          {step.sendEmail && (
                            <span className="px-1.5 py-px text-[9px] font-semibold bg-green-50 text-green-800 rounded border border-green-200 inline-flex items-center gap-0.5">
                              <Mail className="w-2.5 h-2.5" /> Email
                            </span>
                          )}
                          {step.officialRole && (
                            <span className="px-1.5 py-px text-[9px] font-semibold bg-violet-50 text-violet-800 rounded border border-violet-200">
                              {step.officialRole}
                            </span>
                          )}
                        </div>
                        {step.description ? (
                          <p className="text-[11px] text-gray-500 mt-0.5 leading-snug">
                            {step.description}
                          </p>
                        ) : null}

                        {step.requiresApproval && (
                          <div className="mt-2 p-2 bg-slate-50 rounded-md border border-slate-200/80">
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wide flex items-center gap-1">
                                <Users className="w-3 h-3" /> Approvers
                              </span>
                              <button
                                onClick={() => setShowAssignModal(step.id)}
                                className="px-2 py-0.5 text-[10px] bg-[#03254c] text-white rounded-md hover:opacity-90 font-semibold inline-flex items-center gap-1"
                              >
                                <UserCheck className="w-3 h-3" />
                                Assign
                              </button>
                            </div>
                            {step.assignedUsers &&
                            step.assignedUsers.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {step.assignedUsers.map((userId) => {
                                  const user = users.find(
                                    (u) => u._id === userId || u.id === userId,
                                  );
                                  return user ? (
                                    <span
                                      key={userId}
                                      className="inline-flex items-center gap-1 px-1.5 py-px bg-white text-slate-800 rounded border border-slate-200 text-[10px] font-medium"
                                    >
                                      <span className="w-4 h-4 bg-[#03254c] rounded-full flex items-center justify-center text-white text-[8px] font-bold">
                                        {user.firstName?.charAt(0) ||
                                          user.email?.charAt(0)}
                                      </span>
                                      {user.firstName} {user.lastName}
                                    </span>
                                  ) : null;
                                })}
                              </div>
                            ) : (
                              <p className="text-[10px] text-gray-400 italic">No approvers assigned</p>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Edit/Delete Actions */}
                  {!isEditing && (
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        onClick={() => setEditingStep(step.id)}
                        className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-md"
                        title="Edit"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleDeleteStep(step.id)}
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded-md"
                        title="Delete"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {visibleSteps.length === 0 && (
            <div className="text-center py-6 text-gray-500">
              <GitBranch className="w-8 h-8 mx-auto mb-2 opacity-30" />
              <p className="text-[11px]">No extra approval steps</p>
              <button
                onClick={() => setShowAddStep(true)}
                className="mt-2 text-[11px] font-semibold text-[#03254c] hover:underline"
              >
                Add a step
              </button>
            </div>
          )}
        </div>
      </div>
      )}

      {/* Releasing team */}
      <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
        <div className="px-2.5 py-1.5 border-b border-gray-100 bg-gray-50 flex items-center gap-1.5">
          <Shield className="w-3.5 h-3.5 text-[#03254c] shrink-0" />
          <div className="min-w-0">
            <h2 className="text-[10px] font-bold text-gray-700 uppercase tracking-wide leading-none">
              Releasing team
              <span className="font-semibold normal-case tracking-normal text-gray-500">
                {" "}
                ({selectedCertificate === MASTER_WORKFLOW_ID ? "unified" : "exclusive"})
              </span>
            </h2>
            <p className="text-[9px] text-gray-400 mt-0.5 leading-snug">
              Final print and release for{" "}
              {selectedCertificate === MASTER_WORKFLOW_ID
                ? "unified"
                : selectedCertificate === "first_time_job_seeker"
                  ? "first time job seeker"
                  : selectedCertificate === "business_closure"
                    ? "business closure"
                    : selectedCertificate === "libreng_gamot"
                      ? "Libreng Gamot"
                      : "business permit"}{" "}
              requests.
            </p>
          </div>
        </div>
        <div className="p-2.5">
          {(() => {
            const masterSteps = getCurrentSteps();
            const captainIndex = masterSteps.findIndex(
              (s) => s.status === "captain_approval",
            );
            const releasingStep =
              masterSteps.find(
                (s) =>
                  s.status === "oic_review" ||
                  s.name?.toLowerCase().includes("releasing"),
              ) ||
              (captainIndex !== -1 && captainIndex < masterSteps.length - 1
                ? masterSteps[captainIndex + 1]
                : null);

            return (
              <div className="flex flex-col lg:flex-row lg:items-center gap-2">
                <div className="min-w-0 lg:w-44 shrink-0">
                  <h4 className="text-[10px] font-bold text-gray-500 uppercase tracking-wide">
                    Assigned officers
                  </h4>
                </div>

                <div className="flex-1 min-w-0">
                  {releasingStep &&
                  releasingStep.assignedUsers &&
                  releasingStep.assignedUsers.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {releasingStep.assignedUsers.map((userId) => {
                        const user = users.find(
                          (u) => u._id === userId || u.id === userId,
                        );
                        return user ? (
                          <span
                            key={userId}
                            className="inline-flex items-center gap-1 px-1.5 py-px bg-sky-50 text-sky-900 rounded border border-sky-200/80 text-[10px] font-medium"
                          >
                            <span className="w-4 h-4 bg-[#03254c] rounded-full flex items-center justify-center text-white text-[8px] font-bold shrink-0">
                              {user.firstName?.charAt(0)}
                            </span>
                            {user.firstName} {user.lastName}
                          </span>
                        ) : null;
                      })}
                    </div>
                  ) : (
                    <span className="text-[10px] text-gray-400 italic">No members assigned</span>
                  )}
                </div>

                <button
                  onClick={() =>
                    setShowAssignModal({
                      certId: selectedCertificate,
                      stepId: releasingStep?.id || "new_releasing",
                    })
                  }
                  className="w-full lg:w-auto shrink-0 px-2.5 py-1.5 bg-[#03254c] text-white rounded-md text-[11px] font-semibold hover:opacity-90 transition-opacity"
                >
                  Assign members
                </button>
              </div>
            );
          })()}
        </div>
      </div>

      <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
        <div className="px-2.5 py-1.5 border-b border-gray-100 bg-gray-50">
          <h3 className="text-[10px] font-bold text-gray-700 uppercase tracking-wide">
            Flow preview
          </h3>
        </div>
        <div className="p-2.5 flex items-center gap-1 overflow-x-auto">
          {previewSteps.map((step, index) => {
            const StepIcon = getIcon(step.icon);
            return (
              <div key={step.id} className="flex items-center shrink-0">
                <div className="flex flex-col items-center min-w-[72px] max-w-[88px]">
                  <div
                    className={`w-7 h-7 rounded-full flex items-center justify-center ${step.requiresApproval ? "bg-orange-50 border border-orange-200" : "bg-slate-100 border border-slate-200"}`}
                  >
                    <StepIcon
                      className={`w-3.5 h-3.5 ${step.requiresApproval ? "text-orange-600" : "text-[#03254c]"}`}
                    />
                  </div>
                  <p className="text-[9px] font-semibold text-gray-700 mt-1 text-center leading-tight line-clamp-2">
                    {step.name}
                  </p>
                </div>
                {index < previewSteps.length - 1 && (
                  <ChevronRight className="w-3.5 h-3.5 text-gray-300 mx-0.5 shrink-0" />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {selectedCertificate === "libreng_gamot" && (
        <div className="bg-white rounded-lg border border-emerald-200 overflow-hidden">
          <div className="px-3 py-2 border-b border-emerald-100 bg-emerald-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Pill className="w-3.5 h-3.5 text-emerald-700" />
              <div>
                <h3 className="text-[11px] font-bold text-emerald-950 uppercase tracking-wide">
                  Libreng Gamot Medicine Dropdown List ({librengGamotMedicines.length})
                </h3>
                <p className="text-[9px] text-emerald-800/80">
                  These medicines appear in the Medicine 1–5 dropdowns on the citizen portal.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => saveLibrengGamotSettings(DEFAULT_LIBRENG_GAMOT_MEDICINES)}
                disabled={savingMedicines}
                className="px-2 py-1 rounded border border-emerald-200 bg-white text-emerald-800 text-[10px] font-semibold hover:bg-emerald-50 disabled:opacity-50"
              >
                Reset Default
              </button>
              <button
                type="button"
                onClick={() => saveLibrengGamotSettings(librengGamotMedicines)}
                disabled={savingMedicines}
                className="px-2.5 py-1 rounded bg-emerald-700 text-white text-[10px] font-semibold hover:bg-emerald-800 disabled:opacity-50 flex items-center gap-1"
              >
                <Save className="w-3 h-3" />
                {savingMedicines ? "Saving..." : "Save Medicine List"}
              </button>
            </div>
          </div>
          <div className="p-3 space-y-2.5">
            <div className="flex gap-2">
              <input
                type="text"
                value={newMedicineName}
                onChange={(e) => setNewMedicineName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    const trimmed = newMedicineName.trim();
                    if (trimmed && !librengGamotMedicines.includes(trimmed)) {
                      setLibrengGamotMedicines((prev) => [...prev, trimmed]);
                      setNewMedicineName("");
                    }
                  }
                }}
                placeholder="Add medicine name (e.g., Cetirizine 10mg Tablet)..."
                className="flex-1 px-2.5 py-1.5 text-xs border border-gray-300 rounded-md focus:outline-none focus:ring-1 focus:ring-emerald-500"
              />
              <button
                type="button"
                onClick={() => {
                  const trimmed = newMedicineName.trim();
                  if (!trimmed) return;
                  if (!librengGamotMedicines.includes(trimmed)) {
                    setLibrengGamotMedicines((prev) => [...prev, trimmed]);
                  }
                  setNewMedicineName("");
                }}
                className="px-3 py-1.5 bg-emerald-700 text-white rounded-md text-xs font-semibold hover:bg-emerald-800 flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {librengGamotMedicines.map((med, idx) => (
                <span
                  key={`${med}-${idx}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] font-medium"
                >
                  {med}
                  <button
                    type="button"
                    onClick={() =>
                      setLibrengGamotMedicines((prev) =>
                        prev.filter((_, i) => i !== idx),
                      )
                    }
                    className="text-emerald-600 hover:text-red-600"
                    title="Remove medicine"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
        </>
      )}

      {/* Add Step Modal */}
      {showAddStep && (
        <AddStepModal
          newStep={newStep}
          setNewStep={setNewStep}
          onAdd={handleAddStep}
          onClose={() => {
            setShowAddStep(false);
            setNewStep({
              name: "",
              description: "",
              status: "",
              icon: "FileText",
              autoApprove: false,
              assignedUsers: [],
              requiresApproval: false,
              sendEmail: false,
              officialRole: "",
            });
          }}
        />
      )}

      {/* Assign Users Modal */}
      {confirmDialog && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => setConfirmDialog(null)}
          />
          <div className="relative bg-white rounded-2xl shadow-xl border border-gray-200 w-full max-w-md p-6 z-10">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-base font-bold text-gray-900">
                  {confirmDialog.title}
                </h3>
                <p className="text-sm text-gray-600 mt-1 leading-relaxed">
                  {confirmDialog.message}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 mt-6">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="px-4 py-2 text-sm font-semibold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const fn = confirmDialog.onConfirm;
                  setConfirmDialog(null);
                  fn?.();
                }}
                className="px-4 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors"
              >
                {confirmDialog.confirmLabel || "Confirm"}
              </button>
            </div>
          </div>
        </div>
      )}

      {showAssignModal && (
        <AssignUsersModal
          step={
            showAssignModal.certId
              ? (workflows[showAssignModal.certId] || []).find(
                  (s) => s.id === showAssignModal.stepId,
                )
              : getCurrentSteps().find((s) => s.id === showAssignModal)
          }
          users={users}
          onSave={(selectedUserIds) => {
            if (showAssignModal.certId) {
              if (showAssignModal.type === "review") {
                handleAssignReviewTeam(
                  showAssignModal.certId,
                  showAssignModal.stepId,
                  selectedUserIds,
                );
              } else {
                handleAssignReleasingTeam(
                  showAssignModal.certId,
                  showAssignModal.stepId,
                  selectedUserIds,
                );
              }
            } else {
              handleAssignUsers(showAssignModal, selectedUserIds);
            }
          }}
          onClose={() => setShowAssignModal(null)}
        />
      )}
    </div>
  );
}

WorkflowsPage.getLayout = (page) => <Layout>{page}</Layout>;

// Edit Step Form Component
function EditStepForm({ step, onSave, onCancel }) {
  const [form, setForm] = useState({ ...step });

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <input
          type="text"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          placeholder="Step Name"
          className="px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
        />
        <input
          type="text"
          value={form.status}
          onChange={(e) => setForm({ ...form, status: e.target.value })}
          placeholder="Status Key"
          className="px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
        />
      </div>
      <p className="text-[11px] text-gray-500 -mt-1">
        Barangay Chairman steps are saved with status key{" "}
        <span className="font-mono text-gray-700">captain_approval</span> so
        certificate queues and approvals keep working.
      </p>
      <input
        type="text"
        value={form.description}
        onChange={(e) => setForm({ ...form, description: e.target.value })}
        placeholder="Description"
        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
      />
      <div className="flex items-center gap-3 flex-wrap">
        <select
          value={form.icon}
          onChange={(e) => setForm({ ...form, icon: e.target.value })}
          className="px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
        >
          {iconOptions.map((opt) => (
            <option key={opt.name} value={opt.name}>
              {opt.name}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm bg-orange-50 px-3 py-2 rounded-lg border border-orange-200">
          <input
            type="checkbox"
            checked={form.requiresApproval}
            onChange={(e) =>
              setForm({ ...form, requiresApproval: e.target.checked })
            }
            className="w-4 h-4 text-orange-600 rounded"
          />
          <span className="text-orange-700 font-medium">Requires Approval</span>
        </label>
        <label className="flex items-center gap-2 text-sm bg-green-50 px-3 py-2 rounded-lg border border-green-200">
          <input
            type="checkbox"
            checked={form.sendEmail}
            onChange={(e) => setForm({ ...form, sendEmail: e.target.checked })}
            className="w-4 h-4 text-green-600 rounded"
          />
          <span className="text-green-700 font-medium flex items-center gap-1">
            <Mail className="w-3 h-3" /> Send Email
          </span>
        </label>
        <div className="flex flex-col gap-2 mt-2">
          <label className="text-xs font-semibold text-gray-500 uppercase">
            Designated Official Role (Optional)
          </label>
          <div className="grid grid-cols-2 gap-2">
            {[
              WORKFLOW_CHAIRMAN_OFFICIAL_ROLE,
              "Brgy. Secretary",
              "Brgy. Kagawad",
              "Brgy. Treasurer",
              "SK Chairman",
              "SK Kagawad",
              "Brgy. Admin",
              "Brgy. Clerk",
            ].map((role) => (
              <label
                key={role}
                className="flex items-center gap-2 text-sm bg-gray-50 px-3 py-2 rounded-lg border border-gray-200 cursor-pointer hover:bg-gray-100"
              >
                <input
                  type="radio"
                  name="officialRole"
                  checked={
                    form.officialRole === role ||
                    (role === WORKFLOW_CHAIRMAN_OFFICIAL_ROLE &&
                      isChairmanOfficialRole(form.officialRole))
                  }
                  onChange={() =>
                    setForm({
                      ...form,
                      officialRole:
                        role === WORKFLOW_CHAIRMAN_OFFICIAL_ROLE
                          ? WORKFLOW_CHAIRMAN_OFFICIAL_ROLE
                          : role,
                    })
                  }
                  className="w-4 h-4 text-blue-600 rounded-full focus:ring-blue-500"
                />
                <span className="text-gray-700">{role}</span>
              </label>
            ))}
            <label className="flex items-center gap-2 text-sm bg-gray-50 px-3 py-2 rounded-lg border border-gray-200 cursor-pointer hover:bg-gray-100">
              <input
                type="radio"
                name="officialRole"
                checked={!form.officialRole}
                onChange={() => setForm({ ...form, officialRole: "" })}
                className="w-4 h-4 text-gray-500 rounded-full focus:ring-gray-400"
              />
              <span className="text-gray-500 italic">None</span>
            </label>
          </div>
        </div>
      </div>
      <div className="flex gap-2">
        <button
          onClick={() => onSave(form)}
          className="flex items-center gap-1 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700"
        >
          <Save className="w-4 h-4" /> Save
        </button>
        <button
          onClick={onCancel}
          className="flex items-center gap-1 px-4 py-2 bg-gray-200 text-gray-700 rounded-lg text-sm hover:bg-gray-300"
        >
          <X className="w-4 h-4" /> Cancel
        </button>
      </div>
    </div>
  );
}

// Add Step Modal Component
function AddStepModal({ newStep, setNewStep, onAdd, onClose }) {
  useScrollLock(true);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/50" onClick={onClose} onTouchMove={(e) => e.preventDefault()}></div>
      <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-200">
          <h3 className="text-lg font-semibold text-gray-900">
            Add Workflow Step
          </h3>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Step Name *
              </label>
              <input
                type="text"
                value={newStep.name}
                onChange={(e) =>
                  setNewStep({ ...newStep, name: e.target.value })
                }
                placeholder="e.g., Document Verification"
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Status Key *
              </label>
              <input
                type="text"
                value={newStep.status}
                onChange={(e) =>
                  setNewStep({ ...newStep, status: e.target.value })
                }
                placeholder="e.g., verifying"
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Description
              </label>
              <input
                type="text"
                value={newStep.description}
                onChange={(e) =>
                  setNewStep({ ...newStep, description: e.target.value })
                }
                placeholder="Brief description of this step"
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Icon
              </label>
              <select
                value={newStep.icon}
                onChange={(e) =>
                  setNewStep({ ...newStep, icon: e.target.value })
                }
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
              >
                {iconOptions.map((opt) => (
                  <option key={opt.name} value={opt.name}>
                    {opt.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="bg-orange-50 p-3 rounded-lg border border-orange-200">
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={newStep.requiresApproval}
                  onChange={(e) =>
                    setNewStep({
                      ...newStep,
                      requiresApproval: e.target.checked,
                    })
                  }
                  className="w-4 h-4 text-orange-600 rounded"
                />
                <span className="text-orange-800 font-medium">
                  Requires user approval
                </span>
              </label>
              <p className="text-xs text-orange-600 mt-1 ml-6">
                Enable this to assign approvers to this step
              </p>
            </div>
            <div className="bg-green-50 p-3 rounded-lg border border-green-200">
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={newStep.sendEmail}
                  onChange={(e) =>
                    setNewStep({ ...newStep, sendEmail: e.target.checked })
                  }
                  className="w-4 h-4 text-green-600 rounded"
                />
                <span className="text-green-800 font-medium flex items-center gap-1">
                  <Mail className="w-4 h-4" /> Send email notification
                </span>
              </label>
              <p className="text-xs text-green-600 mt-1 ml-6">
                Notify assigned users when request reaches this step
              </p>
            </div>

            <div className="pt-2">
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Designated Official Role (Optional)
              </label>
              <div className="grid grid-cols-2 gap-2 max-h-32 overflow-y-auto p-1 border border-gray-200 rounded-lg">
                {[
                  WORKFLOW_CHAIRMAN_OFFICIAL_ROLE,
                  "Brgy. Secretary",
                  "Brgy. Kagawad",
                  "Brgy. Treasurer",
                  "SK Chairman",
                  "SK Kagawad",
                  "Brgy. Admin",
                  "Brgy. Clerk",
                ].map((role) => (
                  <label
                    key={role}
                    className="flex items-center gap-2 text-sm bg-gray-50 px-3 py-2 rounded-lg border border-gray-200 cursor-pointer hover:bg-gray-100"
                  >
                    <input
                      type="radio"
                      name="newStepOfficialRole"
                      checked={
                        newStep.officialRole === role ||
                        (role === WORKFLOW_CHAIRMAN_OFFICIAL_ROLE &&
                          isChairmanOfficialRole(newStep.officialRole))
                      }
                      onChange={() =>
                        setNewStep({
                          ...newStep,
                          officialRole:
                            role === WORKFLOW_CHAIRMAN_OFFICIAL_ROLE
                              ? WORKFLOW_CHAIRMAN_OFFICIAL_ROLE
                              : role,
                        })
                      }
                      className="w-4 h-4 text-blue-600 rounded-full focus:ring-blue-500"
                    />
                    <span className="text-gray-700">{role}</span>
                  </label>
                ))}
                <label className="flex items-center gap-2 text-sm bg-gray-50 px-3 py-2 rounded-lg border border-gray-200 cursor-pointer hover:bg-gray-100">
                  <input
                    type="radio"
                    name="newStepOfficialRole"
                    checked={!newStep.officialRole}
                    onChange={() =>
                      setNewStep({ ...newStep, officialRole: "" })
                    }
                    className="w-4 h-4 text-gray-500 rounded-full focus:ring-gray-400"
                  />
                  <span className="text-gray-500 italic">None</span>
                </label>
              </div>
              <p className="text-xs text-gray-500 mt-1">
                Select if this step requires action from a specific official.
              </p>
            </div>
          </div>
        </div>

        {/* Fixed Footer with Buttons */}
        <div className="px-6 py-4 border-t border-gray-200 bg-gray-50 rounded-b-2xl">
          <div className="flex gap-3">
            <button
              onClick={onAdd}
              disabled={!newStep.name || !newStep.status}
              className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium disabled:bg-gray-400 disabled:cursor-not-allowed"
            >
              Add Step
            </button>
            <button
              onClick={onClose}
              className="px-4 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 font-medium"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Assign Users Modal Component
function AssignUsersModal({ step, users, onSave, onClose }) {
  const [selectedUsers, setSelectedUsers] = useState(step?.assignedUsers || []);
  const [searchQuery, setSearchQuery] = useState("");

  const toggleUser = (userId) => {
    setSelectedUsers((prev) =>
      prev.includes(userId)
        ? prev.filter((id) => id !== userId)
        : [...prev, userId],
    );
  };

  // Filter users based on search query and only show active accounts
  const filteredUsers = users.filter((user) => {
    const query = searchQuery.toLowerCase();
    const isActive =
      !user.status || String(user.status).toLowerCase() === "active";
    const matchesSearch =
      user.firstName?.toLowerCase().includes(query) ||
      user.lastName?.toLowerCase().includes(query) ||
      user.email?.toLowerCase().includes(query) ||
      user.role?.toLowerCase().includes(query);
    return isActive && matchesSearch;
  });

  useScrollLock(true);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/50" onClick={onClose} onTouchMove={(e) => e.preventDefault()}></div>
      <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-md p-6 max-h-[80vh] overflow-hidden flex flex-col">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-lg font-semibold text-gray-900">
              Assign User Accounts
            </h3>
            <p className="text-xs text-gray-500">
              Only verified accounts can be assigned to Releasing Team.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1 hover:bg-gray-100 rounded-lg"
          >
            <X className="w-5 h-5 text-gray-500" />
          </button>
        </div>

        {/* Search Input */}
        <div className="relative mb-4">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by name, email, or role..."
            className="w-full px-4 py-2 pl-10 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
          <svg
            className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
            />
          </svg>
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto">
          {filteredUsers.length > 0 ? (
            <div className="space-y-2">
              {filteredUsers.map((user) => {
                // Users from API have _id (Supabase UUID), not id
                const userId = user._id || user.id;
                const isSelected = selectedUsers.includes(userId);
                return (
                  <div
                    key={userId}
                    onClick={() => toggleUser(userId)}
                    className={`flex items-center gap-3 p-3 rounded-lg cursor-pointer transition-all ${
                      isSelected
                        ? "bg-blue-50 border-2 border-blue-500"
                        : "bg-gray-50 border-2 border-transparent hover:bg-gray-100"
                    }`}
                  >
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center text-white font-medium ${
                        isSelected ? "bg-blue-600" : "bg-gray-400"
                      }`}
                    >
                      {user.firstName?.charAt(0) ||
                        user.email?.charAt(0) ||
                        "U"}
                    </div>
                    <div className="flex-1">
                      <p className="font-medium text-gray-900">
                        {user.firstName} {user.lastName}
                      </p>
                      <p className="text-sm text-gray-500">{user.email}</p>
                      <span
                        className={`inline-block mt-1 px-2 py-0.5 text-xs rounded-full ${
                          user.role === "admin"
                            ? "bg-purple-100 text-purple-700"
                            : "bg-gray-100 text-gray-600"
                        }`}
                      >
                        {user.role}
                      </span>
                    </div>
                    <div
                      className={`w-6 h-6 rounded-full border-2 flex items-center justify-center ${
                        isSelected
                          ? "border-blue-600 bg-blue-600"
                          : "border-gray-300"
                      }`}
                    >
                      {isSelected && (
                        <CheckCircle className="w-4 h-4 text-white" />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : users.length > 0 ? (
            <div className="text-center py-8 text-gray-500">
              <svg
                className="w-12 h-12 mx-auto mb-2 opacity-30"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
              <p className="font-medium">No users found</p>
              <p className="text-sm">Try a different search term</p>
            </div>
          ) : (
            <div className="text-center py-8 text-gray-500">
              <Users className="w-12 h-12 mx-auto mb-2 opacity-30" />
              <p className="font-medium">No users available</p>
              <p className="text-sm">Add users in the Employees page first</p>
            </div>
          )}
        </div>

        <div className="flex gap-3 mt-4 pt-4 border-t">
          <button
            onClick={() => onSave(selectedUsers)}
            className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium flex items-center justify-center gap-2"
          >
            <Save className="w-4 h-4" />
            Save ({selectedUsers.length} selected)
          </button>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 font-medium"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

WorkflowsPage.getLayout = (page) => (
  <Layout
    title="Workflows"
    subtitle="Certificate approval steps & team assignments"
  >
    {page}
  </Layout>
);
