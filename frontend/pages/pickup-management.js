import { useState, useEffect } from 'react';
import { useRouter } from 'next/router';
import dynamic from 'next/dynamic';
import { toast } from 'react-hot-toast';
import Layout from '@/components/Layout/Layout';
import Pagination from '@/components/UI/Pagination';
import {
  ftjsQueryToPreviewTab,
  businessPermitQueryToPreviewTab,
} from '@/lib/certificateApi';
import {
  FileCheck, Search, Eye, Calendar, User, Phone, MapPin,
  Shield, Clock, CheckCircle, AlertTriangle, QrCode,
  ExternalLink, RefreshCw, Package, History, XCircle, X, ChevronDown, ShieldCheck, Heart, FileText, Skull, Activity, Mail, Edit, Save
} from 'lucide-react';
import { getAuthToken, getUserData } from '@/lib/auth';
import useScrollLock from '@/lib/useScrollLock';
import { DEFAULT_LIBRENG_GAMOT_MEDICINES } from '@/lib/librengGamotConfig';

// API Configuration
const API_URL = '/api';

const CertificatePreviewModal = dynamic(
  () =>
    import('./requests').then((mod) => mod.CertificatePreviewModal),
  {
    ssr: false,
    loading: () => (
      <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40">
        <div className="w-9 h-9 border-2 border-white/30 border-t-white rounded-full animate-spin" />
      </div>
    ),
  },
);

export default function PickupManagementPage() {
  const router = useRouter();
  const [certificates, setCertificates] = useState([]);
  const [workflows, setWorkflows] = useState({});
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('ready');
  const [selectedCertificate, setSelectedCertificate] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [confirmingCertificate, setConfirmingCertificate] = useState(null);
  const [confirmingPickup, setConfirmingPickup] = useState(false);
  const [pickupName, setPickupName] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [previewCertificate, setPreviewCertificate] = useState(null);
  const [previewFtjsTab, setPreviewFtjsTab] = useState(null);
  const [previewBpTab, setPreviewBpTab] = useState(null);

  const handleManualRelease = async (certificateId, pickedUpBy) => {
    if (!pickedUpBy?.trim()) {
      toast.error('Please enter the name of the person picking up the certificate');
      return;
    }

    setConfirmingPickup(true);
    try {
      const token = getAuthToken();
      // Using the standard status update endpoint for manual release
      const response = await fetch(`${API_URL}/certificates/${certificateId}/status`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          status: 'released',
          action: 'pickup',
          comments: `Manually released to: ${pickedUpBy}`
        })
      });

      const data = await response.json();
      if (data.success) {
        setIsConfirmModalOpen(false);
        const refNum = confirmingCertificate?.reference_number;
        setConfirmingCertificate(null);
        setPickupName('');
        setSelectedCertificate(null);
        handleRefresh();

        // Custom enhanced notification box
        toast.success(`Success! Certificate ${refNum || ''} has been marked as picked up.`, {
          duration: 5000,
          style: {
            minWidth: '350px',
            padding: '20px',
            borderRadius: '16px',
            background: '#FFFFFF',
            color: '#1F2937',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
            borderLeft: '6px solid #10B981',
            fontWeight: '600'
          },
        });
      } else {
        toast.error(data.message || 'Failed to update status');
      }
    } catch (error) {
      console.error('Error:', error);
      toast.error('Failed to process pickup. Please try again.');
    } finally {
      setConfirmingPickup(false);
    }
  };

  useEffect(() => {
    const user = getUserData();
    setCurrentUser(user);
    fetchCertificates({ showLoading: true });
    fetchWorkflows();
  }, []);

  const fetchWorkflows = async () => {
    try {
      const token = getAuthToken();
      const wfRes = await fetch(`${API_URL}/workflows`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!wfRes.ok) return;
      const wfData = await wfRes.json().catch(() => ({}));
      if (wfData.success && wfData.data) {
        setWorkflows(wfData.data);
      }
    } catch (error) {
      console.warn("Workflow config load skipped:", error);
    }
  };

  const fetchCertificates = async ({ showLoading = false } = {}) => {
    if (showLoading) setLoading(true);
    try {
      const token = getAuthToken();
      const certRes = await fetch(
        `${API_URL}/certificates?view=list&pickup=1`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      const data = await certRes.json();
      if (data.success) {
        setCertificates(data.certificates || []);
      }
    } catch (error) {
      console.error("Error fetching certificates:", error);
    } finally {
      if (showLoading) setLoading(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await fetchCertificates({ showLoading: false });
    setRefreshing(false);
  };

  const getStatusColor = (status) => {
    const colors = {
      'pending': 'bg-yellow-50 text-yellow-700 border-yellow-100',
      'submitted': 'bg-blue-50 text-blue-700 border-blue-100',
      'under_review': 'bg-indigo-50 text-indigo-700 border-indigo-100',
      'processing': 'bg-indigo-50 text-indigo-700 border-indigo-100',
      'staff_review': 'bg-blue-50 text-blue-700 border-blue-100',
      'secretary_approval': 'bg-purple-50 text-purple-700 border-purple-100',
      'captain_approval': 'bg-indigo-50 text-indigo-700 border-indigo-100',
      'oic_review': 'bg-blue-50 text-blue-700 border-blue-100',
      'ready_for_pickup': 'bg-emerald-50 text-emerald-700 border-emerald-100',
      'ready': 'bg-emerald-50 text-emerald-700 border-emerald-100',
      'released': 'bg-gray-50 text-gray-700 border-gray-100',
      'rejected': 'bg-red-50 text-red-700 border-red-100',
      'returned': 'bg-amber-50 text-amber-700 border-amber-100',
    };
    return colors[status] || 'bg-gray-100 text-gray-800 border-gray-200';
  };

  const getTypeLabel = (type) => {
    const labels = {
      'barangay_clearance': 'Barangay Clearance',
      'first_time_job_seeker': 'First Time Job Seeker',
      'certificate_of_indigency': 'Certificate of Indigency',
      'barangay_residency': 'Barangay Residency',
      'barangay_medico_legal': 'Medico-Legal Request',
      'barangay_cohabitation': 'Cohabitation Certificate',
      'barangay_death': 'Death Certification',
      'barangay_guardianship': 'Guardianship Certificate',
      'business_permit': 'Business Permit',
      'business_closure': 'Business Closure',
      'libreng_gamot': 'Libreng Gamot',
    };
    return labels[type] || type?.replace(/_/g, ' ').toUpperCase();
  };

  const getTypeColor = (type) => {
    const colors = {
      'barangay_clearance': 'bg-blue-600',
      'first_time_job_seeker': 'bg-teal-600',
      'certificate_of_indigency': 'bg-emerald-600',
      'barangay_residency': 'bg-orange-600',
      'barangay_medico_legal': 'bg-rose-600',
      'barangay_cohabitation': 'bg-pink-600',
      'barangay_death': 'bg-gray-900',
      'barangay_guardianship': 'bg-indigo-600'
    };
    return colors[type] || 'bg-blue-600';
  };

  const getPickupMethod = (cert) =>
    String(cert?.pickup_method || "pickup").toLowerCase() === "online"
      ? "online"
      : "pickup";

  const isInPersonPickup = (cert) => getPickupMethod(cert) !== "online";

  const PickupModeBadge = ({ method }) => {
    const isOnline = method === "online";
    return (
      <span
        className={`inline-flex items-center gap-1 px-1.5 py-px rounded-full text-[9px] font-bold border uppercase tracking-wide whitespace-nowrap ${
          isOnline
            ? "bg-blue-50 text-blue-800 border-blue-200"
            : "bg-slate-100 text-slate-800 border-slate-200"
        }`}
      >
        {isOnline ? (
          <Mail className="w-3 h-3 shrink-0" aria-hidden />
        ) : (
          <MapPin className="w-3 h-3 shrink-0" aria-hidden />
        )}
        {isOnline ? "Online" : "Pickup"}
      </span>
    );
  };

  const formatDate = (dateString) => {
    if (!dateString) return 'N/A';
    return new Date(dateString).toLocaleDateString('en-PH', {
      year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
    });
  };

  const openPickupVerification = (certificate) => {
    setConfirmingCertificate(certificate);
    setPickupName(certificate.full_name || certificate.applicant_name || '');
    setIsConfirmModalOpen(true);
  };

  const openCertificatePreview = (certificate, { ftjs, bp } = {}) => {
    if (!certificate?.id) return;
    setPreviewCertificate(certificate);
    setPreviewFtjsTab(ftjs ? ftjsQueryToPreviewTab(ftjs) : null);
    setPreviewBpTab(bp ? businessPermitQueryToPreviewTab(bp) : null);
  };

  const closeCertificatePreview = () => {
    setPreviewCertificate(null);
    setPreviewFtjsTab(null);
    setPreviewBpTab(null);
  };

  const isFirstTimeJobSeeker = (certificate) =>
    String(certificate?.certificate_type || "").toLowerCase() ===
    "first_time_job_seeker";

  const isBusinessPermit = (certificate) =>
    String(certificate?.certificate_type || "").toLowerCase() ===
    "business_permit";

  const BusinessPermitPdfActionButtons = ({ certificate, compact = false }) => {
    const btnClass = compact
      ? "px-1.5 py-1 bg-white border border-gray-200 hover:bg-gray-50 text-[#03254c] rounded-md text-[9px] font-semibold flex items-center gap-0.5 transition-colors whitespace-nowrap"
      : "px-2 py-1 bg-white border border-gray-200 hover:bg-gray-50 text-[#03254c] rounded-md text-[10px] font-semibold flex items-center gap-1 transition-colors whitespace-nowrap";

    return (
      <>
        <button
          type="button"
          onClick={() => openCertificatePreview(certificate, { bp: "permit" })}
          className={btnClass}
          title="Business Clearance Certificate PDF"
        >
          <FileText className={compact ? "w-3 h-3 shrink-0" : "w-3.5 h-3.5 shrink-0"} />
          {compact ? "Clearance" : "PDF Clearance"}
        </button>
        <button
          type="button"
          onClick={() =>
            openCertificatePreview(certificate, { bp: "inspection" })
          }
          className={btnClass}
          title="Physical Inspection & Preparation Form PDF"
        >
          <FileText className={compact ? "w-3 h-3 shrink-0" : "w-3.5 h-3.5 shrink-0"} />
          {compact ? "Inspection" : "PDF Inspection"}
        </button>
      </>
    );
  };

  const FtjsPdfActionButtons = ({ certificate, compact = false }) => {
    const btnClass = compact
      ? "px-1.5 py-1 bg-white border border-gray-200 hover:bg-gray-50 text-[#03254c] rounded-md text-[9px] font-semibold flex items-center gap-0.5 transition-colors whitespace-nowrap"
      : "px-2 py-1 bg-white border border-gray-200 hover:bg-gray-50 text-[#03254c] rounded-md text-[10px] font-semibold flex items-center gap-1 transition-colors whitespace-nowrap";

    return (
      <>
        <button
          type="button"
          onClick={() => openCertificatePreview(certificate, { ftjs: "clearance" })}
          className={btnClass}
          title="Barangay Clearance PDF"
        >
          <FileText className={compact ? "w-3 h-3 shrink-0" : "w-3.5 h-3.5 shrink-0"} />
          {compact ? "Clearance" : "PDF Clearance"}
        </button>
        <button
          type="button"
          onClick={() => openCertificatePreview(certificate, { ftjs: "a" })}
          className={btnClass}
          title="Job Seeker A — Barangay Certification PDF"
        >
          <FileText className={compact ? "w-3 h-3 shrink-0" : "w-3.5 h-3.5 shrink-0"} />
          {compact ? "Seeker A" : "PDF Seeker A"}
        </button>
        <button
          type="button"
          onClick={() => openCertificatePreview(certificate, { ftjs: "b" })}
          className={btnClass}
          title="Job Seeker B — Oath of Undertaking PDF"
        >
          <FileText className={compact ? "w-3 h-3 shrink-0" : "w-3.5 h-3.5 shrink-0"} />
          {compact ? "Seeker B" : "PDF Seeker B"}
        </button>
      </>
    );
  };

  const CertificatePdfButton = ({ certificate, compact = false }) => {
    if (isFirstTimeJobSeeker(certificate)) {
      return (
        <FtjsPdfActionButtons certificate={certificate} compact={compact} />
      );
    }
    if (isBusinessPermit(certificate)) {
      return (
        <BusinessPermitPdfActionButtons
          certificate={certificate}
          compact={compact}
        />
      );
    }
    const btnClass = compact
      ? "px-2 py-1 bg-white border border-gray-200 hover:bg-gray-50 text-[#03254c] rounded-md text-[10px] font-semibold flex items-center gap-1 transition-colors"
      : "px-2 py-1 bg-white border border-gray-200 hover:bg-gray-50 text-[#03254c] rounded-md text-[10px] font-semibold flex items-center gap-1 transition-colors";
    return (
      <button
        type="button"
        onClick={() => openCertificatePreview(certificate)}
        className={btnClass}
        title="Preview certificate"
      >
        <FileText className="w-3.5 h-3.5" />
        PDF
      </button>
    );
  };

  const isReadyForPickup = (cert) =>
    ['ready', 'ready_for_pickup'].includes(cert?.status) ||
    (cert?.status === 'oic_review' && cert?.certificate_type !== 'business_permit');

  // Only show certificates assigned to the current user in the Releasing Team step (or admin/superadmin)
  const isAssignedToReleasingTeam = (cert) => {
    if (!cert) return false;
    if (!isReadyForPickup(cert) && cert.status !== 'released') return false;

    const user = currentUser || getUserData();
    if (!user) return false;

    const role = String(user.role || '').toLowerCase();
    if (['superadmin', 'super_admin', 'admin'].includes(role)) {
      return true;
    }

    const userId = String(user._id || user.id || '');
    if (!userId) return false;

    if (Array.isArray(cert.releasing_user_ids) && cert.releasing_user_ids.length > 0) {
      return cert.releasing_user_ids.some((id) => String(id) === userId);
    }

    const steps = workflows?.[cert.certificate_type] || [];
    const relStep =
      steps.find((s) => String(s.name || '').toLowerCase().includes('releasing')) ||
      steps.find(
        (s) =>
          String(s.status || '').toLowerCase() === 'oic_review' &&
          !String(s.name || '').toLowerCase().includes('preparation'),
      ) ||
      steps.find((s) =>
        ['ready', 'ready_for_pickup', 'released'].includes(
          String(s.status || '').toLowerCase(),
        ),
      );

    if (relStep && Array.isArray(relStep.assignedUsers)) {
      return relStep.assignedUsers.some((id) => String(id) === userId);
    }

    return false;
  };

  const releasingTeamCertificates = certificates.filter((cert) =>
    isAssignedToReleasingTeam(cert),
  );

  // Filter certificates
  const filteredCertificates = releasingTeamCertificates.filter(cert => {
    const matchesSearch =
      cert.reference_number?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      cert.applicant_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      cert.full_name?.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesStatus = statusFilter === 'all' ||
      (statusFilter === 'ready' ? isReadyForPickup(cert) : cert.status === statusFilter);

    const matchesType = typeFilter === 'all' || cert.certificate_type === typeFilter;

    return matchesSearch && matchesStatus && matchesType;
  });

  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 15;
  const totalPages = Math.max(
    1,
    Math.ceil(filteredCertificates.length / ITEMS_PER_PAGE),
  );
  const safePage = Math.min(currentPage, totalPages);
  const paginatedCertificates = filteredCertificates.slice(
    (safePage - 1) * ITEMS_PER_PAGE,
    safePage * ITEMS_PER_PAGE,
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter, typeFilter]);

  // Get statistics
  const stats = {
    readyForPickup: releasingTeamCertificates.filter(c => isReadyForPickup(c)).length,
    released: releasingTeamCertificates.filter(c => c.status === 'released').length,
    totalProcessed: releasingTeamCertificates.filter(c => isReadyForPickup(c) || c.status === 'released').length
  };

  const successRate =
    stats.totalProcessed > 0
      ? Math.round((stats.released / stats.totalProcessed) * 100)
      : 0;

  // Broadcast pickup ready count to Sidebar navBadge
  useEffect(() => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("pickup-management-count", {
          detail: { count: stats.readyForPickup },
        }),
      );
    }
  }, [stats.readyForPickup]);

  return (
    <div className="max-w-[1600px] mx-auto space-y-2 text-[13px] pb-4">
      {/* Toolbar: filters + compact inline stats (single address block — no duplicate KPI banners) */}
      <div className="bg-white rounded-lg border border-gray-200 p-2 sm:p-2.5">
        <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div className="grid grid-cols-2 p-0.5 bg-slate-100 rounded-md border border-slate-200/80 gap-0.5 sm:w-auto w-full min-w-[200px]">
            <button
              onClick={() => setStatusFilter('ready')}
              className={`py-1.5 px-2 rounded text-[10px] font-bold transition-all flex items-center justify-center gap-1 ${
                statusFilter === 'ready'
                  ? 'bg-white text-emerald-700 shadow-sm'
                  : 'text-gray-600 hover:bg-slate-200/50'
              }`}
            >
              <Package className="w-3 h-3 shrink-0" />
              <span>Ready ({stats.readyForPickup})</span>
            </button>
            <button
              onClick={() => setStatusFilter('released')}
              className={`py-1.5 px-2 rounded text-[10px] font-bold transition-all flex items-center justify-center gap-1 ${
                statusFilter === 'released'
                  ? 'bg-white text-[#03254c] shadow-sm'
                  : 'text-gray-600 hover:bg-slate-200/50'
              }`}
            >
              <CheckCircle className="w-3 h-3 shrink-0" />
              <span>Released ({stats.released})</span>
            </button>
          </div>
            <p className="text-[10px] font-semibold text-gray-500 tabular-nums hidden md:block">
              {successRate}% release rate
            </p>
          </div>

          <div className="flex items-center gap-1.5 w-full sm:w-auto flex-wrap sm:flex-nowrap">
            <div className="relative flex-1 min-w-0 sm:max-w-xs">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
              <input
                type="text"
                placeholder="Search reference, name..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-md focus:bg-white focus:ring-1 focus:ring-[#03254c]/20 focus:border-[#03254c] outline-none text-xs"
              />
            </div>

            <div className="relative shrink-0">
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="appearance-none pl-2 pr-7 py-1.5 bg-gray-50 border border-gray-200 rounded-md focus:ring-1 focus:ring-[#03254c]/20 text-[11px] font-semibold text-gray-700 cursor-pointer outline-none"
              >
                <option value="all">All Types</option>
                <option value="barangay_clearance">Clearance</option>
                <option value="first_time_job_seeker">First Time Job Seeker</option>
                <option value="certificate_of_indigency">Indigency</option>
                <option value="barangay_residency">Residency</option>
              </select>
              <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
            </div>

            {/* Refresh Button */}
            <button
              onClick={handleRefresh}
              disabled={refreshing}
              title="Refresh Records"
              className="px-2.5 py-1.5 bg-[#03254c] hover:opacity-90 text-white rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 transition-all shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </div>
      </div>

      {/* Certificates Table */}
      <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
        {loading ? (
          <div className="py-10 text-center">
            <div className="animate-spin w-7 h-7 border-2 border-gray-200 border-t-[#03254c] rounded-full mx-auto mb-2"></div>
            <p className="text-gray-500 text-xs">Loading certificates...</p>
          </div>
        ) : filteredCertificates.length === 0 ? (
          <div className="py-10 px-4 text-center">
            <Package className="w-9 h-9 text-gray-300 mx-auto mb-2" />
            <p className="text-gray-600 font-semibold text-xs">No certificates found</p>
            <p className="text-gray-400 text-[11px] mt-0.5">
              {statusFilter === 'ready'
                ? 'No certificates are currently ready for pickup'
                : 'Try adjusting your filters'}
            </p>
          </div>
        ) : (
          <>
            {/* MOBILE VIEW: Touch-Friendly Certificate Cards (block md:hidden) */}
            <div className="block md:hidden divide-y divide-gray-100">
              {paginatedCertificates.map((certificate) => (
                <div
                  key={certificate.id}
                  className="p-2.5 bg-white transition-all active:bg-gray-50 space-y-2"
                >
                  {/* Top Row: Ref number & Status */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-[#03254c] truncate">
                      {certificate.reference_number}
                    </span>
                    <span
                      className={`inline-flex items-center px-1.5 py-px rounded-full text-[9px] font-bold border shrink-0 ${getStatusColor(
                        certificate.status
                      )}`}
                    >
                      {certificate.status?.replace(/_/g, " ").toUpperCase()}
                    </span>
                  </div>

                  {/* Middle Row: Applicant */}
                  <div className="flex items-start gap-2.5">
                    <div className="w-7 h-7 rounded-md bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                      <User className="w-3.5 h-3.5 text-slate-600" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-bold text-gray-900 uppercase truncate">
                        {certificate.applicant_name || certificate.full_name}
                      </p>
                      <p className="text-[11px] text-gray-500 truncate flex items-center gap-1">
                        <Phone className="w-3 h-3 text-gray-400 shrink-0" />
                        {certificate.contact_number || "No contact recorded"}
                      </p>
                    </div>
                  </div>

                  {/* Type, pickup mode, and date */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500 pt-1">
                    <div className="flex items-center gap-1.5 truncate min-w-0">
                      <div
                        className={`w-2 h-2 rounded-full shrink-0 ${getTypeColor(
                          certificate.certificate_type
                        )}`}
                      ></div>
                      <span className="font-semibold text-gray-700 truncate">
                        {getTypeLabel(certificate.certificate_type)}
                      </span>
                    </div>
                    <PickupModeBadge method={getPickupMethod(certificate)} />
                    <span className="text-gray-400 font-mono text-[10px] shrink-0 w-full sm:w-auto sm:ml-auto">
                      {formatDate(certificate.updated_at)}
                    </span>
                  </div>

                  {/* Action Buttons Row */}
                  <div className="pt-1.5 border-t border-gray-100 flex flex-wrap items-center justify-end gap-1">
                    <button
                      onClick={() => setSelectedCertificate(certificate)}
                      className="px-2 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-md text-[10px] font-semibold flex items-center gap-1 transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Details
                    </button>
                    {certificate.certificate_type !== "libreng_gamot" && (
                      <CertificatePdfButton certificate={certificate} />
                    )}

                    {isReadyForPickup(certificate) &&
                      isInPersonPickup(certificate) && (
                      <button
                        onClick={() => openPickupVerification(certificate)}
                        className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md text-[10px] font-bold flex items-center gap-1 transition-colors"
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        Release
                      </button>
                    )}

                    {certificate.status === "released" && (
                      <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 rounded-lg text-[10px] font-bold border border-emerald-200">
                        PICKED UP
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* DESKTOP VIEW: High-Density Table (hidden md:block) */}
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
                      Pickup mode
                    </th>
                    <th className="px-2.5 py-2 text-left text-[9px] font-bold text-gray-500 uppercase tracking-wide">
                      Status
                    </th>
                    <th className="px-2.5 py-2 text-left text-[9px] font-bold text-gray-500 uppercase tracking-wide">
                      Updated
                    </th>
                    <th className="px-2.5 py-2 text-center text-[9px] font-bold text-gray-500 uppercase tracking-wide">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {paginatedCertificates.map((certificate) => (
                    <tr
                      key={certificate.id}
                      className="hover:bg-gray-50 transition-colors"
                    >
                      <td className="px-2.5 py-1.5 whitespace-nowrap">
                        <span className="font-mono font-bold text-[#03254c] text-[11px]">
                          {certificate.reference_number}
                        </span>
                      </td>
                      <td className="px-2.5 py-1.5 max-w-[200px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-7 h-7 bg-gray-100 rounded-full flex items-center justify-center border border-gray-200 shrink-0">
                            <User className="w-3.5 h-3.5 text-gray-500" />
                          </div>
                          <div className="min-w-0">
                            <p className="font-bold text-gray-900 uppercase text-[11px] truncate">
                              {certificate.applicant_name ||
                                certificate.full_name}
                            </p>
                            <p className="text-[10px] text-gray-500 truncate">
                              {certificate.contact_number ||
                                "No contact"}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-2.5 py-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <div
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${getTypeColor(
                              certificate.certificate_type
                            )}`}
                          ></div>
                          <span className="text-[11px] font-medium text-gray-700 truncate">
                            {getTypeLabel(certificate.certificate_type)}
                          </span>
                        </div>
                      </td>
                      <td className="px-2.5 py-1.5 whitespace-nowrap">
                        <PickupModeBadge method={getPickupMethod(certificate)} />
                      </td>
                      <td className="px-2.5 py-1.5">
                        <span
                          className={`inline-flex items-center px-1.5 py-px rounded-full text-[9px] font-bold border ${getStatusColor(
                            certificate.status
                          )}`}
                        >
                          {certificate.status?.replace(/_/g, " ").toUpperCase()}
                        </span>
                      </td>
                      <td className="px-2.5 py-1.5 whitespace-nowrap text-[10px] text-gray-500 tabular-nums">
                        {formatDate(certificate.updated_at)}
                      </td>
                      <td className="px-2.5 py-1.5">
                        <div className="flex flex-wrap items-center justify-center gap-1 max-w-[320px]">
                          <button
                            onClick={() => setSelectedCertificate(certificate)}
                            className="p-1 text-gray-500 hover:text-[#03254c] hover:bg-blue-50 rounded transition-colors"
                            title="View Details"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {certificate.certificate_type !== "libreng_gamot" && (
                            <CertificatePdfButton certificate={certificate} compact />
                          )}

                          {isReadyForPickup(certificate) &&
                            isInPersonPickup(certificate) && (
                            <button
                              onClick={() =>
                                openPickupVerification(certificate)
                              }
                              className="px-2 py-1 bg-emerald-600 text-white rounded-md font-semibold hover:bg-emerald-700 flex items-center gap-1 text-[10px] transition-all"
                              title="Confirm Pickup"
                            >
                              <CheckCircle className="w-3.5 h-3.5" />
                              Release
                            </button>
                          )}

                          {certificate.status === "released" && (
                            <span className="px-2 py-0.5 bg-gray-100 text-gray-600 rounded-full text-[9px] font-bold border border-gray-200">
                              Picked up
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              currentPage={safePage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
              totalItems={filteredCertificates.length}
              itemsPerPage={ITEMS_PER_PAGE}
            />
          </>
        )}
      </div>

      {/* Certificate Details Modal */}
      {selectedCertificate && (
        <CertificateDetailsModal
          certificate={selectedCertificate}
          currentUser={currentUser}
          onClose={() => setSelectedCertificate(null)}
          onUpdated={(updated) => {
            setSelectedCertificate(updated);
            setCertificates((prev) =>
              prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)),
            );
          }}
          getStatusColor={getStatusColor}
          getTypeLabel={getTypeLabel}
          formatDate={formatDate}
          openPickupVerification={() => openPickupVerification(selectedCertificate)}
          handleManualRelease={handleManualRelease}
        />
      )}

      {/* Pickup Confirmation Modal */}
      {previewCertificate && (
        <CertificatePreviewModal
          request={previewCertificate}
          onClose={closeCertificatePreview}
          onBack={closeCertificatePreview}
          getTypeLabel={getTypeLabel}
          currentUser={currentUser}
          userSignature={null}
          initialJobSeekerPreviewTab={previewFtjsTab}
          initialBusinessPreviewTab={previewBpTab}
          presentation="sideslide-compact"
          enableDeliveryPublish={
            getPickupMethod(previewCertificate) === "online" &&
            Boolean(
              previewCertificate.email ||
                previewCertificate.residents?.email,
            )
          }
          onDeliveryPublished={() => {
            closeCertificatePreview();
            handleRefresh();
          }}
        />
      )}

      {isConfirmModalOpen && confirmingCertificate && (
        <ConfirmPickupModal
          certificate={confirmingCertificate}
          onClose={() => {
            setIsConfirmModalOpen(false);
            setConfirmingCertificate(null);
            setPickupName('');
          }}
          onConfirm={() =>
            handleManualRelease(confirmingCertificate.id, pickupName)
          }
          pickupName={pickupName}
          setPickupName={setPickupName}
          confirming={confirmingPickup}
          getTypeLabel={getTypeLabel}
        />
      )}
    </div>
  );
}

PickupManagementPage.getLayout = (page) => (
  <Layout
    title="Pickup Management"
    subtitle="Ready queue and release verification"
    mainClassName="p-2 sm:p-3 pb-20 lg:pb-3"
  >
    {page}
  </Layout>
);

// Certificate Details Modal Component
function CertificateDetailsModal({ certificate, currentUser, onClose, onUpdated, getStatusColor, getTypeLabel, formatDate, openPickupVerification, handleManualRelease }) {
  useScrollLock(true);
  const SLIDE_MS = 280;
  const SLIDE_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
  const [slideIn, setSlideIn] = useState(false);
  const closingRef = useState({ current: false })[0];
  const isAdmin = ["admin", "superadmin", "super_admin"].includes(
    String(currentUser?.role || "").toLowerCase(),
  );
  const [isEditing, setIsEditing] = useState(false);
  const [loadingEdit, setLoadingEdit] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [returningToPickup, setReturningToPickup] = useState(false);
  const [confirmReturnToPickup, setConfirmReturnToPickup] = useState(false);
  const [returnToPickupNote, setReturnToPickupNote] = useState("");

  const handleReturnToPickup = async () => {
    if (!isAdmin || certificate.status !== "released" || returningToPickup) return;
    const trimmedNote = returnToPickupNote.trim();
    if (!trimmedNote) {
      toast.error("Please enter a reason / note before returning to Pickup Management.");
      return;
    }
    setReturningToPickup(true);
    try {
      const token = getAuthToken();
      const res = await fetch(`${API_URL}/certificates/${certificate.id}/status`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "x-tenant-id": certificate?.tenant_id || currentUser?.tenant_id || "ibaoeste",
        },
        body: JSON.stringify({
          status: "ready",
          action: "return_to_pickup",
          comments: `Returned to Pickup Management by admin: ${trimmedNote}`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        toast.error(data.message || "Failed to return request to Pickup Management");
        return;
      }
      toast.success("Request returned to Pickup Management");
      setConfirmReturnToPickup(false);
      setReturnToPickupNote("");
      onUpdated?.();
      handleSmoothClose();
    } catch (err) {
      console.error("Return to pickup error:", err);
      toast.error("Failed to return request to Pickup Management");
    } finally {
      setReturningToPickup(false);
    }
  };
  const [editData, setEditData] = useState({
    full_name: "",
    contact_number: "",
    email: "",
    address: "",
    age: "",
    sex: "",
    civil_status: "",
    date_of_birth: "",
    place_of_birth: "",
    purpose: "",
    businessName: "",
    natureOfBusiness: "",
    businessAddress: "",
    medicines: Array.from({ length: 5 }, (_, idx) => ({
      slot: idx + 1,
      name: "",
      quantity: "",
    })),
  });
  const [loadedDetails, setLoadedDetails] = useState({});
  const isLibrengGamot = certificate?.certificate_type === "libreng_gamot";
  const [librengGamotRecord, setLibrengGamotRecord] = useState(null);
  const [loadingLibrengGamot, setLoadingLibrengGamot] = useState(false);

  useEffect(() => {
    if (!isLibrengGamot || !certificate?.id) {
      setLibrengGamotRecord(null);
      return;
    }
    let active = true;
    setLoadingLibrengGamot(true);
    const token = getAuthToken();
    fetch(`${API_URL}/certificates/${certificate.id}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => res.json())
      .then((json) => {
        if (active && json?.success && json.data) {
          setLibrengGamotRecord(json.data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingLibrengGamot(false);
      });
    return () => {
      active = false;
    };
  }, [isLibrengGamot, certificate?.id]);

  const activeCert = isLibrengGamot && librengGamotRecord ? librengGamotRecord : certificate;
  const librengGamotMedicines = (() => {
    if (!isLibrengGamot) return [];
    try {
      const rawDetails = activeCert?.details;
      const parsed =
        typeof rawDetails === "string"
          ? JSON.parse(rawDetails)
          : rawDetails || {};
      return Array.isArray(parsed.medicines) ? parsed.medicines : [];
    } catch {
      return [];
    }
  })();

  const handleStartEdit = async () => {
    setLoadingEdit(true);
    try {
      const token = getAuthToken();
      const res = await fetch(`${API_URL}/certificates/${certificate.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      const full = (json.success && json.data) || certificate;
      let parsedDetails = {};
      try {
        parsedDetails =
          typeof full.details === "string"
            ? JSON.parse(full.details)
            : full.details || {};
      } catch {
        parsedDetails = {};
      }
      setLoadedDetails(parsedDetails);
      setEditData({
        full_name: full.full_name || full.applicant_name || "",
        contact_number: full.contact_number || "",
        email: full.email || "",
        address: full.address || "",
        age: full.age ?? "",
        sex: full.sex || "",
        civil_status: full.civil_status || "",
        date_of_birth: full.date_of_birth
          ? String(full.date_of_birth).slice(0, 10)
          : "",
        place_of_birth: full.place_of_birth || "",
        purpose: Array.isArray(full.purpose)
          ? full.purpose.join("\n")
          : full.purpose || "",
        businessName: parsedDetails.businessName || "",
        natureOfBusiness: parsedDetails.natureOfBusiness || "",
        businessAddress: parsedDetails.businessAddress || "",
        medicines: Array.from({ length: 5 }, (_, idx) => {
          const existing = Array.isArray(parsedDetails.medicines)
            ? parsedDetails.medicines[idx]
            : null;
          return {
            slot: idx + 1,
            name: existing?.name || "",
            quantity: existing?.quantity ? String(existing.quantity) : "",
          };
        }),
      });
      setIsEditing(true);
    } catch {
      toast.error("Failed to load certificate details for editing");
    } finally {
      setLoadingEdit(false);
    }
  };

  const handleSaveEdit = async () => {
    setSavingEdit(true);
    try {
      const token = getAuthToken();
      const payload = {
        full_name: editData.full_name,
        contact_number: editData.contact_number,
        email: editData.email,
        address: editData.address,
        age: editData.age !== "" ? Number(editData.age) || editData.age : null,
        sex: editData.sex,
        civil_status: editData.civil_status,
        date_of_birth: editData.date_of_birth || null,
        place_of_birth: editData.place_of_birth,
        purpose: editData.purpose,
      };
      if (certificate.certificate_type === "business_permit") {
        payload.details = {
          ...loadedDetails,
          businessName: editData.businessName,
          natureOfBusiness: editData.natureOfBusiness,
          businessAddress: editData.businessAddress,
        };
      } else if (isLibrengGamot) {
        const cleanedMedicines = Array.isArray(editData.medicines)
          ? editData.medicines
              .filter((m) => m?.name && parseInt(m.quantity, 10) > 0)
              .map((m, idx) => ({
                slot: idx + 1,
                name: String(m.name).trim(),
                quantity: parseInt(m.quantity, 10) || 1,
              }))
          : [];
        payload.details = {
          ...loadedDetails,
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
      const res = await fetch(`${API_URL}/certificates/${certificate.id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.message || "Failed to update request");
        return;
      }
      if (isLibrengGamot && json.data) {
        setLibrengGamotRecord(json.data);
      }
      toast.success("Request updated successfully");
      setIsEditing(false);
      onUpdated?.({
        ...certificate,
        ...json.data,
        applicant_name: json.data?.full_name || editData.full_name,
      });
    } catch {
      toast.error("Failed to update request");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSmoothClose = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    setSlideIn(false);
    setTimeout(() => {
      closingRef.current = false;
      onClose();
    }, SLIDE_MS);
  };

  useEffect(() => {
    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setSlideIn(true));
    });
    const onKeyDown = (e) => {
      if (e.key === "Escape") handleSmoothClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 overflow-hidden">
        <div
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px]"
          style={{
            opacity: slideIn ? 1 : 0,
            transition: `opacity ${SLIDE_MS}ms ${SLIDE_EASE}`,
          }}
          onClick={handleSmoothClose}
          onTouchMove={(e) => e.preventDefault()}
        />

        <div
          className="fixed inset-y-0 right-0 z-10 h-full w-full sm:w-[min(96vw,64rem)] lg:w-[calc(100vw-16rem)] max-w-[100vw] bg-white rounded-none shadow-[-8px_0_28px_rgba(0,0,0,0.16)] border-l border-slate-200/90 overflow-hidden flex flex-col"
          style={{
            transform: slideIn ? "translate3d(0, 0, 0)" : "translate3d(100%, 0, 0)",
            transition: `transform ${SLIDE_MS}ms ${SLIDE_EASE}`,
            willChange: "transform",
          }}
        >
          {/* Header */}
          <div className="bg-slate-900 border-b-2 border-amber-400 px-4 sm:px-6 py-2.5 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3">
              <div className="bg-white/10 p-1.5 rounded-lg border border-white/20">
                <FileCheck className="w-4 h-4 sm:w-5 sm:h-5 text-amber-400" />
              </div>
              <div>
                <p className="text-[9px] font-black text-amber-400 uppercase tracking-[0.2em] mb-0.5">Republic of the Philippines · {getTypeLabel(certificate.certificate_type)}</p>
                <h2 className="text-sm sm:text-base font-black text-white uppercase tracking-tight leading-none">
                  {isLibrengGamot ? "Libreng Gamot Details" : "Certificate Details"}
                </h2>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {isAdmin && !isEditing && (
                <button
                  type="button"
                  onClick={() => void handleStartEdit()}
                  disabled={loadingEdit}
                  className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 border border-white/20 transition-all disabled:opacity-50"
                >
                  <Edit className="w-3.5 h-3.5" />
                  <span>{loadingEdit ? "Loading…" : "Edit"}</span>
                </button>
              )}
              {isAdmin && isEditing && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleSaveEdit()}
                    disabled={savingEdit}
                    className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingEdit ? "Saving…" : "Save"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditing(false)}
                    disabled={savingEdit}
                    className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-lg text-xs font-bold border border-white/20 transition-all"
                  >
                    Cancel
                  </button>
                </>
              )}
              <button onClick={handleSmoothClose} className="text-white/70 hover:text-white p-1.5 hover:bg-white/10 rounded-lg transition-all">
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-4 sm:space-y-6">
            {/* Status Information */}
            <div className="bg-slate-50 p-3.5 sm:p-4 rounded-xl border border-slate-200">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-4">
                <div className="space-y-0.5">
                  <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Status</span>
                  <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wider border shadow-sm ${getStatusColor(certificate.status)}`}>
                    {certificate.status?.replace(/_/g, ' ').toUpperCase()}
                  </span>
                </div>
                <div className="space-y-0.5">
                  <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">
                    {isLibrengGamot ? "Request Type" : "Certificate Type"}
                  </span>
                  <span className="text-xs sm:text-sm text-slate-900 font-bold uppercase tracking-tight block truncate">{getTypeLabel(certificate.certificate_type)}</span>
                </div>
                <div className="space-y-0.5">
                  <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider mb-0.5">
                    {isLibrengGamot ? "Control No." : "Reference No."}
                  </p>
                  <p className="text-xs sm:text-sm font-mono font-bold text-blue-600 truncate">{certificate.reference_number}</p>
                </div>
                <div className="space-y-0.5">
                  <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider mb-0.5">Date Updated</p>
                  <p className="text-xs sm:text-sm font-semibold text-slate-700 truncate">{formatDate(certificate.updated_at)}</p>
                </div>
              </div>
            </div>

            {/* Applicant Info */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
              <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-sm">
                <div className="border-l-4 border-slate-700 pl-3 mb-4">
                  <h3 className="font-bold text-slate-900 flex items-center gap-2 text-xs uppercase tracking-wider">
                    <User className="w-4 h-4 text-slate-600" />
                    Applicant Information
                  </h3>
                </div>
                {isEditing ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block mb-1">Full Name</label>
                      <input
                        type="text"
                        value={editData.full_name}
                        onChange={(e) => setEditData((p) => ({ ...p, full_name: e.target.value }))}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-semibold uppercase"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block mb-1">Contact Number</label>
                      <input
                        type="text"
                        value={editData.contact_number}
                        onChange={(e) => setEditData((p) => ({ ...p, contact_number: e.target.value }))}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-semibold"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block mb-1">Email Address</label>
                      <input
                        type="email"
                        value={editData.email}
                        onChange={(e) => setEditData((p) => ({ ...p, email: e.target.value }))}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-semibold"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block mb-1">Date of Birth</label>
                      <input
                        type="date"
                        value={editData.date_of_birth}
                        onChange={(e) => setEditData((p) => ({ ...p, date_of_birth: e.target.value }))}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-semibold"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block mb-1">Age</label>
                        <input
                          type="number"
                          value={editData.age}
                          onChange={(e) => setEditData((p) => ({ ...p, age: e.target.value }))}
                          className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-semibold"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block mb-1">Sex</label>
                        <input
                          type="text"
                          value={editData.sex}
                          onChange={(e) => setEditData((p) => ({ ...p, sex: e.target.value }))}
                          className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-semibold uppercase"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block mb-1">Civil Status</label>
                      <input
                        type="text"
                        value={editData.civil_status}
                        onChange={(e) => setEditData((p) => ({ ...p, civil_status: e.target.value }))}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-semibold uppercase"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block mb-1">Place of Birth</label>
                      <input
                        type="text"
                        value={editData.place_of_birth}
                        onChange={(e) => setEditData((p) => ({ ...p, place_of_birth: e.target.value }))}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-semibold uppercase"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block mb-1">Residential Address</label>
                      <input
                        type="text"
                        value={editData.address}
                        onChange={(e) => setEditData((p) => ({ ...p, address: e.target.value }))}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-semibold uppercase"
                      />
                    </div>
                    {certificate.certificate_type === "business_permit" && (
                      <>
                        <div className="sm:col-span-2">
                          <label className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block mb-1">Business / Trade Name</label>
                          <input
                            type="text"
                            value={editData.businessName}
                            onChange={(e) => setEditData((p) => ({ ...p, businessName: e.target.value }))}
                            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-semibold uppercase"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block mb-1">Nature of Business</label>
                          <input
                            type="text"
                            value={editData.natureOfBusiness}
                            onChange={(e) => setEditData((p) => ({ ...p, natureOfBusiness: e.target.value }))}
                            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-semibold uppercase"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block mb-1">Business Address</label>
                          <input
                            type="text"
                            value={editData.businessAddress}
                            onChange={(e) => setEditData((p) => ({ ...p, businessAddress: e.target.value }))}
                            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-semibold uppercase"
                          />
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
                    <div className="col-span-1 sm:col-span-2">
                      <p className="text-[10px] text-slate-400 uppercase font-bold tracking-wider mb-1">Full Name</p>
                      <p className="font-bold text-slate-900 uppercase text-sm sm:text-base tracking-tight">{activeCert.applicant_name || activeCert.full_name || 'NOT RECORDED'}</p>
                    </div>
                    <div className="col-span-1">
                      <p className="text-[10px] text-slate-400 uppercase font-bold tracking-wider mb-1">Contact Number</p>
                      <p className="font-semibold text-slate-900 text-xs sm:text-sm font-sans">{activeCert.contact_number || 'NOT RECORDED'}</p>
                    </div>
                    <div className="col-span-1">
                      <p className="text-[10px] text-slate-400 uppercase font-bold tracking-wider mb-1">Age / Sex</p>
                      <p className="font-semibold text-slate-900 text-xs sm:text-sm uppercase">{activeCert.age || activeCert.residents?.age || '-'} / {activeCert.sex || activeCert.residents?.gender || activeCert.residents?.sex || '-'}</p>
                    </div>
                    {(activeCert.email || activeCert.residents?.email) && (
                      <div className="col-span-1 sm:col-span-2">
                        <p className="text-[10px] text-slate-400 uppercase font-bold tracking-wider mb-1">Email Address</p>
                        <p className="font-semibold text-slate-900 text-xs sm:text-sm">{activeCert.email || activeCert.residents?.email}</p>
                      </div>
                    )}
                    <div className="col-span-1 sm:col-span-2">
                      <p className="text-[10px] text-slate-400 uppercase font-bold tracking-wider mb-1">Residential Address</p>
                      <p className="font-medium text-slate-800 text-xs sm:text-sm uppercase leading-relaxed">{activeCert.address || activeCert.residents?.residential_address || 'NOT RECORDED'}</p>
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-4 sm:space-y-6">
                {/* Purpose / Requested Gamot */}
                <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-sm h-full flex flex-col">
                  <div className={`border-l-4 ${isLibrengGamot ? "border-emerald-600" : "border-slate-700"} pl-3 mb-4`}>
                    <h3 className="font-bold text-slate-900 flex items-center gap-2 text-xs uppercase tracking-wider">
                      <FileCheck className={`w-4 h-4 ${isLibrengGamot ? "text-emerald-600" : "text-slate-600"}`} />
                      {isLibrengGamot ? "Requested Gamot (Medicines)" : "Request Purpose"}
                    </h3>
                  </div>
                  <div className="flex-1">
                    {isEditing && isLibrengGamot ? (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-12 gap-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider px-1">
                          <div className="col-span-8">Medicine</div>
                          <div className="col-span-4">Quantity</div>
                        </div>
                        {(editData.medicines || []).map((row, idx) => {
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
                                    setEditData((prev) => ({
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
                                  className="w-full px-2.5 py-2 border border-slate-200 rounded-lg text-xs font-semibold bg-white focus:ring-2 focus:ring-emerald-500"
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
                                    setEditData((prev) => ({
                                      ...prev,
                                      medicines: (prev.medicines || []).map(
                                        (m, i) =>
                                          i === idx ? { ...m, quantity: val } : m,
                                      ),
                                    }));
                                  }}
                                  placeholder="Qty"
                                  className="w-full px-2.5 py-2 border border-slate-200 rounded-lg text-xs font-bold text-center disabled:bg-slate-100 disabled:text-slate-400 focus:ring-2 focus:ring-emerald-500"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : isEditing ? (
                      <textarea
                        rows={4}
                        value={editData.purpose}
                        onChange={(e) => setEditData((p) => ({ ...p, purpose: e.target.value }))}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-medium uppercase"
                      />
                    ) : isLibrengGamot ? (
                      loadingLibrengGamot ? (
                        <p className="text-xs text-slate-400 italic">Loading requested medicines...</p>
                      ) : librengGamotMedicines.length > 0 ? (
                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                          {librengGamotMedicines.map((med, idx) => (
                            <div
                              key={`${med.name}-${idx}`}
                              className="flex items-center justify-between px-3.5 py-2.5 text-xs bg-slate-50/70"
                            >
                              <span className="font-bold text-slate-800">
                                {idx + 1}. {med.name}
                              </span>
                              <span className="px-2.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-black">
                                Qty: {med.quantity}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs sm:text-sm text-slate-800 font-medium uppercase leading-relaxed border-l-2 border-emerald-200 pl-3 py-1.5 bg-emerald-50/40 rounded-r-lg">
                          {activeCert?.purpose || "NO MEDICINES RECORDED"}
                        </p>
                      )
                    ) : (
                      <p className="text-xs sm:text-sm text-slate-800 font-medium uppercase leading-relaxed border-l-2 border-slate-200 pl-3 py-1.5 italic bg-slate-50 rounded-r-lg">
                        {certificate.purpose || 'NOT SPECIFIED'}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Pickup Instructions */}
            {['ready', 'ready_for_pickup'].includes(certificate.status) &&
              String(certificate.pickup_method || "pickup").toLowerCase() !==
                "online" && (
              <div className="bg-amber-50/75 rounded-2xl p-4 sm:p-5 border border-amber-200 shadow-sm relative overflow-hidden">
                <div className="relative z-10 flex items-start gap-3 sm:gap-4">
                  <div className="bg-amber-100 p-2.5 rounded-xl shrink-0">
                    <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5 text-amber-700" />
                  </div>
                  <div>
                    <h3 className="font-bold text-amber-900 text-xs uppercase tracking-wider mb-1.5">
                      Official Release Instructions
                    </h3>
                    <ul className="text-xs text-amber-900 space-y-1.5 font-medium uppercase tracking-tight">
                      <li className="flex items-center gap-2"><span className="w-1.5 h-1.5 bg-amber-600 rounded-full"></span> Ready for collection at the barangay office</li>
                      <li className="flex items-center gap-2"><span className="w-1.5 h-1.5 bg-amber-600 rounded-full"></span> Verify valid government-issued ID of receiver</li>
                      <li className="flex items-center gap-2"><span className="w-1.5 h-1.5 bg-amber-600 rounded-full"></span> Mark as "Confirmed" to close this transaction</li>
                    </ul>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="border-t border-slate-200 bg-slate-50 px-4 sm:px-6 py-2.5 flex flex-col-reverse sm:flex-row gap-2 sm:gap-3 justify-end shrink-0">
            <button
              onClick={handleSmoothClose}
              className="w-full sm:w-auto px-5 py-2 bg-white border border-slate-300 text-slate-700 rounded-lg text-xs font-bold uppercase tracking-wider hover:bg-slate-100 active:scale-95 transition-all text-center"
            >
              Close
            </button>
            {isAdmin && certificate.status === 'released' && (
              !confirmReturnToPickup ? (
                <button
                  type="button"
                  onClick={() => {
                    setReturnToPickupNote("");
                    setConfirmReturnToPickup(true);
                  }}
                  disabled={returningToPickup}
                  className="w-full sm:w-auto px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                >
                  Return to Pickup Management
                </button>
              ) : (
                <div className="w-full flex flex-col gap-2 bg-amber-50 border border-amber-200 rounded-xl p-3">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-amber-900">
                    Audit Note / Reason <span className="text-red-600">*</span>
                  </label>
                  <textarea
                    rows={2}
                    value={returnToPickupNote}
                    onChange={(e) => setReturnToPickupNote(e.target.value)}
                    placeholder="Enter reason for returning to Pickup Management (e.g. Wrong release, need to edit)..."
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
                      className="px-3.5 py-2 bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 rounded-lg text-xs font-bold uppercase tracking-wider transition-all disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReturnToPickup()}
                      disabled={returningToPickup || !returnToPickupNote.trim()}
                      className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold uppercase tracking-wider transition-all disabled:opacity-50"
                    >
                      {returningToPickup ? "Returning…" : "Confirm Return"}
                    </button>
                  </div>
                </div>
              )
            )}
            {['ready', 'ready_for_pickup'].includes(certificate.status) &&
              String(certificate.pickup_method || "pickup").toLowerCase() !==
                "online" && (
              <button
                onClick={openPickupVerification}
                className="w-full sm:w-auto px-6 sm:px-8 py-2.5 sm:py-3 bg-emerald-600 text-white rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all shadow-md hover:bg-emerald-700 active:scale-95"
              >
                <CheckCircle className="w-4 h-4" />
                Confirm & Release
              </button>
            )}
          </div>
        </div>
    </div>
  );
}

// Confirm Pickup Modal Component
function ConfirmPickupModal({ certificate, onClose, onConfirm, pickupName, setPickupName, confirming, getTypeLabel }) {
  useScrollLock(true);
  const SLIDE_MS = 280;
  const SLIDE_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
  const [slideIn, setSlideIn] = useState(false);
  const closingRef = useState({ current: false })[0];

  const handleSmoothClose = () => {
    if (confirming || closingRef.current) return;
    closingRef.current = true;
    setSlideIn(false);
    setTimeout(() => {
      closingRef.current = false;
      onClose();
    }, SLIDE_MS);
  };

  useEffect(() => {
    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setSlideIn(true));
    });
    const onKeyDown = (e) => {
      if (e.key === "Escape") handleSmoothClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[60] overflow-hidden">
        <div
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px]"
          style={{
            opacity: slideIn ? 1 : 0,
            transition: `opacity ${SLIDE_MS}ms ${SLIDE_EASE}`,
          }}
          onClick={handleSmoothClose}
          onTouchMove={(e) => e.preventDefault()}
        />

        <div
          className="fixed inset-y-0 right-0 z-10 h-full w-full sm:w-[min(96vw,34rem)] max-w-[100vw] bg-white rounded-none shadow-[-8px_0_28px_rgba(0,0,0,0.16)] border-l border-slate-200/90 flex flex-col overflow-hidden"
          style={{
            transform: slideIn ? "translate3d(0, 0, 0)" : "translate3d(100%, 0, 0)",
            transition: `transform ${SLIDE_MS}ms ${SLIDE_EASE}`,
            willChange: "transform",
          }}
        >
          <div className="bg-gradient-to-r from-emerald-600 to-emerald-700 px-5 py-3 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="bg-white/20 p-1.5 rounded-lg">
                <CheckCircle className="w-4 h-4 text-white" />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-black text-white uppercase tracking-tight leading-none">Confirm Release</h3>
                <p className="text-emerald-100/80 font-semibold text-[9px] uppercase tracking-wide">Final Status Update</p>
              </div>
            </div>
            <button onClick={handleSmoothClose} className="text-white/80 hover:text-white transition-all p-1.5 hover:bg-white/10 rounded-lg">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {/* Certificate Info - Compact */}
            <div className="bg-emerald-50 rounded-xl p-4 border border-emerald-100">
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="flex-1 min-w-0">
                  <p className="text-[9px] text-emerald-600 uppercase font-black tracking-widest mb-1">Ref No.</p>
                  <p className="text-lg font-sans font-black text-emerald-900 tracking-tight truncate">{certificate.reference_number}</p>
                </div>
                <span className="px-2.5 py-1 bg-emerald-600 text-white rounded-lg text-[9px] font-black uppercase tracking-wide shrink-0">
                  {getTypeLabel(certificate.certificate_type).split(' ')[0]}
                </span>
              </div>

              <div className="border-t border-emerald-100 pt-3 space-y-1.5">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-emerald-700 font-bold uppercase text-[9px] tracking-wider">Applicant</span>
                  <span className="font-black text-slate-800 uppercase text-[11px] truncate max-w-[200px]">
                    {certificate.applicant_name || certificate.full_name || certificate.residents?.full_name || 'N/A'}
                  </span>
                </div>
                {certificate.purpose && (
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-emerald-700 font-bold uppercase text-[9px] tracking-wider">Purpose</span>
                    <span className="font-bold text-slate-700 uppercase text-[10px] truncate max-w-[200px]">{certificate.purpose}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Recipient Input */}
            <div className="space-y-1.5">
              <label className="block text-[10px] font-black text-slate-700 uppercase tracking-wider">
                Claimed By <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={pickupName}
                onChange={(e) => setPickupName(e.target.value)}
                placeholder="Enter full name of claimant"
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition-all uppercase"
                autoFocus
              />
              <p className="text-[9px] text-slate-500 font-medium italic">
                * If claimed by representative, enter authorization details in notes
              </p>
            </div>

            {/* Warning Box */}
            <div className="bg-amber-50 rounded-xl p-3 border border-amber-200/60 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-[10px] text-amber-800 leading-tight space-y-0.5">
                <p className="font-bold uppercase tracking-wider">Irreversible Action</p>
                <p className="text-amber-700/90 font-medium">This will finalize the request lifecycle and mark the physical copy as issued.</p>
              </div>
            </div>
          </div>

          <div className="border-t border-slate-100 px-5 py-3 bg-slate-50 flex items-center justify-end gap-2.5 shrink-0">
            <button
              onClick={handleSmoothClose}
              disabled={confirming}
              className="px-4 py-2 text-xs font-black text-slate-600 uppercase tracking-wider hover:bg-slate-200/60 rounded-lg transition-all disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              onClick={onConfirm}
              disabled={confirming || !pickupName.trim()}
              className="px-5 py-2 text-xs font-black text-white uppercase tracking-wider bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-all shadow-md shadow-emerald-600/20 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
            >
              {confirming ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Releasing...</span>
                </>
              ) : (
                <>
                  <CheckCircle className="w-3.5 h-3.5" />
                  <span>Confirm Release</span>
                </>
              )}
            </button>
          </div>
        </div>
    </div>
  );
}
