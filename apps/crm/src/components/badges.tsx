import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  PERSONA_LABEL,
  CHANNEL_LABEL,
  COMM_STATUS_LABEL,
  CAMPAIGN_STATUS_LABEL,
} from "@/lib/display";
import type { Persona, Channel, CommStatus, CampaignStatus } from "@prisma/client";

/** Persona + channel dots share their hue with every chart that draws the same series. */
export const PERSONA_DOT: Record<Persona, string> = {
  HIGH_SPENDER: "bg-persona-high-spender",
  DORMANT: "bg-persona-dormant",
  NEW: "bg-persona-new",
  DISCOUNT_HUNTER: "bg-persona-discount-hunter",
  BRAND_LOYAL: "bg-persona-brand-loyal",
};

export const CHANNEL_DOT: Record<Channel, string> = {
  WHATSAPP: "bg-channel-whatsapp",
  SMS: "bg-channel-sms",
  EMAIL: "bg-channel-email",
  RCS: "bg-channel-rcs",
};

function Dot({ className }: { className: string }) {
  return <span aria-hidden className={cn("h-1.5 w-1.5 shrink-0 rounded-full", className)} />;
}

export function PersonaBadge({ persona }: { persona: Persona }) {
  return (
    <Badge variant="outline" className="bg-card font-normal">
      <Dot className={PERSONA_DOT[persona]} />
      {PERSONA_LABEL[persona]}
    </Badge>
  );
}

export function ChannelBadge({ channel }: { channel: Channel }) {
  return (
    <Badge variant="outline" className="bg-card font-normal">
      <Dot className={CHANNEL_DOT[channel]} />
      {CHANNEL_LABEL[channel]}
    </Badge>
  );
}

const COMM_STATUS_VARIANT: Record<
  CommStatus,
  "default" | "secondary" | "success" | "warning" | "destructive" | "muted"
> = {
  QUEUED: "muted",
  SENT: "secondary",
  DELIVERED: "secondary",
  OPENED: "default",
  READ: "default",
  CLICKED: "warning",
  CONVERTED: "success",
  FAILED: "destructive",
};

export function CommStatusBadge({ status }: { status: CommStatus }) {
  return <Badge variant={COMM_STATUS_VARIANT[status]}>{COMM_STATUS_LABEL[status]}</Badge>;
}

const CAMPAIGN_STATUS_VARIANT: Record<
  CampaignStatus,
  "default" | "secondary" | "success" | "warning" | "destructive" | "muted"
> = {
  PROPOSED: "default",
  APPROVED: "warning",
  SENDING: "warning",
  COMPLETED: "success",
  FAILED: "destructive",
};

const CAMPAIGN_STATUS_DOT: Record<CampaignStatus, string> = {
  PROPOSED: "bg-primary",
  APPROVED: "bg-warning",
  SENDING: "bg-warning animate-pulse",
  COMPLETED: "bg-success",
  FAILED: "bg-destructive",
};

export function CampaignStatusBadge({ status }: { status: CampaignStatus }) {
  return (
    <Badge variant={CAMPAIGN_STATUS_VARIANT[status]}>
      <Dot className={CAMPAIGN_STATUS_DOT[status]} />
      {CAMPAIGN_STATUS_LABEL[status]}
    </Badge>
  );
}
