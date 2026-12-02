// Reporting a machine to WASH, the company that repairs the machines.
//
// WASH's service request form (wash.com/service-request) can't be filled in from a link:
// its script doesn't read the address, and a page can't type into another site. It also
// asks for the 6-digit WASH machine ID on the machine's sticker and the reporter's name,
// phone and email. So the app copies the details it knows and opens the form in a new tab;
// the person pastes them and adds their own contact details. Nothing is sent automatically.
import { mName, room } from './machines';
import type { Machine } from '../types';

export const WASH_FORM = 'https://www.wash.com/service-request/';

/** WASH's "Please Select Service Issue" choices: No Start, No Power, Not Accepting Money, Mobile Pay Issues, Other. */
function washIssue(problem: string) {
  const p = problem.toLowerCase().replace('’', "'");
  if (p.includes("won't start") || p.includes('took payment')) return 'No Start';
  if (p.includes('no power')) return 'No Power';
  if (p.includes('not accepting money')) return 'Not Accepting Money';
  if (p.includes('mobile pay')) return 'Mobile Pay Issues';
  return 'Other';
}

/** The text to paste into WASH's form for one machine. `problem` defaults to the machine's current issue. */
export function washText(m: Machine, problem?: string | null): string {
  const what = problem || m.issue?.text || 'Not working';
  const count = !problem && m.issue && m.issue.count > 1 ? ` (${m.issue.count} student reports)` : '';
  const spot = m.loc && !m.loc.startsWith('Spot in the room') ? ` · ${m.loc}` : '';
  return [
    `WASH machine ID: ${m.washId || 'the 6-digit number on the machine’s sticker'}`,
    `Service issue: ${washIssue(what)}`,
    `Machine: ${mName(m)} · ${room(m.room).name}${spot}`,
    `Problem: ${what}${count}`,
    'Reported through the UCLA Laundry Tracker.',
  ].join('\n');
}

/** Copies `text` (when given) and opens WASH's form in a new tab. Call it straight from a tap. */
export async function openWash(text?: string | null): Promise<{ copied: boolean; opened: boolean }> {
  // Open during the tap, before any clipboard permission prompt consumes user activation.
  const w = window.open(WASH_FORM, '_blank');
  if (w) w.opener = null;
  let copied = false;
  if (text) { try { await navigator.clipboard.writeText(text); copied = true; } catch { /* keep manual-copy details visible */ } }
  return { copied, opened: !!w };
}

export const washToast = (r: { copied: boolean; opened: boolean }, hadText: boolean) =>
  !r.opened ? 'Allow pop-ups for this site to open WASH’s form'
    : hadText && r.copied ? 'Details copied. Paste them into WASH’s form.'
    : hadText ? 'WASH’s form is open. Copy the details from this page.'
    : 'WASH’s form is open';
