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
 *
 * GROUPED WEEKS keep the per-week amount they had when the group started.
 * The weeks outside the group split what is left, and the normal rule takes
 * over again after the group's last week is over.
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

  // 5. Week groups. The weeks in a group share one pot. The pot keeps the
  //    per-week amount it had when the group's first week started, so the
  //    money to spend is not re-averaged while the group runs. A group lives
  //    until its last week is over. Weeks outside a group split what the
  //    groups do not hold, and the normal weekly split takes over again once
  //    every week of the group has ended.
  const weekByKey = new Map(weeks.map((week) => [week.startISO, week]));
  const weeksLeftFrom = (start) => Math.max(1, Math.round(daysBetween(start, lastWeekStart) / 7) + 1);
  const groups = [];
  for (const stored of state?.groups || []) {
    const id = stored?.id;
    const members = [...new Set(stored?.weekKeys || [])]
      .filter((key) => weekByKey.has(key))
      .map((key) => weekByKey.get(key))
      .sort((a, b) => a.start - b.start);
    const open = members.filter((week) => !week.isPast);
    if (members.length < 2 || open.length === 0) continue;

    // The per-week amount: the normal share at the group's first week, or the
    // normal share now while the group has not started yet.
    const base = members[0].start > currentWeekStart ? currentWeekStart : members[0].start;
    const spentBeforeBase = weeks
      .filter((week) => week.start < base)
      .reduce((sum, week) => sum + week.spent, 0);
    const perWeek = (totalBalance - spentBeforeBase) / weeksLeftFrom(base);
    const budget = perWeek * members.length;
    const spent = members.reduce((sum, week) => sum + week.spent, 0);

    for (const week of open) {
      week.groupId = id;
      week.budget = perWeek;
      week.left = perWeek - week.spent;
    }
    groups.push({
      id,
      weeks: members,
      weekKeys: members.map((week) => week.startISO),
      count: members.length,
      startISO: members[0].startISO,
      endISO: members[members.length - 1].endISO,
      perWeek,
      budget,
      spent,
      left: budget - spent,
      isCurrent: open.some((week) => week.isCurrent),
    });
  }
  groups.sort((a, b) => a.startISO.localeCompare(b.startISO));

  // Weeks outside a group split what the groups do not hold into equal shares.
  // Spending inside a past week of a running group is carried by that group,
  // so only past spending outside running groups is taken off first.
  const runningGroupKeys = new Set(groups.flatMap((group) => group.weekKeys));
  const spentPastOutsideGroups = weeks
    .filter((week) => week.isPast && !runningGroupKeys.has(week.startISO))
    .reduce((sum, week) => sum + week.spent, 0);
  const reservedBudget = groups.reduce((sum, group) => sum + group.budget, 0);
  const freeWeeks = weeks.filter((week) => !week.isPast && !week.groupId);
  const freeBudget = freeWeeks.length
    ? (totalBalance - spentPastOutsideGroups - reservedBudget) / freeWeeks.length
    : 0;
  for (const week of freeWeeks) {
    week.budget = freeBudget;
    week.left = freeBudget - week.spent;
  }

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
