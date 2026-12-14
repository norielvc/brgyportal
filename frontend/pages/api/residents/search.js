import { supabase } from "../../../lib/supabase";
import jwt from "jsonwebtoken";
import { getJwtSecret } from "../../../lib/jwtSecret";
import { RESIDENT_SEARCH_SELECT } from "../../../src/lib/residentListQuery";
import { withNormalizedCensusResidentNumber } from "../../../src/lib/censusResidentNumber";
import {
  applyMultiTokenSearch,
  parseSearchTokens,
  RESIDENT_NAME_SEARCH_FIELDS,
} from "../../../src/lib/multiTokenNameSearch";

/**
 * RESIDENT SEARCH API (Next.js)
 * ----------------------------
 * Handles /api/residents/search?query=... or ?name=...
 * Implements resilient multi-word token search and tenant isolation.
 */
export default async function handler(req, res) {
  const searchParam = req.query.query || req.query.name || req.query.search || req.query.q || "";
  const { gender, civil_status, purok, is_deceased, pending_case, sort } = req.query;

  // Extract tenant_id from auth token or header
  let tenantId = req.headers["x-tenant-id"] || req.query.tenant_id;
  if (!tenantId) {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      try {
        const token = authHeader.split(" ")[1];
        const jwtSecret = getJwtSecret();
        if (!jwtSecret) {
          return res.status(500).json({
            success: false,
            message: "Server configuration error (JWT)",
          });
        }
        const decoded = jwt.verify(token, jwtSecret);
        tenantId = decoded.tenant_id;
      } catch (e) {
        // Ignore token decode error and use fallback
      }
    }
  }
  tenantId = tenantId || "ibaoeste";

  const page = parseInt(req.query.page, 10) || 1;
  const limit = parseInt(req.query.limit, 10) || 20;
  const offset = (page - 1) * limit;

  const rawTrimmed = String(searchParam || "").trim();
  const isUuidQuery =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      rawTrimmed,
    );
  const normalizedSearch =
    /^(?:#\s*|sr[\s-]*)\d+$/i.test(rawTrimmed)
      ? rawTrimmed.replace(/^(?:#\s*|sr[\s-]*)/i, "").trim()
      : rawTrimmed;
  const isNumericIdQuery = /^\d+$/.test(normalizedSearch);
  const unpaddedNumeric = isNumericIdQuery
    ? String(parseInt(normalizedSearch, 10))
    : "";
  const tokens = parseSearchTokens(normalizedSearch);

  try {
    let query = supabase
      .from("residents")
      .select(RESIDENT_SEARCH_SELECT, { count: "exact" })
      .eq("tenant_id", tenantId);

    if (isUuidQuery) {
      query = query.eq("id", rawTrimmed);
    } else if (isNumericIdQuery && unpaddedNumeric && unpaddedNumeric !== normalizedSearch) {
      const padded5 = normalizedSearch.padStart(5, "0");
      query = query.or(
        [
          `census_resident_number.ilike.%${normalizedSearch}%`,
          `census_resident_number.ilike.%${unpaddedNumeric}%`,
          `census_resident_number.ilike.%${padded5}%`,
          `ec_card_number.ilike.%${normalizedSearch}%`,
          `full_name.ilike.%${normalizedSearch}%`,
          `purok.ilike.%${normalizedSearch}%`,
        ].join(","),
      );
    } else if (tokens.length > 0) {
      query = applyMultiTokenSearch(
        query,
        normalizedSearch,
        RESIDENT_NAME_SEARCH_FIELDS,
      );
    }

    // Advanced filters
    if (gender) query = query.eq("gender", gender.toUpperCase());
    if (civil_status) query = query.eq("civil_status", civil_status.toUpperCase());
    if (purok) query = query.ilike("purok", `%${purok}%`);
    if (is_deceased === "true") query = query.eq("is_deceased", true);
    if (is_deceased === "false") query = query.eq("is_deceased", false);
    if (pending_case === "true") query = query.eq("pending_case", true);
    if (pending_case === "false") query = query.eq("pending_case", false);

    // Sorting
    const sortMap = {
      name_asc: { column: "full_name", ascending: true },
      name_desc: { column: "full_name", ascending: false },
      newest: { column: "id", ascending: false },
      oldest: { column: "id", ascending: true },
    };
    const sortConfig = sortMap[sort] || sortMap.newest;
    query = query.order(sortConfig.column, { ascending: sortConfig.ascending });

    const {
      data: residents,
      error,
      count,
    } = await query.range(offset, offset + limit - 1);

    if (!error && residents) {
      const enriched = residents.map((r) => {
        r = withNormalizedCensusResidentNumber(r);
        const fromParts = [r.first_name, r.middle_name, r.last_name, r.suffix]
          .filter(Boolean)
          .join(" ")
          .trim();
        const fullName = (
          fromParts ||
          r.full_name ||
          "Unknown Resident"
        )
          .trim()
          .toUpperCase();
        if (!r.residential_address && (r.house_number || r.purok || r.barangay || r.municipality || r.province)) {
          const parts = [
            r.house_number ? String(r.house_number).trim().toUpperCase() : null,
            r.purok ? r.purok.trim().toUpperCase() : null,
            r.barangay ? r.barangay.trim().toUpperCase() : null,
            r.municipality ? r.municipality.trim().toUpperCase() : null,
            r.province ? r.province.trim().toUpperCase() : null,
          ].filter(Boolean);
          return { ...r, full_name: fullName, residential_address: parts.join(", ") };
        }
        return { ...r, full_name: fullName };
      });

      res.setHeader("Cache-Control", "private, max-age=30");

      return res.status(200).json({
        success: true,
        data: enriched,
        residents: enriched,
        totalItems: count || 0,
        totalPages: Math.ceil((count || 0) / limit),
        currentPage: page,
        source: "cloud_supabase",
      });
    } else {
      console.warn("Supabase resident search query note:", error?.message);
      return res.status(200).json({
        success: true,
        data: [],
        residents: [],
        totalItems: 0,
        totalPages: 0,
        currentPage: page,
        source: "empty_fallback",
        message: error ? error.message : "No records found",
      });
    }
  } catch (cloudError) {
    console.error("Resident search exception:", cloudError);
    return res.status(200).json({
      success: true,
      data: [],
      residents: [],
      totalItems: 0,
      totalPages: 0,
      currentPage: page,
      source: "no_data_available",
      message: cloudError?.message || "Database unavailable",
    });
  }
}
