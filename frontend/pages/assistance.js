import { useEffect, useMemo, useState } from "react";
import {
  HandHeart,
  Search,
  Plus,
  Trash2,
  Download,
  AlertTriangle,
  Check,
  Calendar,
  Users,
  Edit,
  CheckCircle2,
  RotateCcw,
  X,
  List,
} from "lucide-react";
import toast from "react-hot-toast";
import Layout from "@/components/Layout/Layout";
import Pagination from "@/components/UI/Pagination";
import { getAuthToken, getUserData } from "@/lib/auth";
import { ASSISTANCE_TYPES } from "@/components/Residents/ResidentAssistanceSection";

function formatDateMmDdYyyy(raw) {
  if (!raw) return "—";
  const m = String(raw).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[2]}/${m[3]}/${m[1]}`;
  return String(raw);
}

function emptyEventForm() {
  return {
    event_name: "",
    assistance_type: "CASH / AYUDA",
    amount: "",
    item_details: "",
    event_date: new Date().toISOString().split("T")[0],
    remarks: "",
  };
}

export default function BarangayAssistancePage() {
  const [currentUser, setCurrentUser] = useState(null);
  const [viewMode, setViewMode] = useState("events"); // "events" | "all"
  const [tableMissing, setTableMissing] = useState(false);

  // Events State
  const [events, setEvents] = useState([]);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [selectedEventId, setSelectedEventId] = useState(null);
  const [eventSearch, setEventSearch] = useState("");

  // Create / Edit Event Modal
  const [showEventModal, setShowEventModal] = useState(false);
  const [editingEvent, setEditingEvent] = useState(null);
  const [eventForm, setEventForm] = useState(emptyEventForm);
  const [savingEvent, setSavingEvent] = useState(false);

  // Claims / Records State
  const [records, setRecords] = useState([]);
  const [loadingRecords, setLoadingRecords] = useState(false);

  // Resident Quick Search (inside selected event)
  const [residentQuery, setResidentQuery] = useState("");
  const [residentResults, setResidentResults] = useState([]);
  const [searchingResidents, setSearchingResidents] = useState(false);
  const [savingResidentId, setSavingResidentId] = useState(null);
  const [duplicatePrompt, setDuplicatePrompt] = useState(null);

  // Log Filters & Pagination
  const [logSearch, setLogSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const RECIPIENTS_PER_PAGE = 10;

  useEffect(() => {
    setCurrentUser(getUserData());
  }, []);

  const isAdmin = ["admin", "superadmin", "super_admin"].includes(
    String(currentUser?.role || "").toLowerCase(),
  );

  const selectedEvent = useMemo(
    () => events.find((e) => e.id === selectedEventId) || null,
    [events, selectedEventId],
  );

  const fetchEvents = async (keepSelection = true) => {
    setLoadingEvents(true);
    try {
      const token = getAuthToken();
      const res = await fetch("/api/assistance-events", {
        headers: {
          Authorization: `Bearer ${token}`,
          "x-tenant-id": currentUser?.tenant_id || "ibaoeste",
        },
      });
      const data = await res.json();
      if (data.tableMissing) {
        setTableMissing(true);
        setEvents([]);
        return;
      }
      if (res.ok && data.success) {
        setTableMissing(false);
        const list = data.data || [];
        setEvents(list);
        if (!keepSelection || !selectedEventId) {
          if (list.length > 0) setSelectedEventId(list[0].id);
        } else if (
          selectedEventId &&
          !list.some((ev) => ev.id === selectedEventId)
        ) {
          setSelectedEventId(list[0]?.id || null);
        }
      }
    } catch (err) {
      console.error("Failed to fetch events:", err);
      toast.error("Failed to load assistance events");
    } finally {
      setLoadingEvents(false);
    }
  };

  const fetchRecords = async (overrideEventId = undefined) => {
    const targetEventId =
      overrideEventId !== undefined ? overrideEventId : selectedEventId;
    if (viewMode === "events" && !targetEventId) {
      setRecords([]);
      return;
    }

    setLoadingRecords(true);
    try {
      const token = getAuthToken();
      const params = new URLSearchParams();
      if (viewMode === "events" && targetEventId) {
        params.set("event_id", targetEventId);
      } else {
        if (typeFilter && typeFilter !== "ALL")
          params.set("assistance_type", typeFilter);
        if (dateFrom) params.set("date_from", dateFrom);
        if (dateTo) params.set("date_to", dateTo);
      }
      const res = await fetch(`/api/resident-assistances?${params.toString()}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          "x-tenant-id": currentUser?.tenant_id || "ibaoeste",
        },
      });
      const data = await res.json();
      if (data.tableMissing) {
        setTableMissing(true);
        setRecords([]);
        return;
      }
      if (res.ok && data.success) {
        setRecords(data.data || []);
      }
    } catch (err) {
      console.error("Failed to fetch assistance records:", err);
      toast.error("Failed to load assistance records");
    } finally {
      setLoadingRecords(false);
    }
  };

  useEffect(() => {
    if (!currentUser) return;
    fetchEvents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id]);

  useEffect(() => {
    if (!currentUser) return;
    fetchRecords();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id, viewMode, selectedEventId, typeFilter, dateFrom, dateTo]);

  useEffect(() => {
    const q = residentQuery.trim();
    if (!q || q.length < 2) {
      setResidentResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearchingResidents(true);
      try {
        const token = getAuthToken();
        const res = await fetch(
          `/api/residents/search?q=${encodeURIComponent(q)}&limit=8`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
              "x-tenant-id": currentUser?.tenant_id || "ibaoeste",
            },
          },
        );
        const data = await res.json();
        setResidentResults(data.residents || data.data || []);
      } catch (err) {
        console.error("Resident search error:", err);
      } finally {
        setSearchingResidents(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [residentQuery, currentUser?.tenant_id]);

  const openCreateEventModal = () => {
    setEditingEvent(null);
    setEventForm(emptyEventForm());
    setShowEventModal(true);
  };

  const openEditEventModal = (ev) => {
    setEditingEvent(ev);
    setEventForm({
      event_name: ev.event_name || "",
      assistance_type: ev.assistance_type || "CASH / AYUDA",
      amount: ev.amount ?? "",
      item_details: ev.item_details || "",
      event_date: ev.event_date || new Date().toISOString().split("T")[0],
      remarks: ev.remarks || "",
    });
    setShowEventModal(true);
  };

  const handleSaveEvent = async (e) => {
    e.preventDefault();
    if (!eventForm.event_name.trim()) {
      toast.error("Event name is required");
      return;
    }
    setSavingEvent(true);
    try {
      const token = getAuthToken();
      const url = editingEvent
        ? `/api/assistance-events/${editingEvent.id}`
        : "/api/assistance-events";
      const method = editingEvent ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "x-tenant-id": currentUser?.tenant_id || "ibaoeste",
        },
        body: JSON.stringify(eventForm),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        if (data.tableMissing) setTableMissing(true);
        toast.error(data.message || "Failed to save event");
        return;
      }
      toast.success(editingEvent ? "Event updated" : "Assistance event created");
      setShowEventModal(false);
      setEditingEvent(null);
      if (!editingEvent && data.data?.id) {
        setSelectedEventId(data.data.id);
        setViewMode("events");
      }
      await fetchEvents(true);
    } catch (err) {
      console.error("Save event error:", err);
      toast.error("Failed to save event");
    } finally {
      setSavingEvent(false);
    }
  };

  const toggleEventStatus = async (ev) => {
    const nextStatus = ev.status === "COMPLETED" ? "ACTIVE" : "COMPLETED";
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/assistance-events/${ev.id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "x-tenant-id": currentUser?.tenant_id || "ibaoeste",
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.message || "Failed to update event status");
        return;
      }
      toast.success(`Event marked as ${nextStatus}`);
      fetchEvents(true);
    } catch (err) {
      console.error("Toggle status error:", err);
      toast.error("Failed to update event status");
    }
  };

  const handleDeleteEvent = async (ev) => {
    if (
      !window.confirm(
        `Delete event "${ev.event_name}" and all its recorded recipient entries?`,
      )
    ) {
      return;
    }
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/assistance-events/${ev.id}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
          "x-tenant-id": currentUser?.tenant_id || "ibaoeste",
        },
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.message || "Failed to delete event");
        return;
      }
      toast.success("Event deleted");
      await fetchEvents(false);
    } catch (err) {
      console.error("Delete event error:", err);
      toast.error("Failed to delete event");
    }
  };

  const recordForResident = async (resident, force = false) => {
    if (!resident?.id || !selectedEvent || savingResidentId) return;
    setSavingResidentId(resident.id);
    try {
      const token = getAuthToken();
      const res = await fetch("/api/resident-assistances", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "x-tenant-id": currentUser?.tenant_id || "ibaoeste",
        },
        body: JSON.stringify({
          resident_id: resident.id,
          event_id: selectedEvent.id,
          assistance_type: selectedEvent.assistance_type,
          program_name: selectedEvent.event_name,
          amount: selectedEvent.amount,
          item_details: selectedEvent.item_details,
          date_received: selectedEvent.event_date,
          remarks: selectedEvent.remarks,
          force,
        }),
      });
      const data = await res.json();
      if (res.status === 409 && data.duplicateWarning) {
        setDuplicatePrompt({
          resident,
          recentClaim: data.recentClaim,
          sameEvent: Boolean(data.sameEvent),
        });
        return;
      }
      if (!res.ok || !data.success) {
        toast.error(data.message || "Failed to record assistance");
        return;
      }
      const rName =
        resident.full_name ||
        [resident.first_name, resident.middle_name, resident.last_name]
          .filter(Boolean)
          .join(" ");
      toast.success(`Added ${rName} to ${selectedEvent.event_name}`);
      setDuplicatePrompt(null);
      fetchRecords(selectedEvent.id);
      fetchEvents(true);
    } catch (err) {
      console.error("Record assistance error:", err);
      toast.error("Failed to record assistance");
    } finally {
      setSavingResidentId(null);
    }
  };

  const handleDeleteRecord = async (id) => {
    if (!window.confirm("Remove this assistance record?")) return;
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/resident-assistances/${id}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
          "x-tenant-id": currentUser?.tenant_id || "ibaoeste",
        },
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.message || "Failed to delete record");
        return;
      }
      toast.success("Assistance record removed");
      setRecords((prev) => prev.filter((r) => r.id !== id));
      fetchEvents(true);
    } catch (err) {
      console.error("Delete assistance error:", err);
      toast.error("Failed to delete record");
    }
  };

  const filteredEvents = useMemo(() => {
    const q = eventSearch.trim().toLowerCase();
    if (!q) return events;
    return events.filter(
      (ev) =>
        String(ev.event_name || "").toLowerCase().includes(q) ||
        String(ev.assistance_type || "").toLowerCase().includes(q) ||
        String(ev.item_details || "").toLowerCase().includes(q),
    );
  }, [events, eventSearch]);

  const recordedResidentIdsInEvent = useMemo(() => {
    if (viewMode !== "events" || !selectedEventId) return new Set();
    return new Set(records.map((r) => r.resident_id).filter(Boolean));
  }, [records, viewMode, selectedEventId]);

  const filteredRecords = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    if (!q) return records;
    return records.filter((row) => {
      const rName = String(
        row.residents?.full_name ||
          [
            row.residents?.first_name,
            row.residents?.middle_name,
            row.residents?.last_name,
          ]
            .filter(Boolean)
            .join(" "),
      ).toLowerCase();
      return (
        rName.includes(q) ||
        String(row.assistance_type || "").toLowerCase().includes(q) ||
        String(row.program_name || "").toLowerCase().includes(q) ||
        String(row.item_details || "").toLowerCase().includes(q) ||
        String(row.remarks || "").toLowerCase().includes(q)
      );
    });
  }, [records, logSearch]);

  const totalAmount = useMemo(
    () =>
      filteredRecords.reduce(
        (sum, r) => sum + (r.amount != null ? Number(r.amount) || 0 : 0),
        0,
      ),
    [filteredRecords],
  );

  const totalPages = Math.max(
    1,
    Math.ceil(filteredRecords.length / RECIPIENTS_PER_PAGE),
  );

  const paginatedRecords = useMemo(() => {
    const safePage = Math.min(currentPage, totalPages);
    const start = (safePage - 1) * RECIPIENTS_PER_PAGE;
    return filteredRecords.slice(start, start + RECIPIENTS_PER_PAGE);
  }, [filteredRecords, currentPage, totalPages]);

  useEffect(() => {
    setCurrentPage(1);
  }, [viewMode, selectedEventId, logSearch, typeFilter, dateFrom, dateTo]);

  const exportCsv = () => {
    const headers = [
      "Date Received",
      "Resident Name",
      "Purok",
      "Assistance Type",
      "Event / Program Name",
      "Amount",
      "Item Details",
      "Remarks",
      "Recorded By",
    ];
    const escapeCsv = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [headers.join(",")];
    filteredRecords.forEach((r) => {
      const rName =
        r.residents?.full_name ||
        [r.residents?.first_name, r.residents?.middle_name, r.residents?.last_name]
          .filter(Boolean)
          .join(" ");
      const recorder = r.recorded_by_user
        ? `${r.recorded_by_user.first_name || ""} ${r.recorded_by_user.last_name || ""}`.trim() ||
          r.recorded_by_user.email
        : "";
      lines.push(
        [
          formatDateMmDdYyyy(r.date_received),
          rName,
          r.residents?.purok || "",
          r.assistance_type || "",
          r.program_name || "",
          r.amount ?? "",
          r.item_details || "",
          r.remarks || "",
          recorder,
        ]
          .map(escapeCsv)
          .join(","),
      );
    });
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const prefix =
      viewMode === "events" && selectedEvent
        ? selectedEvent.event_name.toLowerCase().replace(/[^a-z0-9]+/g, "-")
        : "all-records";
    a.download = `barangay-assistance-${prefix}-${new Date().toISOString().split("T")[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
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
                  backend/ADD_RESIDENT_ASSISTANCES.sql
                </code>{" "}
                in your Supabase SQL Editor to enable Barangay Assistance Events and tracking.
              </p>
            </div>
          </div>
        )}

        {/* Top Bar: View Switcher & Create Event */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex bg-white border border-slate-200 rounded-xl p-1 shadow-sm">
            <button
              type="button"
              onClick={() => setViewMode("events")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                viewMode === "events"
                  ? "bg-[#0F2A4A] text-white"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              <HandHeart className="w-3.5 h-3.5" />
              <span>Assistance Events ({events.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("all")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                viewMode === "all"
                  ? "bg-[#0F2A4A] text-white"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>All Records Log</span>
            </button>
          </div>

          <button
            type="button"
            onClick={openCreateEventModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Create Assistance Event</span>
          </button>
        </div>

        {viewMode === "events" ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left Column: Events List */}
            <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
              <div className="p-3 border-b border-slate-100 space-y-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Barangay Assistance Events
                  </h2>
                  <span className="text-[11px] font-semibold text-slate-400">
                    {filteredEvents.length}
                  </span>
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={eventSearch}
                    onChange={(e) => setEventSearch(e.target.value)}
                    placeholder="Search events..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>
              </div>

              <div className="divide-y divide-slate-100 max-h-[620px] overflow-y-auto">
                {loadingEvents ? (
                  <p className="p-6 text-center text-xs text-slate-400">
                    Loading events…
                  </p>
                ) : filteredEvents.length === 0 ? (
                  <div className="p-6 text-center space-y-2">
                    <p className="text-xs text-slate-500">
                      No assistance events yet.
                    </p>
                    <button
                      type="button"
                      onClick={openCreateEventModal}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Create First Event</span>
                    </button>
                  </div>
                ) : (
                  filteredEvents.map((ev) => {
                    const active = ev.id === selectedEventId;
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => {
                          setSelectedEventId(ev.id);
                          setDuplicatePrompt(null);
                        }}
                        className={`w-full text-left p-3 transition-colors ${
                          active
                            ? "bg-emerald-50/80 border-l-4 border-l-emerald-600"
                            : "hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-bold text-slate-900 uppercase leading-snug">
                            {ev.event_name}
                          </p>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase shrink-0 ${
                              ev.status === "COMPLETED"
                                ? "bg-slate-200 text-slate-700"
                                : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            {ev.status || "ACTIVE"}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[9px] font-bold uppercase">
                            {ev.assistance_type}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[10px] text-slate-500 font-mono">
                            <Calendar className="w-3 h-3" />
                            {formatDateMmDdYyyy(ev.event_date)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between mt-2 text-[11px]">
                          <span className="inline-flex items-center gap-1 text-slate-600 font-semibold">
                            <Users className="w-3 h-3 text-slate-400" />
                            {ev.recipient_count || 0} recipients
                          </span>
                          {ev.amount != null ? (
                            <span className="font-bold text-emerald-700">
                              ₱{Number(ev.amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          ) : ev.item_details ? (
                            <span className="text-[10px] text-slate-500 uppercase truncate max-w-[140px]">
                              {ev.item_details}
                            </span>
                          ) : null}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right Column: Selected Event Distribution Workspace */}
            <div className="lg:col-span-8 space-y-4">
              {!selectedEvent ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2 shadow-sm">
                  <HandHeart className="w-8 h-8 text-emerald-600 mx-auto" />
                  <p className="text-sm font-bold text-slate-800">
                    Select or Create an Assistance Event
                  </p>
                  <p className="text-xs text-slate-500">
                    Create an event once (e.g. Christmas Relief 2026, AICS Batch 1), then search and add recipients in one click.
                  </p>
                </div>
              ) : (
                <>
                  {/* Event Summary & Quick-Add Card */}
                  <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h2 className="text-base font-bold text-slate-900 uppercase">
                            {selectedEvent.event_name}
                          </h2>
                          <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold uppercase">
                            {selectedEvent.assistance_type}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              selectedEvent.status === "COMPLETED"
                                ? "bg-slate-200 text-slate-700"
                                : "bg-blue-100 text-blue-800"
                            }`}
                          >
                            {selectedEvent.status || "ACTIVE"}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 text-xs text-slate-600 flex-wrap">
                          <span className="inline-flex items-center gap-1 font-mono">
                            <Calendar className="w-3.5 h-3.5 text-slate-400" />
                            {formatDateMmDdYyyy(selectedEvent.event_date)}
                          </span>
                          {selectedEvent.amount != null && (
                            <span className="font-bold text-emerald-700">
                              ₱{Number(selectedEvent.amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / resident
                            </span>
                          )}
                          {selectedEvent.item_details && (
                            <span className="uppercase font-medium text-slate-700">
                              • {selectedEvent.item_details}
                            </span>
                          )}
                          {selectedEvent.remarks && (
                            <span className="italic uppercase text-slate-500">
                              • {selectedEvent.remarks}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => openEditEventModal(selectedEvent)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold"
                        >
                          <Edit className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleEventStatus(selectedEvent)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold"
                        >
                          {selectedEvent.status === "COMPLETED" ? (
                            <>
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Reopen</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Mark Completed</span>
                            </>
                          )}
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteEvent(selectedEvent)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Search Resident to Add to This Event */}
                    <div className="space-y-2.5">
                      <div className="relative">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={residentQuery}
                          onChange={(e) => setResidentQuery(e.target.value)}
                          placeholder={`Search resident name or EC card number to add to ${selectedEvent.event_name}...`}
                          className="w-full pl-9 pr-4 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                        />
                      </div>

                      {duplicatePrompt && (
                        <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex items-start gap-2 text-xs text-amber-900">
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                            <span>
                              {duplicatePrompt.sameEvent ? (
                                <>
                                  <strong>
                                    {duplicatePrompt.resident.full_name ||
                                      `${duplicatePrompt.resident.first_name} ${duplicatePrompt.resident.last_name}`}
                                  </strong>{" "}
                                  is already recorded in{" "}
                                  <strong>{selectedEvent.event_name}</strong>. Record again?
                                </>
                              ) : (
                                <>
                                  <strong>
                                    {duplicatePrompt.resident.full_name ||
                                      `${duplicatePrompt.resident.first_name} ${duplicatePrompt.resident.last_name}`}
                                  </strong>{" "}
                                  already received{" "}
                                  <strong>
                                    {duplicatePrompt.recentClaim.assistance_type}
                                  </strong>{" "}
                                  on{" "}
                                  <strong>
                                    {formatDateMmDdYyyy(
                                      duplicatePrompt.recentClaim.date_received,
                                    )}
                                  </strong>
                                  . Record anyway?
                                </>
                              )}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => setDuplicatePrompt(null)}
                              className="px-2.5 py-1 bg-white border border-amber-300 text-amber-900 rounded-lg text-xs font-bold"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void recordForResident(duplicatePrompt.resident, true)
                              }
                              className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Confirm Anyway</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {searchingResidents && (
                        <p className="text-xs text-slate-400 px-1">
                          Searching residents…
                        </p>
                      )}

                      {residentResults.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {residentResults.map((resItem) => {
                            const rName =
                              resItem.full_name ||
                              [
                                resItem.first_name,
                                resItem.middle_name,
                                resItem.last_name,
                              ]
                                .filter(Boolean)
                                .join(" ");
                            const alreadyInEvent =
                              recordedResidentIdsInEvent.has(resItem.id);
                            return (
                              <div
                                key={resItem.id}
                                className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50/70"
                              >
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-slate-900 uppercase truncate">
                                    {rName}
                                  </p>
                                  <p className="text-[10px] text-slate-500 uppercase truncate">
                                    {resItem.purok ||
                                      resItem.residential_address ||
                                      "—"}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  disabled={savingResidentId === resItem.id}
                                  onClick={() => void recordForResident(resItem, false)}
                                  className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold disabled:opacity-50 ${
                                    alreadyInEvent
                                      ? "bg-slate-200 hover:bg-slate-300 text-slate-700"
                                      : "bg-emerald-600 hover:bg-emerald-700 text-white"
                                  }`}
                                >
                                  {alreadyInEvent ? (
                                    <>
                                      <Check className="w-3.5 h-3.5" />
                                      <span>Recorded</span>
                                    </>
                                  ) : (
                                    <>
                                      <Plus className="w-3.5 h-3.5" />
                                      <span>
                                        {savingResidentId === resItem.id
                                          ? "Saving…"
                                          : "Add"}
                                      </span>
                                    </>
                                  )}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Event Recipients Table */}
                  <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
                    <div className="p-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                          Event Recipients ({filteredRecords.length})
                        </h3>
                        {totalAmount > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-bold">
                            Total: ₱
                            {totalAmount.toLocaleString(undefined, {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={logSearch}
                          onChange={(e) => setLogSearch(e.target.value)}
                          placeholder="Filter recipients..."
                          className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg w-40"
                        />
                        <button
                          type="button"
                          onClick={exportCsv}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F2A4A] hover:bg-[#173a63] text-white text-xs font-bold"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Export CSV</span>
                        </button>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                            <th className="px-3 py-2">Date</th>
                            <th className="px-3 py-2">Resident</th>
                            <th className="px-3 py-2">Amount / Item</th>
                            <th className="px-3 py-2">Recorded By</th>
                            {isAdmin && (
                              <th className="px-3 py-2 text-right">Action</th>
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {loadingRecords ? (
                            <tr>
                              <td
                                colSpan={isAdmin ? 5 : 4}
                                className="px-3 py-8 text-center text-slate-400"
                              >
                                Loading recipients…
                              </td>
                            </tr>
                          ) : filteredRecords.length === 0 ? (
                            <tr>
                              <td
                                colSpan={isAdmin ? 5 : 4}
                                className="px-3 py-8 text-center text-slate-400"
                              >
                                No recipients added to this event yet. Use the search bar above to add residents.
                              </td>
                            </tr>
                          ) : (
                            paginatedRecords.map((row) => {
                              const rName =
                                row.residents?.full_name ||
                                [
                                  row.residents?.first_name,
                                  row.residents?.middle_name,
                                  row.residents?.last_name,
                                ]
                                  .filter(Boolean)
                                  .join(" ") ||
                                "UNKNOWN RESIDENT";
                              const recorder = row.recorded_by_user
                                ? `${row.recorded_by_user.first_name || ""} ${row.recorded_by_user.last_name || ""}`.trim() ||
                                  row.recorded_by_user.email
                                : "STAFF";
                              return (
                                <tr key={row.id} className="hover:bg-slate-50/70">
                                  <td className="px-3 py-2 whitespace-nowrap font-mono text-[11px] text-slate-600">
                                    {formatDateMmDdYyyy(row.date_received)}
                                  </td>
                                  <td className="px-3 py-2">
                                    <p className="font-bold text-slate-900 uppercase">
                                      {rName}
                                    </p>
                                    <p className="text-[10px] text-slate-500 uppercase">
                                      {row.residents?.purok || "—"}
                                    </p>
                                  </td>
                                  <td className="px-3 py-2">
                                    {row.amount != null && (
                                      <p className="font-bold text-emerald-700">
                                        ₱
                                        {Number(row.amount).toLocaleString(
                                          undefined,
                                          {
                                            minimumFractionDigits: 2,
                                            maximumFractionDigits: 2,
                                          },
                                        )}
                                      </p>
                                    )}
                                    {row.item_details && (
                                      <p className="text-[11px] text-slate-700 uppercase">
                                        {row.item_details}
                                      </p>
                                    )}
                                  </td>
                                  <td className="px-3 py-2 text-[11px] text-slate-600 uppercase">
                                    {recorder}
                                  </td>
                                  {isAdmin && (
                                    <td className="px-3 py-2 text-right">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleDeleteRecord(row.id)
                                        }
                                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                                        title="Delete record (Admin only)"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </td>
                                  )}
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                    <Pagination
                      currentPage={Math.min(currentPage, totalPages)}
                      totalPages={totalPages}
                      onPageChange={setCurrentPage}
                      totalItems={filteredRecords.length}
                      itemsPerPage={RECIPIENTS_PER_PAGE}
                    />
                  </div>
                </>
              )}
            </div>
          </div>
        ) : (
          /* All Records Log View */
          <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  All Assistance Records ({filteredRecords.length})
                </h2>
                {totalAmount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-bold">
                    Total: ₱
                    {totalAmount.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Filter log..."
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg w-36"
                />
                <select
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg font-semibold uppercase"
                >
                  <option value="ALL">All Types</option>
                  {ASSISTANCE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="px-2 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="px-2 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
                <button
                  type="button"
                  onClick={exportCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F2A4A] hover:bg-[#173a63] text-white text-xs font-bold"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Resident</th>
                    <th className="px-3 py-2">Type & Event</th>
                    <th className="px-3 py-2">Amount / Item</th>
                    <th className="px-3 py-2">Remarks</th>
                    <th className="px-3 py-2">Recorded By</th>
                    {isAdmin && <th className="px-3 py-2 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {loadingRecords ? (
                    <tr>
                      <td
                        colSpan={isAdmin ? 7 : 6}
                        className="px-3 py-8 text-center text-slate-400"
                      >
                        Loading assistance records…
                      </td>
                    </tr>
                  ) : filteredRecords.length === 0 ? (
                    <tr>
                      <td
                        colSpan={isAdmin ? 7 : 6}
                        className="px-3 py-8 text-center text-slate-400"
                      >
                        No assistance records found.
                      </td>
                    </tr>
                  ) : (
                    paginatedRecords.map((row) => {
                      const rName =
                        row.residents?.full_name ||
                        [
                          row.residents?.first_name,
                          row.residents?.middle_name,
                          row.residents?.last_name,
                        ]
                          .filter(Boolean)
                          .join(" ") ||
                        "UNKNOWN RESIDENT";
                      const recorder = row.recorded_by_user
                        ? `${row.recorded_by_user.first_name || ""} ${row.recorded_by_user.last_name || ""}`.trim() ||
                          row.recorded_by_user.email
                        : "STAFF";
                      return (
                        <tr key={row.id} className="hover:bg-slate-50/70">
                          <td className="px-3 py-2 whitespace-nowrap font-mono text-[11px] text-slate-600">
                            {formatDateMmDdYyyy(row.date_received)}
                          </td>
                          <td className="px-3 py-2">
                            <p className="font-bold text-slate-900 uppercase">
                              {rName}
                            </p>
                            <p className="text-[10px] text-slate-500 uppercase">
                              {row.residents?.purok || "—"}
                            </p>
                          </td>
                          <td className="px-3 py-2">
                            <span className="inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold uppercase">
                              {row.assistance_type}
                            </span>
                            {row.program_name && (
                              <p className="text-[11px] font-semibold text-slate-700 uppercase mt-0.5">
                                {row.program_name}
                              </p>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            {row.amount != null && (
                              <p className="font-bold text-emerald-700">
                                ₱
                                {Number(row.amount).toLocaleString(undefined, {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}
                              </p>
                            )}
                            {row.item_details && (
                              <p className="text-[11px] text-slate-700 uppercase">
                                {row.item_details}
                              </p>
                            )}
                          </td>
                          <td className="px-3 py-2 text-[11px] text-slate-600 uppercase">
                            {row.remarks ? (
                              <p className="italic">{row.remarks}</p>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-3 py-2 text-[11px] text-slate-600 uppercase">
                            {recorder}
                          </td>
                          {isAdmin && (
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                onClick={() => void handleDeleteRecord(row.id)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                                title="Delete record (Admin only)"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <Pagination
              currentPage={Math.min(currentPage, totalPages)}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
              totalItems={filteredRecords.length}
              itemsPerPage={RECIPIENTS_PER_PAGE}
            />
          </div>
        )}
      </div>

      {/* Create / Edit Event Modal */}
      {showEventModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between bg-[#0F2A4A] text-white">
              <h3 className="text-sm font-bold uppercase tracking-wide">
                {editingEvent
                  ? "Edit Assistance Event"
                  : "Create Barangay Assistance Event"}
              </h3>
              <button
                type="button"
                onClick={() => setShowEventModal(false)}
                className="p-1 rounded-lg hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEvent} className="p-5 space-y-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Event / Program Name *
                </label>
                <input
                  type="text"
                  required
                  value={eventForm.event_name}
                  onChange={(e) =>
                    setEventForm((f) => ({
                      ...f,
                      event_name: e.target.value.toUpperCase(),
                    }))
                  }
                  placeholder="E.G. CHRISTMAS RELIEF 2026"
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg uppercase"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Assistance Type *
                  </label>
                  <select
                    value={eventForm.assistance_type}
                    onChange={(e) =>
                      setEventForm((f) => ({
                        ...f,
                        assistance_type: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg font-semibold uppercase"
                  >
                    {ASSISTANCE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Event Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={eventForm.event_date}
                    onChange={(e) =>
                      setEventForm((f) => ({ ...f, event_date: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Amount per Resident (₱)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={eventForm.amount}
                    onChange={(e) =>
                      setEventForm((f) => ({ ...f, amount: e.target.value }))
                    }
                    placeholder="0.00"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Item / In-Kind Details
                  </label>
                  <input
                    type="text"
                    value={eventForm.item_details}
                    onChange={(e) =>
                      setEventForm((f) => ({
                        ...f,
                        item_details: e.target.value.toUpperCase(),
                      }))
                    }
                    placeholder="E.G. 1 SAKO BIGAS + GROCERY"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg uppercase"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Remarks / Description
                </label>
                <input
                  type="text"
                  value={eventForm.remarks}
                  onChange={(e) =>
                    setEventForm((f) => ({
                      ...f,
                      remarks: e.target.value.toUpperCase(),
                    }))
                  }
                  placeholder="OPTIONAL NOTES"
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg uppercase"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowEventModal(false)}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEvent}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>
                    {savingEvent
                      ? "Saving…"
                      : editingEvent
                        ? "Save Changes"
                        : "Create Event"}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

BarangayAssistancePage.getLayout = (page) => (
  <Layout
    title="Barangay Assistance"
    subtitle="Create assistance events and record resident recipients"
  >
    {page}
  </Layout>
);
