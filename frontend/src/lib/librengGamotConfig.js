/**
 * Libreng Gamot configuration & default Barangay Health Center medicine list.
 * Stored per-tenant in `barangay_settings` under key `libreng_gamot_settings`.
 */

export const LIBRENG_GAMOT_SETTINGS_KEY = "libreng_gamot_settings";

export const DEFAULT_LIBRENG_GAMOT_MEDICINES = [
  "Paracetamol 500mg Tablet",
  "Amoxicillin 500mg Capsule",
  "Losartan 50mg Tablet",
  "Metformin 500mg Tablet",
  "Amlodipine 5mg Tablet",
  "Cetirizine 10mg Tablet",
  "Ibuprofen 400mg Tablet",
  "Mefenamic Acid 500mg Capsule",
  "Salbutamol 2mg Tablet",
  "Omeprazole 20mg Capsule",
  "Loperamide 2mg Capsule",
  "Oral Rehydration Salts (ORS)",
  "Ascorbic Acid (Vitamin C) 500mg",
  "Multivitamins Capsule / Tablet",
  "Ferrous Sulfate + Folic Acid",
  "Simvastatin 20mg Tablet",
  "Lagundi 600mg Tablet",
  "Carbocisteine 500mg Capsule",
];

export function normalizeMedicineList(raw) {
  if (!Array.isArray(raw)) return [...DEFAULT_LIBRENG_GAMOT_MEDICINES];
  const cleaned = raw
    .map((item) => String(item || "").trim())
    .filter(Boolean);
  const unique = [...new Set(cleaned)];
  return unique.length > 0 ? unique : [...DEFAULT_LIBRENG_GAMOT_MEDICINES];
}

export async function getLibrengGamotSettings(supabase, tenantId) {
  if (!supabase || !tenantId) {
    return { medicines: [...DEFAULT_LIBRENG_GAMOT_MEDICINES] };
  }
  try {
    const { data, error } = await supabase
      .from("barangay_settings")
      .select("value")
      .eq("tenant_id", tenantId)
      .eq("key", LIBRENG_GAMOT_SETTINGS_KEY)
      .maybeSingle();

    if (error) {
      console.warn("[libreng_gamot] settings load:", error.message);
      return { medicines: [...DEFAULT_LIBRENG_GAMOT_MEDICINES] };
    }

    const value = data?.value;
    const rawList = value?.medicines || value?.librengGamotSettings?.medicines;
    return {
      medicines: normalizeMedicineList(rawList),
    };
  } catch (err) {
    console.warn("[libreng_gamot] settings load error:", err?.message);
    return { medicines: [...DEFAULT_LIBRENG_GAMOT_MEDICINES] };
  }
}

export async function saveLibrengGamotSettings(supabase, tenantId, settings) {
  const normalized = {
    medicines: normalizeMedicineList(settings?.medicines),
  };

  const { data: existing } = await supabase
    .from("barangay_settings")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("key", LIBRENG_GAMOT_SETTINGS_KEY)
    .maybeSingle();

  if (existing?.id) {
    const { error } = await supabase
      .from("barangay_settings")
      .update({
        value: normalized,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id);
    if (error) throw error;
  } else {
    const { error } = await supabase.from("barangay_settings").insert([
      {
        tenant_id: tenantId,
        key: LIBRENG_GAMOT_SETTINGS_KEY,
        value: normalized,
      },
    ]);
    if (error) throw error;
  }

  return normalized;
}
