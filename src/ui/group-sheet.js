/** group-sheet.js — pick weeks to add their budgets into one shared group. */

import { computePlan } from '../calc.js';
import { actions, getState } from '../state.js';
import { escapeHtml, formatMoney, plural, weekRange } from '../utils.js';
import { icon } from './icons.js';
import { openModal, sheetHeading } from './modal.js';
import { toast } from './toast.js';

export function openGroupSheet() {
  const state = getState();
  const plan = computePlan(state);
  const currency = state.settings.currency;
  const fmt = (value) => formatMoney(value, currency);
  const openWeeks = plan.weeks.filter((week) => !week.isPast);
  const selected = new Set();
  let modal = null;

  const draw = () => {
    const picked = openWeeks.filter((week) => selected.has(week.startISO));
    const total = picked.reduce((sum, week) => sum + week.budget, 0);
    const spent = picked.reduce((sum, week) => sum + week.spent, 0);
    const enough = picked.length >= 2;

    modal.body.innerHTML = `
      ${sheetHeading('Group weeks', 'Pick two or more weeks. Their money is added into one shared budget.')}
      <div class="pick-list">
        ${openWeeks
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
      </div>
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
        <button type="button" class="btn btn--ghost" data-cancel>Cancel</button>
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
    modal.body.querySelector('[data-cancel]').addEventListener('click', modal.close);
    modal.body.querySelector('[data-confirm]').addEventListener('click', () => {
      if (!enough) {
        const error = modal.body.querySelector('[data-error="group"]');
        if (error) error.textContent = 'Pick at least 2 weeks to group.';
        return;
      }
      actions.groupWeeks(picked.map((week) => week.startISO));
      modal.close();
      toast(
        `Grouped ${picked.length} ${plural(picked.length, 'week', 'weeks')} · ${fmt(total - spent)} to spend together.`,
        { duration: 3600 }
      );
    });
  };

  modal = openModal({ html: '', onMount: () => {} });
  draw();
}
