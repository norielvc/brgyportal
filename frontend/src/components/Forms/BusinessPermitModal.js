import React, { useState, useEffect, useRef } from 'react';
import { X, FileText, Search, Mail, Send, CheckCircle, ChevronRight, AlertCircle, Building2, MapPin, Store } from 'lucide-react';
import ResidentSearchModal from '../Modals/ResidentSearchModal';
import { getStrings } from '../../lib/certLang';
import LanguageGate from './LanguageGate';
import { formatResidentPurokForPortal } from '@/lib/addressHelper';
import MobileNumberInput, { formatPhMobile, isValidPhMobile, maskPhMobile, phMobileDigits } from './MobileNumberInput';
import useScrollLock from '@/lib/useScrollLock';
import useMobileModalViewport, {
  certModalOverlayClass,
  certModalBackdropClass,
  certModalPanelClass,
  certModalBodyClass,
  certModalScrollClass,
  certModalFooterClass,
  certModalFooterBackClass,
  certModalFooterPrimaryClass,
} from '@/lib/useMobileModalViewport';

const BUSINESS_TYPES = [
  'SARI-SARI STORE', 'CARINDERIA / EATERY', 'BAKERY', 'SALON / BARBERSHOP',
  'REPAIR SHOP', 'INTERNET CAFE', 'PHARMACY / DRUGSTORE', 'HARDWARE STORE',
  'CLOTHING / BOUTIQUE', 'GROCERY STORE', 'WATER REFILLING STATION',
  'LAUNDRY SHOP', 'PRINTING / PHOTOCOPYING', 'RICE DEALER', 'LIVESTOCK / POULTRY',
  'CONSTRUCTION MATERIALS', 'FOOD STALL / KIOSK', 'TRANSPORT / TRICYCLE OPERATOR',
  'LENDING / FINANCING', 'OTHER RETAIL BUSINESS', 'OTHER SERVICE BUSINESS',
].sort((a, b) => a.localeCompare(b));

export default function BusinessPermitModal({ isOpen, onClose, isDemo = false, tenantConfig = {} }) {
  const [currentStep, setCurrentStep] = useState(1);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [isResidentModalOpen, setIsResidentModalOpen] = useState(false);
  const [errors, setErrors] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notification, setNotification] = useState(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const [consentExpanded, setConsentExpanded] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [lang, setLang] = useState(null);
  const [contactMasked, setContactMasked] = useState(false);
  const [activeBusinesses, setActiveBusinesses] = useState([]);
  const [loadingBusinesses, setLoadingBusinesses] = useState(false);
  const [businessSearchQuery, setBusinessSearchQuery] = useState('');
  const [selectedRenewalBusiness, setSelectedRenewalBusiness] = useState(null);
  const t = getStrings(lang || "tl");

  const [formData, setFormData] = useState({
    // Owner info
    ownerFullName: '', residentId: null, age: '', sex: '', civilStatus: '',
    purok: '', subdivision: '',
    ownerAddress: '', dateOfBirth: '', placeOfBirth: '',
    contactNumber: '', email: '',
    // Business info
    businessName: '', natureOfBusiness: '', businessAddress: '',
    clearanceType: 'NEW', applicationDate: new Date().toISOString().split('T')[0],
    purpose: 'BUSINESS PERMIT / CLEARANCE',
    pickupMethod: 'pickup',
  });
  const [pickupError, setPickupError] = useState('');
  const panelRef = useRef(null);
  const confirmPanelRef = useRef(null);

  useScrollLock(isOpen);
  useMobileModalViewport(panelRef, isOpen && !showSuccess && !showConfirmation);
  useMobileModalViewport(confirmPanelRef, isOpen && showConfirmation);

  useEffect(() => {
    if (!isOpen) {
      setLang(null);
      setCurrentStep(1); setShowConfirmation(false); setShowSuccess(false);
      setErrors({}); setNotification(null); setConsentChecked(false); setConsentExpanded(false); setShowPrivacyModal(false);
      setFormData({
        ownerFullName: '', residentId: null, age: '', sex: '', civilStatus: '', purok: '', subdivision: '',
        ownerAddress: '', dateOfBirth: '', placeOfBirth: '',
        contactNumber: '', email: '',
        businessName: '', natureOfBusiness: '', businessAddress: '',
        renewalBusinessId: null,
        clearanceType: 'NEW', applicationDate: new Date().toISOString().split('T')[0],
        purpose: 'BUSINESS PERMIT / CLEARANCE',
        pickupMethod: 'pickup',
      });
      setPickupError('');
      setContactMasked(false);
      setBusinessSearchQuery('');
      setSelectedRenewalBusiness(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || formData.clearanceType !== 'RENEWAL') return;
    let cancelled = false;
    const loadActiveBusinesses = async () => {
      setLoadingBusinesses(true);
      try {
        const tenantId = tenantConfig?.tenant_id || (isDemo ? 'demo' : 'ibaoeste');
        const res = await fetch(`/api/portal/businesses?tenant=${encodeURIComponent(tenantId)}`, {
          headers: { 'x-tenant-id': tenantId },
        });
        const data = await res.json();
        if (!cancelled && res.ok && data.success) {
          setActiveBusinesses(data.data || []);
        }
      } catch (err) {
        console.error('Failed to load active businesses:', err);
      } finally {
        if (!cancelled) setLoadingBusinesses(false);
      }
    };
    loadActiveBusinesses();
    return () => { cancelled = true; };
  }, [isOpen, formData.clearanceType, tenantConfig?.tenant_id, isDemo]);

  const handleWizardBack = (e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    if (currentStep > 1) {
      setCurrentStep((prev) => prev - 1);
      setErrors({});
      return;
    }
    if (lang) {
      setLang(null);
      setCurrentStep(1);
      setErrors({});
      return;
    }
    onClose();
  };

  const handleResidentSelect = (resident) => {
    setFormData(prev => ({
      ...prev,
      ownerFullName: resident.full_name || '',
      residentId: resident.id,
      age: resident.age || '',
      sex: resident.gender || resident.sex || '',
      civilStatus: resident.civil_status || '',
      ownerAddress: resident.residential_address || '',
      purok: resident.purok || '',
      subdivision: resident.subdivision || '',
      dateOfBirth: resident.date_of_birth || '',
      placeOfBirth: resident.place_of_birth || '',
      contactNumber: resident.contact_number ? formatPhMobile(resident.contact_number) : prev.contactNumber,
    }));
    setContactMasked(Boolean(resident.contact_number && phMobileDigits(resident.contact_number).length >= 4));
    setIsResidentModalOpen(false);
    setErrors(prev => ({ ...prev, ownerFullName: false }));
    setNotification({ type: 'success', title: 'Profile Found', message: `${resident.full_name}'s details have been auto-filled.` });
    setTimeout(() => setNotification(null), 3000);
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
    if (errors[name]) setErrors(prev => ({ ...prev, [name]: false }));
  };

  const handleSubmit = async () => {
    setPickupError('');
    setIsSubmitting(true);
    try {
      const response = await fetch('/api/portal/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-tenant-id': tenantConfig?.tenant_id || (isDemo ? 'demo' : 'ibaoeste'),
        },
        body: JSON.stringify({
          type: 'business_permit',
          formData: {
            ...formData,
            pickupMethod: 'pickup',
            fullName: formData.ownerFullName,
            address: formData.ownerAddress,
            contactNumber: phMobileDigits(formData.contactNumber),
          },
        }),
      });
      const result = await response.json();
      if (result.success) {
        setReferenceNumber(result.referenceNumber);
        setShowConfirmation(false);
        setShowSuccess(true);
      } else if (result.code === 'DUPLICATE_REQUEST' || result.code === 'RATE_LIMITED' || result.code === 'COOLDOWN_ACTIVE' || result.code === 'UNPAID_FINES') {
        setShowConfirmation(false);
        setNotification({
          type: 'error',
          title:
            result.code === 'DUPLICATE_REQUEST'
              ? 'Existing Request Found'
              : result.code === 'UNPAID_FINES'
                ? 'Unpaid Fines Settlement Required'
                : 'Request Blocked',
          message: result.message,
        });
      } else {
        throw new Error(result.message || 'Submission failed');
      }
    } catch (err) {
      setNotification({ type: 'error', title: 'Submission Failed', message: err.message });
      setShowConfirmation(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  const accentColor = tenantConfig.primaryColor || '#059669';

  if (!isOpen) return null;

  // Success
  if (showSuccess) {
    const handleTrackRedirect = () => {
      if (typeof window !== "undefined") {
        window.__pendingScrollTarget = "track";
      }
      onClose();
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("brgydesk:auto-track", { detail: { ref: referenceNumber } })
        );
        const scrollToTrack = () => {
          const trackElem = document.getElementById("track");
          if (trackElem) {
            const navOffset = 80;
            const y = trackElem.getBoundingClientRect().top + (window.pageYOffset || window.scrollY || 0) - navOffset;
            window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
          } else {
            window.location.href = `/track-status?ref=${encodeURIComponent(referenceNumber)}`;
          }
        };
        scrollToTrack();
        setTimeout(scrollToTrack, 100);
        setTimeout(scrollToTrack, 300);
      }
    };

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onTouchMove={(e) => e.preventDefault()}>
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 sm:p-8 text-center animate-in zoom-in-95 duration-300">
          <div className="w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4" style={{ backgroundColor: `${accentColor}18` }}>
            <CheckCircle className="w-8 h-8" style={{ color: accentColor }} />
          </div>
          <h3 className="text-xl font-bold text-gray-900 mb-1.5">{t.successTitle}</h3>
          <p className="text-sm text-gray-500 leading-relaxed mb-4">{t.successBody}</p>

          <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 sm:p-5 mb-4 text-center">
            <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-[0.16em] mb-1">{t.referenceNumber}</p>
            <p className="text-2xl font-bold font-mono tracking-tight" style={{ color: accentColor }}>{referenceNumber}</p>
            <p className="text-xs text-gray-500 mt-1.5">{t.saveReference}</p>
          </div>

          <div className="bg-blue-50/80 border border-blue-200 rounded-xl p-3.5 mb-5 text-left">
            <div className="flex items-start gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-blue-100 flex items-center justify-center shrink-0 mt-0.5">
                <Search className="w-3.5 h-3.5 text-blue-700" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-bold text-blue-950 uppercase tracking-wider mb-0.5">
                  {lang === "tl" ? "Subaybayan ang Kahilingan" : "Request Tracking"}
                </p>
                <p className="text-xs text-blue-800 leading-relaxed">
                  {t.trackInstruction || (lang === "tl"
                    ? "Maaari mong subaybayan ang live na estado at pag-apruba ng iyong kahilingan gamit ang Request Tracking."
                    : "You can monitor the real-time status and approval progress of your request using Request Tracking.")}
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={handleTrackRedirect}
              className="w-full py-3.5 px-4 text-white rounded-xl font-bold text-sm shadow-md hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-2"
              style={{ backgroundColor: accentColor }}
            >
              <Search className="w-4 h-4" />
              <span>{t.trackAction || (lang === "tl" ? "Subaybayan ang Kahilingan Ngayon" : "Track Request Now")}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 px-4 text-gray-600 hover:text-gray-900 bg-gray-100 hover:bg-gray-200 rounded-xl font-semibold text-sm transition-colors"
            >
              {t.close}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Confirmation
  if (showConfirmation) {
    const fields = [
      { key: 'owner', label: lang === 'tl' ? 'Pangalan ng May-ari' : 'Owner Name', value: formData.ownerFullName },
      { key: 'contact', label: t.mobileLabel, value: contactMasked ? maskPhMobile(formData.contactNumber) : formData.contactNumber },
      { key: 'email', label: t.emailLabel, value: formData.email, wide: true },
      { key: 'bizName', label: t.businessNameLabel, value: formData.businessName },
      { key: 'nature', label: t.natureLabel, value: formData.natureOfBusiness },
      { key: 'bizAddress', label: t.businessAddressLabel, value: formData.businessAddress, wide: true },
      { key: 'permit', label: t.permitLabel, value: formData.clearanceType },
    ].filter(f => f.value);

    return (
      <div className={`${certModalOverlayClass} z-[60] bg-black/80 backdrop-blur-md`} onTouchMove={(e) => e.preventDefault()}>
        <div ref={confirmPanelRef} className={certModalPanelClass}>
          <div className="px-4 sm:px-8 py-3.5 sm:py-5 flex items-center justify-between shrink-0" style={{ backgroundColor: accentColor }}>
            <div>
              <p className="text-white/60 text-[10px] font-semibold uppercase tracking-[0.18em] mb-1">{t.reviewEyebrow}</p>
              <h2 className="text-base sm:text-xl font-bold text-white leading-tight">{t.reviewTitle}</h2>
            </div>
            <button onClick={() => setShowConfirmation(false)} aria-label={t.close} className="text-white/70 hover:text-white p-2 hover:bg-white/15 rounded-lg transition-colors shrink-0">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="px-4 sm:px-8 py-4 sm:py-6 bg-gray-50 overflow-y-auto">
            <p className="text-sm text-gray-600 mb-4">{t.reviewHelp}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {fields.map(({ key, label, value, wide }) => (
                <div key={key} className={`p-4 bg-white border border-gray-200 rounded-xl ${wide ? 'sm:col-span-2' : ''}`}>
                  <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-[0.14em] block mb-1">{label}</span>
                  <span className="text-[15px] font-semibold text-gray-900 leading-snug break-words">{value}</span>
                </div>
              ))}
            </div>
            {showPrivacyModal && (
              <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-8 relative">
                  <button onClick={() => setShowPrivacyModal(false)} className="absolute top-4 right-4 text-gray-400 hover:text-black"><X className="w-5 h-5" /></button>
                  <h3 className="text-lg font-bold text-gray-900 mb-4">{t.privacyTitle}</h3>
                  <div className="text-sm text-gray-700 leading-relaxed space-y-3">
                    <p>{t.privacyP1}</p>
                    <p>{t.privacyP2} <strong>{t.privacyAct}</strong>.</p>
                    <p>{t.privacyP3}</p>
                  </div>
                  <button onClick={() => setShowPrivacyModal(false)} className="mt-6 w-full py-3 text-white rounded-lg font-semibold text-sm" style={{ backgroundColor: accentColor }}>{t.close}</button>
                </div>
              </div>
            )}
            {/* Pickup Method Selection */}
            <div className="mt-5">
              <h4 className="text-sm font-bold text-gray-900 mb-1">{t.pickupHeading}</h4>
              <p className="text-xs text-gray-500 mb-3">{t.pickupHelp}</p>
              <div className="grid grid-cols-1 gap-3">
                <button
                  type="button"
                  onClick={() => { setFormData(prev => ({ ...prev, pickupMethod: 'pickup' })); setPickupError(''); }}
                  className="p-4 rounded-xl border-2 text-left"
                  style={{ borderColor: accentColor, backgroundColor: `${accentColor}0D` }}
                >
                  <p className="text-sm font-bold" style={{ color: accentColor }}>{t.pickupPickup}</p>
                  <p className="text-xs text-gray-500 mt-0.5">{t.pickupPickupSub}</p>
                </button>
              </div>
              {pickupError && (
                <p className="text-xs text-red-600 mt-2">{pickupError}</p>
              )}
            </div>

            <div className="mt-5 flex items-start gap-2.5 p-4 bg-white border border-gray-200 rounded-xl">
              <input
                type="checkbox"
                id="biz-consent"
                checked={consentChecked}
                onChange={e => setConsentChecked(e.target.checked)}
                className="w-4 h-4 shrink-0 cursor-pointer mt-0.5"
                style={{ accentColor }}
              />
              <label htmlFor="biz-consent" className="text-sm text-gray-700 cursor-pointer select-none leading-relaxed">
                {t.consentPrefix}{' '}
                <button
                  type="button"
                  onClick={e => { e.preventDefault(); setShowPrivacyModal(true); }}
                  className="underline font-semibold hover:opacity-80"
                  style={{ color: accentColor }}
                >
                  {t.consentLink}
                </button>{' '}
                {t.consentSuffix}
                <span className="text-red-600"> *</span>
              </label>
            </div>
          </div>
          <div className="border-t border-gray-200 bg-white px-4 sm:px-8 py-3.5 sm:py-4 flex flex-col-reverse sm:flex-row sm:justify-between items-stretch sm:items-center gap-2.5 sm:gap-4 shrink-0">
            <button onClick={() => setShowConfirmation(false)} className="w-full sm:w-auto justify-center px-5 py-2.5 bg-white text-gray-700 border border-gray-300 rounded-lg font-semibold text-sm hover:bg-gray-100 transition-colors text-center">{t.backToEdit}</button>
            <button onClick={handleSubmit} disabled={isSubmitting || !consentChecked} className="w-full sm:w-auto justify-center px-6 py-2.5 text-white rounded-lg font-semibold text-sm hover:opacity-90 transition-opacity flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed" style={{ backgroundColor: accentColor }}>
              {isSubmitting ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Send className="w-4 h-4" />}
              {isSubmitting ? t.submitting : t.submitRequest}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const stepLabels = [t.stepOwner, t.stepBusiness, t.stepPermit];

  return (
    <>
      <div className={certModalOverlayClass}>
        <div className={certModalBackdropClass} onClick={onClose} onTouchMove={(e) => e.preventDefault()} aria-hidden />
        <div ref={panelRef} className={certModalPanelClass}>

          {/* Header */}
          <div className="px-4 sm:px-8 py-3.5 sm:py-5 flex items-start justify-between shrink-0 max-sm:sticky max-sm:top-0 max-sm:z-30" style={{ backgroundColor: accentColor }}>
            <div className="flex items-center gap-3 sm:gap-3.5">
              <div className="bg-white/15 p-2 sm:p-2.5 rounded-xl border border-white/25 shrink-0">
                <Building2 className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
              </div>
              <div>
                <p className="text-white/60 text-[9px] sm:text-[10px] font-semibold uppercase tracking-[0.18em] mb-0.5 sm:mb-1">{tenantConfig.shortName || 'Barangay'} &middot; {t.officialForm}</p>
                <h2 className="text-base sm:text-xl font-bold text-white leading-tight">Business Permit</h2>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t.close}
              className={`text-white hover:text-white p-2 min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-white/15 rounded-lg transition-colors shrink-0 touch-manipulation${!lang ? " max-sm:hidden" : ""}`}
            >
              <X className="w-6 h-6" />
            </button>
          </div>

          {!lang && (
            <>
              <div className={certModalBodyClass}>
                <div className={`${certModalScrollClass} flex flex-col min-h-0 overflow-y-auto overscroll-contain`}>
                  <LanguageGate accentColor={accentColor} lang={lang} onSelect={setLang} />
                </div>
              </div>
              <div
                className={certModalFooterClass}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <button type="button" onClick={onClose} className={certModalFooterBackClass}>
                    {t.close}
                  </button>
                </div>
              </div>
            </>
          )}

          {lang && (
          <div className={certModalBodyClass}>
          {/* Notification */}
          {notification && (
            <div className="px-4 sm:px-8 pt-3 sm:pt-4 shrink-0">
              <div className={`flex items-start gap-3 p-3.5 sm:p-4 rounded-xl border ${notification.type === 'success' ? 'bg-emerald-50 border-emerald-200' : 'bg-red-50 border-red-200'}`}>
                {notification.type === 'success' ? <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" /> : <AlertCircle className="w-5 h-5 text-red-600 shrink-0" />}
                <div className="flex-1">
                  <p className={`font-semibold text-sm ${notification.type === 'success' ? 'text-emerald-800' : 'text-red-800'}`}>{notification.title}</p>
                  <p className={`text-sm mt-0.5 ${notification.type === 'success' ? 'text-emerald-700' : 'text-red-700'}`}>{notification.message}</p>
                </div>
                <button onClick={() => setNotification(null)} className="text-gray-400 hover:text-gray-600"><X className="w-4 h-4" /></button>
              </div>
            </div>
          )}

          {/* Progress */}
          <div className="px-4 sm:px-8 py-3.5 sm:py-5 bg-gray-50 border-b border-gray-200 shrink-0 overflow-x-auto">
            <div className="flex items-start min-w-max sm:min-w-0 justify-between">
              {[1, 2, 3].map((s) => (
                <React.Fragment key={s}>
                  <div className="flex flex-col items-center gap-2 w-[88px] shrink-0">
                    <div className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold transition-colors ${currentStep >= s ? 'text-white' : 'bg-white text-gray-400 border-2 border-gray-200'}`} style={currentStep >= s ? { backgroundColor: accentColor } : undefined}>
                      {currentStep > s ? <CheckCircle className="w-5 h-5" /> : s}
                    </div>
                    <span className={`text-[11px] font-semibold text-center leading-tight ${currentStep >= s ? 'text-gray-800' : 'text-gray-400'}`}>{stepLabels[s-1]}</span>
                  </div>
                  {s < 3 && <div className="flex-1 h-[3px] rounded-full mt-[18px] bg-gray-200" style={{ backgroundColor: currentStep > s ? accentColor : undefined }} />}
                </React.Fragment>
              ))}
            </div>
          </div>

          {/* Content */}
          <div className={certModalScrollClass}>
            <div>

              {/* Step 1: Owner Info */}
              {currentStep === 1 && (
                <div className="space-y-4 animate-in fade-in duration-300">
                  <div>
                    <h3 className="text-base font-bold text-gray-900 mb-1">{t.ownerHeading}</h3>
                    <p className="text-sm text-gray-500 leading-relaxed">{t.ownerHelp}</p>
                  </div>

                  <button type="button" onClick={() => setIsResidentModalOpen(true)}
                    className="w-full flex items-center gap-4 p-5 bg-white border-2 border-dashed border-gray-300 rounded-xl text-left transition-colors hover:bg-gray-50"
                    onMouseEnter={e => { e.currentTarget.style.borderColor = accentColor; }}
                    onMouseLeave={e => { e.currentTarget.style.borderColor = ''; }}>
                    <div className="w-11 h-11 rounded-lg flex items-center justify-center shrink-0 text-white" style={{ backgroundColor: accentColor }}>
                      <Search className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-gray-900">{t.searchOwner}</p>
                      <p className="text-xs text-gray-500 mt-0.5">{t.searchOwnerSub}</p>
                    </div>
                    <ChevronRight className="w-5 h-5 text-gray-400 ml-auto shrink-0" />
                  </button>

                  {errors.ownerFullName && (
                    <div className="flex items-start gap-2.5 p-3.5 bg-red-50 border border-red-200 rounded-lg">
                      <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      <p className="text-sm text-red-700">{t.errNoOwner}</p>
                    </div>
                  )}

                  {formData.ownerFullName && (
                    <div className="border border-gray-200 rounded-xl overflow-hidden animate-in fade-in duration-300">
                      <div className="px-5 py-2.5 flex items-center gap-2" style={{ backgroundColor: `${accentColor}12` }}>
                        <CheckCircle className="w-4 h-4 shrink-0" style={{ color: accentColor }} />
                        <p className="text-[11px] font-bold uppercase tracking-[0.12em]" style={{ color: accentColor }}>{t.verifiedOwner}</p>
                      </div>
                      <div className="p-5 bg-white">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                          <p className="text-lg font-bold text-gray-900 leading-tight min-w-0 flex-1">
                            {formData.ownerFullName}
                          </p>
                          <p className="text-sm font-semibold text-gray-700 shrink-0 text-right">
                            {formatResidentPurokForPortal({
                              purok: formData.purok,
                              subdivision: formData.subdivision,
                            }) || (
                              <span className="text-gray-400 italic font-normal text-xs">{t.notRecorded}</span>
                            )}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Contact in Step 1 for BP */}
                  {formData.ownerFullName && (
                    <div className="space-y-5 pt-2">
                      <div>
                        <label htmlFor="bp-contact" className="block text-sm font-semibold text-gray-800 mb-1.5">
                          {t.mobileLabel} <span className="text-red-600">*</span>
                        </label>
                        <MobileNumberInput
                          id="bp-contact"
                          value={formData.contactNumber}
                          onChange={handleInputChange}
                          error={errors.contactNumber}
                          isMasked={contactMasked}
                          onUnmask={() => {
                            setContactMasked(false);
                            setFormData(prev => ({ ...prev, contactNumber: '' }));
                          }}
                        />
                        {errors.contactNumber && (
                          <p className="text-xs text-red-600 mt-1.5">{t.errMobile}</p>
                        )}
                      </div>
                      <div>
                        <label htmlFor="bp-email" className="block text-sm font-semibold text-gray-800 mb-1.5">
                          {t.emailLabel} <span className="font-normal text-gray-400">{t.optional}</span>
                        </label>
                        <div className="relative">
                          <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                          <input id="bp-email" type="email" name="email" value={formData.email} onChange={handleInputChange}
                            placeholder="you@example.com"
                            className="w-full pl-10 pr-4 py-3 bg-white border border-gray-300 rounded-lg text-[15px] text-gray-900 outline-none transition-colors focus:ring-2 focus:ring-gray-200" />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Step 2: Business Details */}
              {currentStep === 2 && (
                <div className="space-y-5 animate-in fade-in duration-300">
                  <div>
                    <h3 className="text-base font-bold text-gray-900 mb-1">{t.businessHeading}</h3>
                    <p className="text-sm text-gray-500">{t.businessHelp}</p>
                  </div>

                  {/* Permit Type * (Moved to Step 2 for Business Permit) */}
                  <div>
                    <span className="block text-sm font-semibold text-gray-800 mb-2">
                      {t.permitLabel} <span className="text-red-600">*</span>
                    </span>
                    <div className="grid grid-cols-2 gap-3">
                      {[
                        { value: 'NEW', label: t.permitNew, sub: t.permitNewSub },
                        { value: 'RENEWAL', label: t.permitRenewal, sub: t.permitRenewalSub },
                      ].map(({ value, label, sub }) => {
                        const selected = formData.clearanceType === value;
                        return (
                          <button
                            key={value}
                            type="button"
                            onClick={() => {
                              setErrors({});
                              if (value === 'NEW') {
                                setSelectedRenewalBusiness(null);
                                setBusinessSearchQuery('');
                                setFormData(prev => ({
                                  ...prev,
                                  clearanceType: 'NEW',
                                  renewalBusinessId: null,
                                }));
                              } else {
                                setFormData(prev => ({ ...prev, clearanceType: 'RENEWAL' }));
                              }
                            }}
                            className={`p-3.5 rounded-xl border-2 text-left transition-colors ${selected ? 'bg-white' : 'bg-white border-gray-200 hover:border-gray-300'}`}
                            style={selected ? { borderColor: accentColor, backgroundColor: `${accentColor}0D` } : undefined}
                          >
                            <span className="block text-sm font-bold" style={selected ? { color: accentColor } : undefined}>
                              {label}
                            </span>
                            <span className="block text-xs text-gray-500 mt-0.5">{sub}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* If Renewal: Select from Active Businesses */}
                  {formData.clearanceType === 'RENEWAL' && (
                    <div className="space-y-3 p-4 rounded-xl border border-gray-200 bg-gray-50/70">
                      <div>
                        <label htmlFor="bp-renewal-search" className="block text-sm font-semibold text-gray-800 mb-1.5">
                          {lang === 'tl' ? 'Piliin ang Aktibong Negosyo' : 'Select Active Business'} <span className="text-red-600">*</span>
                        </label>
                        <div className="relative">
                          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                          <input
                            id="bp-renewal-search"
                            type="text"
                            value={businessSearchQuery}
                            onChange={(e) => setBusinessSearchQuery(e.target.value)}
                            placeholder={lang === 'tl' ? 'Hanapin ang pangalan ng negosyo...' : 'Search business name...'}
                            className="w-full pl-10 pr-4 py-2.5 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 outline-none focus:ring-2 focus:ring-emerald-100"
                          />
                        </div>
                      </div>

                      <div className="max-h-44 overflow-y-auto space-y-1.5 pr-0.5">
                        {loadingBusinesses ? (
                          <p className="text-xs text-gray-500 py-3 text-center">
                            {lang === 'tl' ? 'Nilo-load ang mga aktibong negosyo…' : 'Loading active businesses…'}
                          </p>
                        ) : (() => {
                          const q = businessSearchQuery.trim().toLowerCase();
                          if (!q) {
                            return selectedRenewalBusiness ? (
                              <div className="px-3 py-2.5 rounded-lg border border-emerald-500 bg-emerald-50 flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-gray-900 uppercase truncate">
                                  {selectedRenewalBusiness.business_name}
                                </span>
                                <span className="shrink-0 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold uppercase">
                                  {lang === 'tl' ? 'Napili' : 'Selected'}
                                </span>
                              </div>
                            ) : (
                              <p className="text-xs text-gray-500 py-2 text-center">
                                {lang === 'tl'
                                  ? 'I-type ang pangalan ng iyong negosyo sa search bar upang mahanap.'
                                  : 'Type your business name in the search bar above to find it.'}
                              </p>
                            );
                          }
                          const filtered = activeBusinesses.filter(b =>
                            String(b.business_name || '').toLowerCase().includes(q)
                          );
                          if (filtered.length === 0) {
                            return (
                              <p className="text-xs text-gray-500 py-3 text-center">
                                {lang === 'tl'
                                  ? 'Walang nahanap na aktibong negosyo.'
                                  : 'No matching active businesses found.'}
                              </p>
                            );
                          }
                          return filtered.map((biz) => {
                            const isPicked = selectedRenewalBusiness?.id === biz.id;
                            return (
                              <button
                                key={biz.id}
                                type="button"
                                onClick={() => {
                                  setSelectedRenewalBusiness(biz);
                                  setErrors({});
                                  setFormData(prev => ({
                                    ...prev,
                                    renewalBusinessId: biz.id,
                                    businessName: biz.business_name || prev.businessName,
                                    natureOfBusiness: biz.business_type || prev.natureOfBusiness,
                                    businessAddress: biz.business_address || prev.businessAddress,
                                  }));
                                }}
                                className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors flex items-center justify-between gap-2 ${
                                  isPicked
                                    ? 'bg-emerald-50 border-emerald-500'
                                    : 'bg-white border-gray-200 hover:border-gray-300'
                                }`}
                              >
                                <span className="text-xs font-bold text-gray-900 uppercase truncate">
                                  {biz.business_name}
                                </span>
                                {isPicked && (
                                  <span className="shrink-0 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold uppercase">
                                    {lang === 'tl' ? 'Napili' : 'Selected'}
                                  </span>
                                )}
                              </button>
                            );
                          });
                        })()}
                      </div>

                      {errors.renewalBusiness && (
                        <p className="text-xs text-red-600">
                          {lang === 'tl'
                            ? 'Mangyaring pumili ng aktibong negosyo para sa renewal.'
                            : 'Please select an active business to renew.'}
                        </p>
                      )}

                      {/* Polite & Professional Notice */}
                      {selectedRenewalBusiness?.has_unpaid_fines && (
                        <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 flex items-start gap-3">
                          <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                          <div className="text-xs text-amber-950 space-y-1 leading-relaxed">
                            <p className="font-bold text-sm text-amber-900">
                              {lang === 'tl'
                                ? 'Magalang na Paalala'
                                : 'Friendly Reminder'}
                            </p>
                            <p>
                              {lang === 'tl' ? (
                                <>
                                  Maraming salamat po sa inyong pag-renew ng Business Permit para sa{' '}
                                  <strong>{selectedRenewalBusiness.business_name}</strong>. Magalang po naming hinihiling na bumisita muna sa{' '}
                                  <strong>Barangay Hall</strong> upang maayos ang kinakailangang beripikasyon bago maipagpatuloy ang renewal ng inyong permit. Maraming salamat po sa inyong pag-unawa at kooperasyon.
                                </>
                              ) : (
                                <>
                                  Thank you for renewing your Business Permit for{' '}
                                  <strong>{selectedRenewalBusiness.business_name}</strong>. We kindly ask that you visit the{' '}
                                  <strong>Barangay Hall</strong> first to complete a quick verification before proceeding with your permit renewal. We sincerely appreciate your understanding and cooperation.
                                </>
                              )}
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <label htmlFor="bp-name" className="block text-sm font-semibold text-gray-800 mb-1.5">
                      {t.businessNameLabel} <span className="text-red-600">*</span>
                    </label>
                    <div className="relative">
                      <Store className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                      <input id="bp-name" type="text" name="businessName" value={formData.businessName} onChange={handleInputChange}
                        readOnly={formData.clearanceType === 'RENEWAL'}
                        placeholder={t.businessNamePlaceholder}
                        className={`w-full pl-10 pr-4 py-3 border rounded-lg text-[15px] text-gray-900 outline-none transition-colors focus:ring-2 ${formData.clearanceType === 'RENEWAL' ? 'bg-gray-50' : 'bg-white'} ${errors.businessName ? 'border-red-400 focus:ring-red-100' : 'border-gray-300 focus:ring-gray-200'}`} />
                    </div>
                    {errors.businessName && (
                      <p className="text-xs text-red-600 mt-1.5">{t.errBusinessName}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="bp-nature" className="block text-sm font-semibold text-gray-800 mb-1.5">
                      {t.natureLabel} <span className="text-red-600">*</span>
                    </label>
                    <select id="bp-nature" name="natureOfBusiness" value={formData.natureOfBusiness} onChange={handleInputChange}
                      className={`w-full px-4 py-3 bg-white border rounded-lg text-[15px] text-gray-900 outline-none transition-colors focus:ring-2 ${errors.natureOfBusiness ? 'border-red-400 focus:ring-red-100' : 'border-gray-300 focus:ring-gray-200'}`}>
                      <option value="">{t.naturePlaceholder}</option>
                      {BUSINESS_TYPES.map(bt => <option key={bt} value={bt}>{bt}</option>)}
                    </select>
                    {errors.natureOfBusiness && (
                      <p className="text-xs text-red-600 mt-1.5">{t.errNature}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="bp-address" className="block text-sm font-semibold text-gray-800 mb-1.5">
                      {t.businessAddressLabel} <span className="text-red-600">*</span>
                    </label>
                    <div className="relative">
                      <MapPin className="absolute left-3.5 top-3.5 w-4 h-4 text-gray-400 pointer-events-none" />
                      <textarea id="bp-address" name="businessAddress" value={formData.businessAddress} onChange={handleInputChange}
                        placeholder={t.businessAddressPlaceholder}
                        rows={3}
                        className={`w-full pl-10 pr-4 py-3 bg-white border rounded-lg text-[15px] text-gray-900 outline-none transition-colors resize-none focus:ring-2 ${errors.businessAddress ? 'border-red-400 focus:ring-red-100' : 'border-gray-300 focus:ring-gray-200'}`} />
                    </div>
                    {errors.businessAddress && (
                      <p className="text-xs text-red-600 mt-1.5">{t.errBusinessAddress}</p>
                    )}
                  </div>
                </div>
              )}

              {/* Step 3: Application Date & Verification */}
              {currentStep === 3 && (
                <div className="space-y-5 animate-in fade-in duration-300">
                  <div>
                    <h3 className="text-base font-bold text-gray-900 mb-1">{t.permitHeading}</h3>
                    <p className="text-sm text-gray-500">{t.permitHelp}</p>
                  </div>

                  <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/70 flex items-center justify-between">
                    <div>
                      <span className="text-[11px] font-bold uppercase text-emerald-700 block">
                        {t.permitLabel}
                      </span>
                      <span className="text-sm font-bold text-emerald-950">
                        {formData.clearanceType === 'RENEWAL' ? t.permitRenewal : t.permitNew} — {formData.businessName}
                      </span>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="bp-date" className="block text-sm font-semibold text-gray-800 mb-1.5">{t.applicationDate}</label>
                    <input id="bp-date" type="date" name="applicationDate" value={formData.applicationDate} onChange={handleInputChange}
                      className="w-full px-4 py-3 bg-white border border-gray-300 rounded-lg text-[15px] text-gray-900 outline-none transition-colors focus:ring-2 focus:ring-gray-200" />
                  </div>

                  <div className="flex items-start gap-3 p-4 bg-amber-50 rounded-lg border border-amber-200">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-semibold text-amber-900 mb-0.5">{t.inspectionTitle}</p>
                      <p className="text-sm text-amber-800 leading-relaxed">
                        {t.inspectionBody}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
          </div>
          )}

          {/* Footer */}
          {lang && (
          <div
            className={certModalFooterClass}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <button type="button" onClick={handleWizardBack} className={certModalFooterBackClass}>
                {t.back}
              </button>
              {currentStep === 1 && (
                <p className="hidden sm:block text-xs text-gray-500 truncate"><span className="text-red-600">*</span> {t.requiredFields}</p>
              )}
            </div>

            {currentStep === 2 && formData.clearanceType === 'RENEWAL' && selectedRenewalBusiness?.has_unpaid_fines ? (
              <button
                type="button"
                onClick={onClose}
                className={certModalFooterPrimaryClass}
                style={{ backgroundColor: '#64748b' }}
              >
                <X className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span>{t.close}</span>
              </button>
            ) : currentStep < 3 ? (
              <button type="button" onClick={() => {
                if (currentStep === 1) {
                  if (!formData.ownerFullName) { setErrors({ ownerFullName: true }); return; }
                  if (!isValidPhMobile(formData.contactNumber)) { setErrors({ contactNumber: true }); return; }
                }
                if (currentStep === 2) {
                  const e = {};
                  if (formData.clearanceType === 'RENEWAL') {
                    if (!selectedRenewalBusiness) e.renewalBusiness = true;
                    if (selectedRenewalBusiness?.has_unpaid_fines) return;
                  }
                  if (!formData.businessName) e.businessName = true;
                  if (!formData.natureOfBusiness) e.natureOfBusiness = true;
                  if (!formData.businessAddress) e.businessAddress = true;
                  if (Object.keys(e).length) { setErrors(e); return; }
                }
                setCurrentStep(p => p + 1);
              }} className={certModalFooterPrimaryClass} style={{ backgroundColor: accentColor }}>
                {t.continue} <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              </button>
            ) : (
              <button type="button" onClick={() => setShowConfirmation(true)}
                className={certModalFooterPrimaryClass}
                style={{ backgroundColor: accentColor }}>
                <Send className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" /> <span className="truncate">{t.reviewSubmit}</span>
              </button>
            )}
          </div>
          )}
        </div>
      </div>

      {isResidentModalOpen && (
        <ResidentSearchModal
          isOpen={isResidentModalOpen}
          onClose={() => setIsResidentModalOpen(false)}
          onSelect={handleResidentSelect}
          isDemo={isDemo}
          tenantConfig={tenantConfig}
          lang={lang || "tl"}
        />
      )}
    </>
  );
}
