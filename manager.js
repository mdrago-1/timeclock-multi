// Manager screens. Owners invite from Settings. An invited login never opens the owner dashboard.
let managerBusiness = null;
let managerStaff = [];
let managerTab = '';
let managerWeekOffset = 0;

const MANAGER_PERMS = [
  ['employees', 'Employees'],
  ['schedule', 'Schedule'],
  ['timesheets', 'Timesheets'],
  ['holiday', 'Holiday'],
  ['documents', 'Documents'],
  ['keypad', 'Keypad']
];

const MANAGER_TAB_ICONS = {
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
  if (typeof closeBusinessLogin === 'function') closeBusinessLogin();
  if (typeof clearBusinessSignedOutFlag === 'function') clearBusinessSignedOutFlag();
}

function showManagerInvites(invites) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
  const screen = document.getElementById('manager-invite-screen');
  if (screen) screen.classList.add('active');
  if (typeof closeBusinessLogin === 'function') closeBusinessLogin();
  const box = document.getElementById('manager-invite-box');
  if (!box) return;
  const rows = invites || [];
  box.innerHTML = `
    <h2 style="margin:0 0 0.5rem;">You've been invited</h2>
    <p style="color:#475569;">Accept to help run that business. You will not see pay, bank details, or starter-form files.</p>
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
  const allowed = MANAGER_PERMS.filter(([key]) => managerPerm(key));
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
  panel.innerHTML = `<p style="color:#64748b; margin:0 0 1rem;">${shop} · ${who}. Pay, bank details, and starter-form files are hidden.</p><div id="manager-body">Loading…</div>`;
  if (managerTab === 'employees') await renderManagerEmployees();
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
  list.innerHTML = managerStaff.map((s) => `
    <div style="border-bottom:1px solid #e2e8f0; padding:0.75rem 0;">
      <button type="button" data-edit-staff="${esc(s.id)}" style="background:transparent; color:#0f172a; border:none; padding:0; font-weight:700;">${esc(s.name)}</button>
      <div style="color:#64748b; font-size:0.85rem;">${esc(s.worker_type || 'Pay type not set')}${s.email ? ' · ' + esc(s.email) : ''}${managerSelf(s.id) ? ' · this is you' : ''}</div>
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

function editManagerStaff(id) {
  const s = managerStaff.find((row) => String(row.id) === String(id));
  const box = document.getElementById('manager-staff-edit');
  if (!s || !box) return;
  const self = managerSelf(s.id);
  const dob = s.dob ? String(s.dob).slice(0, 10) : '';
  box.innerHTML = `
    <h4 style="margin-bottom:0.5rem;">${esc(s.name)}</h4>
    <form id="manager-edit-form" style="display:flex; flex-direction:column; gap:0.5rem; max-width:420px;">
      <label>Name<br><input id="mgr-name" value="${esc(s.name || '')}" required style="width:100%;"></label>
      <label>PIN<br><input id="mgr-pin" value="${esc(s.pin || '')}" maxlength="4" required style="width:100%;"></label>
      <label>Phone<br><input id="mgr-phone" value="${esc(s.phone || '')}" style="width:100%;"></label>
      <label>Date of birth<br><input id="mgr-dob" type="date" value="${esc(dob)}" style="width:100%;"></label>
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
  `;
  document.getElementById('manager-edit-form').onsubmit = (e) => saveManagerStaff(e, s.id);
}

async function saveManagerStaff(e, id) {
  e.preventDefault();
  const pin = document.getElementById('mgr-pin').value.trim();
  if (!/^\d{4}$/.test(pin)) return alert('Enter a 4-digit PIN');
  const changes = {
    name: document.getElementById('mgr-name').value.trim(),
    pin,
    phone: document.getElementById('mgr-phone').value.trim(),
    dob: document.getElementById('mgr-dob').value,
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
    const url = db.storage.from('photos').getPublicUrl(path);
    changes.photo_url = url.data.publicUrl;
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
  document.getElementById('mgr-week-prev').onclick = () => { managerWeekOffset -= 1; renderManagerSchedule(); };
  document.getElementById('mgr-week-next').onclick = () => { managerWeekOffset += 1; renderManagerSchedule(); };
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
  if (error) return alert(error.message || 'Could not save the shift');
  await renderManagerSchedule();
}

async function removeManagerShift(id) {
  const { error } = await db.from('schedules').delete().eq('id', id).eq('owner_id', managerOwnerId());
  if (error) return alert(error.message || 'Could not remove the shift');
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

function clockTimeLabel(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function describePairedShift(shift, now) {
  const events = shift.events || [];
  const inn = events.find((entry) => entry.type === 'in');
  const out = [...events].reverse().find((entry) => entry.type === 'out');
  const breaks = [];
  let openBreak = null;
  events.forEach((entry) => {
    if (entry.type === 'break_start') openBreak = entry;
    else if (entry.type === 'break_end' && openBreak) {
      breaks.push(clockTimeLabel(openBreak.timestamp) + '–' + clockTimeLabel(entry.timestamp));
      openBreak = null;
    }
  });
  if (openBreak) breaks.push(clockTimeLabel(openBreak.timestamp) + '–');
  const figures = workedHours(events, now);
  const date = inn ? toDateString(new Date(inn.timestamp)) : '';
  return {
    date,
    dateLabel: date ? parseLocalDate(date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '',
    inn: inn ? clockTimeLabel(inn.timestamp) : '',
    out: out ? clockTimeLabel(out.timestamp) : 'Not out',
    breaks: breaks.length ? breaks.join(', ') : '—',
    hours: figures.open && !out ? formatHours(figures.hours) + ' so far' : formatHours(shownHours(figures.hours))
  };
}

async function renderManagerTimesheets() {
  const body = document.getElementById('manager-body');
  const error = await loadManagerStaff();
  if (!body) return;
  if (error) {
    body.innerHTML = `<p style="color:#dc2626;">${esc(error.message)}</p>`;
    return;
  }
  const week = getWeekRange(managerWeekOffset);
  const fetchStart = new Date(week.start.getTime() - 36 * 60 * 60 * 1000);
  const fetchEnd = new Date(week.end.getTime() + 36 * 60 * 60 * 1000);
  const ownerId = managerOwnerId();
  const { data: clocks, error: clockError } = await db.from('clocks').select('id, staff_id, type, timestamp').eq('owner_id', ownerId).gte('timestamp', fetchStart.toISOString()).lte('timestamp', fetchEnd.toISOString()).order('timestamp');
  if (clockError) {
    body.innerHTML = `<p style="color:#dc2626;">${esc(clockError.message)}</p>`;
    return;
  }
  window._managerTimesheet = { staff: managerStaff, clocks: clocks || [], week };
  const title = `${formatDate(week.start)} – ${formatDate(week.end)}`;
  const now = new Date();
  const weekStartKey = toDateString(week.start);
  const weekEndKey = toDateString(week.end);
  body.innerHTML = `
    <div style="display:flex; align-items:center; gap:1rem; margin-bottom:1rem;">
      <button type="button" id="mgr-time-prev">←</button>
      <h3 style="margin:0; flex:1; text-align:center;">${esc(title)}</h3>
      <button type="button" id="mgr-time-next">→</button>
    </div>
    <div style="margin-bottom:0.75rem;">
      <button type="button" id="mgr-hours-csv" style="background:white; color:#0f172a; border:1px solid #e2e8f0;">Export CSV</button>
      <button type="button" id="mgr-hours-pdf" style="background:white; color:#0f172a; border:1px solid #e2e8f0; margin-left:0.4rem;">Export PDF</button>
      <span style="color:#64748b; font-size:0.85rem; margin-left:0.5rem;">Hours only. No pay.</span>
    </div>
    <p style="color:#64748b; font-size:0.9rem;">Paired shifts. You cannot change your own clock times.</p>
    ${managerStaff.map((s) => {
      const rows = (clocks || []).filter((clock) => clock.staff_id === s.id);
      const paired = shiftsFromClocks(rows)
        .map((shift) => describePairedShift(shift, now))
        .filter((shift) => shift.date && shift.date >= weekStartKey && shift.date <= weekEndKey);
      const lines = paired.map((shift) => `
        <tr>
          <td style="border:1px solid #e2e8f0; padding:0.4rem;">${esc(shift.dateLabel)}</td>
          <td style="border:1px solid #e2e8f0; padding:0.4rem; text-align:center;">${esc(shift.inn)}</td>
          <td style="border:1px solid #e2e8f0; padding:0.4rem; text-align:center;">${esc(shift.out)}</td>
          <td style="border:1px solid #e2e8f0; padding:0.4rem; text-align:center;">${esc(shift.breaks)}</td>
          <td style="border:1px solid #e2e8f0; padding:0.4rem; text-align:center;">${esc(shift.hours)}</td>
        </tr>`).join('') || '<tr><td colspan="5" style="border:1px solid #e2e8f0; padding:0.4rem; color:#94a3b8;">No shifts</td></tr>';
      return `<div style="margin:0 0 1.25rem;"><strong>${esc(s.name)}</strong>${managerSelf(s.id) ? ' <span style="color:#64748b;">(you)</span>' : ''}
        <table style="border-collapse:collapse; width:100%; background:white; margin-top:0.35rem;">
          <thead><tr style="background:#f8fafc;"><th style="border:1px solid #e2e8f0; padding:0.4rem; text-align:left;">Date</th><th style="border:1px solid #e2e8f0; padding:0.4rem;">In</th><th style="border:1px solid #e2e8f0; padding:0.4rem;">Out</th><th style="border:1px solid #e2e8f0; padding:0.4rem;">Breaks</th><th style="border:1px solid #e2e8f0; padding:0.4rem;">Hours</th></tr></thead>
          <tbody>${lines}</tbody>
        </table>
      </div>`;
    }).join('')}
  `;
  document.getElementById('mgr-time-prev').onclick = () => { managerWeekOffset -= 1; renderManagerTimesheets(); };
  document.getElementById('mgr-time-next').onclick = () => { managerWeekOffset += 1; renderManagerTimesheets(); };
  document.getElementById('mgr-hours-csv').onclick = exportManagerHoursCsv;
  document.getElementById('mgr-hours-pdf').onclick = exportManagerHoursPdf;
}

function managerHoursModel() {
  const stored = window._managerTimesheet;
  if (!stored) return null;
  const week = stored.week;
  const now = new Date();
  const dates = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(week.start);
    d.setDate(week.start.getDate() + i);
    dates.push({
      key: toDateString(d),
      label: d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
    });
  }
  const byStaff = {};
  (stored.clocks || []).forEach((clock) => {
    if (!byStaff[clock.staff_id]) byStaff[clock.staff_id] = [];
    byStaff[clock.staff_id].push(clock);
  });
  const dayHours = {};
  dates.forEach((date) => { dayHours[date.key] = 0; });
  const people = (stored.staff || []).map((person) => {
    const days = {};
    let rowHours = 0;
    dates.forEach((date) => {
      const figures = dayFigures(byStaff[person.id] || [], date.key, now);
      const shown = figures.notOut ? 0 : shownHours(figures.hours);
      if (shown > 0) {
        rowHours += shown;
        dayHours[date.key] += shown;
      }
      days[date.key] = {
        notOut: figures.notOut,
        hoursLabel: figures.notOut ? 'Not out' : (shown > 0 ? formatHours(shown) : ''),
        payLabel: ''
      };
    });
    return {
      name: person.name,
      days,
      totalHours: rowHours > 0 ? formatHours(rowHours) : '',
      totalPay: ''
    };
  });
  const weekHours = Object.values(dayHours).reduce((sum, hours) => sum + hours, 0);
  return {
    title: 'Time Rogue timesheet (staff)',
    note: '',
    omitPay: true,
    hoursHeader: 'Total hours',
    rangeLabel: `${formatDate(week.start)} – ${formatDate(week.end)}`,
    dates,
    people,
    totals: {
      days: Object.fromEntries(dates.map((date) => [date.key, {
        hours: dayHours[date.key] > 0 ? formatHours(dayHours[date.key]) : '',
        pay: ''
      }])),
      hours: weekHours > 0 ? formatHours(weekHours) : '',
      pay: ''
    }
  };
}

function exportManagerHoursCsv() {
  const model = managerHoursModel();
  if (!model) return alert('Open Timesheets first.');
  const header = ['Employee', ...model.dates.map((date) => date.label), 'Total hours'];
  const lines = [header.map(csvField).join(',')];
  model.people.forEach((person) => {
    const row = [person.name, ...model.dates.map((date) => timesheetCellPlain(person.days[date.key])), person.totalHours];
    lines.push(row.map(csvField).join(','));
  });
  const total = ['Total', ...model.dates.map((date) => timesheetCellPlain(model.totals.days[date.key])), model.totals.hours];
  lines.push(total.map(csvField).join(','));
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'timesheet-staff-hours.csv';
  a.click();
}

function exportManagerHoursPdf() {
  const model = managerHoursModel();
  if (!model) return alert('Open Timesheets first.');
  const pdf = buildTimesheetPdf(model);
  const blob = new Blob([pdf], { type: 'application/pdf' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'timesheet-staff-hours.pdf';
  a.click();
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
  body.innerHTML = `
    <h3>Holiday</h3>
    <p style="color:#64748b; font-size:0.9rem;">Same hours, accrued, Taken, Upcoming and Remaining as the owner screen. You cannot change your own holiday.</p>
    <div style="overflow-x:auto;">
      <table style="width:100%; border-collapse:collapse; background:white; min-width:760px;">
        <thead><tr style="background:#f8fafc;">
          <th style="text-align:left; padding:0.5rem;">Name</th>
          <th style="padding:0.5rem;">Type</th>
          <th style="padding:0.5rem;">Hours worked</th>
          <th style="padding:0.5rem;">Accrued (days)</th>
          <th style="padding:0.5rem;">Taken</th>
          <th style="padding:0.5rem;">Upcoming</th>
          <th style="padding:0.5rem;">Remaining</th>
          <th></th>
        </tr></thead>
        <tbody>
          ${managerStaff.map((s) => {
            const balance = holidayBalance(managerHolidayStaff(s), s.clocks || [], yearStart, today);
            const over = balance.taken + balance.upcoming > balance.opening + (balance.accrued || 0);
            const accruedCell = balance.accrued == null
              ? 'Not set'
              : `${formatHolidayDays(balance.accrued)}${balance.entitlement != null ? `<div style="font-size:0.75rem; color:#64748b;">entitlement ${formatHolidayDays(balance.entitlement)} days</div>` : ''}`;
            return `<tr>
              <td style="padding:0.5rem;">${esc(s.name)}</td>
              <td style="padding:0.5rem; text-align:center;">${esc(balance.typeLabel)}</td>
              <td style="padding:0.5rem; text-align:center;">${formatHolidayDays(balance.hours)}</td>
              <td style="padding:0.5rem; text-align:center;">${accruedCell}</td>
              <td style="padding:0.5rem; text-align:center;">${formatHolidayDays(balance.taken)}</td>
              <td style="padding:0.5rem; text-align:center; ${over ? 'color:#dc2626; font-weight:600;' : ''}">${formatHolidayDays(balance.upcoming)}</td>
              <td style="padding:0.5rem; text-align:center;">${formatHolidayDays(balance.remaining)}</td>
              <td style="padding:0.5rem; text-align:right;">${managerSelf(s.id) ? '' : `<button type="button" data-hol="${esc(s.id)}" style="background:white; color:#0f172a; border:1px solid #e2e8f0;">Details</button>`}</td>
            </tr>`;
          }).join('') || '<tr><td colspan="8" style="padding:0.5rem; color:#64748b;">No employees.</td></tr>'}
        </tbody>
      </table>
    </div>
    <div id="manager-holiday-detail" style="margin-top:1rem;"></div>
  `;
  body.querySelectorAll('[data-hol]').forEach((btn) => {
    btn.onclick = () => openManagerHoliday(btn.getAttribute('data-hol'));
  });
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
  const asAt = s.holiday_opening_date ? String(s.holiday_opening_date).slice(0, 10) : '';
  const week = s.holiday_days_per_week == null ? 5 : s.holiday_days_per_week;
  box.innerHTML = `
    <h4>${esc(s.name)}</h4>
    <div style="display:flex; flex-wrap:wrap; gap:0.75rem; align-items:end;">
      <label>Opening balance (days)<br><input id="mgr-hol-open" type="number" step="0.1" value="${esc(s.holiday_opening_days || 0)}" style="width:120px;"></label>
      <label>Balance as at<br><input id="mgr-hol-asat" type="date" value="${esc(asAt)}"></label>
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
}

async function saveManagerHoliday(id) {
  const opening = document.getElementById('mgr-hol-open').value;
  const week = document.getElementById('mgr-hol-week').value;
  const { error } = await db.rpc('manager_set_holiday', {
    p_staff_id: id,
    p_changes: {
      holiday_opening_days: opening === '' ? 0 : Number(opening),
      holiday_opening_date: document.getElementById('mgr-hol-asat').value || null,
      holiday_days_per_week: week === '' ? 5 : Number(week)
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
  const ownerId = managerOwnerId();
  const docs = await db.from('documents').select('id, staff_id, type, file_name, file_url, uploaded_at').eq('owner_id', ownerId).order('uploaded_at', { ascending: false });
  const statutory = await db.from('statutory_docs').select('doc_type, file_path, uploaded_at').eq('owner_id', ownerId);
  const names = {};
  managerStaff.forEach((s) => { names[s.id] = s.name; });
  const visibleDocs = (docs.data || []).filter(managerDocAllowed);
  const wop = (statutory.data || []).find((d) => d.doc_type === 'written_statement');
  const handbook = (statutory.data || []).find((d) => d.doc_type === 'handbook');
  body.innerHTML = `
    <h3>Documents</h3>
    <p style="color:#64748b; font-size:0.9rem;">Contract, written statement, handbook, and other only. Starter forms, P45s, and photo ID stay with the owner.</p>
    <div style="display:flex; gap:1rem; flex-wrap:wrap; margin:1rem 0;">
      <div style="flex:1; min-width:220px; border:1px solid #e2e8f0; border-radius:8px; padding:1rem;">
        <strong>Written statement</strong>
        <p style="font-size:0.85rem; color:#64748b;">${wop ? 'Uploaded' : 'Not yet uploaded'}</p>
        <p id="mgr-wop-link" style="font-size:0.85rem;"></p>
        <input id="mgr-wop" type="file" accept=".pdf">
        <button type="button" id="mgr-wop-btn">Upload</button>
      </div>
      <div style="flex:1; min-width:220px; border:1px solid #e2e8f0; border-radius:8px; padding:1rem;">
        <strong>Handbook</strong>
        <p style="font-size:0.85rem; color:#64748b;">${handbook ? 'Uploaded' : 'Not yet uploaded'}</p>
        <p id="mgr-handbook-link" style="font-size:0.85rem;"></p>
        <input id="mgr-handbook" type="file" accept=".pdf">
        <button type="button" id="mgr-handbook-btn">Upload</button>
      </div>
    </div>
    <form id="manager-doc-form" style="display:flex; flex-wrap:wrap; gap:0.5rem; align-items:end; margin-bottom:1rem;">
      <label>Employee<br>
        <select id="mgr-doc-staff">${managerStaff.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select>
      </label>
      <label>Type<br>
        <select id="mgr-doc-type">
          <option value="contract">Contract</option>
          <option value="written_statement">Written statement</option>
          <option value="handbook">Handbook</option>
          <option value="other">Other</option>
        </select>
      </label>
      <input id="mgr-doc-file" type="file" required>
      <button type="submit">Upload</button>
    </form>
    <div id="manager-doc-list">
      ${visibleDocs.map((doc) => `<div style="padding:0.45rem 0; border-bottom:1px solid #f1f5f9;">${esc(names[doc.staff_id] || 'Employee')} · ${esc(doc.type)} · <a href="#" data-doc-path="${esc(doc.file_url || '')}">${esc(doc.file_name || 'Open')}</a></div>`).join('') || '<p style="color:#94a3b8;">No documents you can see.</p>'}
    </div>
  `;
  if (wop?.file_path) fillSignedLink('mgr-wop-link', wop.file_path, 'Download written statement');
  if (handbook?.file_path) fillSignedLink('mgr-handbook-link', handbook.file_path, 'Download handbook');
  body.querySelectorAll('[data-doc-path]').forEach((link) => {
    const path = link.getAttribute('data-doc-path');
    link.onclick = async (event) => {
      event.preventDefault();
      const url = await signedDocumentUrl(path);
      if (!url) return alert('Could not open this file');
      window.open(url, '_blank', 'noopener');
    };
  });
  document.getElementById('mgr-wop-btn').onclick = () => uploadManagerStatutory('written_statement', 'mgr-wop');
  document.getElementById('mgr-handbook-btn').onclick = () => uploadManagerStatutory('handbook', 'mgr-handbook');
  document.getElementById('manager-doc-form').onsubmit = uploadManagerDocument;
}

async function uploadManagerStatutory(type, inputId) {
  const file = document.getElementById(inputId).files[0];
  if (!file) return alert('Choose a PDF first');
  const ownerId = managerOwnerId();
  const path = `${ownerId}/${type}-${Date.now()}.pdf`;
  const up = await db.storage.from('documents').upload(path, file);
  if (up.error) return alert(up.error.message || 'Could not store the file');
  const saved = await db.from('statutory_docs').upsert({
    owner_id: ownerId,
    doc_type: type,
    file_path: path,
    uploaded_at: new Date().toISOString()
  }, { onConflict: 'owner_id,doc_type' });
  if (saved.error) return alert(saved.error.message || 'Could not save the document');
  await renderManagerDocuments();
}

async function uploadManagerDocument(e) {
  e.preventDefault();
  const file = document.getElementById('mgr-doc-file').files[0];
  const staffId = document.getElementById('mgr-doc-staff').value;
  const type = document.getElementById('mgr-doc-type').value;
  if (!file || !staffId) return alert('Choose an employee and a file');
  const ownerId = managerOwnerId();
  const path = `${ownerId}/${staffId}/${type}-${Date.now()}-${file.name}`;
  const up = await db.storage.from('documents').upload(path, file);
  if (up.error) return alert(up.error.message || 'Could not store the file');
  const saved = await db.from('documents').insert({
    owner_id: ownerId,
    staff_id: staffId,
    type,
    file_name: file.name,
    file_url: path
  });
  if (saved.error) return alert(saved.error.message || 'Could not save the document');
  await renderManagerDocuments();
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
  const blob = `${doc.type || ''} ${doc.file_url || ''} ${doc.file_name || ''}`.toLowerCase();
  return !/(p45|photo[_-]?id|passport|right[_-]?to[_-]?work|share[_-]?code|(^|[^a-z])rtw([^a-z]|$))/.test(blob);
}

function managerStatusLabel(row) {
  if (row.revoked_at) return 'Removed';
  if (row.user_id) return 'Accepted';
  return 'Waiting to accept';
}

function managerAuditText(row) {
  const detail = row.detail && typeof row.detail === 'object' ? row.detail : {};
  const who = detail.name || detail.email || '';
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
  const listed = await db.from('business_managers').select('id, email, name, user_id, revoked_at, staff_id, perm_employees, perm_schedule, perm_timesheets, perm_holiday, perm_documents, perm_keypad, created_at').eq('owner_id', currentUser.id).order('created_at', { ascending: false });
  if (listed.error) {
    host.innerHTML = `<p style="color:#b45309;">Manager invites are not available yet. ${esc(listed.error.message || '')}</p>`;
    return;
  }
  const staff = await db.from('staff').select('id, name, email').eq('owner_id', currentUser.id).eq('archived', false).order('name');
  const staffRows = staff.data || [];
  const rows = listed.data || [];
  const byId = {};
  rows.forEach((row) => { byId[row.id] = row.name || row.email; });
  const audit = await db.from('manager_audit').select('id, manager_id, actor_email, action, detail, created_at').eq('owner_id', currentUser.id).order('created_at', { ascending: false }).limit(40);
  const activity = audit.error ? '' : (audit.data || []).map((row) => {
    const person = byId[row.manager_id] || row.actor_email || 'Manager';
    const when = typeof formatStamp === 'function' ? formatStamp(row.created_at) : '';
    return `<div style="padding:0.4rem 0; border-bottom:1px solid #f1f5f9; font-size:0.9rem;"><strong>${esc(person)}</strong> · ${esc(managerAuditText(row))}${when ? ` · ${esc(when)}` : ''}</div>`;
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
          <label style="display:block; font-size:0.9rem; margin:0.25rem 0;"><input type="checkbox" id="invite-perm-${key}" data-invite-perm="${key}"> ${esc(label)}</label>
        `).join('')}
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
            <label style="font-size:0.9rem;"><input type="checkbox" data-perm="${esc(row.id)}" data-key="${key}" ${row['perm_' + key] ? 'checked' : ''}> ${esc(label)}</label>
          `).join('')}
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
    perms[box.getAttribute('data-key')] = box.checked;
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
