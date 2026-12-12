// Manager screens. Owners invite from Settings. An invited login never opens the owner dashboard.
let managerBusiness = null;
let managerStaff = [];
let managerTab = '';
let managerWeekOffset = 0;
let managerDashboardWeekOffset = 0;
let managerPayReady = true;
let managerShiftNote = '';
let managerShiftNoteOk = true;
let managerHolidayFlash = '';
let managerHolidayFlashOk = true;

const MANAGER_PERMS = [
  ['employees', 'Employees'],
  ['schedule', 'Schedule'],
  ['timesheets', 'Timesheets'],
  ['pay', 'Pay'],
  ['holiday', 'Holiday'],
  ['documents', 'Documents'],
  ['keypad', 'Keypad']
];

const MANAGER_TAB_ICONS = {
  dashboard: '<svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="13" y="4" width="7" height="7" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="4" y="13" width="7" height="7" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="13" y="13" width="7" height="7" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  employees: '<svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.1" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M5.2 19.2c1.3-3.1 3.6-4.6 6.8-4.6s5.5 1.5 6.8 4.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  schedule: '<svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5.5" width="16" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4 10h16M8 3.5v4M16 3.5v4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  timesheets: '<svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 8v4.5l3 2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  holiday: '<svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4 18 18M18 6l-1.6 1.6M7.6 16.4 6 18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  documents: '<svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.5h7l5 5V20a1.5 1.5 0 0 1-1.5 1.5h-10.5A1.5 1.5 0 0 1 5.5 20V5A1.5 1.5 0 0 1 7 3.5z" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M14 3.8V9h5.2M8.5 13h7M8.5 16.5h5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  keypad: '<svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="7" r="1.3" fill="currentColor"/><circle cx="12" cy="7" r="1.3" fill="currentColor"/><circle cx="16" cy="7" r="1.3" fill="currentColor"/><circle cx="8" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="16" cy="12" r="1.3" fill="currentColor"/><circle cx="8" cy="17" r="1.3" fill="currentColor"/><circle cx="12" cy="17" r="1.3" fill="currentColor"/><circle cx="16" cy="17" r="1.3" fill="currentColor"/></svg>'
};

function managerPerm(key) {
  return !!(managerAccess && managerAccess.permissions && managerAccess.permissions[key]);
}

function managerOwnerId() {
  return managerBusiness && managerBusiness.id ? managerBusiness.id : (managerAccess && managerAccess.owner_id);
}

function showManagerScreen() {
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
  const screen = document.getElementById('manager-screen');
  if (screen) screen.classList.add('active');
  if (typeof finishStartupScreen === 'function') finishStartupScreen();
  if (typeof closeBusinessLogin === 'function') closeBusinessLogin();
  if (typeof clearBusinessSignedOutFlag === 'function') clearBusinessSignedOutFlag();
}

function showManagerInvites(invites) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
  const screen = document.getElementById('manager-invite-screen');
  if (screen) screen.classList.add('active');
  if (typeof finishStartupScreen === 'function') finishStartupScreen();
  if (typeof closeBusinessLogin === 'function') closeBusinessLogin();
  const box = document.getElementById('manager-invite-box');
  if (!box) return;
  const rows = invites || [];
  box.innerHTML = `
    <h2 style="margin:0 0 0.5rem;">You've been invited</h2>
    <p style="color:#475569;">Accept to help run that business. You will not see National Insurance, bank details, or starter-form files.</p>
    ${rows.map((row) => `
      <div style="border:1px solid #e2e8f0; border-radius:12px; padding:1rem; margin:0.75rem 0; background:white;">
        <strong>${esc(row.shop_name || 'A business')}</strong>
        <div style="margin-top:0.75rem;">
          <button type="button" data-accept-invite="${esc(row.id)}" style="background:#0f172a; color:white;">Accept invite</button>
        </div>
      </div>
    `).join('')}
    <button type="button" id="manager-invite-own" style="background:transparent; color:#64748b; border:none; padding:0.5rem 0;">This is my own business</button>
  `;
  box.querySelectorAll('[data-accept-invite]').forEach((btn) => {
    btn.onclick = () => acceptManagerInvite(btn.getAttribute('data-accept-invite'));
  });
  const own = document.getElementById('manager-invite-own');
  if (own) own.onclick = () => askCreateOwnBusiness();
}

async function askCreateOwnBusiness() {
  const yes = await appConfirm('Create a new business with this email?', 'Yes');
  if (!yes) {
    if (managerAccess && managerAccess.owner_id) {
      await showManagerHome();
      return;
    }
    const rpc = await db.rpc('my_staff_profile');
    const staff = Array.isArray(rpc.data) ? rpc.data[0] : rpc.data;
    if (staff && staff.id) {
      showMemberPortal(staff);
      return;
    }
    try {
      const pending = await db.rpc('my_pending_manager_invites');
      const invites = !pending.error && Array.isArray(pending.data) ? pending.data : [];
      if (invites.length) {
        showManagerInvites(invites);
        return;
      }
    } catch (err) { /* stay on the login screen */ }
    showAuth();
    return;
  }
  await refreshPaidStatus();
  showAdmin();
}

async function acceptManagerInvite(id) {
  const { error } = await db.rpc('accept_manager_invite', { p_invite_id: id });
  if (error) return alert(error.message || 'Could not accept the invite');
  await openBusinessHome();
}

async function showManagerHome() {
  const business = await db.rpc('manager_business');
  managerBusiness = !business.error && business.data ? business.data : { id: managerAccess.owner_id, shop_name: 'Business' };
  showManagerScreen();
  const tabs = document.getElementById('manager-tabs');
  const allowed = [['dashboard', 'Dashboard']].concat(MANAGER_PERMS.filter(([key]) => key !== 'pay' && managerPerm(key)));
  if (!managerTab || !allowed.some(([key]) => key === managerTab)) managerTab = allowed.length ? allowed[0][0] : '';
  if (tabs) {
    tabs.innerHTML = allowed.map(([key, label]) => `
      <button type="button" class="tab${key === managerTab ? ' active' : ''}" data-manager-tab="${key}" aria-label="${esc(label)}">
        ${MANAGER_TAB_ICONS[key] || ''}
        <span class="nav-label">${esc(label)}</span>
      </button>
    `).join('');
    tabs.querySelectorAll('[data-manager-tab]').forEach((btn) => {
      btn.onclick = () => {
        managerTab = btn.getAttribute('data-manager-tab');
        showManagerHome();
      };
    });
  }
  const panel = document.getElementById('manager-panel');
  if (!panel) return;
  const shop = esc(managerBusiness.shop_name || 'Business');
  const who = esc(managerAccess.name || managerAccess.email || 'Manager');
  const hidden = managerPerm('pay')
    ? 'Bank details, National Insurance, P45s, photo ID, and starter-form files stay hidden.'
    : 'Pay, bank details, National Insurance, P45s, photo ID, and starter-form files are hidden.';
  panel.innerHTML = `<p style="color:#64748b; margin:0 0 1rem;">${shop} · ${who}. ${hidden}</p><div id="manager-body">Loading…</div>`;
  const access = typeof managerPlanAccess === 'function' ? managerPlanAccess(managerBusiness) : null;
  const body = document.getElementById('manager-body');
  if (managerTab === 'dashboard' && access && !access.paid) {
    if (typeof showPlanLock === 'function') showPlanLock(body, { kind: 'essentials', audience: 'manager' });
    return;
  }
  if ((managerTab === 'employees' || managerTab === 'timesheets') && access && !access.paid) {
    if (typeof showPlanLock === 'function') showPlanLock(body, { kind: 'essentials', audience: 'manager' });
    return;
  }
  if ((managerTab === 'schedule' || managerTab === 'holiday' || managerTab === 'documents') && access && !access.subscription) {
    const feature = managerTab === 'schedule' ? 'Scheduling' : managerTab === 'holiday' ? 'Holiday' : 'Documents';
    if (typeof showPlanLock === 'function') showPlanLock(body, { kind: 'full', feature, audience: 'manager' });
    return;
  }
  if (managerTab === 'dashboard') await renderManagerDashboard();
  else if (managerTab === 'employees') await renderManagerEmployees();
  else if (managerTab === 'schedule') await renderManagerSchedule();
  else if (managerTab === 'timesheets') await renderManagerTimesheets();
  else if (managerTab === 'holiday') await renderManagerHoliday();
  else if (managerTab === 'documents') await renderManagerDocuments();
  else if (managerTab === 'keypad') await renderManagerKeypad();
  else {
    const body = document.getElementById('manager-body');
    if (body) body.innerHTML = '<p>The owner has not given you a section yet.</p>';
  }
}

async function loadManagerStaff() {
  const res = await db.rpc('manager_staff_rows');
  if (res.error) {
    managerStaff = [];
    return res.error;
  }
  managerStaff = (res.data || []).filter((row) => !row.archived);
  managerStaff.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  return null;
}

function managerSelf(id) {
  return managerAccess && managerAccess.self_staff_id && String(managerAccess.self_staff_id) === String(id);
}

function openManagerSection(name) {
  managerTab = name;
  showManagerHome();
}
window.openManagerSection = openManagerSection;

function setManagerDashboardWeekOffset(value) {
  managerDashboardWeekOffset = value;
}
window.setManagerDashboardWeekOffset = setManagerDashboardWeekOffset;

async function renderManagerDashboard() {
  const body = document.getElementById('manager-body');
  if (!body || typeof renderDashboard !== 'function') return;
  const access = typeof managerPlanAccess === 'function' ? managerPlanAccess(managerBusiness) : null;
  renderDashboard(body, {
    mode: 'manager',
    ownerId: managerOwnerId(),
    weekOffset: managerDashboardWeekOffset,
    canSchedule: managerPerm('schedule'),
    canPay: managerPerm('pay'),
    canHoliday: managerPerm('holiday'),
    canEmployees: managerPerm('employees'),
    canDocuments: managerPerm('documents'),
    canTimesheets: managerPerm('timesheets'),
    subscription: !access || !!access.subscription
  });
}

async function renderManagerEmployees() {
  const body = document.getElementById('manager-body');
  const error = await loadManagerStaff();
  if (!body) return;
  if (error) {
    body.innerHTML = `<p style="color:#dc2626;">${esc(error.message || 'Could not load employees')}</p>`;
    return;
  }
  body.innerHTML = `
    <h3>Employees</h3>
    <button type="button" id="manager-add-toggle" style="margin-bottom:1rem;">Add employee</button>
    <form id="manager-add-form" style="display:none; flex-direction:column; gap:0.5rem; max-width:420px; margin-bottom:1rem;">
      <input id="mgr-add-name" placeholder="Name" required>
      <input id="mgr-add-pin" placeholder="4-digit PIN" maxlength="4" required>
      <input id="mgr-add-email" type="email" placeholder="Email (optional)">
      <input id="mgr-add-phone" placeholder="Phone (optional)">
      <label>Pay type
        <select id="mgr-add-type"><option value="hourly">Hourly</option><option value="salaried">Salaried</option></select>
      </label>
      <button type="submit">Save employee</button>
    </form>
    <div id="manager-staff-list"></div>
  `;
  document.getElementById('manager-add-toggle').onclick = () => {
    const form = document.getElementById('manager-add-form');
    form.style.display = form.style.display === 'none' ? 'flex' : 'none';
  };
  document.getElementById('manager-add-form').onsubmit = addManagerStaff;
  const list = document.getElementById('manager-staff-list');
  if (!managerStaff.length) {
    list.innerHTML = '<p style="color:#64748b;">No employees yet.</p>';
    return;
  }
  const photoSrc = {};
  const portal = typeof loadPortalStatuses === 'function' ? await loadPortalStatuses() : null;
  await Promise.all(managerStaff.map(async (person) => {
    photoSrc[person.id] = typeof staffPhotoSrc === 'function' ? await staffPhotoSrc(person.photo_url) : '';
  }));
  list.innerHTML = managerStaff.map((s) => `
    <div style="border-bottom:1px solid #e2e8f0; padding:0.75rem 0; display:flex; align-items:center; gap:0.6rem;">
      ${photoSrc[s.id] ? `<img src="${esc(photoSrc[s.id])}" alt="" style="width:40px;height:40px;border-radius:50%;object-fit:cover;">` : '<div style="width:40px;height:40px;border-radius:50%;background:#e2e8f0;"></div>'}
      <div>
      <button type="button" data-edit-staff="${esc(s.id)}" style="background:transparent; color:#0f172a; border:none; padding:0; font-weight:700;">${esc(s.name)}</button>
      ${typeof portalStatusBadge === 'function' ? portalStatusBadge(portal, s.id) : ''}
      <div style="color:#64748b; font-size:0.85rem;">${esc(s.worker_type || 'Pay type not set')}${s.email ? ' · ' + esc(s.email) : ''}${managerSelf(s.id) ? ' · this is you' : ''}</div>
      </div>
    </div>
  `).join('') + '<div id="manager-staff-edit" style="margin-top:1rem;"></div>';
  list.querySelectorAll('[data-edit-staff]').forEach((btn) => {
    btn.onclick = () => editManagerStaff(btn.getAttribute('data-edit-staff'));
  });
}

async function addManagerStaff(e) {
  e.preventDefault();
  const name = document.getElementById('mgr-add-name').value.trim();
  const pin = document.getElementById('mgr-add-pin').value.trim();
  const email = document.getElementById('mgr-add-email').value.trim();
  const phone = document.getElementById('mgr-add-phone').value.trim();
  const workerType = document.getElementById('mgr-add-type').value;
  if (!/^\d{4}$/.test(pin)) return alert('Enter a 4-digit PIN');
  const changes = { name, pin, worker_type: workerType };
  if (email) changes.email = email;
  if (phone) changes.phone = phone;
  const { error } = await db.rpc('manager_add_staff', { p_changes: changes });
  if (error) return alert(error.message || 'Could not add the employee');
  await renderManagerEmployees();
}

async function editManagerStaff(id) {
  const s = managerStaff.find((row) => String(row.id) === String(id));
  const box = document.getElementById('manager-staff-edit');
  if (!s || !box) return;
  const self = managerSelf(s.id);
  const photo = typeof staffPhotoSrc === 'function' ? await staffPhotoSrc(s.photo_url) : '';
  box.innerHTML = `
    <h4 style="margin-bottom:0.5rem;">${esc(s.name)}</h4>
    ${photo ? `<img src="${esc(photo)}" alt="" style="width:72px;height:72px;border-radius:50%;object-fit:cover;margin-bottom:0.75rem;">` : ''}
    <form id="manager-edit-form" style="display:flex; flex-direction:column; gap:0.5rem; max-width:420px;">
      <label>Name<br><input id="mgr-name" value="${esc(s.name || '')}" required style="width:100%;"></label>
      <label>PIN<br><input id="mgr-pin" value="${esc(s.pin || '')}" maxlength="4" required style="width:100%;"></label>
      <label>Phone<br><input id="mgr-phone" value="${esc(s.phone || '')}" style="width:100%;"></label>
      <label>Address<br><input id="mgr-address" value="${esc(s.address || '')}" style="width:100%;"></label>
      <label>Pay type<br>
        <select id="mgr-type" ${self ? 'disabled' : ''} style="width:100%;">
          <option value="" ${!s.worker_type ? 'selected' : ''}>Not set</option>
          <option value="hourly" ${s.worker_type === 'hourly' ? 'selected' : ''}>Hourly</option>
          <option value="salaried" ${s.worker_type === 'salaried' ? 'selected' : ''}>Salaried</option>
        </select>
      </label>
      <p style="color:#64748b; font-size:0.85rem; margin:0;">Email stays ${esc(s.email || 'blank')}. Pay is not shown here.</p>
      <label>Photo<br><input id="mgr-photo" type="file" accept="image/*"></label>
      <button type="submit">Save</button>
    </form>
    <div id="manager-staff-docs"></div>
  `;
  document.getElementById('manager-edit-form').onsubmit = (e) => saveManagerStaff(e, s.id);
  if (managerPerm('employees')) fillManagerRemoteClock(s);
  if (managerPerm('documents')) fillManagerStaffDocuments(s);
}

async function fillManagerRemoteClock(staff) {
  if (!managerPerm('employees') || managerSelf(staff.id)) return;
  const business = await db.rpc('remote_clock_business_on', { p_staff_id: staff.id });
  if (business.error || !business.data) return;
  const allowed = await db.rpc('staff_remote_clock_allowed', { p_staff_id: staff.id });
  if (allowed.error) return;
  const form = document.getElementById('manager-edit-form');
  if (!form) return;
  const box = document.createElement('label');
  box.style.cssText = 'display:flex; align-items:center; gap:0.5rem; margin:0.75rem 0;';
  box.innerHTML = `<input type="checkbox" id="mgr-remote-clock" ${allowed.data ? 'checked' : ''}> Can clock in remotely from their phone`;
  form.insertAdjacentElement('afterend', box);
  const input = document.getElementById('mgr-remote-clock');
  input.onchange = async () => {
    const saved = await db.rpc('set_staff_remote_clock', { p_staff_id: staff.id, p_allowed: input.checked });
    if (saved.error) {
      input.checked = !input.checked;
      alert(saved.error.message || 'Could not save');
    }
  };
}

async function saveManagerStaff(e, id) {
  e.preventDefault();
  const pin = document.getElementById('mgr-pin').value.trim();
  if (!/^\d{4}$/.test(pin)) return alert('Enter a 4-digit PIN');
  const changes = {
    name: document.getElementById('mgr-name').value.trim(),
    pin,
    phone: document.getElementById('mgr-phone').value.trim(),
    address: document.getElementById('mgr-address').value.trim()
  };
  const typeEl = document.getElementById('mgr-type');
  if (typeEl && !typeEl.disabled) changes.worker_type = typeEl.value;
  const photo = document.getElementById('mgr-photo').files[0];
  if (photo) {
    const ownerId = managerOwnerId();
    const path = `${ownerId}/${id}/photo-${Date.now()}`;
    const up = await db.storage.from('photos').upload(path, photo);
    if (up.error) return alert(up.error.message || 'Could not store the photo');
    changes.photo_url = path;
  }
  const { error } = await db.rpc('manager_update_staff', { p_staff_id: id, p_changes: changes });
  if (error) return alert(error.message || 'Could not save');
  alert('Saved');
  await renderManagerEmployees();
}

async function renderManagerSchedule() {
  const body = document.getElementById('manager-body');
  const error = await loadManagerStaff();
  if (!body) return;
  if (error) {
    body.innerHTML = `<p style="color:#dc2626;">${esc(error.message)}</p>`;
    return;
  }
  const week = getWeekRange(managerWeekOffset);
  const days = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(week.start);
    d.setDate(week.start.getDate() + i);
    days.push(toDateString(d));
  }
  const ownerId = managerOwnerId();
  const { data: shifts, error: shiftError } = await db.from('schedules').select('id, name, date, start_time, end_time').eq('owner_id', ownerId).gte('date', days[0]).lte('date', days[6]);
  if (shiftError) {
    body.innerHTML = `<p style="color:#dc2626;">${esc(shiftError.message)}</p>`;
    return;
  }
  const title = `${formatDate(week.start)} – ${formatDate(week.end)}`;
  body.innerHTML = `
    <div style="display:flex; align-items:center; gap:1rem; margin-bottom:1rem;">
      <button type="button" id="mgr-week-prev">←</button>
      <h3 style="margin:0; flex:1; text-align:center;">${esc(title)}</h3>
      <button type="button" id="mgr-week-next">→</button>
    </div>
    <p style="color:#64748b; font-size:0.9rem;">Wages are not shown.</p>
    <p id="manager-shift-note" role="status" aria-live="polite" style="display:none; font-weight:700; padding:0.35rem 0.75rem; border-radius:8px; margin:0 0 0.75rem;"></p>
    <div style="overflow-x:auto;">
      <table style="border-collapse:collapse; width:100%; background:white; min-width:720px;">
        <thead><tr>
          <th style="border:1px solid #e2e8f0; padding:0.4rem; text-align:left;">Name</th>
          ${days.map((date) => `<th style="border:1px solid #e2e8f0; padding:0.4rem;">${esc(parseLocalDate(date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' }))}</th>`).join('')}
          <th style="border:1px solid #e2e8f0; padding:0.4rem;">Send</th>
        </tr></thead>
        <tbody>
          ${managerStaff.map((s) => `<tr>
            <td style="border:1px solid #e2e8f0; padding:0.4rem; font-weight:600;">${esc(s.name)}</td>
            ${days.map((date) => {
              const mine = (shifts || []).filter((shift) => shift.name === s.name && shift.date === date);
              const shown = mine.map((shift) => `${esc(shift.start_time || '')}–${esc(shift.end_time || '')} <button type="button" data-drop-shift="${esc(shift.id)}" style="background:transparent; color:#b91c1c; border:none; padding:0;">Remove</button>`).join('<br>') || '<span style="color:#94a3b8;">—</span>';
              return `<td style="border:1px solid #e2e8f0; padding:0.35rem; text-align:center; font-size:0.85rem;">${shown}<br><button type="button" data-add-shift="${esc(s.name)}" data-shift-date="${esc(date)}" style="margin-top:0.25rem; background:white; color:#0f172a; border:1px solid #e2e8f0;">Add</button></td>`;
            }).join('')}
            <td style="border:1px solid #e2e8f0; padding:0.35rem; text-align:center;"><button type="button" data-send-shifts="${esc(s.id)}" style="background:white; color:#0f172a; border:1px solid #e2e8f0;">Send</button></td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>
    <div style="margin:0.75rem 0 0;">
      <button type="button" id="mgr-send-all" style="background:#0f172a; color:white;">Send to team</button>
      <span style="color:#64748b; font-size:0.85rem; margin-left:0.5rem;">Hours only. No wages.</span>
    </div>
    <form id="manager-shift-form" style="display:none; gap:0.5rem; align-items:end; margin-top:1rem; flex-wrap:wrap;">
      <input type="hidden" id="mgr-shift-name">
      <input type="hidden" id="mgr-shift-date">
      <strong id="mgr-shift-label"></strong>
      <label>Start<br><input id="mgr-shift-start" type="time" required></label>
      <label>End<br><input id="mgr-shift-end" type="time" required></label>
      <button type="submit">Save shift</button>
    </form>
  `;
  document.getElementById('mgr-week-prev').onclick = () => {
    managerWeekOffset -= 1;
    managerShiftNote = '';
    renderManagerSchedule();
  };
  document.getElementById('mgr-week-next').onclick = () => {
    managerWeekOffset += 1;
    managerShiftNote = '';
    renderManagerSchedule();
  };
  body.querySelectorAll('[data-add-shift]').forEach((btn) => {
    btn.onclick = () => {
      const form = document.getElementById('manager-shift-form');
      form.style.display = 'flex';
      document.getElementById('mgr-shift-name').value = btn.getAttribute('data-add-shift');
      document.getElementById('mgr-shift-date').value = btn.getAttribute('data-shift-date');
      document.getElementById('mgr-shift-label').textContent = `${btn.getAttribute('data-add-shift')} · ${btn.getAttribute('data-shift-date')}`;
    };
  });
  body.querySelectorAll('[data-drop-shift]').forEach((btn) => {
    btn.onclick = () => removeManagerShift(btn.getAttribute('data-drop-shift'));
  });
  body.querySelectorAll('[data-send-shifts]').forEach((btn) => {
    btn.onclick = () => sendManagerShifts(btn.getAttribute('data-send-shifts'), btn);
  });
  document.getElementById('mgr-send-all').onclick = sendManagerShiftsToTeam;
  document.getElementById('manager-shift-form').onsubmit = saveManagerShift;
  paintManagerShiftNote();
}

function paintManagerShiftNote() {
  const note = document.getElementById('manager-shift-note');
  if (!note) return;
  clearTimeout(window._mgrShiftNoteTimer);
  if (!managerShiftNote) {
    note.style.display = 'none';
    note.textContent = '';
    return;
  }
  note.style.display = 'inline-block';
  note.textContent = managerShiftNote;
  note.style.color = managerShiftNoteOk ? '#166534' : '#991b1b';
  note.style.background = managerShiftNoteOk ? '#dcfce7' : '#fee2e2';
  note.style.border = managerShiftNoteOk ? '1px solid #86efac' : '1px solid #fca5a5';
  if (managerShiftNoteOk) {
    const shown = managerShiftNote;
    window._mgrShiftNoteTimer = setTimeout(() => {
      if (managerShiftNote === shown) {
        managerShiftNote = '';
        paintManagerShiftNote();
      }
    }, 4000);
  }
}

async function saveManagerShift(e) {
  e.preventDefault();
  const name = document.getElementById('mgr-shift-name').value;
  const date = document.getElementById('mgr-shift-date').value;
  const start = document.getElementById('mgr-shift-start').value;
  const end = document.getElementById('mgr-shift-end').value;
  const { error } = await db.from('schedules').insert({
    owner_id: managerOwnerId(),
    name,
    date,
    start_time: start,
    end_time: end
  });
  if (error) {
    managerShiftNote = 'Could not save the shift: ' + (error.message || 'Could not save the shift');
    managerShiftNoteOk = false;
    paintManagerShiftNote();
    return;
  }
  managerShiftNote = 'Shift saved';
  managerShiftNoteOk = true;
  await renderManagerSchedule();
}

async function removeManagerShift(id) {
  const { error } = await db.from('schedules').delete().eq('id', id).eq('owner_id', managerOwnerId());
  if (error) {
    managerShiftNote = 'Could not remove the shift: ' + (error.message || 'Could not remove the shift');
    managerShiftNoteOk = false;
    paintManagerShiftNote();
    return;
  }
  managerShiftNote = 'Shift removed';
  managerShiftNoteOk = true;
  await renderManagerSchedule();
}

async function managerPublishWeek() {
  const week = getWeekRange(managerWeekOffset);
  const { error } = await db.from('published_weeks').upsert({
    owner_id: managerOwnerId(),
    week_start: toDateString(week.start),
    published_at: new Date().toISOString()
  }, { onConflict: 'owner_id,week_start' });
  return error;
}

async function sendManagerShifts(staffId, button) {
  const person = managerStaff.find((row) => String(row.id) === String(staffId));
  if (!person?.email) return alert('That employee has no email');
  const week = getWeekRange(managerWeekOffset);
  if (button) {
    button.disabled = true;
    button.textContent = 'Sending…';
  }
  try {
    await sendEmail({
      action: 'shifts',
      staff_id: staffId,
      start_date: toDateString(week.start),
      end_date: toDateString(week.end)
    });
    const published = await managerPublishWeek();
    if (published) return alert('Shifts sent, but the portal was not updated: ' + published.message);
    alert('Shifts sent. Wages are not included.');
  } catch (err) {
    alert('Failed to send: ' + (err.message || err));
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = 'Send';
    }
  }
}

async function sendManagerShiftsToTeam() {
  const week = getWeekRange(managerWeekOffset);
  const startDate = toDateString(week.start);
  const endDate = toDateString(week.end);
  let sent = 0;
  for (const person of managerStaff) {
    if (!person.email) continue;
    try {
      await sendEmail({ action: 'shifts', staff_id: person.id, start_date: startDate, end_date: endDate });
      sent += 1;
    } catch (err) { /* keep going */ }
  }
  const published = await managerPublishWeek();
  if (published) return alert(`Sent to ${sent} people, but the portal was not updated: ` + published.message);
  alert(`Sent to ${sent} people. Wages are not included.`);
}

async function renderManagerTimesheets() {
  if (typeof loadTimesheets !== 'function') {
    const body = document.getElementById('manager-body');
    if (body) body.innerHTML = '<p>Timesheets are not available.</p>';
    return;
  }
  await loadTimesheets({
    ownerId: managerOwnerId(),
    canPay: managerPerm('pay'),
    selfStaffId: managerAccess && managerAccess.self_staff_id,
    rootId: 'manager-body'
  });
}

async function renderManagerHoliday() {
  const body = document.getElementById('manager-body');
  if (!body) return;
  const inputs = await db.rpc('manager_holiday_inputs');
  if (inputs.error) {
    const missing = /manager_holiday_inputs|schema cache|does not exist|function/i.test(inputs.error.message || '');
    body.innerHTML = missing
      ? '<p style="color:#b45309;">Holiday figures need the database update before they can match the owner screen. It has not been run yet.</p>'
      : `<p style="color:#dc2626;">${esc(inputs.error.message)}</p>`;
    return;
  }
  const rows = Array.isArray(inputs.data) ? inputs.data : [];
  managerStaff = rows.filter((row) => !row.archived);
  const yearStart = (managerBusiness && managerBusiness.holiday_year_start) || '01-01';
  const today = new Date();
  const holidayNames = {};
  managerStaff.forEach((person) => { holidayNames[person.id] = person.name; });
  let requestBlock = '<p style="color:#b45309;">Holiday requests need the database update. It has not been run yet.</p>';
  if (typeof holidayRequestBlock === 'function') {
    const requestQuery = await db.from('holiday_requests')
      .select('id, staff_id, start_date, end_date, note, status, created_at, decided_at')
      .eq('owner_id', managerOwnerId())
      .order('created_at', { ascending: false });
    requestBlock = holidayRequestBlock(requestQuery, {
      mode: 'manager',
      nameFor: (id) => holidayNames[id] || 'Employee',
      isOwn: (id) => managerSelf(id),
      flash: managerHolidayFlash,
      flashOk: managerHolidayFlashOk
    });
  }
  managerHolidayFlash = '';
  const holidayRows = managerStaff.map((s) => {
    const balance = holidayBalance(managerHolidayStaff(s), s.clocks || [], yearStart, today, null);
    return {
      name: s.name,
      balance,
      staffId: managerSelf(s.id) ? '' : s.id
    };
  });
  body.innerHTML = `
    <h3>Holiday</h3>
    ${requestBlock}
    ${typeof holidayFiguresBlock === 'function' ? holidayFiguresBlock(holidayRows) : ''}
    <div id="manager-holiday-detail" style="margin-top:1rem;"></div>
  `;
  if (typeof bindInfoTips === 'function') bindInfoTips(body);
  if (typeof bindHolidayRows === 'function') bindHolidayRows(body, openManagerHoliday, 'manager-holiday-detail');
  if (typeof bindHolidayRequestActions === 'function') {
    bindHolidayRequestActions(body, {
      onDecide: (id, choice) => decideManagerHolidayRequest(id, choice)
    });
  }
  const holidayFlash = document.getElementById('holiday-request-flash');
  if (holidayFlash) setTimeout(() => { if (holidayFlash.isConnected) holidayFlash.remove(); }, 6000);
}

async function decideManagerHolidayRequest(id, decision) {
  if (typeof decideHolidayRequest !== 'function' || holidayDecisionBusy) return;
  holidayDecisionBusy = true;
  try {
    const result = await decideHolidayRequest(id, decision);
    if (result.error) {
      managerHolidayFlashOk = false;
      managerHolidayFlash = (typeof holidayRequestsNeedUpdate === 'function' && holidayRequestsNeedUpdate(result.error))
        ? 'Holiday requests need the database update. It has not been run yet.'
        : (result.error.message || 'Could not update the request.');
    } else {
      managerHolidayFlashOk = true;
      managerHolidayFlash = result.message;
    }
    await renderManagerHoliday();
  } finally {
    holidayDecisionBusy = false;
  }
}

function managerHolidayStaff(row) {
  const start = row.agreed_start_date ? String(row.agreed_start_date).slice(0, 10) : '';
  return {
    ...row,
    holiday_booked: Array.isArray(row.holiday_booked) ? row.holiday_booked : (row.holiday_booked || []),
    starter_form_data: start ? { agreed_start_date: start } : null
  };
}

function openManagerHoliday(id) {
  const s = managerStaff.find((row) => String(row.id) === String(id));
  const box = document.getElementById('manager-holiday-detail');
  if (!s || !box || managerSelf(s.id)) return;
  const periods = Array.isArray(s.holiday_booked) ? s.holiday_booked : [];
  const loadedDate = s.holiday_opening_date ? String(s.holiday_opening_date).slice(0, 10) : '';
  const week = s.holiday_days_per_week == null ? 5 : s.holiday_days_per_week;
  const yearStart = (managerBusiness && managerBusiness.holiday_year_start) || '01-01';
  const balance = holidayBalance(managerHolidayStaff(s), s.clocks || [], yearStart, new Date(), null);
  box.innerHTML = `
    <h4>${esc(s.name)}</h4>
    <p style="color:#64748b; font-size:0.9rem;">Left to book ${formatHolidayDays(balance.remaining)} days. Holiday owed ${formatHolidayDays(balance.owedDays)} days. ${balance.entitlement != null ? `Entitlement ${formatHolidayDays(balance.entitlement)} days this holiday year.` : ''} Staff cannot see this.</p>
    ${balance.openingExpired && balance.opening ? '<p style="color:#b45309; font-size:0.9rem;">The opening balance you entered was for a previous holiday year, so it is not counted. Enter a new one if days carry over.</p>' : ''}
    <div style="display:flex; flex-wrap:wrap; gap:0.75rem; align-items:end;">
      <div><span class="info-field-label">Opening balance (days) ${infoTip('Opening balance', HOLIDAY_OPENING_HELP)}</span><br><input id="mgr-hol-open" type="number" step="0.1" data-loaded="${esc(s.holiday_opening_days || 0)}" data-date="${esc(loadedDate)}" value="${esc(s.holiday_opening_days || 0)}" style="width:120px;"></div>
      <label>Days worked per week<br><input id="mgr-hol-week" type="number" min="0" max="7" step="0.5" value="${esc(week)}" style="width:80px;"></label>
      <button type="button" id="mgr-hol-save">Save holiday balance</button>
    </div>
    <h4 style="margin-top:1rem;">Booked periods</h4>
    ${periods.map((p, i) => `<div>${esc(p.start)} → ${esc(p.end)} <button type="button" data-hol-remove="${i}" style="background:transparent; color:#b91c1c; border:none;">Remove</button></div>`).join('') || '<p style="color:#94a3b8;">None booked</p>'}
    <div style="display:flex; gap:0.4rem; flex-wrap:wrap; margin-top:0.5rem;">
      <input id="mgr-hol-start" type="date">
      <input id="mgr-hol-end" type="date">
      <button type="button" id="mgr-hol-add">Add booked period</button>
    </div>
  `;
  document.getElementById('mgr-hol-save').onclick = () => saveManagerHoliday(s.id);
  document.getElementById('mgr-hol-add').onclick = () => addManagerHoliday(s.id);
  box.querySelectorAll('[data-hol-remove]').forEach((btn) => {
    btn.onclick = () => removeManagerHoliday(s.id, Number(btn.getAttribute('data-hol-remove')));
  });
  if (typeof bindInfoTips === 'function') bindInfoTips(box);
}

async function saveManagerHoliday(id) {
  const openingInput = document.getElementById('mgr-hol-open');
  const opening = openingInput.value;
  const week = document.getElementById('mgr-hol-week').value;
  const openingSaved = holidayOpeningSave(openingInput.dataset.loaded, openingInput.dataset.date, opening);
  if (openingSaved.error) return alert(openingSaved.error);
  const weekDays = week === '' ? 5 : Number(week);
  if (!Number.isFinite(weekDays) || weekDays < 0 || weekDays > 7) return alert('Days worked per week must be between 0 and 7.');
  const { error } = await db.rpc('manager_set_holiday', {
    p_staff_id: id,
    p_changes: {
      holiday_opening_days: openingSaved.days,
      holiday_opening_date: openingSaved.date,
      holiday_days_per_week: weekDays
    }
  });
  if (error) return alert(error.message || 'Could not save holiday');
  await renderManagerHoliday();
  openManagerHoliday(id);
}

async function addManagerHoliday(id) {
  const s = managerStaff.find((row) => String(row.id) === String(id));
  const start = document.getElementById('mgr-hol-start').value;
  const end = document.getElementById('mgr-hol-end').value;
  if (!s || !start || !end || end < start) return alert('Pick a start and end date');
  const periods = [...(Array.isArray(s.holiday_booked) ? s.holiday_booked : []), { start, end }];
  const { error } = await db.rpc('manager_set_holiday', { p_staff_id: id, p_changes: { holiday_booked: periods } });
  if (error) return alert(error.message || 'Could not book holiday');
  await renderManagerHoliday();
  openManagerHoliday(id);
}

async function removeManagerHoliday(id, index) {
  const s = managerStaff.find((row) => String(row.id) === String(id));
  if (!s) return;
  const periods = (Array.isArray(s.holiday_booked) ? s.holiday_booked : []).filter((_, i) => i !== index);
  const { error } = await db.rpc('manager_set_holiday', { p_staff_id: id, p_changes: { holiday_booked: periods } });
  if (error) return alert(error.message || 'Could not remove holiday');
  await renderManagerHoliday();
  openManagerHoliday(id);
}

async function renderManagerDocuments() {
  const body = document.getElementById('manager-body');
  const error = await loadManagerStaff();
  if (!body) return;
  if (error) {
    body.innerHTML = `<p style="color:#dc2626;">${esc(error.message)}</p>`;
    return;
  }
  await renderTeamDocuments(body, {
    ownerId: managerOwnerId(),
    staff: managerStaff.map((person) => ({ id: person.id, name: person.name, archived: false })),
    canArchive: false,
    canUnshare: false,
    canDelete: false,
    reload: renderManagerDocuments
  });
  if (!managerPerm('documents') || !body) return;
  const share = document.createElement('div');
  share.style.marginTop = '2rem';
  if (!managerDocumentsOpen()) {
    share.innerHTML = '<h3>Share a document with one employee</h3><p style="color:#64748b; font-size:0.9rem;">Sharing new documents is included with the monthly plan. Documents already shared stay in the employee portal.</p>';
    body.appendChild(share);
    return;
  }
  const active = managerStaff.filter((person) => !person.archived);
  if (!active.length) {
    share.innerHTML = '<h3>Share a document with one employee</h3><p style="color:#64748b;">No employees to share with yet.</p>';
    body.appendChild(share);
    return;
  }
  const emailField = window.DOCUMENT_EMAIL_NOTICE_ENABLED
    ? '<label style="font-size:0.9rem;"><input type="checkbox" id="mgr-one-email"> Also email a notice</label>'
    : '';
  share.innerHTML = `
    <h3>Share a document with one employee</h3>
    <p style="color:#64748b; font-size:0.9rem; max-width:480px;">Only that employee will see it in their portal. Right to work, P45, and photo ID cannot be shared.</p>
    <form id="manager-one-doc" style="display:flex; flex-direction:column; gap:0.5rem; max-width:420px;">
      <select id="mgr-one-staff" required>
        <option value="">Choose an employee</option>
        ${active.map((person) => `<option value="${esc(person.id)}">${esc(person.name)}</option>`).join('')}
      </select>
      <select id="mgr-one-type">
        <option value="contract">Contract</option>
        <option value="written_statement">Written statement</option>
        <option value="other">Other</option>
      </select>
      <input id="mgr-one-title" placeholder="Title (optional)">
      <input id="mgr-one-file" type="file" required>
      ${emailField}
      <button type="submit">Share a document</button>
    </form>
  `;
  body.appendChild(share);
  document.getElementById('manager-one-doc').onsubmit = async (e) => {
    e.preventDefault();
    const chosen = document.getElementById('mgr-one-staff').value;
    const person = active.find((row) => String(row.id) === String(chosen));
    const file = document.getElementById('mgr-one-file').files[0];
    if (!person) return alert('Choose an employee');
    const emailBox = document.getElementById('mgr-one-email');
    const result = await submitSharedStaffDocument({
      staffId: person.id,
      staffName: person.name,
      ownerId: managerOwnerId(),
      type: document.getElementById('mgr-one-type').value,
      title: document.getElementById('mgr-one-title').value.trim(),
      file,
      emailNotice: !!(window.DOCUMENT_EMAIL_NOTICE_ENABLED && emailBox && emailBox.checked),
      sharedBy: currentUser && currentUser.id
    });
    if (!result || result.cancelled) return;
    if (result.error) return alert(result.error);
    alert(result.message);
    renderManagerDocuments();
  };
}

function managerDocumentsOpen() {
  const access = typeof managerPlanAccess === 'function' ? managerPlanAccess(managerBusiness) : null;
  if (access && !access.subscription) return false;
  return true;
}

async function fillManagerStaffDocuments(staff) {
  const host = document.getElementById('manager-staff-docs');
  if (!host || !managerPerm('documents')) return;
  const ownerId = managerOwnerId();
  const listed = await db.from('documents').select('*').eq('owner_id', ownerId).eq('staff_id', staff.id).order('uploaded_at', { ascending: false });
  const visible = (listed.data || []).filter(managerDocAllowed);
  const canShare = managerDocumentsOpen() && !staff.archived;
  const emailField = window.DOCUMENT_EMAIL_NOTICE_ENABLED
    ? '<label style="font-size:0.9rem;"><input type="checkbox" id="mgr-share-email"> Also email a notice</label>'
    : '';
  host.innerHTML = `
    <h4 style="margin-top:1.5rem;">Documents</h4>
    ${listed.error ? `<p style="color:#b45309;">${esc(listed.error.message || 'Could not load documents')}</p>` : (typeof profileDocumentsHtml === 'function' ? profileDocumentsHtml(visible) : '')}
    ${staff.archived ? '<p style="color:#64748b; font-size:0.9rem;">This employee is archived. Reinstate them to share documents.</p>' : ''}
    ${canShare ? `
      <h4 style="margin-top:1rem;">Share a document with ${esc(staff.name)}</h4>
      <p style="color:#64748b; font-size:0.9rem;">Only ${esc(staff.name)} will see this in their portal. Right to work, P45, and photo ID cannot be shared.</p>
      <form id="manager-share-doc" style="display:flex; flex-direction:column; gap:0.5rem; max-width:420px;">
        <select id="mgr-share-type">
          <option value="contract">Contract</option>
          <option value="written_statement">Written statement</option>
          <option value="other">Other</option>
        </select>
        <input id="mgr-share-title" placeholder="Title (optional)">
        <input id="mgr-share-file" type="file" required>
        ${emailField}
        <button type="submit">Share a document with ${esc(staff.name)}</button>
      </form>
    ` : (staff.archived ? '' : '<p style="color:#64748b; font-size:0.9rem;">Sharing new documents is included with the monthly plan. Documents already shared stay in the employee portal.</p>')}
  `;
  if (typeof bindDocumentOpenButtons === 'function') bindDocumentOpenButtons(host);
  const form = document.getElementById('manager-share-doc');
  if (!form) return;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const file = document.getElementById('mgr-share-file').files[0];
    const emailBox = document.getElementById('mgr-share-email');
    const result = await submitSharedStaffDocument({
      staffId: staff.id,
      staffName: staff.name,
      ownerId,
      type: document.getElementById('mgr-share-type').value,
      title: document.getElementById('mgr-share-title').value.trim(),
      file,
      emailNotice: !!(window.DOCUMENT_EMAIL_NOTICE_ENABLED && emailBox && emailBox.checked),
      sharedBy: currentUser && currentUser.id
    });
    if (!result || result.cancelled) return;
    if (result.error) return alert(result.error);
    alert(result.message);
    await renderManagerEmployees();
    editManagerStaff(staff.id);
  };
}

async function renderManagerKeypad() {
  const body = document.getElementById('manager-body');
  if (!body) return;
  body.innerHTML = `
    <h3>Shop keypad</h3>
    <p style="color:#64748b; font-size:0.9rem;">Set this tablet up as the keypad. You will be signed out of the manager account on this device.</p>
    <button type="button" id="pair-keypad-btn" style="background:#0f172a; color:white;">Set up this device as the keypad</button>
    <div id="keypad-devices" style="margin-top:1rem; max-width:480px;"></div>
  `;
  document.getElementById('pair-keypad-btn').onclick = pairThisKeypadDevice;
  await renderKeypadDevices();
}

function managerDocAllowed(doc) {
  const type = String(doc.type || '').trim().toLowerCase();
  if (!['contract', 'other', 'written_statement', 'handbook'].includes(type)) return false;
  const blob = `${doc.type || ''} ${doc.file_url || ''} ${doc.file_name || ''} ${doc.title || ''}`.toLowerCase();
  return !/(p45|photo[_-]?id|passport|right[_-]?to[_-]?work|share[_-]?code|(^|[^a-z])rtw([^a-z]|$))/.test(blob);
}

function managerStatusLabel(row) {
  if (row.revoked_at) return 'Removed';
  if (row.user_id) return 'Accepted';
  return 'Waiting to accept';
}

function managerAuditText(row, names) {
  const detail = row.detail && typeof row.detail === 'object' ? row.detail : {};
  let who = detail.name || detail.email || '';
  if (!who && detail.staff_id && names && names[detail.staff_id]) who = names[detail.staff_id];
  const labels = {
    employee_added: 'Added an employee',
    employee_edited: 'Edited an employee',
    holiday_changed: 'Changed holiday',
    clock_insert: 'Added a clock time',
    clock_update: 'Changed a clock time',
    clock_delete: 'Removed a clock time',
    manager_invited: 'Invited a manager',
    manager_accepted: 'Accepted an invite',
    manager_permissions: 'Changed permissions',
    manager_removed: 'Removed a manager',
    keypad_paired: 'Paired a keypad',
    keypad_removed: 'Removed a keypad'
  };
  const action = labels[row.action] || 'Made a change';
  return who ? `${action} · ${who}` : action;
}

async function renderOwnerManagers() {
  const host = document.getElementById('owner-managers');
  if (!host || !currentUser) return;
  const withPay = 'id, email, name, user_id, revoked_at, staff_id, perm_employees, perm_schedule, perm_timesheets, perm_pay, perm_holiday, perm_documents, perm_keypad, created_at';
  const withoutPay = 'id, email, name, user_id, revoked_at, staff_id, perm_employees, perm_schedule, perm_timesheets, perm_holiday, perm_documents, perm_keypad, created_at';
  let listed = await db.from('business_managers').select(withPay).eq('owner_id', currentUser.id).order('created_at', { ascending: false });
  if (listed.error && /perm_pay|schema cache|column/i.test(listed.error.message || '')) {
    managerPayReady = false;
    listed = await db.from('business_managers').select(withoutPay).eq('owner_id', currentUser.id).order('created_at', { ascending: false });
  } else if (!listed.error) {
    managerPayReady = true;
  }
  if (listed.error) {
    host.innerHTML = `<p style="color:#b45309;">Manager invites are not available yet. ${esc(listed.error.message || '')}</p>`;
    return;
  }
  const staff = await db.from('staff').select('id, name, email').eq('owner_id', currentUser.id).eq('archived', false).order('name');
  const staffRows = staff.data || [];
  const staffNames = {};
  staffRows.forEach((s) => { staffNames[s.id] = s.name; });
  const rows = listed.data || [];
  const byId = {};
  rows.forEach((row) => { byId[row.id] = row.name || row.email; });
  const audit = await db.from('manager_audit').select('id, manager_id, actor_email, action, detail, created_at').eq('owner_id', currentUser.id).order('created_at', { ascending: false }).limit(40);
  const activity = audit.error ? '' : (audit.data || []).map((row) => {
    const person = byId[row.manager_id] || row.actor_email || 'Manager';
    const when = typeof formatStamp === 'function' ? formatStamp(row.created_at) : '';
    return `<div style="padding:0.4rem 0; border-bottom:1px solid #f1f5f9; font-size:0.9rem;"><strong>${esc(person)}</strong> · ${esc(managerAuditText(row, staffNames))}${when ? ` · ${esc(when)}` : ''}</div>`;
  }).join('');
  host.innerHTML = `
    <form id="owner-invite-form" style="display:flex; flex-direction:column; gap:0.5rem; max-width:420px; margin:0.75rem 0 1rem;">
      <input id="invite-name" placeholder="Manager name" required>
      <input id="invite-email" type="email" placeholder="Email" required>
      <label>Link to an employee (optional)<br>
        <select id="invite-staff">
          <option value="">No link</option>
          ${staffRows.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}${s.email ? ' · ' + esc(s.email) : ''}</option>`).join('')}
        </select>
      </label>
      <fieldset style="border:1px solid #e2e8f0; border-radius:8px; padding:0.6rem 0.75rem; margin:0;">
        <legend style="padding:0 0.3rem;">Permissions</legend>
        <p style="color:#64748b; font-size:0.85rem; margin:0 0 0.35rem;">All off until you tick them.</p>
        ${MANAGER_PERMS.map(([key, label]) => `
          <label style="display:block; font-size:0.9rem; margin:0.25rem 0;"><input type="checkbox" id="invite-perm-${key}" data-invite-perm="${key}" ${key === 'pay' && !managerPayReady ? 'disabled' : ''}> ${esc(label)}</label>
        `).join('')}
        ${managerPayReady ? '' : '<p style="color:#b45309; font-size:0.9rem; margin:0.35rem 0 0;">The Pay tick cannot be saved until the database update is run. The other ticks still save.</p>'}
      </fieldset>
      <button type="submit">Send invite</button>
      <p style="color:#64748b; font-size:0.85rem; margin:0;">An email is sent to this address. They log in with it and accept. If they have no account, they create one with this same email first.</p>
    </form>
    ${rows.map((row) => {
      const removed = !!row.revoked_at;
      return `
      <div style="border:1px solid #e2e8f0; border-radius:10px; padding:0.75rem; margin-bottom:0.6rem; max-width:520px; ${removed ? 'opacity:0.72;' : ''}">
        <strong>${esc(row.name || row.email)}</strong>
        <div style="color:#64748b; font-size:0.85rem;">${esc(row.email)} · ${esc(managerStatusLabel(row))}</div>
        ${removed ? '' : `
        <div style="display:flex; flex-wrap:wrap; gap:0.75rem; margin:0.6rem 0;">
          ${MANAGER_PERMS.map(([key, label]) => `
            <label style="font-size:0.9rem;"><input type="checkbox" data-perm="${esc(row.id)}" data-key="${key}" ${row['perm_' + key] ? 'checked' : ''} ${key === 'pay' && !managerPayReady ? 'disabled' : ''}> ${esc(label)}</label>
          `).join('')}
          ${managerPayReady ? '' : '<p style="color:#b45309; font-size:0.85rem; margin:0.35rem 0 0;">Pay stays off until the database update is run.</p>'}
        </div>
        <button type="button" data-remove-manager="${esc(row.id)}" style="background:white; color:#b91c1c; border:1px solid #fecaca;">Remove manager</button>
        ${row.user_id ? '' : `<button type="button" data-resend-invite="${esc(row.id)}" style="background:white; color:#0f172a; border:1px solid #e2e8f0; margin-left:0.4rem;">Resend email</button>`}
        `}
      </div>`;
    }).join('') || '<p style="color:#64748b;">No managers yet.</p>'}
    <h4 style="margin:1.25rem 0 0.35rem;">Manager activity</h4>
    <p style="color:#64748b; font-size:0.85rem; margin:0 0 0.4rem;">Read only. Who did what, and when.</p>
    <div style="max-width:640px;">
      ${audit.error ? `<p style="color:#b45309;">Activity could not be loaded. ${esc(audit.error.message || '')}</p>` : (activity || '<p style="color:#64748b;">No manager activity yet.</p>')}
    </div>
  `;
  document.getElementById('owner-invite-form').onsubmit = sendManagerInvite;
  host.querySelectorAll('[data-perm]').forEach((box) => {
    box.onchange = () => saveManagerPerms(box.getAttribute('data-perm'));
  });
  host.querySelectorAll('[data-remove-manager]').forEach((btn) => {
    btn.onclick = () => removeOwnerManager(btn.getAttribute('data-remove-manager'));
  });
  host.querySelectorAll('[data-resend-invite]').forEach((btn) => {
    btn.onclick = () => resendManagerInvite(btn.getAttribute('data-resend-invite'), btn);
  });
}

async function sendManagerInvite(e) {
  e.preventDefault();
  const name = document.getElementById('invite-name').value.trim();
  const email = document.getElementById('invite-email').value.trim();
  const staffId = document.getElementById('invite-staff').value || null;
  const perms = {};
  MANAGER_PERMS.forEach(([key]) => {
    if (key === 'pay' && !managerPayReady) return;
    const box = document.getElementById('invite-perm-' + key);
    perms[key] = !!(box && box.checked);
  });
  const invited = await db.rpc('invite_manager', { p_email: email, p_name: name, p_staff_id: staffId });
  if (invited.error) return alert(invited.error.message || 'Could not invite that manager');
  const saved = await db.rpc('set_manager_permissions', { p_id: invited.data, p_perms: perms });
  if (saved.error) {
    await db.rpc('remove_manager', { p_id: invited.data });
    return alert('The invite was not kept, because the permissions could not be saved. Nothing was left switched on. ' + (saved.error.message || ''));
  }
  try {
    await emailManagerInvite(invited.data);
    alert('Invite emailed to ' + email + '. They log in with that email and accept. Ask them to check junk mail.');
  } catch (err) {
    alert('The invite is saved, but the email was not sent. Use Resend email. ' + (err.message || err));
  }
  await renderOwnerManagers();
}

async function emailManagerInvite(managerId) {
  await sendEmail({ action: 'manager-invite', manager_id: managerId });
}

async function resendManagerInvite(id, button) {
  if (button) {
    button.disabled = true;
    button.textContent = 'Sending…';
  }
  try {
    await emailManagerInvite(id);
    alert('Invite emailed again. Ask them to check junk mail.');
  } catch (err) {
    alert('The email was not sent. ' + (err.message || err));
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = 'Resend email';
    }
  }
}

async function saveManagerPerms(id) {
  const perms = {};
  document.querySelectorAll(`[data-perm="${id}"]`).forEach((box) => {
    const key = box.getAttribute('data-key');
    if (key === 'pay' && !managerPayReady) return;
    perms[key] = box.checked;
  });
  const { error } = await db.rpc('set_manager_permissions', { p_id: id, p_perms: perms });
  if (error) {
    alert(error.message || 'Could not save permissions');
    await renderOwnerManagers();
  }
}

async function removeOwnerManager(id) {
  const ok = await appConfirm('Remove this manager? They will lose access to this business.');
  if (!ok) return;
  const { error } = await db.rpc('remove_manager', { p_id: id });
  if (error) return alert(error.message || 'Could not remove the manager');
  await renderOwnerManagers();
}

document.addEventListener('DOMContentLoaded', () => {
  const exitManager = document.getElementById('exit-manager');
  if (exitManager) exitManager.onclick = () => exitAdmin();
  const exitInvite = document.getElementById('exit-manager-invite');
  if (exitInvite) exitInvite.onclick = () => exitAdmin();
});
