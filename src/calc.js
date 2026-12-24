/**
 * calc.js — the money maths. Pure functions only: no DOM, no storage,
 * no Date.now(). Pass `today` in and the same input always gives the same
 * plan, which is what makes the redistribution rule easy to test.
 *
 * THE RULE
 * --------
 *   money left for each open week = (total balance − all spending so far)
 *                                   ÷ (number of weeks remaining, current week included)
 *
 * That share is what is still spendable in every open week, so the shares add
 * straight back up to `remaining`. A week's total allowance is its share plus
 * whatever was already spent inside it, which keeps budget − spent = left.
 * Spend less and `remaining` grows while the week count stays the same, so
 * every open week (this one too) gets a bigger share. Past weeks are never
 * recalculated: their money is already spent and their number is final.
 */

import { addDays, daysBetween, parseISO, startOfDay, startOfWeek, toISO } from './dates.js';

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function validEntry(entry) {
  return entry && typeof entry.date === 'string' && Number.isFinite(Number(entry.amount));
}

/**
 * computePlan(state, today) -> a complete, read-only snapshot of the plan.
 *
 * state: { startDate, endDate, initialAmount, entries[], reloads[], settings }
 * today: Date (defaults to now). Only the calendar day matters.
 */
export function computePlan(state, today = new Date()) {
  // Weeks always run Saturday → Friday. Saturday is 6 in JS's getDay().
  const weekStartDay = 6;
  const todayDate = startOfDay(today);

  // 1. Money in. The "total balance" is what was entered at onboarding plus
  //    every reload since; reloads are kept as history rather than folding
  //    them into one opaque number.
  const totalBalance =
    num(state?.initialAmount) + (state?.reloads || []).reduce((sum, r) => sum + num(r.amount), 0);

  // 2. Money out. Every dated entry counts once, wherever it falls.
  const entries = (state?.entries || []).filter(validEntry).map((entry) => ({
    ...entry,
    amount: num(entry.amount),
    dateObj: parseISO(entry.date),
  }));
  const totalSpent = entries.reduce((sum, entry) => sum + entry.amount, 0);
  const remaining = totalBalance - totalSpent;

  // 3. The week grid. Weeks are calendar weeks aligned to the user's chosen
  //    first day, so "this week" always means the same thing everywhere.
  const currentWeekStart = startOfWeek(todayDate, weekStartDay);
  const planEnd = parseISO(state?.endDate);
  const endWeekStart = startOfWeek(planEnd, weekStartDay);

  let firstWeekStart = startOfWeek(parseISO(state?.startDate), weekStartDay);
  for (const entry of entries) {
    const entryWeekStart = startOfWeek(entry.dateObj, weekStartDay);
    if (entryWeekStart < firstWeekStart) firstWeekStart = entryWeekStart;
  }

  // If the end date has already passed we still need a week to live in, so the
  // timeline runs at least to the current week.
  const lastWeekStart = endWeekStart > currentWeekStart ? endWeekStart : currentWeekStart;

  // Bucket entries by week once (instead of filtering the whole list per week).
  const entriesByWeek = new Map();
  for (const entry of entries) {
    const key = toISO(startOfWeek(entry.dateObj, weekStartDay));
    if (!entriesByWeek.has(key)) entriesByWeek.set(key, []);
    entriesByWeek.get(key).push(entry);
  }

  const weeks = [];
  for (let cursor = firstWeekStart; cursor <= lastWeekStart; cursor = addDays(cursor, 7)) {
    const weekKey = toISO(cursor);
    const weekEnd = addDays(cursor, 6);
    const weekEntries = (entriesByWeek.get(weekKey) || []).sort(
      (a, b) => a.date.localeCompare(b.date) || String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
    );
    const spent = weekEntries.reduce((sum, entry) => sum + entry.amount, 0);
    weeks.push({
      index: weeks.length,
      start: cursor,
      end: weekEnd,
      startISO: weekKey,
      endISO: toISO(weekEnd),
      entries: weekEntries,
      spent,
      isCurrent: cursor.getTime() === currentWeekStart.getTime(),
      isPast: cursor < currentWeekStart,
      isFuture: cursor > currentWeekStart,
    });
  }

  // 4. The weekly split. The money the week started with — everything in minus
  //    what finished weeks already spent — is shared equally between the weeks
  //    that are still open, this one included. A partial last week counts as a
  //    whole week.
  //
  //      allowance = (balance at the start of this week) ÷ weeksLeft
  //      left      = allowance − spent in that week
  //
  //    Spending therefore eats into this week's remainder instead of shrinking
  //    the allowance itself, and because every open week gets the same share,
  //    the lefts still add straight back up to `remaining`.
  const weeksLeft = Math.max(1, Math.round(daysBetween(currentWeekStart, lastWeekStart) / 7) + 1);
  const spentBeforeWeek = weeks
    .filter((week) => week.isPast)
    .reduce((sum, week) => sum + week.spent, 0);
  const weekStartBalance = totalBalance - spentBeforeWeek;
  const weeklyBudget = weekStartBalance / weeksLeft;

  for (const week of weeks) {
    if (week.isPast) {
      // Locked: redistribution never reaches back into a finished week.
      week.budget = week.spent;
      week.left = 0;
    } else {
      week.budget = weeklyBudget;
      week.left = weeklyBudget - week.spent;
    }
  }

  // 5. Week groups. Open weeks the user joined share one pot: their shares are
  //    added together, so spending more in one week is covered by the other.
  //    A grouped week that has already ended stays locked and drops out of the
  //    pot; once only one open week is left, the group simply stops applying.
  const groupByWeek = new Map();
  for (const group of state?.groups || []) {
    for (const key of group?.weekKeys || []) groupByWeek.set(key, group.id);
  }
  const groupedOpen = new Map();
  for (const week of weeks) {
    if (week.isPast) continue;
    const id = groupByWeek.get(week.startISO);
    if (!id) continue;
    if (!groupedOpen.has(id)) groupedOpen.set(id, []);
    groupedOpen.get(id).push(week);
  }
  const groups = [];
  for (const [id, members] of groupedOpen) {
    if (members.length < 2) continue;
    for (const week of members) week.groupId = id;
    const budget = members.reduce((sum, week) => sum + week.budget, 0);
    const spent = members.reduce((sum, week) => sum + week.spent, 0);
    groups.push({
      id,
      weeks: members,
      weekKeys: members.map((week) => week.startISO),
      count: members.length,
      startISO: members[0].startISO,
      endISO: members[members.length - 1].endISO,
      budget,
      spent,
      left: budget - spent,
      isCurrent: members.some((week) => week.isCurrent),
    });
  }
  groups.sort((a, b) => a.startISO.localeCompare(b.startISO));

  const currentWeek = weeks.find((week) => week.isCurrent) || weeks[weeks.length - 1] || null;
  const currentGroup = currentWeek ? groups.find((group) => group.weeks.includes(currentWeek)) || null : null;

  return {
    groups,
    currentGroup,
    totalBalance,
    totalSpent,
    remaining,
    weekStartBalance,
    weeks,
    weeksLeft,
    weeklyBudget,
    currentWeek,
    endDate: state?.endDate ?? null,
    endDatePassed: planEnd < todayDate,
    // Clear signal for the UI: the money cannot reach the end date.
    overBudget: weeklyBudget < 0,
    today: todayDate,
  };
}

/**
 * The calendar-week count between two dates, used by the onboarding and reload
 * previews before a plan exists. A partial last week counts as a week.
 */
export function weeksBetween(startISO, endISO, weekStartDay = 6) {
  const start = startOfWeek(parseISO(startISO), weekStartDay);
  const end = startOfWeek(parseISO(endISO), weekStartDay);
  return Math.max(1, Math.round(daysBetween(start, end) / 7) + 1);
}
