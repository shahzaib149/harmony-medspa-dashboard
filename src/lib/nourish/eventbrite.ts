// Reads an Eventbrite "Attendees" or "Orders" CSV into guests. Pure: used by the import dialog
// (preview) and again by the API, which never trusts what the browser sends.
import { normalizeUsPhone } from "@/lib/airtable/fields";

export const MAX_EVENTBRITE_ROWS = 500;
export type EventbriteGuest = { name: string; email: string; phone: string; seats: number; orderedAt: string };
export type EventbriteParse = { guests: EventbriteGuest[]; cancelled: number; problems: { row: number; reason: string }[] };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const key = (header: string) => header.toLowerCase().replace(/[^a-z]/g, "");

function reader(row: Record<string, unknown>) {
  const cells = new Map(Object.entries(row).map(([header, value]) => [key(header), String(value ?? "").trim()]));
  return (...names: string[]) => names.map((name) => cells.get(name)).find(Boolean) ?? "";
}

/** Same person = same email, or same phone. Never matched by name. */
export const contactKeys = (guest: { email: string; phone: string }) => {
  const phone = guest.phone ? normalizeUsPhone(guest.phone) : null;
  return [guest.email ? `email:${guest.email.trim().toLowerCase()}` : "", phone ? `phone:${phone}` : ""].filter(Boolean);
};

/** Eventbrite writes order dates in the event's own time zone, with no offset: keep only the day, at noon ET. */
function orderDay(value: string) {
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/.exec(value);
  const parts = iso ? [iso[1], iso[2], iso[3]] : us ? [us[3].length === 2 ? `20${us[3]}` : us[3], us[1].padStart(2, "0"), us[2].padStart(2, "0")] : null;
  if (!parts) return "";
  const date = new Date(`${parts.join("-")}T17:00:00Z`);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

/** One guest per contact: several tickets on one email become one registration with that many seats. */
export function parseEventbriteRows(rows: Record<string, unknown>[]): EventbriteParse {
  const guests: EventbriteGuest[] = [];
  const byContact = new Map<string, EventbriteGuest>();
  const problems: EventbriteParse["problems"] = [];
  let cancelled = 0;
  rows.forEach((row, index) => {
    const get = reader(row);
    if (/not attending|cancel|refund|deleted/i.test(get("attendeestatus", "orderstatus", "status"))) { cancelled += 1; return; }
    const name = (get("name", "attendeename", "buyername", "fullname")
      || [get("firstname", "attendeefirstname", "buyerfirstname"), get("lastname", "attendeelastname", "buyerlastname", "attendeesurname", "surname")].filter(Boolean).join(" ")).slice(0, 150);
    const email = get("email", "attendeeemail", "buyeremail", "emailaddress").toLowerCase();
    const phone = normalizeUsPhone(get("cellphone", "phone", "phonenumber", "mobilephone", "homephone", "workphone")) ?? "";
    if (email && (!EMAIL.test(email) || email.length > 254)) { problems.push({ row: index + 2, reason: "The email address is not valid" }); return; }
    if (!email && !phone) { problems.push({ row: index + 2, reason: "No email or phone number" }); return; }
    const quantity = Number.parseInt(get("quantity", "ticketquantity", "tickets", "seats"), 10);
    const seats = Number.isFinite(quantity) && quantity > 0 ? Math.min(quantity, 20) : 1;
    const found = contactKeys({ email, phone }).map((k) => byContact.get(k)).find(Boolean);
    const guest = found ?? { name: name || "Eventbrite guest", email, phone, seats: 0, orderedAt: orderDay(get("orderdate", "orderedat", "date")) };
    guest.seats = Math.min(guest.seats + seats, 20);
    guest.email ||= email;
    guest.phone ||= phone;
    if (!found) guests.push(guest);
    contactKeys(guest).forEach((k) => byContact.set(k, guest));
  });
  return { guests, cancelled, problems };
}

/** Splits guests into new ones and people already registered for this event. */
export function splitNewGuests(guests: EventbriteGuest[], registered: { email: string; phone: string }[]) {
  const known = new Set(registered.flatMap(contactKeys));
  const isKnown = (guest: EventbriteGuest) => contactKeys(guest).some((k) => known.has(k));
  return { fresh: guests.filter((g) => !isKnown(g)), existing: guests.filter(isKnown) };
}
