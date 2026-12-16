export const TICKET_CATEGORY_LABELS = {
  equipment: "Equipment",
  supply: "Supplies",
  systems: "App or systems",
  food_safety: "Food safety",
  other: "Something else",
} as const;

export const TICKET_URGENCY_LABELS = {
  low: "Low: when you can",
  normal: "Normal",
  urgent: "Urgent: affecting birds or food safety now",
} as const;

export const TICKET_URGENCY_SHORT = { low: "Low", normal: "Normal", urgent: "Urgent" } as const;

export const TICKET_STATUS_LABELS = {
  open: "Open",
  in_progress: "In progress",
  waiting_on_farm: "Waiting on farm",
  closed: "Closed",
} as const;

export type TicketCategory = keyof typeof TICKET_CATEGORY_LABELS;
export type TicketUrgency = keyof typeof TICKET_URGENCY_LABELS;
export type TicketStatus = keyof typeof TICKET_STATUS_LABELS;

export const ACTIVE_TICKET_STATUSES: readonly TicketStatus[] = ["open", "in_progress", "waiting_on_farm"];

/**
 * Status after a new message. A farm reply reopens a closed ticket, and moves one
 * waiting on the farm back to ZMMC. A ZMMC reply to an open ticket marks it in progress.
 */
export function statusAfterMessage(current: TicketStatus, fromZmmc: boolean, assigned: boolean): TicketStatus {
  if (fromZmmc) return current === "open" ? "in_progress" : current;
  if (current === "closed") return "open";
  if (current === "waiting_on_farm") return assigned ? "in_progress" : "open";
  return current;
}
