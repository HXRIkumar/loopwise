import { Contact, AtSign, Mail, Phone, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { BUILT_BY, LINKEDIN_URL, INSTAGRAM_URL, CONTACT_EMAIL, CONTACT_PHONE } from "@/lib/contact";

export const metadata = { title: "About · Loop" };

// lucide (this build) has no brand glyphs → generic icons + clear labels.
const CONTACTS = [
  { href: LINKEDIN_URL, icon: Contact, label: "LinkedIn", value: "Connect on LinkedIn", external: true },
  { href: INSTAGRAM_URL, icon: AtSign, label: "Instagram", value: "Follow on Instagram", external: true },
  { href: `mailto:${CONTACT_EMAIL}`, icon: Mail, label: "Email", value: CONTACT_EMAIL, external: false },
  { href: `tel:${CONTACT_PHONE.replace(/\s+/g, "")}`, icon: Phone, label: "Phone", value: CONTACT_PHONE, external: false },
];

export default function AboutPage() {
  return (
    <div>
      <PageHeader title="About Loop" description={`An AI marketing co-pilot — built by ${BUILT_BY}.`} />
      <div className="space-y-6 p-4 sm:p-8">
        <Card>
          <CardContent className="space-y-3 p-6">
            <div className="flex items-center gap-2 text-sm font-semibold text-primary">
              <Sparkles className="h-4 w-4" /> What Loop is
            </div>
            <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
              Loop closes the marketing loop: an AI co-pilot that finds a revenue opportunity, proposes a
              full campaign with its reasoning shown, lets the marketer approve, executes through a real
              delivery pipeline, attributes the revenue, and learns from the outcome — human-in-the-loop
              by design, so nothing reaches a customer without approval.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-4 p-6">
            <div className="text-sm font-semibold">Get in touch</div>
            <div className="grid gap-3 sm:grid-cols-2">
              {CONTACTS.map(({ href, icon: Icon, label, value, external }) => (
                <a
                  key={label}
                  href={href}
                  {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
                  className="group flex items-center gap-3 rounded-lg border bg-card p-3 transition-colors hover:border-primary/40 hover:bg-accent"
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs uppercase tracking-wide text-muted-foreground">{label}</span>
                    <span className="block truncate text-sm font-medium">{value}</span>
                  </span>
                </a>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">Built for the Xeno Mini CRM take-home.</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
