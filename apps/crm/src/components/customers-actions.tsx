"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Papa from "papaparse";
import { Plus, Upload, Loader2, FileDown, CheckCircle2, AlertCircle } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PERSONAS, PERSONA_LABEL } from "@/lib/display";
import { BRANCHES } from "@/lib/branch";
import { validateRows, type RowError } from "@/lib/customers/import";

/** Part 2: "Add customer" + "Import CSV" — native primary actions on /customers (also surfaced by the
 *  assistant in Part 4). Both are human-initiated; the table refreshes on success. */
export function CustomersActions({ defaultBranch, autoOpenAdd }: { defaultBranch?: string; autoOpenAdd?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <ImportDialog defaultBranch={defaultBranch} />
      <AddCustomerDialog defaultBranch={defaultBranch} initialOpen={autoOpenAdd} />
    </div>
  );
}

function AddCustomerDialog({ defaultBranch, initialOpen }: { defaultBranch?: string; initialOpen?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // Deep-link open from the assistant (/customers?add=1). An effect (not useState init) so it also
  // fires on a SOFT navigation where the component isn't remounted; deferred → hooks-lint-safe.
  useEffect(() => {
    if (!initialOpen) return;
    const t = setTimeout(() => setOpen(true), 0);
    return () => clearTimeout(t);
  }, [initialOpen]);

  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    persona: "NEW",
    branch: defaultBranch ?? "",
    ltv: "",
    totalOrders: "",
  });
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/customers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          email: form.email,
          phone: form.phone,
          persona: form.persona,
          branch: form.branch || undefined,
          ltv: form.ltv || undefined,
          totalOrders: form.totalOrders || undefined,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(j.error ?? "Could not add customer.");
        return;
      }
      setOpen(false);
      setForm({ name: "", email: "", phone: "", persona: "NEW", branch: defaultBranch ?? "", ltv: "", totalOrders: "" });
      router.refresh();
    } catch {
      setError("Network error — try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {/* Direct onClick (not DialogTrigger/asChild) so the click reliably opens the controlled Dialog. */}
      <Button onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" /> Add customer
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a customer</DialogTitle>
          <DialogDescription>Create a StyleArc customer record.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="ac-name">Name</Label>
            <Input id="ac-name" value={form.name} onChange={(e) => set("name")(e.target.value)} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="ac-email">Email</Label>
              <Input id="ac-email" type="email" value={form.email} onChange={(e) => set("email")(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ac-phone">Phone</Label>
              <Input id="ac-phone" value={form.phone} onChange={(e) => set("phone")(e.target.value)} required />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Persona</Label>
              <Select value={form.persona} onValueChange={set("persona")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PERSONAS.map((p) => (
                    <SelectItem key={p} value={p}>{PERSONA_LABEL[p]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Branch</Label>
              <Select value={form.branch} onValueChange={set("branch")}>
                <SelectTrigger><SelectValue placeholder="Select branch" /></SelectTrigger>
                <SelectContent>
                  {BRANCHES.map((b) => (
                    <SelectItem key={b} value={b}>{b}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="ac-ltv">LTV (₹, optional)</Label>
              <Input id="ac-ltv" type="number" value={form.ltv} onChange={(e) => set("ltv")(e.target.value)} placeholder="0" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ac-orders">Orders (optional)</Label>
              <Input id="ac-orders" type="number" value={form.totalOrders} onChange={(e) => set("totalOrders")(e.target.value)} placeholder="0" />
            </div>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add customer
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type ImportResult = { received: number; created: number; skippedExisting: number; invalid: number; branchPersisted: boolean };

function ImportDialog({ defaultBranch }: { defaultBranch?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [valid, setValid] = useState(0);
  const [errors, setErrors] = useState<RowError[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setResult(null);
    setParseError(null);
    if (!file) return;
    Papa.parse<Record<string, unknown>>(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim().toLowerCase(),
      complete: (res) => {
        const raw = (res.data ?? []).map((r) => {
          // default the branch to the marketer's branch when the CSV omits it
          if (defaultBranch && !String(r.branch ?? "").trim()) return { ...r, branch: defaultBranch };
          return r;
        });
        const v = validateRows(raw);
        setRows(raw);
        setValid(v.valid.length);
        setErrors(v.errors);
      },
      error: () => setParseError("Couldn't parse that file — is it a CSV?"),
    });
  }

  async function confirmImport() {
    setBusy(true);
    try {
      const res = await fetch("/api/customers/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rows }),
      });
      const j = await res.json().catch(() => null);
      if (res.ok && j) {
        setResult(j as ImportResult);
        router.refresh();
      } else {
        setParseError(j?.error ?? "Import failed.");
      }
    } catch {
      setParseError("Network error — try again.");
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setRows([]);
    setValid(0);
    setErrors([]);
    setResult(null);
    setParseError(null);
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) reset(); }}>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Upload className="h-4 w-4" /> Import
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Import customers from CSV</DialogTitle>
          <DialogDescription>
            Columns: name, email, phone, persona?, branch?, ltv?, totalOrders?. Duplicates (by email) are skipped.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <label className="flex w-fit cursor-pointer items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground hover:bg-muted">
              <Upload className="h-4 w-4" /> Choose CSV
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={onFile} />
            </label>
            <a href="/sample-customers.csv" download className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
              <FileDown className="h-3.5 w-3.5" /> sample CSV
            </a>
          </div>

          {parseError && <p className="text-sm text-destructive">{parseError}</p>}

          {result ? (
            <div className="space-y-2 rounded-lg border bg-card p-3 text-sm">
              <div className="flex items-center gap-2 font-medium text-success">
                <CheckCircle2 className="h-4 w-4" /> Imported {result.created} customer{result.created === 1 ? "" : "s"}
              </div>
              <p className="text-muted-foreground">
                {result.skippedExisting} skipped (already existed) · {result.invalid} invalid row
                {result.invalid === 1 ? "" : "s"} ignored.
              </p>
              {!result.branchPersisted && (
                <p className="text-xs text-muted-foreground">
                  Branch wasn&apos;t saved — apply the branch migration to persist it (npm run db:migrate:prod).
                </p>
              )}
            </div>
          ) : (
            rows.length > 0 && (
              <div className="space-y-2 rounded-lg border bg-card p-3 text-sm">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1.5 font-medium text-success">
                    <CheckCircle2 className="h-4 w-4" /> {valid} valid
                  </span>
                  {errors.length > 0 && (
                    <span className="inline-flex items-center gap-1.5 font-medium text-destructive">
                      <AlertCircle className="h-4 w-4" /> {errors.length} with errors
                    </span>
                  )}
                </div>
                {errors.length > 0 && (
                  <ul className="max-h-32 space-y-0.5 overflow-y-auto text-xs text-muted-foreground">
                    {errors.slice(0, 8).map((er) => (
                      <li key={er.row}>Row {er.row}: {er.message}</li>
                    ))}
                    {errors.length > 8 && <li>+ {errors.length - 8} more…</li>}
                  </ul>
                )}
                <div className="flex justify-end">
                  <Button onClick={confirmImport} disabled={busy || valid === 0}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    Import {valid} customer{valid === 1 ? "" : "s"}
                  </Button>
                </div>
              </div>
            )
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
