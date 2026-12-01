import { useEffect, useState } from "react";
import { HandHeart, Plus, Trash2, AlertTriangle, Calendar, Check } from "lucide-react";
import toast from "react-hot-toast";
import { getAuthToken } from "@/lib/auth";
import Pagination from "@/components/UI/Pagination";

export const ASSISTANCE_TYPES = [
  "CASH / AYUDA",
  "MEDICAL",
  "BURIAL",
  "FOOD PACK / RELIEF",
  "EDUCATIONAL",
  "SENIOR / PWD",
  "LIVELIHOOD",
  "OTHER",
];

function formatDateMmDdYyyy(raw) {
  if (!raw) return "—";
  const m = String(raw).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[2]}/${m[3]}/${m[1]}`;
  return String(raw);
}

export default function ResidentAssistanceSection({ resident, currentUser }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [tableMissing, setTableMissing] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [duplicateConfirm, setDuplicateConfirm] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 5;
  const [form, setForm] = useState({
    assistance_type: "CASH / AYUDA",
    program_name: "",
    amount: "",
    item_details: "",
    date_received: new Date().toISOString().split("T")[0],
    remarks: "",
  });

  const isAdmin = ["admin", "superadmin", "super_admin"].includes(
    String(currentUser?.role || "").toLowerCase(),
  );

  const fetchAssistances = async () => {
    if (!resident?.id) return;
    setLoading(true);
    try {
      const token = getAuthToken();
      const res = await fetch(
        `/api/resident-assistances?resident_id=${resident.id}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            "x-tenant-id": resident.tenant_id || currentUser?.tenant_id || "ibaoeste",
          },
        },
      );
      const data = await res.json();
      if (data.success) {
        setItems(data.data || []);
        setTableMissing(Boolean(data.tableMissing));
      }
    } catch (err) {
      console.error("Failed to fetch resident assistances:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setShowAddForm(false);
    setDuplicateConfirm(null);
    setCurrentPage(1);
    fetchAssistances();
  }, [resident?.id]);

  const totalPages = Math.max(1, Math.ceil(items.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedItems = items.slice(
    (safePage - 1) * ITEMS_PER_PAGE,
    safePage * ITEMS_PER_PAGE,
  );

  const submitAssistance = async (force = false) => {
    if (!resident?.id || saving) return;
    setSaving(true);
    try {
      const token = getAuthToken();
      const res = await fetch("/api/resident-assistances", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "x-tenant-id": resident.tenant_id || currentUser?.tenant_id || "ibaoeste",
        },
        body: JSON.stringify({
          resident_id: resident.id,
          ...form,
          force,
        }),
      });
      const data = await res.json();
      if (res.status === 409 && data.duplicateWarning) {
        setDuplicateConfirm(data.recentClaim);
        return;
      }
      if (!res.ok || !data.success) {
        toast.error(data.message || "Failed to record assistance");
        return;
      }
      toast.success("Barangay assistance recorded");
      setDuplicateConfirm(null);
      setShowAddForm(false);
      setForm({
        assistance_type: "CASH / AYUDA",
        program_name: "",
        amount: "",
        item_details: "",
        date_received: new Date().toISOString().split("T")[0],
        remarks: "",
      });
      fetchAssistances();
    } catch (err) {
      console.error("Record assistance error:", err);
      toast.error("Failed to record assistance");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    if (!isAdmin) return;
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/resident-assistances/${id}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
          "x-tenant-id": resident.tenant_id || currentUser?.tenant_id || "ibaoeste",
        },
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.message || "Failed to delete record");
        return;
      }
      toast.success("Assistance record removed");
      setItems((prev) => prev.filter((it) => it.id !== id));
    } catch (err) {
      console.error("Delete assistance error:", err);
      toast.error("Failed to delete record");
    }
  };

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-2.5 space-y-2">
      <div className="flex items-center justify-between gap-2 border-b border-gray-100 pb-1.5">
        <div className="flex items-center gap-1.5">
          <HandHeart className="w-3.5 h-3.5 text-emerald-700" />
          <h3 className="text-[10px] font-bold uppercase tracking-wider text-gray-700">
            Barangay Assistance Received ({items.length})
          </h3>
        </div>
        {!tableMissing && (
          <button
            type="button"
            onClick={() => {
              setDuplicateConfirm(null);
              setShowAddForm((v) => !v);
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold transition-colors"
          >
            <Plus className="w-3 h-3" />
            <span>{showAddForm ? "Close" : "Add Assistance"}</span>
          </button>
        )}
      </div>

      {tableMissing && (
        <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
          Run <code className="font-mono font-bold">backend/ADD_RESIDENT_ASSISTANCES.sql</code> in Supabase SQL Editor to enable Barangay Assistance tracking.
        </p>
      )}

      {showAddForm && (
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label className="block text-[9px] font-bold uppercase text-gray-500 mb-0.5">
                Assistance Type *
              </label>
              <select
                value={form.assistance_type}
                onChange={(e) =>
                  setForm((f) => ({ ...f, assistance_type: e.target.value }))
                }
                className="w-full px-2 py-1.5 text-xs bg-white border border-gray-300 rounded-md font-semibold uppercase"
              >
                {ASSISTANCE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[9px] font-bold uppercase text-gray-500 mb-0.5">
                Program / Event Name
              </label>
              <input
                type="text"
                value={form.program_name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, program_name: e.target.value.toUpperCase() }))
                }
                placeholder="E.G. AICS MEDICAL"
                className="w-full px-2 py-1.5 text-xs bg-white border border-gray-300 rounded-md uppercase"
              />
            </div>
            <div>
              <label className="block text-[9px] font-bold uppercase text-gray-500 mb-0.5">
                Date Received *
              </label>
              <input
                type="date"
                value={form.date_received}
                onChange={(e) =>
                  setForm((f) => ({ ...f, date_received: e.target.value }))
                }
                className="w-full px-2 py-1.5 text-xs bg-white border border-gray-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-[9px] font-bold uppercase text-gray-500 mb-0.5">
                Amount (₱)
              </label>
              <input
                type="number"
                step="0.01"
                value={form.amount}
                onChange={(e) =>
                  setForm((f) => ({ ...f, amount: e.target.value }))
                }
                placeholder="0.00"
                className="w-full px-2 py-1.5 text-xs bg-white border border-gray-300 rounded-md"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[9px] font-bold uppercase text-gray-500 mb-0.5">
                Item / In-Kind Details
              </label>
              <input
                type="text"
                value={form.item_details}
                onChange={(e) =>
                  setForm((f) => ({ ...f, item_details: e.target.value.toUpperCase() }))
                }
                placeholder="E.G. 1 SAKO BIGAS"
                className="w-full px-2 py-1.5 text-xs bg-white border border-gray-300 rounded-md uppercase"
              />
            </div>
          </div>
          <div>
            <label className="block text-[9px] font-bold uppercase text-gray-500 mb-0.5">
              Remarks
            </label>
            <input
              type="text"
              value={form.remarks}
              onChange={(e) =>
                setForm((f) => ({ ...f, remarks: e.target.value.toUpperCase() }))
              }
              placeholder="OPTIONAL STAFF NOTES"
              className="w-full px-2 py-1.5 text-xs bg-white border border-gray-300 rounded-md uppercase"
            />
          </div>

          {duplicateConfirm && (
            <div className="bg-amber-50 border border-amber-300 rounded-md p-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-start gap-2 text-[11px] text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  Duplicate warning: Resident already received{" "}
                  <strong>{duplicateConfirm.assistance_type}</strong> on{" "}
                  <strong>{formatDateMmDdYyyy(duplicateConfirm.date_received)}</strong>.
                  Record anyway?
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setDuplicateConfirm(null)}
                  className="px-2 py-1 bg-white border border-amber-300 text-amber-900 rounded text-[10px] font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void submitAssistance(true)}
                  disabled={saving}
                  className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded text-[10px] font-bold"
                >
                  Confirm Anyway
                </button>
              </div>
            </div>
          )}

          {!duplicateConfirm && (
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-2.5 py-1 bg-white border border-gray-300 text-gray-700 rounded text-[11px] font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void submitAssistance(false)}
                disabled={saving}
                className="inline-flex items-center gap-1 px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[11px] font-bold disabled:opacity-50"
              >
                <Check className="w-3 h-3" />
                <span>{saving ? "Saving…" : "Save Assistance"}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {loading ? (
        <p className="text-[11px] text-gray-400 py-2">Loading assistance records…</p>
      ) : items.length === 0 ? (
        <p className="text-[11px] text-gray-400 py-2">
          No barangay assistance recorded for this resident yet.
        </p>
      ) : (
        <>
        <div className="space-y-1.5">
          {paginatedItems.map((item) => {
            const recorderName = item.recorded_by_user
              ? `${item.recorded_by_user.first_name || ""} ${item.recorded_by_user.last_name || ""}`.trim() ||
                item.recorded_by_user.email
              : null;
            return (
              <div
                key={item.id}
                className="flex items-start justify-between gap-2 rounded-md border border-gray-100 bg-gray-50/70 px-2.5 py-1.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-bold uppercase">
                      {item.assistance_type}
                    </span>
                    {item.program_name && (
                      <span className="text-[11px] font-bold text-gray-900 uppercase truncate">
                        {item.program_name}
                      </span>
                    )}
                    {item.amount != null && (
                      <span className="text-[11px] font-bold text-emerald-700">
                        ₱{Number(item.amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    )}
                  </div>
                  {item.item_details && (
                    <p className="text-[11px] text-gray-700 uppercase mt-0.5">
                      {item.item_details}
                    </p>
                  )}
                  <div className="flex items-center gap-2 text-[10px] text-gray-500 mt-0.5 flex-wrap">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      {formatDateMmDdYyyy(item.date_received)}
                    </span>
                    {recorderName && (
                      <span className="uppercase">BY: {recorderName}</span>
                    )}
                    {item.remarks && (
                      <span className="italic uppercase">· {item.remarks}</span>
                    )}
                  </div>
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => void handleDelete(item.id)}
                    className="p-1 text-gray-400 hover:text-rose-600 rounded transition-colors shrink-0"
                    title="Delete record (Admin only)"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <Pagination
          currentPage={safePage}
          totalPages={totalPages}
          onPageChange={setCurrentPage}
          totalItems={items.length}
          itemsPerPage={ITEMS_PER_PAGE}
        />
        </>
      )}
    </div>
  );
}
