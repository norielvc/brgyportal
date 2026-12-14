import React, { useState } from 'react';
import UnifiedCertModal from './UnifiedCertModal';
import ResidentSearchModal from '../Modals/ResidentSearchModal';
import { generateFullAddress, formatResidentPurokForPortal } from '@/lib/addressHelper';
import { Search, CheckCircle, ChevronRight } from 'lucide-react';

export default function GuardianshipCertificateModal({ isOpen, onClose, isDemo = false, tenantConfig = {} }) {
  const [wardResident, setWardResident] = useState(null);
  const [guardianRelationship, setGuardianRelationship] = useState('');
  const [showWardSearch, setShowWardSearch] = useState(false);

  const accentColor = tenantConfig.primaryColor || '#059669';

  const handleWardSelect = (resident) => {
    setWardResident(resident);
    setShowWardSearch(false);
  };

  const handleWardClear = () => {
    setWardResident(null);
  };

  const getStep1Copy = (lang) => {
    const isTl = lang !== 'en';
    return isTl
      ? {
          heading: 'Tagapangalaga (Humihiling / Requestor)',
          help: 'Hanapin at piliin ang pangalan ng Tagapangalaga (Guardian) na lehitimong residente sa direktoryo ng census.',
          searchLabel: 'Maghanap ng Tagapangalaga sa Census',
          searchSub: 'I-click upang hanapin ang rekord ng tagapangalaga',
          verifiedLabel: 'Beripikadong Tagapangalaga (Requestor)',
        }
      : {
          heading: 'Guardian (Requestor)',
          help: 'Search and select the Guardian (Tagapangalaga) from the official barangay census directory.',
          searchLabel: 'Search Guardian in Census',
          searchSub: 'Click to search guardian record',
          verifiedLabel: 'Verified Guardian (Requestor)',
        };
  };

  const extraStep3 = (lang, t) => {
    const isTl = lang !== 'en';
    const relOptions = isTl
      ? [
          { value: 'CHILD', label: 'ANAK' },
          { value: 'GRANDCHILD', label: 'APO' },
          { value: 'NEPHEW/NIECE', label: 'PAMANGKIN' },
          { value: 'SIBLING', label: 'KAPATID' },
          { value: 'PARENT', label: 'MAGULANG' },
          { value: 'SPOUSE', label: 'ASAWA' },
          { value: 'WARD', label: 'WARD / NASA PANGANGALAGA' },
          { value: 'OTHER RELATIVE', label: 'IBANG KAMAG-ANAK' },
        ]
      : [
          { value: 'CHILD', label: 'CHILD' },
          { value: 'GRANDCHILD', label: 'GRANDCHILD' },
          { value: 'NEPHEW/NIECE', label: 'NEPHEW / NIECE' },
          { value: 'SIBLING', label: 'SIBLING' },
          { value: 'PARENT', label: 'PARENT' },
          { value: 'SPOUSE', label: 'SPOUSE' },
          { value: 'WARD', label: 'WARD / DEPENDENT' },
          { value: 'OTHER RELATIVE', label: 'OTHER RELATIVE' },
        ];

    return (
      <div className="space-y-5">
        <div>
          <h3 className="text-base font-bold text-gray-900 mb-1">
            {isTl
              ? 'Menor / Taong Nasa Ilalim ng Pangangalaga'
              : 'Person Under Guardianship (Ward / Minor)'}
          </h3>
          <p className="text-sm text-gray-500 leading-relaxed">
            {isTl
              ? 'Piliin mula sa census ang menor de edad o taong nasa ilalim ng pangangalaga ng tagapangalaga.'
              : 'Select from the census directory the minor or person under the guardian’s care.'}
          </p>
        </div>

        <div>
          <label className="block text-sm font-semibold text-gray-800 mb-1.5">
            {isTl ? 'Pangalan ng Menor / Inuugnay' : 'Ward / Minor Name'}{' '}
            <span className="text-red-600">*</span>
          </label>

          {wardResident ? (
            <div className="border border-gray-200 rounded-xl overflow-hidden">
              <div className="px-4 py-2 flex items-center justify-between" style={{ backgroundColor: `${accentColor}12` }}>
                <div className="flex items-center gap-2">
                  <CheckCircle className="w-4 h-4 shrink-0" style={{ color: accentColor }} />
                  <p className="text-[11px] font-bold uppercase tracking-[0.12em]" style={{ color: accentColor }}>
                    {isTl ? 'Beripikadong Rekord ng Menor' : 'Verified Ward Record'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleWardClear}
                  className="text-xs text-red-600 hover:text-red-700 font-semibold"
                >
                  {isTl ? 'Baguhin' : 'Change'}
                </button>
              </div>
              <div className="p-4 bg-white space-y-3">
                <div>
                  <p className="text-base font-bold text-gray-900 uppercase leading-tight">
                    {wardResident.full_name}
                  </p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {t.guardianRecordNo} #{wardResident.id?.slice(0, 8)}...
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3 pt-3 border-t border-gray-100">
                  <div>
                    <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-[0.12em] mb-0.5">{t.guardianAge}</p>
                    <p className="text-sm font-semibold text-gray-800">{wardResident.age || "—"}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-[0.12em] mb-0.5">{t.guardianSex}</p>
                    <p className="text-sm font-semibold text-gray-800 uppercase">{wardResident.gender || wardResident.sex || "—"}</p>
                  </div>
                  <div className="col-span-2">
                    <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-[0.12em] mb-0.5">Purok</p>
                    <p className="text-sm font-medium text-gray-700">
                      {formatResidentPurokForPortal(wardResident) || wardResident.purok || "—"}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowWardSearch(true)}
              className="w-full flex items-center gap-3.5 p-4 bg-white border-2 border-dashed border-gray-300 rounded-xl text-left transition-colors hover:bg-gray-50"
              onMouseEnter={e => { e.currentTarget.style.borderColor = accentColor; }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = ''; }}
            >
              <div className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0 text-white" style={{ backgroundColor: accentColor }}>
                <Search className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-gray-900">
                  {isTl ? 'Maghanap ng Menor / Inuugnay sa Census' : 'Search Ward / Minor in Census'}
                </p>
                <p className="text-xs text-gray-500 mt-0.5">
                  {isTl
                    ? 'I-click upang hanapin ang taong nasa ilalim ng pangangalaga'
                    : 'Click to search the person under guardianship'}
                </p>
              </div>
              <ChevronRight className="w-5 h-5 text-gray-400 shrink-0" />
            </button>
          )}
        </div>

        <div>
          <label className="block text-sm font-semibold text-gray-800 mb-1.5">
            {isTl ? 'Relasyon sa Tagapangalaga' : 'Relationship to Guardian'}{' '}
            <span className="text-red-600">*</span>
          </label>
          <select
            value={guardianRelationship}
            onChange={e => setGuardianRelationship(e.target.value)}
            className="w-full px-4 py-3 bg-white border border-gray-300 rounded-lg text-[15px] font-medium text-gray-900 outline-none transition-colors focus:ring-2 focus:ring-gray-200"
          >
            <option value="">{t.guardianSelectRel}</option>
            {relOptions.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>

        {showWardSearch && (
          <ResidentSearchModal
            isOpen={showWardSearch}
            onClose={() => setShowWardSearch(false)}
            onSelect={handleWardSelect}
            isDemo={isDemo}
            tenantConfig={tenantConfig}
            lang={lang || "tl"}
          />
        )}
      </div>
    );
  };

  const extraFormData = wardResident
    ? {
        guardianshipRole: "guardian_requestor",
        wardName: wardResident.full_name || "",
        wardResidentId: wardResident.id || null,
        wardAddress:
          generateFullAddress(wardResident) ||
          wardResident.residential_address ||
          "",
        wardAge: wardResident.age || "",
        wardSex: wardResident.gender || wardResident.sex || "",
        wardCivilStatus: wardResident.civil_status || "",
        wardDateOfBirth: wardResident.date_of_birth || "",
        wardPlaceOfBirth: wardResident.place_of_birth || "",
        guardianRelationship,
      }
    : { guardianshipRole: "guardian_requestor", wardName: '', guardianRelationship };

  return (
    <UnifiedCertModal
      isOpen={isOpen}
      onClose={() => {
        setWardResident(null);
        setGuardianRelationship('');
        setShowWardSearch(false);
        onClose();
      }}
      isDemo={isDemo}
      tenantConfig={tenantConfig}
      title="Guardianship Certificate"
      certType="barangay_guardianship"
      step3Label="Ward / Minor & Relationship"
      getStep1Copy={getStep1Copy}
      extraStep3={extraStep3}
      requirePurpose={false}
      extraFormData={extraFormData}
    />
  );
}
