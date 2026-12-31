/**
 * state.js — the single source of truth.
 *
 * UI code never writes storage directly: it calls an action, the action
 * produces the next state, and every subscriber repaints. That keeps
 * "add / edit / delete recalculates instantly" a property of the store rather
 * than something each view has to remember.
 */

import { toISO } from './dates.js';
import { clearState, emptyState, loadState, normalize, saveState } from './storage.js';
import { uid } from './utils.js';

let state = loadState() || emptyState();
const listeners = new Set();
let saveErrorHandler = null;

export function onSaveError(handler) {
  saveErrorHandler = handler;
}

export function getState() {
  return state;
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit() {
  listeners.forEach((listener) => listener(state));
}

function commit(next) {
  state = next;
  try {
    saveState(state);
  } catch (error) {
    console.error('[zakflow] could not save state', error);
    if (saveErrorHandler) saveErrorHandler(error);
  }
  emit();
}

/** Pick up changes made in another tab/window of the same app. */
export function syncFromStorage() {
  const next = loadState();
  if (!next) return;
  state = next;
  emit();
}

export const actions = {
  onboard({ amount, endDate }) {
    commit({
      ...state,
      onboarded: true,
      startDate: toISO(new Date()),
      endDate,
      initialAmount: Math.round(amount * 100) / 100,
      entries: [],
      reloads: [],
      groups: [],
    });
  },

  addEntry({ amount, note = '', date }) {
    const entry = {
      id: uid(),
      amount: Math.round(amount * 100) / 100,
      note: note.slice(0, 120),
      date,
      createdAt: new Date().toISOString(),
    };
    commit({ ...state, entries: [...state.entries, entry] });
    return entry;
  },

  updateEntry(id, patch) {
    commit({
      ...state,
      entries: state.entries.map((entry) =>
        entry.id === id
          ? {
              ...entry,
              ...patch,
              amount: Math.round(Number(patch.amount ?? entry.amount) * 100) / 100,
              note: String(patch.note ?? entry.note).slice(0, 120),
            }
          : entry
      ),
    });
  },

  deleteEntry(id) {
    const entry = state.entries.find((candidate) => candidate.id === id) || null;
    if (!entry) return null;
    commit({ ...state, entries: state.entries.filter((candidate) => candidate.id !== id) });
    return entry;
  },

  restoreEntry(entry) {
    if (!entry || state.entries.some((candidate) => candidate.id === entry.id)) return;
    commit({ ...state, entries: [...state.entries, entry] });
  },

  addReload({ amount, endDate }) {
    const reload = {
      id: uid(),
      amount: Math.round(amount * 100) / 100,
      date: toISO(new Date()),
      createdAt: new Date().toISOString(),
    };
    commit({
      ...state,
      reloads: [...state.reloads, reload],
      endDate,
    });
    return reload;
  },

  /** Move the day this money should end. The weekly split is worked out again. */
  setEndDate(endDate) {
    commit({ ...state, endDate });
  },

  /** Pool the chosen weeks into one group. A week can only be in one group. */
  groupWeeks(weekKeys) {
    const chosen = [...new Set(weekKeys || [])].sort();
    if (chosen.length < 2) return null;
    const chosenSet = new Set(chosen);
    const kept = (state.groups || [])
      .map((group) => ({ ...group, weekKeys: group.weekKeys.filter((key) => !chosenSet.has(key)) }))
      .filter((group) => group.weekKeys.length >= 2);
    const group = { id: uid(), weekKeys: chosen };
    commit({ ...state, groups: [...kept, group] });
    return group;
  },

  ungroup(id) {
    const groups = state.groups || [];
    if (!groups.some((group) => group.id === id)) return;
    commit({ ...state, groups: groups.filter((group) => group.id !== id) });
  },

  updateSettings(patch) {
    commit({ ...state, settings: { ...state.settings, ...patch } });
  },

  replaceAll(candidate) {
    const next = normalize(candidate);
    next.onboarded = true;
    commit(next);
  },

  resetAll() {
    clearState();
    commit(emptyState());
  },
};
