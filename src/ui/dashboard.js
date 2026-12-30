/** dashboard.js — remaining balance, this week's budget and a quick add. */

import { computePlan } from '../calc.js';
import { actions } from '../state.js';
import { formatDay, formatDayYear, formatMoney, plural, timeLeftLabel, weekRange } from '../utils.js';
import { toISO } from '../dates.js';
import { animateMoney, animateProgress } from './fx.js';
import { icon } from './icons.js';
import { entryRow, progressBar } from './parts.js';
import { openSpendingSheet } from './spending-sheet.js';
import { openReloadDialog } from './reload.js';

export function renderDashboard(root, state) {
  const plan = computePlan(state);
  const currency = state.settings.currency;
  const fmt = (value) => formatMoney(value, currency);
  const week = plan.currentWeek || {
    startISO: state.startDate,
    endISO: state.endDate,
    entries: [],
    spent: 0,
    budget: 0,
    left: 0,
  };
  // A grouped week spends from the group's shared pot, so the card shows the
  // group's totals when this week belongs to a group.
  const group = plan.currentGroup || null;
  const pool = group || week;
  const ratio = pool.budget > 0 ? pool.spent / pool.budget : pool.spent > 0 ? 1 : 0;
  const over = pool.left < 0;
  // In a group the wait runs to the end of the group, not just this week.
  const timeLeft = timeLeftLabel(pool.endISO);
  const recent = week.entries.slice(-3).reverse();
  const MASK = '\u2022\u2022\u2022\u2022\u2022\u2022';
  const hidden = {
    balance: Boolean(state.settings.hideBalance),
    weekLeft: Boolean(state.settings.hideWeekLeft),
  };

  const banners = [];
  if (plan.overBudget) {
    banners.push(`<div class="banner" role="alert">${icon('alert')}<div><strong>This money won't last until ${formatDayYear(
      plan.endDate
    )}.</strong> You're ${hidden.balance ? MASK : fmt(Math.abs(plan.remaining))} over — add money or shorten the plan.</div></div>`);
  } else if (plan.endDatePassed) {
    banners.push(`<div class="banner banner--warn" role="alert">${icon('alert')}<div><strong>Your end date has passed.</strong> Reload to add money and set a new date.</div></div>`);
  }

  root.innerHTML = `<section class="view">
    <div class="dash-top">
      <p class="eyebrow">Dashboard</p>
      <p class="dash-date">${formatDay(toISO(plan.today))}</p>
    </div>

    <div class="hero">
      <div class="hero-top">
        <span class="hero-label">Remaining balance</span>
        <button type="button" class="pill pill--accent" data-reload>${icon('reload')}<span>Reload</span></button>
      </div>
      <div class="hero-money">
        <div class="hero-amount" data-fx-money="balance" data-value="${plan.remaining}" data-hidden="${hidden.balance}">${hidden.balance ? MASK : fmt(plan.remaining)}</div>
        <button type="button" class="eye-btn eye-btn--hero" data-hide="hideBalance" aria-pressed="${hidden.balance}" aria-label="${hidden.balance ? 'Show remaining balance' : 'Hide remaining balance'}">${icon(hidden.balance ? 'eyeOff' : 'eye')}</button>
      </div>
      <div class="hero-until">${icon('flag')}<span>until <strong>${formatDayYear(plan.endDate)}</strong></span></div>
      <div class="hero-stats">
        <div class="hero-stat"><span>${plan.weeksLeft}</span><small>${plural(plan.weeksLeft, 'week left', 'weeks left')}</small></div>
      </div>
    </div>

    ${banners.join('')}

    <div class="card week-card">
      <div class="card-head">
        <div>
          <p class="eyebrow">${group ? `This week · ${group.count}-week group` : 'This week'}</p>
          <h2 class="week-range">${weekRange(pool.startISO, pool.endISO)}</h2>
        </div>
        <span class="chip" data-time-left>${timeLeft}</span>
      </div>

      <div class="week-left">
        <div class="week-left-head">
          <p class="label">Left to spend</p>
          <button type="button" class="eye-btn" data-hide="hideWeekLeft" aria-pressed="${hidden.weekLeft}" aria-label="${hidden.weekLeft ? 'Show left to spend' : 'Hide left to spend'}">${icon(hidden.weekLeft ? 'eyeOff' : 'eye')}</button>
        </div>
        <p class="big ${over && !hidden.weekLeft ? 'is-over' : ''}" data-fx-money="week-left" data-value="${pool.left}" data-hidden="${hidden.weekLeft}">${hidden.weekLeft ? MASK : fmt(pool.left)}</p>
      </div>

      <div class="split split--single">
        <div><span>Spent so far</span><strong>${hidden.weekLeft ? MASK : fmt(pool.spent)}</strong></div>
      </div>

      ${progressBar(ratio, 'week-progress', over)}
      <div class="progress-meta">
        <span>${Math.round(ratio * 100)}% used</span>
        <span>${hidden.weekLeft ? 'Amount hidden' : over ? `${fmt(Math.abs(pool.left))} over` : `${fmt(pool.left)} still available`}</span>
      </div>

      <button type="button" class="btn btn--primary btn--block week-add" data-add>${icon('plus')} Add spending</button>
    </div>

    <div class="section-head">
      <h2>This week's activity</h2>
      <a class="link-btn" href="#/week">View all</a>
    </div>

    ${
      recent.length
        ? `<div class="card list-card">${recent.map((entry) => entryRow(entry, currency)).join('')}</div>`
        : `<div class="card list-card">${placeholder('Nothing logged yet', 'Your spending for this week will show up here.')}</div>`
    }
  </section>`;

  root.querySelectorAll('[data-fx-money]').forEach((el) => {
    if (el.dataset.hidden === 'true') return;
    animateMoney(el, el.dataset.fxMoney, Number(el.dataset.value), fmt);
  });
  root.querySelectorAll('[data-hide]').forEach((button) => {
    button.addEventListener('click', () => {
      const key = button.dataset.hide;
      actions.updateSettings({ [key]: !state.settings[key] });
    });
  });
  root.querySelectorAll('[data-fx-progress]').forEach((el) => {
    animateProgress(el, el.dataset.fxProgress, Number(el.dataset.ratio));
  });

  root.querySelectorAll('[data-add]').forEach((button) => {
    button.addEventListener('click', () => openSpendingSheet());
  });
  root.querySelectorAll('[data-reload]').forEach((button) => {
    button.addEventListener('click', () => openReloadDialog());
  });
  root.querySelectorAll('[data-entry]').forEach((button) => {
    button.addEventListener('click', () => {
      const entry = state.entries.find((candidate) => candidate.id === button.dataset.entry);
      if (entry) openSpendingSheet(entry);
    });
  });

  // Keep the days and hours chip fresh while the dashboard stays open.
  const chip = root.querySelector('[data-time-left]');
  if (chip) {
    const timer = setInterval(() => {
      if (!chip.isConnected) {
        clearInterval(timer);
        return;
      }
      chip.textContent = timeLeftLabel(pool.endISO);
    }, 30000);
  }
}

function placeholder(title, text) {
  return `<div class="mini-empty"><strong>${title}</strong><span>${text}</span></div>`;
}
