import Link from "next/link";
import { Contact, AtSign, Mail, Phone } from "lucide-react";
import { BUILT_BY, LINKEDIN_URL, INSTAGRAM_URL, CONTACT_EMAIL, CONTACT_PHONE } from "@/lib/contact";
import { cn } from "@/lib/utils";

// lucide (this build) has no brand glyphs, so use generic icons + the aria-label/text for meaning.
/** "Built by Hari" contact links — compact icon row. Reused in the sidebar footer + /about. */
export function BuiltBy({ className, showLabel = true }: { className?: string; showLabel?: boolean }) {
  const links = [
    { href: LINKEDIN_URL, icon: Contact, label: "LinkedIn", external: true },
    { href: INSTAGRAM_URL, icon: AtSign, label: "Instagram", external: true },
    { href: `mailto:${CONTACT_EMAIL}`, icon: Mail, label: "Email", external: false },
    { href: `tel:${CONTACT_PHONE.replace(/\s+/g, "")}`, icon: Phone, label: "Phone", external: false },
  ];
  return (
    <div className={cn("space-y-1.5", className)}>
      {showLabel && (
        <Link href="/about" className="text-[11px] font-medium text-foreground/70 hover:text-primary">
          Built by {BUILT_BY} · About
        </Link>
      )}
      <div className="flex items-center gap-1.5">
        {links.map(({ href, icon: Icon, label, external }) => (
          <a
            key={label}
            href={href}
            aria-label={label}
            {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
            className="flex h-7 w-7 items-center justify-center rounded-md border text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
          >
            <Icon className="h-3.5 w-3.5" />
          </a>
        ))}
      </div>
    </div>
  );
}
