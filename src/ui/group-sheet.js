/** group-sheet.js — pick weeks to add their budgets into one shared group. */

import { computePlan } from '../calc.js';
import { actions, getState } from '../state.js';
import { escapeHtml, formatMoney, plural, weekRange } from '../utils.js';
import { icon } from './icons.js';
import { openModal, sheetHeading } from './modal.js';
import { toast } from './toast.js';

export function openGroupSheet() {
  const selected = new Set();
  let modal = null;

  // Every draw reads the latest state, so a new group shows up straight away
  // and the sheet stays open for the next one.
  const draw = () => {
    const state = getState();
    const plan = computePlan(state);
    const currency = state.settings.currency;
    const fmt = (value) => formatMoney(value, currency);
    const openWeeks = plan.weeks.filter((week) => !week.isPast);
    // Grouped weeks are shown inside their group only. The pick list holds the
    // free weeks, so a week cannot land in two groups by accident.
    const groupedKeys = new Set(plan.groups.flatMap((group) => group.weekKeys));
    const freeWeeks = openWeeks.filter((week) => !groupedKeys.has(week.startISO));
    const freeKeys = new Set(freeWeeks.map((week) => week.startISO));
    for (const key of [...selected]) {
      if (!freeKeys.has(key)) selected.delete(key);
    }
    const picked = freeWeeks.filter((week) => selected.has(week.startISO));
    const total = picked.reduce((sum, week) => sum + week.budget, 0);
    const spent = picked.reduce((sum, week) => sum + week.spent, 0);
    const enough = picked.length >= 2;
    const hasGroups = plan.groups.length > 0;

    modal.body.innerHTML = `
      ${sheetHeading('Group weeks', 'Pick two or more weeks. Their money is added into one shared budget.')}
      ${
        hasGroups
          ? `<p class="pick-label">Your groups</p>
             <div class="pick-list">
               ${plan.groups
                 .map(
                   (group) => `<div class="group-card">
                     <div class="group-row">
                       <div class="group-row-text">
                         <strong>${weekRange(group.startISO, group.endISO)}</strong>
                         <span>${group.count}-week group · ${fmt(group.left)} left of ${fmt(group.budget)}</span>
                       </div>
                       <button type="button" class="link-btn" data-ungroup="${escapeHtml(group.id)}">Ungroup</button>
                     </div>
                     <div class="group-members">
                       ${group.weeks
                         .map(
                           (week) => `<div class="group-member">
                             <span>${weekRange(week.startISO, week.endISO)}${
                               week.isPast ? ' · Finished' : week.isCurrent ? ' · This week' : ''
                             }</span>
                             <span>${fmt(week.budget)}${week.spent > 0 ? ` · ${fmt(week.spent)} spent` : ''}</span>
                           </div>`
                         )
                         .join('')}
                     </div>
                   </div>`
                 )
                 .join('')}
             </div>`
          : ''
      }
      <p class="pick-label">${hasGroups ? 'Pick more weeks' : 'Pick weeks'}</p>
      ${
        freeWeeks.length
          ? `<div class="pick-list">
               ${freeWeeks
                 .map((week) => {
                   const on = selected.has(week.startISO);
                   return `<button type="button" class="pick-row ${on ? 'is-on' : ''}" role="checkbox" aria-checked="${on}" data-pick="${escapeHtml(
                     week.startISO
                   )}">
                     <span class="pick-box">${on ? icon('check') : ''}</span>
                     <span class="pick-text">
                       <span class="pick-title">${weekRange(week.startISO, week.endISO)}${week.isCurrent ? ' · This week' : ''}</span>
                       <span class="pick-sub">${fmt(week.budget)}${week.spent > 0 ? ` · ${fmt(week.spent)} spent` : ''}</span>
                     </span>
                   </button>`;
                 })
                 .join('')}
             </div>`
          : `<p class="pick-empty">${
              hasGroups ? 'Every open week is already in a group. Ungroup one to change it.' : 'There are no open weeks to group.'
            }</p>`
      }
      <div class="ob-preview ob-preview--compact" data-preview>
        <span class="ob-preview-label">${enough ? `${picked.length} weeks together` : 'Group budget'}</span>
        <strong class="ob-preview-value">${enough ? fmt(total) : '—'}</strong>
        <span class="ob-preview-meta">${
          enough
            ? `${fmt(total - spent)} left · ${fmt(spent)} spent so far`
            : 'Pick at least 2 weeks to add their money together.'
        }</span>
      </div>
      <p class="field-error" data-error="group"></p>
      <div class="sheet-actions">
        <button type="button" class="btn btn--ghost" data-cancel>${hasGroups ? 'Done' : 'Cancel'}</button>
        <button type="button" class="btn btn--primary" data-confirm>Group weeks</button>
      </div>`;

    modal.body.querySelectorAll('[data-pick]').forEach((button) => {
      button.addEventListener('click', () => {
        const key = button.dataset.pick;
        if (selected.has(key)) selected.delete(key);
        else selected.add(key);
        draw();
      });
    });
    modal.body.querySelectorAll('[data-ungroup]').forEach((button) => {
      button.addEventListener('click', () => {
        actions.ungroup(button.dataset.ungroup);
        draw();
        toast('Group removed. Each week has its own budget again.');
      });
    });
    modal.body.querySelector('[data-cancel]').addEventListener('click', modal.close);
    modal.body.querySelector('[data-confirm]').addEventListener('click', () => {
      if (!enough) {
        const error = modal.body.querySelector('[data-error="group"]');
        if (error) error.textContent = 'Pick at least 2 weeks to group.';
        return;
      }
      actions.groupWeeks(picked.map((week) => week.startISO));
      selected.clear();
      draw();
      toast(
        `Grouped ${picked.length} ${plural(picked.length, 'week', 'weeks')} · ${fmt(total - spent)} to spend together.`,
        { duration: 3600 }
      );
    });
  };

  modal = openModal({ html: '', onMount: () => {} });
  draw();
}
