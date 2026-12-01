import { supabase } from "../../../lib/supabase";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res
      .status(405)
      .json({ success: false, message: "Method not allowed" });
  }

  const tenantId =
    req.headers["x-tenant-id"] || req.query.tenant || "ibaoeste";
  const q = String(req.query.q || "").trim().toLowerCase();

  try {
    const { data: businesses, error } = await supabase
      .from("businesses")
      .select(
        "id, business_name, business_type, business_address, owner_name, reference_number, status",
      )
      .eq("tenant_id", tenantId)
      .eq("status", "ACTIVE")
      .order("business_name", { ascending: true })
      .limit(500);

    if (error) {
      if (
        error.code === "PGRST205" ||
        /does not exist|schema cache/i.test(error.message || "")
      ) {
        return res.status(200).json({ success: true, data: [] });
      }
      throw error;
    }

    let list = businesses || [];
    if (q) {
      list = list.filter(
        (b) =>
          String(b.business_name || "").toLowerCase().includes(q) ||
          String(b.owner_name || "").toLowerCase().includes(q) ||
          String(b.business_address || "").toLowerCase().includes(q) ||
          String(b.reference_number || "").toLowerCase().includes(q),
      );
    }

    const bizIds = list.map((b) => b.id).filter(Boolean);
    const finesByBiz = {};

    if (bizIds.length > 0) {
      const { data: fines } = await supabase
        .from("business_fines")
        .select("business_id, amount")
        .eq("tenant_id", tenantId)
        .eq("status", "ACTIVE")
        .in("business_id", bizIds);

      (fines || []).forEach((f) => {
        if (!f.business_id) return;
        if (!finesByBiz[f.business_id]) {
          finesByBiz[f.business_id] = { count: 0, amount: 0 };
        }
        finesByBiz[f.business_id].count += 1;
        finesByBiz[f.business_id].amount += Number(f.amount) || 0;
      });
    }

    const enriched = list.map((b) => {
      const fineInfo = finesByBiz[b.id] || { count: 0, amount: 0 };
      return {
        ...b,
        has_unpaid_fines: fineInfo.count > 0,
        unpaid_fines_count: fineInfo.count,
        unpaid_fines_amount: fineInfo.amount,
      };
    });

    return res.status(200).json({ success: true, data: enriched });
  } catch (error) {
    console.error("[portal/businesses GET]", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load active businesses",
    });
  }
}
