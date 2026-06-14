"use client";

import { useState } from "react";
import { Loader2, ArrowRight, Building2, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { BRANCHES } from "@/lib/branch";

/** A small Google "G" so the SSO button reads as real (lucide has no brand glyph). */
function GoogleG() {
  return (
    <svg viewBox="0 0 18 18" className="h-4 w-4" aria-hidden>
      <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.71-1.57 2.68-3.89 2.68-6.62z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z" />
      <path fill="#FBBC05" d="M3.97 10.72a5.41 5.41 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33z" />
      <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z" />
    </svg>
  );
}

/** Login (Part 3) — pick Admin (sees all branches) or Marketer + a branch (scoped to it). Both
 *  "Continue" and "Continue with Google" set a {role, branch} session cookie and enter the app. A
 *  session/role gate, not authentication. Full navigation after so the gate sees the fresh cookie. */
export function LoginForm({ next }: { next: string }) {
  const [role, setRole] = useState<"admin" | "marketer">("marketer");
  const [branch, setBranch] = useState<string>("Kolkata");
  const [busy, setBusy] = useState<null | "email" | "google">(null);
  const [error, setError] = useState<string | null>(null);

  async function login(method: "email" | "google") {
    if (busy) return;
    if (role === "marketer" && !branch) {
      setError("Pick a branch to continue as a marketer.");
      return;
    }
    setBusy(method);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role, branch: role === "marketer" ? branch : undefined, method }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setError(j.error ?? "Could not sign in.");
        setBusy(null);
        return;
      }
      window.location.href = next; // hard nav so middleware sees the new cookie
    } catch {
      setError("Network error — try again.");
      setBusy(null);
    }
  }

  const roleBtn = (r: "admin" | "marketer", Icon: typeof User, label: string, sub: string) => (
    <button
      type="button"
      onClick={() => setRole(r)}
      className={cn(
        "flex flex-1 flex-col items-start gap-0.5 rounded-lg border p-3 text-left transition-colors",
        role === r ? "border-primary bg-primary/10" : "hover:bg-muted"
      )}
    >
      <span className="flex items-center gap-1.5 text-sm font-medium">
        <Icon className="h-4 w-4" /> {label}
      </span>
      <span className="text-[11px] text-muted-foreground">{sub}</span>
    </button>
  );

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {roleBtn("marketer", User, "Marketer", "One branch's customers")}
        {roleBtn("admin", Building2, "Admin", "All branches")}
      </div>

      {role === "marketer" && (
        <div className="space-y-1.5 text-left">
          <span className="text-xs text-muted-foreground">Branch</span>
          <Select value={branch} onValueChange={setBranch}>
            <SelectTrigger><SelectValue placeholder="Select branch" /></SelectTrigger>
            <SelectContent>
              {BRANCHES.map((b) => (
                <SelectItem key={b} value={b}>{b}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <Button className="w-full" onClick={() => login("email")} disabled={busy !== null}>
        {busy === "email" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
        Continue {role === "marketer" ? `as ${branch} marketer` : "as Admin"}
      </Button>

      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <div className="h-px flex-1 bg-border" /> or <div className="h-px flex-1 bg-border" />
      </div>

      <Button type="button" variant="outline" className="w-full" onClick={() => login("google")} disabled={busy !== null}>
        {busy === "google" ? <Loader2 className="h-4 w-4 animate-spin" /> : <GoogleG />}
        Continue with Google
      </Button>

      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
