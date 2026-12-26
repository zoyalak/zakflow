/** weeks.js — the timeline: upcoming budgets on top, locked past weeks below. */

import { computePlan } from '../calc.js';
import { actions } from '../state.js';
import { escapeHtml, formatMoney, plural, weekRange } from '../utils.js';
import { icon } from './icons.js';
import { progressBar } from './parts.js';
import { animateProgress } from './fx.js';
import { openGroupSheet } from './group-sheet.js';
import { toast } from './toast.js';

export function renderWeeks(root, state) {
  const plan = computePlan(state);
  const currency = state.settings.currency;
  const fmt = (value) => formatMoney(value, currency);

  const active = plan.weeks.filter((week) => !week.isPast);
  const pastAll = plan.weeks.filter((week) => week.isPast).reverse();

  // Running groups include their finished weeks. Those weeks are shown inside
  // the group, not in the locked past list.
  const groupByWeek = new Map();
  for (const group of plan.groups) {
    for (const week of group.weeks) groupByWeek.set(week.startISO, group);
  }
  const past = pastAll.filter((week) => !groupByWeek.has(week.startISO));

  const banner = plan.overBudget
    ? `<div class="banner" role="alert">${icon('alert')}<div><strong>The money doesn't reach your end date.</strong> Each remaining week needs ${fmt(
        plan.weeklyBudget
      )}, which is below zero. Reload or move the end date earlier.</div></div>`
    : '';

  const renderRow = (week) => {
    const ratio = week.budget > 0 ? week.spent / week.budget : week.spent > 0 ? 1 : 0;
    const status = week.isCurrent ? 'Now' : week.isPast ? 'Final' : 'Upcoming';
    const modifier = week.isCurrent ? 'is-current' : week.isPast ? 'is-past' : 'is-future';
    const nodeIcon = week.isPast ? icon('lock') : week.isCurrent ? icon('wallet') : '';

    return `<div class="tl-row ${modifier}">
      <span class="tl-node" aria-hidden="true">${nodeIcon}</span>
      <div class="tl-card">
        <div class="tl-top">
          <span class="tl-range">${weekRange(week.startISO, week.endISO)}</span>
          <span class="chip ${week.isCurrent ? 'chip--accent' : week.isPast ? 'chip--muted' : ''}">${
            week.isPast ? `${icon('lock')}${status}` : status
          }</span>
        </div>
        <div class="tl-bottom">
          <span class="tl-amount">${fmt(week.isPast ? week.spent : week.left)}</span>
          <span class="tl-spent">${
            week.isPast
              ? 'final spend'
              : week.isCurrent
                ? `left of ${fmt(week.budget)} · ${fmt(week.spent)} spent`
                : `left of ${fmt(week.budget)} budget`
          }</span>
        </div>
        ${week.isCurrent ? progressBar(ratio, 'tl-progress', week.left < 0) : ''}
      </div>
    </div>`;
  };

  // A group shows one shared pot on top and each member week underneath.
  const renderGroup = (group) => {
    const ratio = group.budget > 0 ? group.spent / group.budget : group.spent > 0 ? 1 : 0;
    const over = group.left < 0;
    const modifier = group.isCurrent ? 'is-current' : 'is-future';
    const members = group.weeks
      .map((week) => {
        const weekRatio = week.budget > 0 ? week.spent / week.budget : week.spent > 0 ? 1 : 0;
        const chip = week.isPast
          ? `<span class="chip chip--muted">${icon('lock')}Final</span>`
          : `<span class="chip ${week.isCurrent ? 'chip--accent' : 'chip--muted'}">${week.isCurrent ? 'Now' : 'Upcoming'}</span>`;
        const note = week.isPast
          ? 'final spend'
          : week.isCurrent
            ? `share ${fmt(week.budget)} · ${fmt(week.spent)} spent`
            : `share ${fmt(week.budget)}`;
        return `<div class="wg-week ${week.isCurrent ? 'is-current' : ''}">
          <div class="wg-week-top">
            <span class="wg-week-range">${weekRange(week.startISO, week.endISO)}</span>
            ${chip}
          </div>
          <div class="wg-week-bottom">
            <span>${fmt(week.spent)} spent</span>
            <span>${note}</span>
          </div>
          ${week.isCurrent ? progressBar(weekRatio, `tl-progress-${week.startISO}`, week.left < 0) : ''}
        </div>`;
      })
      .join('');

    return `<div class="tl-row tl-row--group ${modifier}">
      <span class="tl-node" aria-hidden="true">${icon('group')}</span>
      <div class="tl-card tl-card--group">
        <div class="tl-top">
          <span class="tl-range">${weekRange(group.startISO, group.endISO)}</span>
          <span class="chip ${group.isCurrent ? 'chip--accent' : ''}">${group.count}-week group</span>
        </div>
        <div class="tl-bottom">
          <span class="tl-amount">${fmt(group.left)}</span>
          <span class="tl-spent">left of ${fmt(group.budget)} · ${fmt(group.spent)} spent</span>
        </div>
        ${progressBar(ratio, `group-${group.id}`, over)}
        <div class="wg-weeks">${members}</div>
        <button type="button" class="link-btn wg-ungroup" data-ungroup="${escapeHtml(group.id)}">${icon('close')} Ungroup</button>
      </div>
    </div>`;
  };

  const shownGroups = new Set();
  const activeMarkup = active
    .map((week) => {
      const group = groupByWeek.get(week.startISO);
      if (!group) return renderRow(week);
      if (shownGroups.has(group.id)) return '';
      shownGroups.add(group.id);
      return renderGroup(group);
    })
    .join('');

  root.innerHTML = `<section class="view">
    <header class="view-head">
      <p class="eyebrow">The plan</p>
      <h1>Week by week</h1>
      <p class="sub">${fmt(plan.remaining)} left across ${plan.weeksLeft} ${plural(
    plan.weeksLeft,
    'week',
    'weeks'
  )}.</p>
    </header>

    ${banner}

    <div class="section-head">
      <h2>Now &amp; next</h2>
      ${
        active.length >= 2
          ? `<button type="button" class="link-btn" data-group-open>${icon('group')} Group weeks</button>`
          : ''
      }
    </div>
    <div class="timeline">${activeMarkup}</div>

    ${
      past.length
        ? `<h2 class="timeline-title">Past weeks · locked</h2>
           <div class="timeline">${past.map(renderRow).join('')}</div>`
        : pastAll.length
          ? ''
          : `<p class="foot-hint">Past weeks appear here once this week is over, locked at their final spend.</p>`
    }
  </section>`;

  root.querySelectorAll('[data-fx-progress]').forEach((el) => {
    animateProgress(el, el.dataset.fxProgress, Number(el.dataset.ratio));
  });
  root.querySelectorAll('[data-group-open]').forEach((button) => {
    button.addEventListener('click', () => openGroupSheet());
  });
  root.querySelectorAll('[data-ungroup]').forEach((button) => {
    button.addEventListener('click', () => {
      actions.ungroup(button.dataset.ungroup);
      toast('Group removed. Each week has its own budget again.');
    });
  });
}
