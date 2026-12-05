import React, { useState, useEffect, useRef } from "react";
import {
  X,
  Search,
  Mail,
  MapPin,
  CheckCircle,
  AlertCircle,
  Pill,
  User,
  Send,
  Copy,
  Check,
} from "lucide-react";
import ResidentSearchModal from "../Modals/ResidentSearchModal";
import MobileNumberInput, {
  isValidPhMobile,
  phMobileDigits,
} from "./MobileNumberInput";
import { formatResidentPurokForPortal } from "@/lib/addressHelper";
import { DEFAULT_LIBRENG_GAMOT_MEDICINES } from "@/lib/librengGamotConfig";
import useScrollLock from "@/lib/useScrollLock";
import useMobileModalViewport, {
  certModalOverlayClass,
  certModalBackdropClass,
  certModalPanelClass,
  certModalBodyClass,
  certModalScrollClass,
  certModalFooterClass,
} from "@/lib/useMobileModalViewport";

const EMPTY_MEDICINE_SLOTS = () =>
  Array.from({ length: 5 }, (_, idx) => ({
    slot: idx + 1,
    name: "",
    quantity: "",
  }));

export default function LibrengGamotModal({
  isOpen,
  onClose,
  isDemo = false,
  tenantConfig = {},
}) {
  const tenantId = tenantConfig?.tenant_id || (isDemo ? "demo" : "ibaoeste");
  const primaryColor = tenantConfig?.primaryColor || "#059669";

  const [isResidentModalOpen, setIsResidentModalOpen] = useState(false);
  const [medicineOptions, setMedicineOptions] = useState(
    DEFAULT_LIBRENG_GAMOT_MEDICINES,
  );
  const [resident, setResident] = useState(null);
  const [fullName, setFullName] = useState("");
  const [purok, setPurok] = useState("");
  const [contactNumber, setContactNumber] = useState("");
  const [email, setEmail] = useState("");
  const [medicines, setMedicines] = useState(EMPTY_MEDICINE_SLOTS);
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [controlNumber, setControlNumber] = useState("");
  const [showSuccess, setShowSuccess] = useState(false);
  const [copied, setCopied] = useState(false);

  const panelRef = useRef(null);
  useScrollLock(isOpen);
  useMobileModalViewport(panelRef, isOpen && !showSuccess);

  useEffect(() => {
    if (!isOpen) {
      setResident(null);
      setFullName("");
      setPurok("");
      setContactNumber("");
      setEmail("");
      setMedicines(EMPTY_MEDICINE_SLOTS());
      setErrors({});
      setSubmitError("");
      setControlNumber("");
      setShowSuccess(false);
      setCopied(false);
      return;
    }

    let active = true;
    fetch(`/api/portal/libreng-gamot-medicines?tenantId=${encodeURIComponent(tenantId)}`, {
      headers: { "x-tenant-id": tenantId },
    })
      .then((res) => res.json())
      .then((data) => {
        if (active && data?.success && Array.isArray(data.medicines) && data.medicines.length > 0) {
          setMedicineOptions(data.medicines);
        }
      })
      .catch(() => { });

    return () => {
      active = false;
    };
  }, [isOpen, tenantId]);

  if (!isOpen) return null;

  const handleResidentSelect = (selected) => {
    setResident(selected);
    setFullName(selected.full_name || "");
    setPurok(
      formatResidentPurokForPortal(selected) || selected.purok || "",
    );
    setContactNumber("");
    setIsResidentModalOpen(false);
    setErrors((prev) => ({
      ...prev,
      resident: false,
      contactNumber: false,
    }));
  };

  const handleMedicineChange = (index, field, value) => {
    setMedicines((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        if (field === "name") {
          return {
            ...row,
            name: value,
            quantity: value ? row.quantity || "1" : "",
          };
        }
        const cleanedQty = value === "" ? "" : value.replace(/[^0-9]/g, "");
        return { ...row, quantity: cleanedQty };
      }),
    );
    setErrors((prev) => ({ ...prev, medicines: false, [`med_${index}`]: false }));
  };

  const validate = () => {
    const nextErrors = {};
    if (!resident?.id || !fullName.trim()) {
      nextErrors.resident = "Please select a resident from the census directory.";
    }
    const digits = phMobileDigits(contactNumber);
    if (!digits || !isValidPhMobile(contactNumber)) {
      nextErrors.contactNumber =
        "Please enter a valid 11-digit mobile number (09XXXXXXXXX).";
    }
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      nextErrors.email =
        "Please enter a valid email address to receive notifications.";
    }

    const filledRows = medicines.filter((m) => m.name.trim() !== "");
    if (filledRows.length === 0) {
      nextErrors.medicines =
        "Please select at least 1 medicine and enter its quantity.";
    } else {
      medicines.forEach((m, idx) => {
        if (m.name.trim() && (!m.quantity || parseInt(m.quantity, 10) <= 0)) {
          nextErrors[`med_${idx}`] = "Enter a valid quantity (1 or more).";
        }
      });
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e?.preventDefault();
    setSubmitError("");
    if (!validate()) return;

    setIsSubmitting(true);
    try {
      const selectedMedicines = medicines
        .filter((m) => m.name.trim() && parseInt(m.quantity, 10) > 0)
        .map((m) => ({
          name: m.name.trim(),
          quantity: parseInt(m.quantity, 10),
        }));

      const response = await fetch("/api/portal/submit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-tenant-id": tenantId,
        },
        body: JSON.stringify({
          type: "libreng_gamot",
          formData: {
            residentId: resident.id,
            fullName: resident.full_name,
            age: resident.age || "",
            sex: resident.gender || resident.sex || "",
            civilStatus: resident.civil_status || "",
            dateOfBirth: resident.date_of_birth || "",
            placeOfBirth: resident.place_of_birth || "",
            purok,
            contactNumber: phMobileDigits(contactNumber),
            email: email.trim(),
            medicines: selectedMedicines,
            pickupMethod: "pickup",
          },
        }),
      });

      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.message || "Failed to submit Libreng Gamot request.");
      }

      setControlNumber(result.referenceNumber);
      setShowSuccess(true);
    } catch (err) {
      setSubmitError(err.message || "Submission failed. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyControlNo = async () => {
    if (!controlNumber) return;
    try {
      await navigator.clipboard.writeText(controlNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { }
  };

  const handleTrackRedirect = () => {
    if (typeof window !== "undefined") {
      window.__pendingScrollTarget = "track";
    }
    onClose();
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("brgydesk:auto-track", {
          detail: { ref: controlNumber },
        }),
      );
      const scrollToTrack = () => {
        const trackElem = document.getElementById("track");
        if (trackElem) {
          const navOffset = 80;
          const y =
            trackElem.getBoundingClientRect().top +
            (window.pageYOffset || window.scrollY || 0) -
            navOffset;
          window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
        } else {
          window.location.href = `/track-status?ref=${encodeURIComponent(controlNumber)}`;
        }
      };
      scrollToTrack();
      setTimeout(scrollToTrack, 100);
      setTimeout(scrollToTrack, 300);
    }
  };

  return (
    <>
      <div className={certModalOverlayClass}>
        <div
          className={certModalBackdropClass}
          onClick={!isSubmitting ? onClose : undefined}
        />

        {showSuccess ? (
          <div className="relative z-10 w-full max-w-md bg-white rounded-3xl shadow-2xl border border-gray-100 p-6 md:p-8 text-center animate-in fade-in zoom-in-95 duration-200">
            <div className="w-16 h-16 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto mb-4">
              <CheckCircle className="w-9 h-9 text-emerald-600" />
            </div>
            <h3 className="text-xl font-black text-gray-900 mb-1">
              Libreng Gamot Request Submitted
            </h3>
            <p className="text-sm text-gray-500 mb-5">
              Your request has been recorded. Save your System Control Number to track the status.
            </p>

            <div className="bg-emerald-50/80 border border-emerald-200 rounded-2xl p-4 mb-5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 mb-1">
                System Control Number
              </p>
              <div className="flex items-center justify-center gap-2">
                <span className="text-2xl font-black tracking-wider text-emerald-900">
                  {controlNumber}
                </span>
                <button
                  type="button"
                  onClick={handleCopyControlNo}
                  className="p-1.5 rounded-lg bg-white border border-emerald-200 text-emerald-700 hover:bg-emerald-100 transition-colors"
                  title="Copy control number"
                >
                  {copied ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="bg-blue-50/80 border border-blue-200 rounded-xl p-3.5 mb-5 text-left">
              <div className="flex items-start gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-blue-100 flex items-center justify-center shrink-0 mt-0.5">
                  <Search className="w-3.5 h-3.5 text-blue-700" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold text-blue-950 uppercase tracking-wider mb-0.5">
                    Request Tracking
                  </p>
                  <p className="text-xs text-blue-800 leading-relaxed">
                    You can monitor the real-time status and approval progress of your request using Request Tracking.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleTrackRedirect}
                className="w-full py-3.5 px-4 text-white rounded-xl font-bold text-sm shadow-md hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-2"
                style={{ backgroundColor: primaryColor }}
              >
                <Search className="w-4 h-4" />
                Track My Request
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-full py-3 rounded-xl font-bold text-gray-700 bg-gray-100 hover:bg-gray-200 transition-colors text-sm"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <div ref={panelRef} className={certModalPanelClass}>
            {/* Header */}
            <div
              className="px-5 py-4 text-white flex items-center justify-between shrink-0"
              style={{ backgroundColor: primaryColor }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <Pill className="w-5 h-5 text-white" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base md:text-lg font-black leading-tight truncate">
                    Libreng Gamot Request
                  </h3>
                  <p className="text-xs text-white/80 truncate">
                    Free Medicine Request Form · Barangay Health Program
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="p-1.5 rounded-lg hover:bg-white/15 transition-colors shrink-0"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <form onSubmit={handleSubmit} className={certModalBodyClass}>
              <div className={certModalScrollClass}>
                {submitError && (
                  <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-red-700 text-xs font-medium">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{submitError}</span>
                  </div>
                )}

                {/* Section 1: From Census */}
                <div className="mb-5 p-4 rounded-2xl bg-gray-50 border border-gray-200 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-black uppercase tracking-wider text-gray-600 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5" />
                      From Census Record
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsResidentModalOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white shadow-sm hover:opacity-90 transition-opacity"
                      style={{ backgroundColor: primaryColor }}
                    >
                      <Search className="w-3.5 h-3.5" />
                      {resident ? "Change Resident" : "Search Census"}
                    </button>
                  </div>

                  {/* Name of Resident */}
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Name of Resident <span className="text-red-500">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsResidentModalOpen(true)}
                      className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-sm font-semibold flex items-center justify-between transition-colors ${errors.resident
                          ? "border-red-400 bg-red-50/40 text-red-700"
                          : fullName
                            ? "border-emerald-300 bg-white text-gray-900"
                            : "border-gray-300 bg-white text-gray-400 hover:border-gray-400"
                        }`}
                    >
                      <span className="truncate">
                        {fullName || "Tap to search and select resident from census..."}
                      </span>
                      <Search className="w-4 h-4 text-gray-400 shrink-0 ml-2" />
                    </button>
                    {errors.resident && (
                      <p className="text-xs text-red-600 mt-1">{errors.resident}</p>
                    )}
                  </div>

                  {/* Purok */}
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Purok
                    </label>
                    <div className="relative">
                      <MapPin className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
                      <input
                        type="text"
                        value={purok}
                        readOnly
                        placeholder="Auto-filled from census record"
                        className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-gray-200 bg-gray-100 text-sm text-gray-700 font-medium"
                      />
                    </div>
                  </div>

                  {/* Contact Number */}
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Contact Number <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <MobileNumberInput
                        value={contactNumber}
                        onChange={(e) => {
                          const val = typeof e === "string" ? e : e?.target?.value || "";
                          setContactNumber(val);
                          setErrors((prev) => ({ ...prev, contactNumber: false }));
                        }}
                        error={Boolean(errors.contactNumber)}
                      />
                    </div>
                    {errors.contactNumber && (
                      <p className="text-xs text-red-600 mt-1">
                        {errors.contactNumber}
                      </p>
                    )}
                  </div>

                  {/* Email Address */}
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Email Address <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          setErrors((prev) => ({ ...prev, email: false }));
                        }}
                        placeholder="juandelacruz@email.com"
                        className={`w-full pl-9 pr-3 py-2.5 rounded-xl border text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 ${errors.email
                            ? "border-red-400 bg-red-50/40 text-red-700"
                            : "border-gray-300 bg-white text-gray-900"
                          }`}
                      />
                    </div>
                    {errors.email ? (
                      <p className="text-xs text-red-600 mt-1">{errors.email}</p>
                    ) : (
                      <p className="text-[11px] text-gray-500 mt-1">
                        We will send request updates and notifications to this email.
                      </p>
                    )}
                  </div>
                </div>

                {/* Section 2: Medicine 1 - 5 */}
                <div className="p-4 rounded-2xl bg-white border border-gray-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-black uppercase tracking-wider text-gray-600 flex items-center gap-1.5">
                      <Pill className="w-3.5 h-3.5 text-emerald-600" />
                      Requested Medicines (Up to 5)
                    </span>
                    <span className="text-[11px] text-gray-400 font-medium">
                      Select medicine &amp; quantity
                    </span>
                  </div>

                  {errors.medicines && (
                    <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                      {errors.medicines}
                    </div>
                  )}

                  <div className="grid grid-cols-12 gap-2 text-[11px] font-bold text-gray-500 uppercase tracking-wider px-1">
                    <div className="col-span-8">Medicine (Drop Down)</div>
                    <div className="col-span-4">Quantity</div>
                  </div>

                  <div className="space-y-2.5">
                    {medicines.map((row, idx) => (
                      <div key={row.slot}>
                        <div className="grid grid-cols-12 gap-2 items-center">
                          <div className="col-span-8">
                            <select
                              value={row.name}
                              onChange={(e) =>
                                handleMedicineChange(idx, "name", e.target.value)
                              }
                              aria-label={`Medicine ${row.slot}`}
                              className="w-full px-3 py-2.5 rounded-xl border border-gray-300 bg-white text-sm text-gray-800 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                            >
                              <option value="">
                                -- Medicine {row.slot} --
                              </option>
                              {medicineOptions.map((med) => (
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
                              inputMode="numeric"
                              value={row.quantity}
                              onChange={(e) =>
                                handleMedicineChange(idx, "quantity", e.target.value)
                              }
                              disabled={!row.name}
                              placeholder="Qty"
                              aria-label={`Medicine ${row.slot} Quantity`}
                              className={`w-full px-3 py-2.5 rounded-xl border text-sm font-semibold text-center focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 ${!row.name
                                  ? "bg-gray-100 border-gray-200 text-gray-400 cursor-not-allowed"
                                  : errors[`med_${idx}`]
                                    ? "bg-red-50 border-red-400 text-red-700"
                                    : "bg-white border-gray-300 text-gray-900"
                                }`}
                            />
                          </div>
                        </div>
                        {errors[`med_${idx}`] && (
                          <p className="text-[11px] text-red-600 mt-1 pl-1">
                            {errors[`med_${idx}`]}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className={certModalFooterClass}>
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSubmitting}
                  className="px-4 py-2.5 rounded-xl border border-gray-300 text-gray-700 font-bold text-sm hover:bg-gray-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 sm:flex-initial px-6 py-2.5 rounded-xl text-white font-bold text-sm shadow-md hover:opacity-90 transition-opacity flex items-center justify-center gap-2 disabled:opacity-50"
                  style={{ backgroundColor: primaryColor }}
                >
                  {isSubmitting ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      Submitting...
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4" />
                      Submit
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>

      {isResidentModalOpen && (
        <ResidentSearchModal
          isOpen={isResidentModalOpen}
          onClose={() => setIsResidentModalOpen(false)}
          onSelect={handleResidentSelect}
          tenantId={tenantId}
          accentColor={primaryColor}
        />
      )}
    </>
  );
}
