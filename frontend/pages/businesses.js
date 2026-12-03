import { useEffect, useMemo, useState } from "react";
import {
  Building2,
  Search,
  Plus,
  RefreshCw,
  Download,
  AlertTriangle,
  Check,
  X,
  Trash2,
  DollarSign,
  CheckCircle2,
  FileText,
  Edit,
  Calendar,
  Upload,
} from "lucide-react";
import toast from "react-hot-toast";
import Layout from "@/components/Layout/Layout";
import Pagination from "@/components/UI/Pagination";
import Modal from "@/components/UI/Modal";
import { getAuthToken, getUserData } from "@/lib/auth";

const VIOLATION_TYPES = [
  "NO BUSINESS PERMIT",
  "LATE RENEWAL",
  "SANITATION VIOLATION",
  "NOISE / CURFEW VIOLATION",
  "ENCROACHMENT / OBSTRUCTION",
  "ORDINANCE VIOLATION",
  "OTHER",
];

function formatDateMmDdYyyy(raw) {
  if (!raw) return "—";
  const m = String(raw).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[2]}/${m[3]}/${m[1]}`;
  return String(raw);
}

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  const s = String(text || "").replace(/^\uFEFF/, "");

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(field.trim());
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell !== "")) rows.push(row);
  return rows;
}

function mapCsvToBusinesses(text) {
  const rows = parseCsvRows(text);
  if (rows.length < 2) return [];

  const norm = (h) => String(h || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");
  const headers = rows[0].map(norm);

  const findIdx = (...candidates) => {
    for (const c of candidates) {
      const idx = headers.indexOf(c);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const idxRef = findIdx("reference_no", "reference_number", "ref_no");
  const idxName = findIdx("business_name", "name");
  const idxType = findIdx("nature_of_business", "business_type", "type");
  const idxOwner = findIdx("owner_name", "owner");
  const idxContact = findIdx("contact", "contact_number", "phone");
  const idxAddress = findIdx("address", "business_address");
  const idxStatus = findIdx("business_status", "status");
  const idxPermitStatus = findIdx("permit_status");

  if (idxName === -1) return null;

  return rows.slice(1).map((cols) => ({
    reference_number: idxRef !== -1 ? cols[idxRef] || "" : "",
    business_name: cols[idxName] || "",
    business_type: idxType !== -1 ? cols[idxType] || "" : "",
    owner_name: idxOwner !== -1 ? cols[idxOwner] || "" : "",
    contact_number: idxContact !== -1 ? cols[idxContact] || "" : "",
    business_address: idxAddress !== -1 ? cols[idxAddress] || "" : "",
    status: idxStatus !== -1 ? cols[idxStatus] || "ACTIVE" : "ACTIVE",
    permit_status: idxPermitStatus !== -1 ? cols[idxPermitStatus] || "MANUAL" : "MANUAL",
  }));
}

function emptyBusinessForm() {
  return {
    business_name: "",
    business_type: "",
    owner_name: "",
    contact_number: "",
    business_address: "",
    reference_number: "",
    status: "ACTIVE",
    application_date: new Date().toISOString().split("T")[0],
    remarks: "",
  };
}

function emptyFineForm() {
  return {
    violation_type: "NO BUSINESS PERMIT",
    description: "",
    amount: "",
    date_issued: new Date().toISOString().split("T")[0],
    due_date: "",
  };
}

export default function BusinessesPage() {
  const [currentUser, setCurrentUser] = useState(null);
  const [businesses, setBusinesses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [tableMissing, setTableMissing] = useState(false);

  // Filters & Pagination
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL"); // ALL | ACTIVE | CLOSED | WITH_FINES
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 10;

  // Register / Edit Business Modal
  const [showBizModal, setShowBizModal] = useState(false);
  const [editingBiz, setEditingBiz] = useState(null);
  const [bizForm, setBizForm] = useState(emptyBusinessForm);
  const [savingBiz, setSavingBiz] = useState(false);

  // Business Detail & Fines Modal
  const [selectedBiz, setSelectedBiz] = useState(null);
  const [detailTab, setDetailTab] = useState("details"); // details | fines
  const [fines, setFines] = useState([]);
  const [loadingFines, setLoadingFines] = useState(false);

  // Issue Fine Form
  const [showFineForm, setShowFineForm] = useState(false);
  const [fineForm, setFineForm] = useState(emptyFineForm);
  const [savingFine, setSavingFine] = useState(false);

  // Mark Paid Prompt
  const [payingFine, setPayingFine] = useState(null);
  const [orNumber, setOrNumber] = useState("");
  const [markingPaid, setMarkingPaid] = useState(false);

  // Bulk Upload CSV Modal
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkRows, setBulkRows] = useState([]);
  const [bulkFileName, setBulkFileName] = useState("");
  const [uploadingBulk, setUploadingBulk] = useState(false);

  useEffect(() => {
    setCurrentUser(getUserData());
  }, []);

  const isAdmin = ["admin", "superadmin", "super_admin"].includes(
    String(currentUser?.role || "").toLowerCase(),
  );

  const fetchBusinesses = async (withSync = true) => {
    if (withSync) setSyncing(true);
    setLoading(true);
    try {
      const token = getAuthToken();
      const res = await fetch(
        `/api/businesses?sync=${withSync ? "true" : "false"}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            "x-tenant-id": currentUser?.tenant_id || "ibaoeste",
          },
        },
      );
      const data = await res.json();
      if (data.tableMissing) {
        setTableMissing(true);
        setBusinesses([]);
        return;
      }
      if (res.ok && data.success) {
        setTableMissing(false);
        const list = data.data || [];
        setBusinesses(list);
        if (selectedBiz) {
          const updated = list.find((b) => b.id === selectedBiz.id);
          if (updated) setSelectedBiz(updated);
        }
      }
    } catch (err) {
      console.error("Failed to fetch businesses:", err);
      toast.error("Failed to load businesses");
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  };

  useEffect(() => {
    if (!currentUser) return;
    fetchBusinesses(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id]);

  const fetchBusinessFines = async (businessId) => {
    if (!businessId) return;
    setLoadingFines(true);
    try {
      const token = getAuthToken();
      const res = await fetch(
        `/api/business-fines?business_id=${businessId}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            "x-tenant-id": currentUser?.tenant_id || "ibaoeste",
          },
        },
      );
      const data = await res.json();
      if (res.ok && data.success) {
        setFines(data.data || []);
      }
    } catch (err) {
      console.error("Failed to fetch fines:", err);
      toast.error("Failed to load business fines");
    } finally {
      setLoadingFines(false);
    }
  };

  const openBusinessModal = (biz, initialTab = "details") => {
    setSelectedBiz(biz);
    setDetailTab(initialTab);
    setShowFineForm(false);
    setPayingFine(null);
    setOrNumber("");
    fetchBusinessFines(biz.id);
  };

  const openCreateBizModal = () => {
    setEditingBiz(null);
    setBizForm(emptyBusinessForm());
    setShowBizModal(true);
  };

  const openEditBizModal = (biz) => {
    setEditingBiz(biz);
    setBizForm({
      business_name: biz.business_name || "",
      business_type: biz.business_type || "",
      owner_name: biz.owner_name || "",
      contact_number: biz.contact_number || "",
      business_address: biz.business_address || "",
      reference_number: biz.reference_number || "",
      status: biz.status || "ACTIVE",
      application_date:
        biz.application_date || new Date().toISOString().split("T")[0],
      remarks: biz.remarks || "",
    });
    setShowBizModal(true);
  };

  const handleSaveBusiness = async (e) => {
    e.preventDefault();
    if (!bizForm.business_name.trim()) {
      toast.error("Business name is required");
      return;
    }
    setSavingBiz(true);
    try {
      const token = getAuthToken();
      const url = editingBiz
        ? `/api/businesses/${editingBiz.id}`
        : "/api/businesses";
      const method = editingBiz ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "x-tenant-id": currentUser?.tenant_id || "ibaoeste",
        },
        body: JSON.stringify(bizForm),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        if (data.tableMissing) setTableMissing(true);
        toast.error(data.message || "Failed to save business");
        return;
      }
      toast.success(editingBiz ? "Business updated" : "Business registered");
      setShowBizModal(false);
      setEditingBiz(null);
      await fetchBusinesses(false);
    } catch (err) {
      console.error("Save business error:", err);
      toast.error("Failed to save business");
    } finally {
      setSavingBiz(false);
    }
  };

  const handleDeleteBusiness = async (biz) => {
    if (
      !window.confirm(
        `Delete business "${biz.business_name}" and all its fine records?`,
      )
    ) {
      return;
    }
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/businesses/${biz.id}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
          "x-tenant-id": currentUser?.tenant_id || "ibaoeste",
        },
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.message || "Failed to delete business");
        return;
      }
      toast.success("Business deleted");
      if (selectedBiz?.id === biz.id) setSelectedBiz(null);
      await fetchBusinesses(false);
    } catch (err) {
      console.error("Delete business error:", err);
      toast.error("Failed to delete business");
    }
  };

  const handleIssueFine = async (e) => {
    e.preventDefault();
    if (!selectedBiz?.id) return;
    if (!fineForm.amount || Number(fineForm.amount) <= 0) {
      toast.error("Enter a valid fine amount");
      return;
    }
    setSavingFine(true);
    try {
      const token = getAuthToken();
      const res = await fetch("/api/business-fines", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "x-tenant-id": currentUser?.tenant_id || "ibaoeste",
        },
        body: JSON.stringify({
          business_id: selectedBiz.id,
          ...fineForm,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.message || "Failed to issue fine");
        return;
      }
      toast.success("Unpaid fine recorded");
      setShowFineForm(false);
      setFineForm(emptyFineForm());
      await fetchBusinessFines(selectedBiz.id);
      await fetchBusinesses(false);
    } catch (err) {
      console.error("Issue fine error:", err);
      toast.error("Failed to issue fine");
    } finally {
      setSavingFine(false);
    }
  };

  const handleMarkFinePaid = async (e) => {
    e.preventDefault();
    if (!payingFine) return;
    setMarkingPaid(true);
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/business-fines/${payingFine.id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "x-tenant-id": currentUser?.tenant_id || "ibaoeste",
        },
        body: JSON.stringify({
          status: "PAID",
          or_number: orNumber,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.message || "Failed to mark fine paid");
        return;
      }
      toast.success("Fine marked as PAID");
      setPayingFine(null);
      setOrNumber("");
      await fetchBusinessFines(selectedBiz.id);
      await fetchBusinesses(false);
    } catch (err) {
      console.error("Mark paid error:", err);
      toast.error("Failed to mark fine paid");
    } finally {
      setMarkingPaid(false);
    }
  };

  const handleDeleteFine = async (fineId) => {
    if (!window.confirm("Delete this fine record?")) return;
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/business-fines/${fineId}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
          "x-tenant-id": currentUser?.tenant_id || "ibaoeste",
        },
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.message || "Failed to delete fine");
        return;
      }
      toast.success("Fine deleted");
      await fetchBusinessFines(selectedBiz.id);
      await fetchBusinesses(false);
    } catch (err) {
      console.error("Delete fine error:", err);
      toast.error("Failed to delete fine");
    }
  };

  const kpis = useMemo(() => {
    let activeBiz = 0;
    let closedBiz = 0;
    let activeFinesCount = 0;
    let activeFinesAmount = 0;
    let paidFinesAmount = 0;

    businesses.forEach((b) => {
      if (b.status === "CLOSED") closedBiz += 1;
      else activeBiz += 1;
      activeFinesCount += b.active_fines_count || 0;
      activeFinesAmount += b.active_fines_amount || 0;
      paidFinesAmount += b.paid_fines_amount || 0;
    });

    return {
      total: businesses.length,
      activeBiz,
      closedBiz,
      activeFinesCount,
      activeFinesAmount,
      paidFinesAmount,
    };
  }, [businesses]);

  const filteredBusinesses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return businesses.filter((b) => {
      if (statusFilter === "ACTIVE" && b.status !== "ACTIVE") return false;
      if (statusFilter === "CLOSED" && b.status !== "CLOSED") return false;
      if (statusFilter === "WITH_FINES" && !(b.active_fines_count > 0))
        return false;
      if (!q) return true;
      return (
        String(b.business_number || "").toLowerCase().includes(q) ||
        String(b.business_name || "").toLowerCase().includes(q) ||
        String(b.owner_name || "").toLowerCase().includes(q) ||
        String(b.business_type || "").toLowerCase().includes(q) ||
        String(b.business_address || "").toLowerCase().includes(q) ||
        String(b.reference_number || "").toLowerCase().includes(q)
      );
    });
  }, [businesses, searchQuery, statusFilter]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredBusinesses.length / ITEMS_PER_PAGE),
  );
  const safePage = Math.min(currentPage, totalPages);
  const paginatedBusinesses = useMemo(() => {
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredBusinesses.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredBusinesses, safePage]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter]);

  const activeFinesList = useMemo(
    () => fines.filter((f) => String(f.status || "").toUpperCase() === "ACTIVE"),
    [fines],
  );
  const paidFinesList = useMemo(
    () => fines.filter((f) => String(f.status || "").toUpperCase() === "PAID"),
    [fines],
  );

  const exportCsv = () => {
    const headers = [
      "Business ID",
      "Reference No.",
      "Business Name",
      "Nature of Business",
      "Owner Name",
      "Contact",
      "Address",
      "Business Status",
      "Permit Status",
      "Unpaid Fines Count",
      "Unpaid Fines Amount",
      "Paid Fines Count",
      "Paid Fines Amount",
    ];
    const escapeCsv = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [headers.join(",")];
    filteredBusinesses.forEach((b) => {
      lines.push(
        [
          b.business_number || "",
          b.reference_number || "MANUAL",
          b.business_name || "",
          b.business_type || "",
          b.owner_name || "",
          b.contact_number || "",
          b.business_address || "",
          b.status || "",
          b.permit_status || "",
          b.active_fines_count || 0,
          b.active_fines_amount || 0,
          b.paid_fines_count || 0,
          b.paid_fines_amount || 0,
        ]
          .map(escapeCsv)
          .join(","),
      );
    });
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `business-monitoring-${new Date().toISOString().split("T")[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadCsvTemplate = () => {
    const headers = [
      "Reference No.",
      "Business Name",
      "Nature of Business",
      "Owner Name",
      "Contact",
      "Address",
      "Business Status",
      "Permit Status",
    ];
    const sample = [
      "MANUAL",
      "SAMPLE SARI-SARI STORE",
      "SARI-SARI STORE",
      "JUAN DELA CRUZ",
      "09171234567",
      "PUROK 1, IBA O' ESTE, CALUMPIT, BULACAN",
      "ACTIVE",
      "MANUAL",
    ];
    const escapeCsv = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = [headers.join(","), sample.map(escapeCsv).join(",")].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "business-registration-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleBulkFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBulkFileName(file.name);
    const reader = new FileReader();
    reader.onload = (ev) => {
      const parsed = mapCsvToBusinesses(ev.target?.result || "");
      if (parsed === null) {
        toast.error('CSV must include a "Business Name" column');
        setBulkRows([]);
        return;
      }
      const valid = parsed.filter((r) => String(r.business_name || "").trim());
      if (valid.length === 0) {
        toast.error("No valid business rows found in CSV");
      }
      setBulkRows(valid);
    };
    reader.readAsText(file);
  };

  const handleBulkUpload = async () => {
    if (bulkRows.length === 0 || uploadingBulk) return;
    setUploadingBulk(true);
    try {
      const token = getAuthToken();
      const res = await fetch("/api/businesses/bulk", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "x-tenant-id": currentUser?.tenant_id || "ibaoeste",
        },
        body: JSON.stringify({ businesses: bulkRows }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.message || "Bulk upload failed");
        return;
      }
      toast.success(data.message || `Uploaded ${data.inserted} businesses`);
      setShowBulkModal(false);
      setBulkRows([]);
      setBulkFileName("");
      await fetchBusinesses(false);
    } catch (err) {
      console.error("Bulk upload error:", err);
      toast.error("Failed to bulk upload businesses");
    } finally {
      setUploadingBulk(false);
    }
  };

  return (
    <>
      <div className="space-y-4">
        {tableMissing && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900 space-y-1">
              <p className="font-bold uppercase">Database Setup Required</p>
              <p>
                Run{" "}
                <code className="font-mono font-bold bg-amber-100 px-1.5 py-0.5 rounded">
                  backend/ADD_BUSINESS_MONITORING.sql
                </code>{" "}
                in your Supabase SQL Editor to enable Business Monitoring and Unpaid/Paid Fines tracking.
              </p>
            </div>
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-sm">
            <p className="text-[10px] font-bold uppercase text-slate-400">
              Total Businesses
            </p>
            <p className="text-xl font-bold text-slate-900 mt-1">{kpis.total}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-sm">
            <p className="text-[10px] font-bold uppercase text-emerald-600">
              Active
            </p>
            <p className="text-xl font-bold text-emerald-700 mt-1">
              {kpis.activeBiz}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-sm">
            <p className="text-[10px] font-bold uppercase text-slate-500">
              Closed
            </p>
            <p className="text-xl font-bold text-slate-700 mt-1">
              {kpis.closedBiz}
            </p>
          </div>
          <div className="bg-white border border-rose-200 rounded-xl p-3.5 shadow-sm">
            <p className="text-[10px] font-bold uppercase text-rose-600">
              Unpaid Fines ({kpis.activeFinesCount})
            </p>
            <p className="text-xl font-bold text-rose-700 mt-1">
              ₱
              {kpis.activeFinesAmount.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </p>
          </div>
          <div className="bg-white border border-emerald-200 rounded-xl p-3.5 shadow-sm">
            <p className="text-[10px] font-bold uppercase text-emerald-700">
              Paid Fines Collected
            </p>
            <p className="text-xl font-bold text-emerald-800 mt-1">
              ₱
              {kpis.paidFinesAmount.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </p>
          </div>
        </div>

        {/* Controls Bar */}
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search business, owner, address, BP ref..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
            </div>
            <div className="inline-flex bg-slate-100 rounded-lg p-0.5">
              {[
                { key: "ALL", label: "All" },
                { key: "ACTIVE", label: "Active" },
                { key: "CLOSED", label: "Closed" },
                { key: "WITH_FINES", label: "With Unpaid Fines" },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`px-2.5 py-1.5 rounded-md text-[11px] font-bold transition-colors ${
                    statusFilter === tab.key
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={syncing}
              onClick={() => void fetchBusinesses(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`}
              />
              <span>{syncing ? "Syncing…" : "Sync Permits"}</span>
            </button>
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0F2A4A] hover:bg-[#173a63] text-white text-xs font-bold"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setBulkRows([]);
                setBulkFileName("");
                setShowBulkModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-600 bg-white hover:bg-emerald-50 text-emerald-700 text-xs font-bold"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Bulk Upload</span>
            </button>
            <button
              type="button"
              onClick={openCreateBizModal}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Register Business</span>
            </button>
          </div>
        </div>

        {/* Businesses Table */}
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                  <th className="px-3 py-2.5">Business ID</th>
                  <th className="px-3 py-2.5">Business Name &amp; Type</th>
                  <th className="px-3 py-2.5">Owner &amp; Address</th>
                  <th className="px-3 py-2.5">Permit Ref / Status</th>
                  <th className="px-3 py-2.5">Business Status</th>
                  <th className="px-3 py-2.5">Unpaid Fines</th>
                  <th className="px-3 py-2.5">Paid Fines</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="px-3 py-8 text-center text-slate-400">
                      Loading businesses…
                    </td>
                  </tr>
                ) : paginatedBusinesses.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-3 py-8 text-center text-slate-400">
                      No businesses found.
                    </td>
                  </tr>
                ) : (
                  paginatedBusinesses.map((biz) => (
                    <tr
                      key={biz.id}
                      onClick={() => openBusinessModal(biz, "details")}
                      className="hover:bg-slate-50/80 cursor-pointer"
                    >
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className="font-mono text-[11px] font-bold text-[#0F2A4A] bg-slate-100 px-2 py-0.5 rounded">
                          {biz.business_number || "—"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-bold text-slate-900 uppercase">
                          {biz.business_name}
                        </p>
                        {biz.business_type && (
                          <p className="text-[10px] text-slate-500 uppercase">
                            {biz.business_type}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-semibold text-slate-800 uppercase">
                          {biz.owner_name || "—"}
                        </p>
                        <p className="text-[10px] text-slate-500 uppercase line-clamp-1">
                          {biz.business_address || "—"}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-mono text-[11px] font-bold text-slate-700">
                          {biz.reference_number || "MANUAL"}
                        </p>
                        {biz.permit_status && (
                          <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[9px] font-bold uppercase">
                            {biz.permit_status.replace(/_/g, " ")}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            biz.status === "CLOSED"
                              ? "bg-slate-200 text-slate-700"
                              : biz.status === "SUSPENDED"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {biz.status || "ACTIVE"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        {biz.active_fines_count > 0 ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[11px] font-bold">
                            {biz.active_fines_count} · ₱
                            {Number(biz.active_fines_amount).toLocaleString(
                              undefined,
                              {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              },
                            )}
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400">None</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {biz.paid_fines_count > 0 ? (
                          <span className="text-[11px] font-bold text-emerald-700">
                            {biz.paid_fines_count} · ₱
                            {Number(biz.paid_fines_amount).toLocaleString(
                              undefined,
                              {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              },
                            )}
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400">—</span>
                        )}
                      </td>
                      <td
                        className="px-3 py-2.5 text-right space-x-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => openBusinessModal(biz, "fines")}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold"
                        >
                          <DollarSign className="w-3 h-3" />
                          <span>Fines</span>
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteBusiness(biz)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors align-middle"
                            title="Delete business (Admin only)"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <Pagination
            currentPage={safePage}
            totalPages={totalPages}
            onPageChange={setCurrentPage}
            totalItems={filteredBusinesses.length}
            itemsPerPage={ITEMS_PER_PAGE}
          />
        </div>
      </div>

      {/* Business Details & Fines Side-Slide */}
      <Modal
        isOpen={Boolean(selectedBiz)}
        onClose={() => setSelectedBiz(null)}
        title={selectedBiz?.business_name || "Business Details"}
        size="md"
        presentation="side-slide"
      >
        {selectedBiz && (
          <div className="space-y-4">
            <p className="text-[11px] font-semibold text-slate-500 uppercase -mt-2">
              {selectedBiz.owner_name || "—"} ·{" "}
              {selectedBiz.reference_number || "MANUAL"}
            </p>

            {/* Tabs */}
            <div className="flex items-center gap-2 border-b border-slate-200">
              <button
                type="button"
                onClick={() => setDetailTab("details")}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold border-b-2 transition-colors ${
                  detailTab === "details"
                    ? "border-[#0F2A4A] text-[#0F2A4A]"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>Business Details</span>
              </button>
              <button
                type="button"
                onClick={() => setDetailTab("fines")}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold border-b-2 transition-colors ${
                  detailTab === "fines"
                    ? "border-rose-600 text-rose-700"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <DollarSign className="w-3.5 h-3.5" />
                <span>
                  Fines &amp; Violations ({activeFinesList.length} Unpaid ·{" "}
                  {paidFinesList.length} Paid)
                </span>
              </button>
            </div>

            <div className="space-y-4">
              {detailTab === "details" ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/60">
                      <p className="text-[10px] font-bold uppercase text-slate-400">
                        Business Name
                      </p>
                      <p className="font-bold text-slate-900 uppercase mt-0.5">
                        {selectedBiz.business_name}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/60">
                      <p className="text-[10px] font-bold uppercase text-slate-400">
                        Nature of Business
                      </p>
                      <p className="font-semibold text-slate-800 uppercase mt-0.5">
                        {selectedBiz.business_type || "—"}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/60">
                      <p className="text-[10px] font-bold uppercase text-slate-400">
                        Owner Name
                      </p>
                      <p className="font-semibold text-slate-800 uppercase mt-0.5">
                        {selectedBiz.owner_name || "—"}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/60">
                      <p className="text-[10px] font-bold uppercase text-slate-400">
                        Contact Number
                      </p>
                      <p className="font-semibold text-slate-800 uppercase mt-0.5">
                        {selectedBiz.contact_number || "—"}
                      </p>
                    </div>
                    <div className="sm:col-span-2 p-3 rounded-xl border border-slate-200 bg-slate-50/60">
                      <p className="text-[10px] font-bold uppercase text-slate-400">
                        Business Address
                      </p>
                      <p className="font-semibold text-slate-800 uppercase mt-0.5">
                        {selectedBiz.business_address || "—"}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/60">
                      <p className="text-[10px] font-bold uppercase text-slate-400">
                        Permit Reference &amp; Status
                      </p>
                      <p className="font-mono font-bold text-slate-800 mt-0.5">
                        {selectedBiz.reference_number || "MANUAL"}{" "}
                        {selectedBiz.permit_status
                          ? `(${selectedBiz.permit_status.replace(/_/g, " ")})`
                          : ""}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/60">
                      <p className="text-[10px] font-bold uppercase text-slate-400">
                        Business Status
                      </p>
                      <p className="font-bold text-slate-900 uppercase mt-0.5">
                        {selectedBiz.status || "ACTIVE"}
                      </p>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => openEditBizModal(selectedBiz)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold"
                    >
                      <Edit className="w-3.5 h-3.5" />
                      <span>Edit Business</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold uppercase text-slate-700">
                      Violation &amp; Fines Ledger
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowFineForm((v) => !v)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{showFineForm ? "Close" : "Issue Fine"}</span>
                    </button>
                  </div>

                  {showFineForm && (
                    <form
                      onSubmit={handleIssueFine}
                      className="p-3.5 rounded-xl border border-rose-200 bg-rose-50/50 space-y-3"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                            Violation Type *
                          </label>
                          <select
                            value={fineForm.violation_type}
                            onChange={(e) =>
                              setFineForm((f) => ({
                                ...f,
                                violation_type: e.target.value,
                              }))
                            }
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-semibold uppercase"
                          >
                            {VIOLATION_TYPES.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                            Fine Amount (₱) *
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            required
                            value={fineForm.amount}
                            onChange={(e) =>
                              setFineForm((f) => ({ ...f, amount: e.target.value }))
                            }
                            placeholder="500.00"
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                            Date Issued *
                          </label>
                          <input
                            type="date"
                            required
                            value={fineForm.date_issued}
                            onChange={(e) =>
                              setFineForm((f) => ({
                                ...f,
                                date_issued: e.target.value,
                              }))
                            }
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                            Violation Details / Notes
                          </label>
                          <input
                            type="text"
                            value={fineForm.description}
                            onChange={(e) =>
                              setFineForm((f) => ({
                                ...f,
                                description: e.target.value.toUpperCase(),
                              }))
                            }
                            placeholder="OPTIONAL DETAILS"
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg uppercase"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                            Due Date
                          </label>
                          <input
                            type="date"
                            value={fineForm.due_date}
                            onChange={(e) =>
                              setFineForm((f) => ({
                                ...f,
                                due_date: e.target.value,
                              }))
                            }
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowFineForm(false)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={savingFine}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{savingFine ? "Saving…" : "Issue Unpaid Fine"}</span>
                        </button>
                      </div>
                    </form>
                  )}

                  {payingFine && (
                    <form
                      onSubmit={handleMarkFinePaid}
                      className="p-3.5 rounded-xl border border-emerald-300 bg-emerald-50 space-y-2.5"
                    >
                      <p className="text-xs font-bold text-emerald-900 uppercase">
                        Mark Fine as Paid: {payingFine.violation_type} (₱
                        {Number(payingFine.amount).toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                        )
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={orNumber}
                          onChange={(e) =>
                            setOrNumber(e.target.value.toUpperCase())
                          }
                          placeholder="OFFICIAL RECEIPT (OR) NO. (OPTIONAL)"
                          className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-white border border-emerald-200 rounded-lg uppercase font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => setPayingFine(null)}
                          className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-white text-xs font-semibold text-slate-600"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={markingPaid}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{markingPaid ? "Saving…" : "Confirm Payment"}</span>
                        </button>
                      </div>
                    </form>
                  )}

                  {loadingFines ? (
                    <p className="text-xs text-slate-400 py-4 text-center">
                      Loading fines…
                    </p>
                  ) : (
                    <>
                      {/* Unpaid Fines */}
                      <div className="space-y-2">
                        <h4 className="text-[11px] font-bold uppercase text-rose-700">
                          Unpaid Fines ({activeFinesList.length})
                        </h4>
                        {activeFinesList.length === 0 ? (
                          <p className="text-xs text-slate-400 py-2">
                            No unpaid fines.
                          </p>
                        ) : (
                          activeFinesList.map((f) => (
                            <div
                              key={f.id}
                              className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-rose-200 bg-rose-50/40"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold uppercase">
                                    {f.violation_type}
                                  </span>
                                  <span className="text-xs font-bold text-rose-700">
                                    ₱
                                    {Number(f.amount).toLocaleString(undefined, {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })}
                                  </span>
                                </div>
                                {f.description && (
                                  <p className="text-[11px] text-slate-700 uppercase mt-1">
                                    {f.description}
                                  </p>
                                )}
                                <p className="text-[10px] text-slate-500 mt-0.5 inline-flex items-center gap-2">
                                  <span className="inline-flex items-center gap-1">
                                    <Calendar className="w-3 h-3" />
                                    Issued: {formatDateMmDdYyyy(f.date_issued)}
                                  </span>
                                  {f.due_date && (
                                    <span>
                                      · Due: {formatDateMmDdYyyy(f.due_date)}
                                    </span>
                                  )}
                                </p>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPayingFine(f);
                                    setOrNumber("");
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Mark Paid</span>
                                </button>
                                {isAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteFine(f.id)}
                                    className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                                    title="Delete fine (Admin only)"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          ))
                        )}
                      </div>

                      {/* Paid Fines */}
                      <div className="space-y-2 pt-2 border-t border-slate-100">
                        <h4 className="text-[11px] font-bold uppercase text-emerald-700">
                          Paid Fines History ({paidFinesList.length})
                        </h4>
                        {paidFinesList.length === 0 ? (
                          <p className="text-xs text-slate-400 py-2">
                            No paid fines recorded yet.
                          </p>
                        ) : (
                          paidFinesList.map((f) => {
                            const collector = f.collected_by_user
                              ? `${f.collected_by_user.first_name || ""} ${f.collected_by_user.last_name || ""}`.trim() ||
                                f.collected_by_user.email
                              : null;
                            return (
                              <div
                                key={f.id}
                                className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-emerald-200 bg-emerald-50/40"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold uppercase">
                                      PAID
                                    </span>
                                    <span className="text-xs font-bold text-slate-900 uppercase">
                                      {f.violation_type}
                                    </span>
                                    <span className="text-xs font-bold text-emerald-700">
                                      ₱
                                      {Number(f.amount).toLocaleString(
                                        undefined,
                                        {
                                          minimumFractionDigits: 2,
                                          maximumFractionDigits: 2,
                                        },
                                      )}
                                    </span>
                                  </div>
                                  <p className="text-[10px] text-slate-500 mt-0.5">
                                    Paid: {formatDateMmDdYyyy(f.paid_at || f.updated_at)}
                                    {f.or_number ? ` · OR#: ${f.or_number}` : ""}
                                    {collector ? ` · BY: ${collector.toUpperCase()}` : ""}
                                  </p>
                                </div>
                                {isAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteFine(f.id)}
                                    className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                                    title="Delete fine (Admin only)"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Register / Edit Business Side-Slide */}
      <Modal
        isOpen={showBizModal}
        onClose={() => setShowBizModal(false)}
        title={editingBiz ? "Edit Business" : "Register Business"}
        size="md"
        presentation="side-slide"
        zIndexClass="z-[60]"
      >
        <form onSubmit={handleSaveBusiness} className="space-y-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Business Name *
                </label>
                <input
                  type="text"
                  required
                  value={bizForm.business_name}
                  onChange={(e) =>
                    setBizForm((f) => ({
                      ...f,
                      business_name: e.target.value.toUpperCase(),
                    }))
                  }
                  placeholder="E.G. JUAN SARI-SARI STORE"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg uppercase"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Nature of Business
                  </label>
                  <input
                    type="text"
                    value={bizForm.business_type}
                    onChange={(e) =>
                      setBizForm((f) => ({
                        ...f,
                        business_type: e.target.value.toUpperCase(),
                      }))
                    }
                    placeholder="E.G. RETAIL / EATERY"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg uppercase"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Status
                  </label>
                  <select
                    value={bizForm.status}
                    onChange={(e) =>
                      setBizForm((f) => ({ ...f, status: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-semibold uppercase"
                  >
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="CLOSED">CLOSED</option>
                    <option value="SUSPENDED">SUSPENDED</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Owner Name
                  </label>
                  <input
                    type="text"
                    value={bizForm.owner_name}
                    onChange={(e) =>
                      setBizForm((f) => ({
                        ...f,
                        owner_name: e.target.value.toUpperCase(),
                      }))
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg uppercase"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Contact Number
                  </label>
                  <input
                    type="text"
                    value={bizForm.contact_number}
                    onChange={(e) =>
                      setBizForm((f) => ({
                        ...f,
                        contact_number: e.target.value.toUpperCase(),
                      }))
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg uppercase"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Business Address
                </label>
                <input
                  type="text"
                  value={bizForm.business_address}
                  onChange={(e) =>
                    setBizForm((f) => ({
                      ...f,
                      business_address: e.target.value.toUpperCase(),
                    }))
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg uppercase"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowBizModal(false)}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingBiz}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{savingBiz ? "Saving…" : "Save Business"}</span>
                </button>
              </div>
            </form>
      </Modal>

      {/* Bulk Upload Businesses Side-Slide */}
      <Modal
        isOpen={showBulkModal}
        onClose={() => setShowBulkModal(false)}
        title="Bulk Upload Businesses (CSV)"
        size="md"
        presentation="side-slide"
      >
        <div className="space-y-4">
          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
            <p className="text-xs font-bold text-slate-800 uppercase">
              Uses Existing Export CSV Format
            </p>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              Columns: <span className="font-mono font-semibold">Reference No., Business Name, Nature of Business, Owner Name, Contact, Address, Business Status, Permit Status</span>. Duplicate businesses are skipped automatically.
            </p>
            <button
              type="button"
              onClick={downloadCsvTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Sample CSV</span>
            </button>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1.5">
              Select CSV File *
            </label>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={handleBulkFileChange}
              className="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3.5 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-emerald-50 file:text-emerald-700 hover:file:bg-emerald-100 border border-slate-200 rounded-xl p-1.5 bg-white"
            />
            {bulkFileName && (
              <p className="text-[11px] text-slate-500 mt-1">
                Selected: <span className="font-semibold">{bulkFileName}</span> ({bulkRows.length} valid row{bulkRows.length === 1 ? "" : "s"})
              </p>
            )}
          </div>

          {bulkRows.length > 0 && (
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-600">
                Preview ({bulkRows.length} rows)
              </div>
              <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                {bulkRows.slice(0, 50).map((r, idx) => (
                  <div key={idx} className="px-3 py-2 text-xs">
                    <p className="font-bold text-slate-900 uppercase">{r.business_name}</p>
                    <p className="text-[10px] text-slate-500 uppercase">
                      {r.business_type || "—"} · {r.owner_name || "—"} · {r.status || "ACTIVE"}
                    </p>
                  </div>
                ))}
                {bulkRows.length > 50 && (
                  <p className="px-3 py-2 text-[11px] text-slate-400 text-center">
                    +{bulkRows.length - 50} more rows…
                  </p>
                )}
              </div>
            </div>
          )}

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowBulkModal(false)}
              className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={bulkRows.length === 0 || uploadingBulk}
              onClick={() => void handleBulkUpload()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{uploadingBulk ? "Uploading…" : `Upload ${bulkRows.length || ""} Businesses`}</span>
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}

BusinessesPage.getLayout = (page) => (
  <Layout
    title="Business Monitoring"
    subtitle="Track all businesses from permits and manage unpaid & paid fines"
  >
    {page}
  </Layout>
);
