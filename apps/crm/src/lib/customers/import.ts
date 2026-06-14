/**
 * Customer create/import validation — PURE (no DB), unit-testable. One Zod schema is the trust
 * boundary for BOTH the single "Add customer" form and CSV import; `parseCustomerRow` normalizes raw
 * (string-y, CSV) input first, and `validateRows` runs it over a file with per-row errors + in-file
 * dedupe for the preview. DB-level dedupe (unique email) happens server-side; this never touches the DB.
 */
import { z } from "zod";
import { BRANCHES } from "@/lib/branch";

export const PERSONA_VALUES = [
  "HIGH_SPENDER",
  "DORMANT",
  "NEW",
  "DISCOUNT_HUNTER",
  "BRAND_LOYAL",
] as const;

export const NewCustomerSchema = z.object({
  name: z.string().trim().min(1, "name is required").max(120),
  email: z.string().trim().email("invalid email").max(160).transform((s) => s.toLowerCase()),
  phone: z.string().trim().min(3, "phone is required").max(40),
  persona: z.enum(PERSONA_VALUES).default("NEW"),
  branch: z.enum(BRANCHES).optional(),
  ltv: z.coerce.number().int("ltv must be a whole number").min(0).max(1_000_000_000).optional(),
  totalOrders: z.coerce.number().int("orders must be a whole number").min(0).max(1_000_000).optional(),
});

export type NewCustomerInput = z.infer<typeof NewCustomerSchema>;

const str = (v: unknown): string => (v == null ? "" : String(v).trim());
const blankToUndef = (v: unknown): unknown => {
  const s = str(v);
  return s === "" ? undefined : s;
};

/** Map free-form persona text → enum (blank → undefined so the schema default applies). */
function normalizePersona(v: unknown): string | undefined {
  const s = str(v);
  if (!s) return undefined;
  return s.toUpperCase().replace(/[\s-]+/g, "_");
}

/** Match a branch case-insensitively → canonical name (blank → undefined; unknown kept for an error). */
function normalizeBranch(v: unknown): string | undefined {
  const s = str(v);
  if (!s) return undefined;
  return BRANCHES.find((b) => b.toLowerCase() === s.toLowerCase()) ?? s;
}

export type ParseResult =
  | { ok: true; data: NewCustomerInput }
  | { ok: false; error: string };

/** Normalize + validate one raw row (CSV cell strings or a form object). */
export function parseCustomerRow(raw: Record<string, unknown>): ParseResult {
  const normalized = {
    name: str(raw.name),
    email: str(raw.email),
    phone: str(raw.phone),
    persona: normalizePersona(raw.persona),
    branch: normalizeBranch(raw.branch),
    ltv: blankToUndef(raw.ltv),
    totalOrders: blankToUndef(raw.totalOrders),
  };
  const parsed = NewCustomerSchema.safeParse(normalized);
  if (!parsed.success) {
    const msg = parsed.error.issues
      .map((i) => `${i.path.join(".") || "row"}: ${i.message}`)
      .join("; ");
    return { ok: false, error: msg };
  }
  return { ok: true, data: parsed.data };
}

export type RowError = { row: number; message: string };

/** Validate many raw rows for the CSV preview: valid set + per-row errors + in-file email dedupe. */
export function validateRows(rows: Record<string, unknown>[]): {
  valid: NewCustomerInput[];
  errors: RowError[];
} {
  const valid: NewCustomerInput[] = [];
  const errors: RowError[] = [];
  const seen = new Set<string>();
  rows.forEach((raw, i) => {
    const res = parseCustomerRow(raw);
    const rowNo = i + 1;
    if (!res.ok) {
      errors.push({ row: rowNo, message: res.error });
      return;
    }
    if (seen.has(res.data.email)) {
      errors.push({ row: rowNo, message: `duplicate email in file (${res.data.email})` });
      return;
    }
    seen.add(res.data.email);
    valid.push(res.data);
  });
  return { valid, errors };
}
