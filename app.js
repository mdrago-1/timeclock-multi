// Multi-tenant TimeClock app with profiles, documents, and export
let currentPin = '';
let currentStaff = null;
let currentUser = null;
let managerAccess = null;
let selectedRange = 'this-week';
let timesheetWeekOffset = 0;
let timesheetTimer = null;
let timesheetGrid = null;
let timesheetActor = null;
let timesheetLoadError = '';
let timesheetLoadToken = 0;
let currentWeekOffset = 0;
let ADMIN_PASSWORD = localStorage.getItem('admin_password') || 'Admin0506';
const MAX_LOGO_SIZE = 2 * 1024 * 1024; // 2 MB

const _noticeQueue = [];
let _noticeOpen = false;
function appNotice(message) {
  _noticeQueue.push(String(message ?? ''));
  if (!_noticeOpen) showNextNotice();
}
function showNextNotice() {
  const message = _noticeQueue.shift();
  if (message == null) { _noticeOpen = false; return; }
  _noticeOpen = true;
  let modal = document.getElementById('app-notice-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'app-notice-modal';
    modal.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.55); z-index:6000; display:flex; align-items:center; justify-content:center; padding:1rem; font-family:Inter,system-ui,sans-serif;';
    modal.innerHTML = `
      <div style="background:#fff; color:#0f172a; border-radius:12px; padding:1.5rem; max-width:380px; width:100%; text-align:center; box-shadow:0 12px 40px rgba(0,0,0,0.18);">
        <p id="app-notice-msg" style="margin:0 0 1.25rem; line-height:1.45; white-space:pre-wrap;"></p>
        <button type="button" id="app-notice-ok" style="background:#0f172a; color:#fff; border:none; border-radius:8px; padding:0.7rem 1.4rem; min-width:120px;">OK</button>
      </div>`;
    document.body.appendChild(modal);
    document.getElementById('app-notice-ok').onclick = () => {
      modal.style.display = 'none';
      showNextNotice();
    };
  }
  document.getElementById('app-notice-msg').textContent = message;
  modal.style.display = 'flex';
}
window.alert = appNotice;

const STARTUP_TIMEOUT_MS = 15000;
const STARTUP_SLOW_NOTICE_MS = 8000;
let startupSlowTimer = null;
let startupSettled = false;
let startupGaveUp = false;

function isStartupSlow(err) {
  return !!(err && err.code === 'startup-slow');
}

function isStartupNetwork(err) {
  if (!err) return false;
  if (err.status === 0) return true;
  const text = String(err.message || err.details || err.hint || err);
  return /failed to fetch|networkerror|network request failed|load failed|offline|timed out|timeout|aborted|err_blocked/i.test(text);
}

function slowNetworkError() {
  const err = new Error('slow network');
  err.code = 'startup-slow';
  return err;
}

function throwIfStartupNetwork(error) {
  if (isStartupNetwork(error)) throw slowNetworkError();
}

function startupCall(promise, ms) {
  const limit = ms == null ? STARTUP_TIMEOUT_MS : ms;
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(slowNetworkError());
    }, limit);
    Promise.resolve(promise).then((value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    }, (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(isStartupNetwork(err) ? slowNetworkError() : err);
    });
  });
}

function paintStartupSlow() {
  const root = document.documentElement;
  root.classList.remove('startup-quiet');
  root.classList.add('startup-pending');
  const text = document.getElementById('startup-loading-text');
  if (text) text.textContent = 'Still loading. Your connection looks slow.';
  const actions = document.getElementById('startup-loading-actions');
  if (actions) actions.hidden = false;
}

function armSlowNotice() {
  if (startupSlowTimer || startupGaveUp || startupSettled) return;
  startupSlowTimer = setTimeout(() => {
    startupSlowTimer = null;
    if (startupSettled || startupGaveUp) return;
    paintStartupSlow();
  }, STARTUP_SLOW_NOTICE_MS);
}

function showStartupLoading() {
  if (startupGaveUp) return;
  startupSettled = false;
  document.documentElement.classList.remove('startup-quiet');
  document.documentElement.classList.add('startup-pending');
  const text = document.getElementById('startup-loading-text');
  if (text) text.textContent = 'Loading…';
  const actions = document.getElementById('startup-loading-actions');
  if (actions) actions.hidden = true;
}

function holdStartupBackdrop() {
  if (startupGaveUp || startupSettled) return;
  if (startupSlowTimer) {
    clearTimeout(startupSlowTimer);
    startupSlowTimer = null;
  }
  document.documentElement.classList.add('startup-pending', 'startup-quiet');
}

function finishStartupScreen() {
  if (startupGaveUp) return;
  startupSettled = true;
  if (startupSlowTimer) {
    clearTimeout(startupSlowTimer);
    startupSlowTimer = null;
  }
  document.documentElement.classList.remove('startup-pending', 'startup-quiet');
}
window.finishStartupScreen = finishStartupScreen;

function failStartupSlow() {
  startupGaveUp = true;
  if (startupSlowTimer) {
    clearTimeout(startupSlowTimer);
    startupSlowTimer = null;
  }
  paintStartupSlow();
}

function startupLogOutFresh() {
  const finish = () => { window.location.reload(); };
  try { db.auth.stopAutoRefresh(); } catch (err) { /* refresh may already be stopped */ }
  try { markBusinessSignedOut(); } catch (err) { /* still reload */ }
  try { clearLocalAuth(); } catch (err) { /* storage may be blocked */ }
  try {
    Promise.resolve(db.auth.signOut({ scope: 'local' })).then(finish, finish);
  } catch (err) {
    finish();
  }
  setTimeout(finish, 1500);
}

function wireStartupLoading() {
  const again = document.getElementById('startup-try-again');
  if (again && !again.dataset.bound) {
    again.dataset.bound = '1';
    again.addEventListener('click', () => window.location.reload());
  }
  const out = document.getElementById('startup-log-out');
  if (out && !out.dataset.bound) {
    out.dataset.bound = '1';
    out.addEventListener('click', (event) => {
      event.preventDefault();
      startupLogOutFresh();
    });
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  try {
    applyClockStyle();
    wireStartupLoading();
    if (document.documentElement.classList.contains('startup-pending')) armSlowNotice();

    const setupParams = new URLSearchParams(window.location.search);
    const isPortalSetup = setupParams.get('portal-setup') === '1';
    if (isPortalSetup) {
      showPortalSetup(setupParams.get('email') || '', setupParams.get('kind') || 'invite');
    }

    // Check for recovery in the URL first (before anything else)
    const hash = window.location.hash || '';
    const search = window.location.search || '';
    const isRecovery = hash.includes('type=recovery') || hash.includes('type=invite') || hash.includes('access_token') || search.includes('type=recovery') || search.includes('type=invite');

    // Listen for the recovery event
    let recoveryHandled = false;
    db.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' && session && !recoveryHandled) {
        recoveryHandled = true;
        currentUser = session.user;
        showPasswordResetForm();
        history.replaceState(null, '', window.location.pathname);
      }
    });

    if (isRecovery) {
      // Wait a bit for Supabase to process the recovery token
      armSlowNotice();
      await new Promise(r => setTimeout(r, 500));
      if (!recoveryHandled) {
        const { data: { session } } = await startupCall(db.auth.getSession());
        if (session) {
          recoveryHandled = true;
          currentUser = session.user;
          showPasswordResetForm();
          history.replaceState(null, '', window.location.pathname);
          return;
        }
      }
    }

    // Normal startup only if we didn't handle recovery or a portal setup link
    if (!recoveryHandled && !isPortalSetup) {
      const path = (window.location.pathname || '/').replace(/\/$/, '') || '/';
      const signedOut = await consumeBusinessSignOut();
      if (path === '/keypad') {
        armSlowNotice();
        await openKeypadPath();
      } else if (signedOut) {
        closeBusinessLogin();
        if (path === '/employee' || path === '/portal') showMemberLogin();
        else showAuth();
      } else {
      armSlowNotice();
      const { data: { session } } = await startupCall(db.auth.getSession());
      if (session) {
        const profileQuery = await startupCall(db.from('profiles').select('id').eq('id', session.user.id).maybeSingle());
        throwIfStartupNetwork(profileQuery && profileQuery.error);
        const profile = profileQuery ? profileQuery.data : null;
        if (profile && path !== '/employee' && path !== '/portal') {
          currentUser = session.user;
          await openBusinessHome();
        } else if (!profile) {
          const rpc = await startupCall(db.rpc('my_staff_profile'));
          throwIfStartupNetwork(rpc && rpc.error);
          const staff = Array.isArray(rpc.data) ? rpc.data[0] : rpc.data;
          if (staff) {
            currentUser = { id: staff.owner_id, email: session.user.email };
            showMemberPortal(staff);
          } else if (path === '/employee' || path === '/portal') {
            showMemberLogin();
          } else {
            showAuth();
          }
        } else {
          showMemberLogin();
        }
      } else if (path === '/employee' || path === '/portal') {
        showMemberLogin();
      } else if (path === '/login') {
        showAuth();
        const loginModal = document.getElementById('login-modal');
        if (loginModal) loginModal.style.display = 'flex';
      } else if (!restoreKeypadSession(path)) {
        showAuth();
      }
      }
    }
  } catch (err) {
    if (isStartupSlow(err) || isStartupNetwork(err)) failStartupSlow();
    else {
      console.error('Startup error:', err);
      showAuth();
    }
  }
  setupEventListeners();
  setInterval(updateTime, 1000);
  updateTime();
  updatePinDots();
});

function updateTime() {
  applyClockStyle();
  const el = document.getElementById('current-time');
  if (el) el.textContent = formatHHMM(new Date());
}

function updatePinDots() {
  const container = document.getElementById('pin-dots');
  if (!container) return;
  container.innerHTML = '';
  for (let i = 0; i < 4; i++) {
    const dot = document.createElement('div');
    dot.className = 'pin-dot' + (i < currentPin.length ? ' filled' : '');
    container.appendChild(dot);
  }
}

function setupEventListeners() {
  const authForm = document.getElementById('auth-form');
  if (authForm) {
    authForm.onsubmit = (e) => { e.preventDefault(); login(e); return false; };
  }
  document.getElementById('signup-btn')?.addEventListener('click', showSignup);
  document.getElementById('hero-signup')?.addEventListener('click', showSignup);
  document.getElementById('hero-login')?.addEventListener('click', () => {
    document.getElementById('login-modal').style.display = 'flex';
  });
  document.getElementById('login-btn')?.addEventListener('click', () => {
    const m = document.getElementById('login-modal');
    if (m) m.style.display = 'flex';
  });
  document.getElementById('shop-keypad-btn')?.addEventListener('click', () => {
    window.location.href = '/keypad';
  });
  document.getElementById('keypad-username-fallback')?.addEventListener('click', showKioskLoginPanel);
  document.getElementById('kiosk-login-btn')?.addEventListener('click', showKioskLoginPanel);
  document.getElementById('member-setup-btn')?.addEventListener('click', () => showPortalSetup(document.getElementById('member-email')?.value || '', 'invite'));
  document.getElementById('portal-setup-cancel')?.addEventListener('click', () => {
    const overlay = document.getElementById('portal-setup-overlay');
    if (overlay) overlay.style.display = 'none';
    history.replaceState(null, '', '/');
    showMemberLogin();
  });
  document.getElementById('login-cancel')?.addEventListener('click', () => {
    const m = document.getElementById('login-modal');
    if (m) m.style.display = 'none';
  });
  document.getElementById('login-forgot')?.addEventListener('click', () => {
    const typed = document.getElementById('email')?.value || '';
    const forgot = document.getElementById('forgot-email');
    if (forgot) forgot.value = typed;
    const m = document.getElementById('forgot-modal');
    if (m) m.style.display = 'flex';
  });
  document.getElementById('member-forgot')?.addEventListener('click', () => {
    const email = document.getElementById('member-email')?.value?.trim();
    if (!email) return alert('Enter your email first');
    db.auth.resetPasswordForEmail(email, { redirectTo: 'https://timerogue.app' }).then(({ error }) => {
      if (error) return alert(error.message);
      alert('Password reset email sent. Check your inbox, then log in here.');
    });
  });
  document.getElementById('forgot-cancel')?.addEventListener('click', () => {
    const m = document.getElementById('forgot-modal');
    if (m) m.style.display = 'none';
  });
  document.getElementById('forgot-submit')?.addEventListener('click', () => {
    const email = document.getElementById('forgot-email')?.value;
    if (!email) return alert('Enter your email');
    db.auth.resetPasswordForEmail(email, { redirectTo: 'https://timerogue.app' }).then(({ error }) => {
      if (error) return alert(error.message);
      alert('Password reset email sent. Check your inbox.');
      document.getElementById('forgot-modal').style.display = 'none';
    });
  });
  document.getElementById('chooser-keypad-btn')?.addEventListener('click', showKioskLoginPanel);
  document.getElementById('chooser-admin-btn')?.addEventListener('click', showAuth);
  document.getElementById('passkey-login-btn')?.addEventListener('click', signInWithPasskey);
  document.getElementById('add-passkey-btn')?.addEventListener('click', registerPasskey);
  document.getElementById('keypad-admin-btn')?.addEventListener('click', () => {
    clearKeypadSession();
    showAuth();
  });
  document.getElementById('keypad-employee-btn')?.addEventListener('click', () => {
    showMemberLogin();
  });
  document.getElementById('keypad-leave-btn')?.addEventListener('click', () => {
    const modal = document.getElementById('keypad-leave-modal');
    const status = document.getElementById('keypad-leave-status');
    if (status) status.textContent = '';
    if (modal) modal.style.display = 'flex';
  });
  document.getElementById('keypad-leave-cancel')?.addEventListener('click', () => {
    document.getElementById('keypad-leave-modal').style.display = 'none';
  });
  document.getElementById('keypad-leave-submit')?.addEventListener('click', leaveKeypadDevice);
  document.getElementById('keypad-cancel')?.addEventListener('click', () => {
    document.getElementById('keypad-modal').style.display = 'none';
  });
  document.getElementById('keypad-login-submit')?.addEventListener('click', () => window.keypadLogin());
  ['keypad-username', 'keypad-password'].forEach((id) => {
    document.getElementById(id)?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') window.keypadLogin();
    });
  });
  document.getElementById('kiosk-code-cancel')?.addEventListener('click', hideKioskLoginPanel);
  document.getElementById('admin-btn')?.addEventListener('click', showAdminPassword);
  document.getElementById('exit-admin')?.addEventListener('click', exitAdmin);
  window.addEventListener('pagehide', () => {
    if (businessJustSignedOut()) clearLocalAuth();
  });
  document.getElementById('back-to-pin')?.addEventListener('click', showPin);
  document.getElementById('member-btn')?.addEventListener('click', showMemberLogin);
  document.getElementById('home-member-btn')?.addEventListener('click', showMemberLogin);
  document.getElementById('cancel-admin')?.addEventListener('click', showChooser);
  document.getElementById('cancel-member')?.addEventListener('click', showAuth);
  document.getElementById('exit-member')?.addEventListener('click', async () => {
    currentUser = null;
    currentStaff = null;
    window._keypadOwnerId = null;
    try { await db.auth.signOut(); } catch (err) { /* still leave the portal */ }
    showAuth();
  });

  const adminPwForm = document.getElementById('admin-password-form');
  if (adminPwForm) {
    adminPwForm.onsubmit = (e) => { e.preventDefault(); checkAdminPassword(e); return false; };
  }
  const memberForm = document.getElementById('member-login-form');
  if (memberForm) {
    memberForm.onsubmit = (e) => { e.preventDefault(); memberLogin(e); return false; };
  }

  const keypad = document.getElementById('keypad');
  if (keypad && !keypad.children.length) {
    ['1','2','3','4','5','6','7','8','9','C','0','\u2713'].forEach(d => {
      const btn = document.createElement('button');
      btn.className = 'key';
      btn.textContent = d;
      btn.addEventListener('click', () => handleKey(d));
      keypad.appendChild(btn);
    });
  }

  document.querySelectorAll('#admin-screen .tabs > .tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('#admin-screen .tab, #admin-screen .tab-content').forEach(el => el.classList.remove('active'));
      tab.classList.add('active');
      const content = document.getElementById(tab.dataset.tab + '-tab');
      if (content) content.classList.add('active');
      const name = tab.dataset.tab;
      if (name === 'dashboard' || name === 'timesheets' || name === 'staff') {
        if (!isPaid()) {
          showPlanLock(content, { kind: 'essentials', audience: 'owner' });
          showPlanChoice();
          return;
        }
        if (name === 'dashboard') loadDashboard();
        else if (name === 'timesheets') loadTimesheets();
        else loadStaff();
        return;
      }
      if (name === 'schedule' || name === 'holiday' || name === 'statutory') {
        if (!hasSubscription()) {
          const feature = name === 'schedule' ? 'Scheduling' : name === 'holiday' ? 'Holiday' : 'Documents';
          showPlanLock(content, { kind: 'full', feature, audience: 'owner' });
          showPaywall(feature);
          return;
        }
        if (name === 'schedule') loadSchedule();
        if (name === 'holiday') loadHoliday();
        if (name === 'statutory') loadStatutory();
        return;
      }
      if (name === 'settings') loadSettings();
    });
  });
}

let isUserPaid = false;

async function refreshPaidStatus() {
  if (!currentUser) {
    isUserPaid = false;
    window._subscriptionActive = false;
    window._inTrial = false;
    return;
  }
  let { data, error } = await db.from('profiles')
    .select('paid, subscription_until, kiosk_code, trial_ends_at, plan, subscription_status, essential_paid')
    .eq('id', currentUser.id)
    .single();
  if (error) {
    const fallback = await db.from('profiles').select('paid, subscription_until, kiosk_code').eq('id', currentUser.id).single();
    data = fallback.data || {};
  }
  window._kioskAccessCode = data?.kiosk_code || '1234';

  if (currentUser.email) {
    const { data: pending } = await db.from('pending_payments').select('paid, plan').eq('email', currentUser.email.toLowerCase()).maybeSingle();
    if (pending && (pending.paid || pending.plan === 'expired' || pending.plan === 'essential' || pending.plan === 'full')) {
      let patch = null;
      if (pending.plan === 'full' && pending.paid) {
        const until = new Date();
        until.setDate(until.getDate() + 32);
        patch = { plan: 'full', paid: true, subscription_status: 'active', subscription_until: until.toISOString() };
      } else if (pending.plan === 'essential' && pending.paid) {
        patch = { plan: 'essential', paid: true, essential_paid: true, subscription_status: null };
      } else if (pending.plan === 'expired' || pending.paid === false) {
        patch = data?.essential_paid
          ? { plan: 'essential', paid: true, subscription_status: 'canceled' }
          : { plan: 'expired', paid: false, subscription_status: 'canceled' };
      } else if (pending.paid) {
        patch = { plan: 'essential', paid: true, essential_paid: true };
      }
      if (patch) {
        const upd = await db.from('profiles').update(patch).eq('id', currentUser.id);
        if (!upd.error) {
          data = { ...data, ...patch };
          await db.from('pending_payments').delete().eq('email', currentUser.email.toLowerCase());
        }
      }
    }
  }

  if (!data?.trial_ends_at && !data?.paid && data?.plan !== 'essential' && data?.plan !== 'full' && data?.plan !== 'expired') {
    const trialEnd = new Date();
    trialEnd.setDate(trialEnd.getDate() + 14);
    const patch = { trial_ends_at: trialEnd.toISOString(), plan: 'trial' };
    const upd = await db.from('profiles').update(patch).eq('id', currentUser.id);
    if (!upd.error) data = { ...data, ...patch };
  }

  const now = new Date();
  const trialEnd = data?.trial_ends_at ? new Date(data.trial_ends_at) : null;
  const until = data?.subscription_until ? new Date(data.subscription_until) : null;
  const plan = data?.plan || null;
  const subActive = data?.subscription_status === 'active' || data?.subscription_status === 'trialing';
  const essentialPaid = !!(data?.essential_paid || plan === 'essential' || (data?.paid && plan !== 'full'));
  const legacyBonus = !plan && !!data?.paid && until && until > now;
  const inTrial = plan === 'trial' && !!trialEnd && trialEnd > now;
  const full = (plan === 'full' && (subActive || (!!until && until > now))) || inTrial || legacyBonus;
  isUserPaid = full || essentialPaid;
  window._subscriptionActive = full;
  window._inTrial = inTrial;
  window._trialEnds = trialEnd;
  window._plan = full ? 'full' : (isUserPaid ? 'essential' : 'expired');
  updatePlanLocks();
}

function updatePlanLocks() {
  const locked = !window._subscriptionActive;
  document.querySelectorAll('.plan-lock').forEach(el => {
    el.style.display = locked ? 'inline-block' : 'none';
  });
}

function hasSubscription() {
  return !!window._subscriptionActive;
}

function isPaid() {
  return isUserPaid;
}

function planAccessFromRow(row) {
  const now = new Date();
  const trialEnd = row && row.trial_ends_at ? new Date(row.trial_ends_at) : null;
  const until = row && row.subscription_until ? new Date(row.subscription_until) : null;
  const plan = (row && row.plan) || null;
  const subActive = !!(row && (row.subscription_status === 'active' || row.subscription_status === 'trialing'));
  const essentialPaid = !!(row && (row.essential_paid || plan === 'essential' || (row.paid && plan !== 'full')));
  const legacyBonus = !plan && !!(row && row.paid) && until && until > now;
  const inTrial = plan === 'trial' && !!trialEnd && trialEnd > now;
  const full = (plan === 'full' && (subActive || (!!until && until > now))) || inTrial || legacyBonus;
  return { paid: !!(full || essentialPaid), subscription: !!full };
}

function managerPlanAccess(business) {
  if (!business || typeof business !== 'object') return null;
  const keys = ['paid', 'essential_paid', 'plan', 'subscription_status', 'subscription_until', 'trial_ends_at'];
  if (!keys.some((key) => Object.prototype.hasOwnProperty.call(business, key))) return null;
  return planAccessFromRow(business);
}
window.managerPlanAccess = managerPlanAccess;

const PLAN_LOCK_ICON = '<svg class="plan-lock-icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 10V8a5 5 0 0 1 10 0v2h1.2A1.8 1.8 0 0 1 20 11.8v8.4A1.8 1.8 0 0 1 18.2 22H5.8A1.8 1.8 0 0 1 4 20.2v-8.4A1.8 1.8 0 0 1 5.8 10H7zm2 0h6V8a3 3 0 0 0-6 0v2zm3 3.2a1.6 1.6 0 0 0-.8 3v1.6h1.6v-1.6a1.6 1.6 0 0 0-.8-3z"/></svg>';

function showPlanLock(panel, options) {
  if (!panel) return;
  const kind = options && options.kind === 'full' ? 'full' : 'essentials';
  const manager = !!(options && options.audience === 'manager');
  const feature = (options && options.feature) || 'This';
  let title = 'Trial ended';
  let message = 'Your trial has ended. Choose Essentials to keep clock-in, employees and timesheets, or Full to keep everything.';
  let action = '';
  if (kind === 'essentials') {
    if (manager) {
      message = 'The trial for this business has ended. Employees and timesheets stay locked until the owner chooses Essentials (clock-in, employees and timesheets) or Full (everything).';
    } else {
      action = '<button type="button" class="plan-lock-action" data-plan-lock="choice">Choose a plan</button>';
    }
  } else {
    title = 'Included with Full';
    message = feature === 'Scheduling'
      ? 'Scheduling is available with a Time Rogue subscription (£9.95 per month).'
      : feature + ' requires a Time Rogue subscription (£9.95 per month).';
    if (manager) {
      message = feature + ' needs the monthly Full plan (£9.95 per month). The owner needs to upgrade this business.';
    } else {
      action = '<button type="button" class="plan-lock-action" data-plan-lock="full">Upgrade now – £9.95/month</button>';
    }
  }
  panel.innerHTML = `<div class="plan-lock-card">${PLAN_LOCK_ICON}<h3>${title}</h3><p>${message}</p>${action}</div>`;
  const choice = panel.querySelector('[data-plan-lock="choice"]');
  if (choice) choice.onclick = () => showPlanChoice();
  const full = panel.querySelector('[data-plan-lock="full"]');
  if (full) full.onclick = () => showPaywall(feature);
}
window.showPlanLock = showPlanLock;

function appConfirm(message, yesLabel) {
  return new Promise(resolve => {
    let modal = document.getElementById('app-confirm-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'app-confirm-modal';
      modal.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.55); z-index:300; display:flex; align-items:center; justify-content:center; padding:1rem; font-family:Inter,system-ui,sans-serif;';
      modal.innerHTML = `
        <div style="background:#fff; color:#0f172a; border-radius:12px; padding:1.5rem; max-width:380px; width:100%; text-align:center; box-shadow:0 12px 40px rgba(0,0,0,0.18);">
          <p id="app-confirm-msg" style="margin:0 0 1.25rem; line-height:1.45;"></p>
          <div style="display:flex; gap:0.5rem; justify-content:center;">
            <button type="button" id="app-confirm-cancel" style="background:#fff; color:#0f172a; border:1px solid #e2e8f0; border-radius:8px; padding:0.7rem 1.2rem;">Cancel</button>
            <button type="button" id="app-confirm-ok" style="background:#0f172a; color:#fff; border:none; border-radius:8px; padding:0.7rem 1.2rem;">OK</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
    }
    document.getElementById('app-confirm-msg').textContent = message;
    document.getElementById('app-confirm-ok').textContent = yesLabel || 'OK';
    modal.style.display = 'flex';
    const cleanup = (result) => {
      modal.style.display = 'none';
      resolve(result);
    };
    document.getElementById('app-confirm-ok').onclick = () => cleanup(true);
    document.getElementById('app-confirm-cancel').onclick = () => cleanup(false);
  });
}

function showPlanChoice() {
  let modal = document.getElementById('plan-choice-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'plan-choice-modal';
    modal.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.5); z-index:200; display:flex; align-items:center; justify-content:center; padding:1rem;';
    modal.innerHTML = `
      <div style="background:#f8fafc; border-radius:12px; padding:1.5rem; max-width:680px; width:100%;">
        <h3 style="text-align:center; margin:0 0 0.5rem; color:#0f172a;">Choose your plan</h3>
        <p style="text-align:center; color:#64748b; margin:0 0 1.25rem;">The 14-day trial includes everything. After that, pick one of these. One site only.</p>
        <div style="display:flex; gap:1rem; flex-wrap:wrap; justify-content:center;">
          <div style="flex:1; min-width:260px; background:white; border:1px solid #e2e8f0; border-radius:12px; padding:1.5rem;">
            <h3 style="margin:0 0 0.5rem;">Essentials</h3>
            <p style="font-size:1.75rem; font-weight:700; margin:0.25rem 0;">£19.95</p>
            <p style="color:#64748b; font-size:0.9rem; margin:0.5rem 0 1rem;">One-off. For one site only.</p>
            <ul style="text-align:left; font-size:0.85rem; color:#475569; padding-left:1.2rem; margin:0 0 1rem;">
              <li>Staff PIN clock in & out</li>
              <li>Timesheets & hours search</li>
              <li>Shop logo & clock style</li>
            </ul>
            <button type="button" id="choose-essential" style="width:100%;">Choose Essentials</button>
          </div>
          <div style="flex:1; min-width:260px; background:#0f172a; color:white; border-radius:12px; padding:1.5rem;">
            <h3 style="margin:0 0 0.5rem;">Full</h3>
            <p style="font-size:1.75rem; font-weight:700; margin:0.25rem 0;">£9.95<span style="font-size:1rem; font-weight:400;">/month</span></p>
            <p style="color:#cbd5e1; font-size:0.9rem; margin:0.5rem 0 1rem;">For one site only. Everything in Essentials plus:</p>
            <ul style="text-align:left; font-size:0.85rem; color:#e2e8f0; padding-left:1.2rem; margin:0 0 1rem;">
              <li>Weekly schedule</li>
              <li>New starter forms</li>
              <li>Document uploads</li>
              <li>Full employee profiles</li>
            </ul>
            <button type="button" id="choose-full" style="width:100%; background:white; color:#0f172a;">Choose Full</button>
          </div>
        </div>
        <button type="button" id="plan-cancel" style="display:block; margin:1.25rem auto 0; background:transparent; color:#64748b; border:none;">Cancel</button>
      </div>
    `;
    document.body.appendChild(modal);
    document.getElementById('choose-essential').onclick = () => {
      window.location.href = 'https://buy.stripe.com/7sY7sL6T5cQTc0i3z17IY01';
    };
    document.getElementById('choose-full').onclick = () => {
      window.location.href = 'https://buy.stripe.com/cNi6oH4KX3gj8O6c5x7IY00';
    };
    document.getElementById('plan-cancel').onclick = () => modal.style.display = 'none';
  }
  modal.style.display = 'flex';
}

function showPaywall(feature) {
  const priceNote = feature === 'Scheduling'
    ? 'Scheduling is available with a Time Rogue subscription (£9.95 per month).'
    : `${feature} requires a Time Rogue subscription (£9.95 per month).`;

  // Create a simple upgrade modal
  let modal = document.getElementById('paywall-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'paywall-modal';
    modal.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.5); z-index:200; display:flex; align-items:center; justify-content:center; padding:1rem;';
    modal.innerHTML = `
      <div style="background:white; border-radius:12px; padding:1.75rem; max-width:420px; width:100%; text-align:center;">
        <h3 style="margin:0 0 0.75rem; color:#0f172a;">Upgrade to unlock</h3>
        <p id="paywall-message" style="color:#475569; margin:0 0 1.5rem; line-height:1.5;"></p>
        <button id="paywall-upgrade" style="width:100%; margin-bottom:0.5rem;">Upgrade now – £9.95/month</button>
        <button id="paywall-close" type="button" style="width:100%; background:transparent; color:#64748b; border:none;">Not now</button>
      </div>
    `;
    document.body.appendChild(modal);
    document.getElementById('paywall-close').onclick = () => modal.style.display = 'none';
    document.getElementById('paywall-upgrade').onclick = () => {
      // Replace with your real Stripe subscription Payment Link when ready
      const subUrl = 'https://buy.stripe.com/cNi6oH4KX3gj8O6c5x7IY00';
      window.location.href = subUrl;
    };
  }
  document.getElementById('paywall-message').textContent = priceNote + ' The one-off £19.95 purchase unlocks clock in/out and timesheets.';
  modal.style.display = 'flex';
}

function showAuth() {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById('auth-screen').classList.add('active');
  finishStartupScreen();
  updateShopLogo();
}
window.showAuth = showAuth;

function showPasswordResetForm() {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  let screen = document.getElementById('password-reset-screen');
  if (!screen) {
    screen = document.createElement('div');
    screen.id = 'password-reset-screen';
    screen.className = 'screen';
    screen.innerHTML = `
      <div class="logo"><div class="clock-icon"></div><h1>Set New Password</h1></div>
      <form id="new-password-form" style="max-width:320px; margin:1.5rem auto; display:flex; flex-direction:column; gap:1rem;">
        <input type="password" id="new-password" placeholder="New password (min 8 characters)" minlength="8" required>
        <input type="password" id="confirm-new-password" placeholder="Confirm new password" minlength="8" required>
        <button type="submit">Update Password</button>
        <button type="button" id="cancel-reset">Cancel</button>
      </form>
      <p id="reset-status" style="text-align:center; margin-top:1rem;"></p>
    `;
    document.getElementById('app').appendChild(screen);
    document.getElementById('new-password-form').onsubmit = updatePasswordFromReset;
    document.getElementById('cancel-reset').onclick = () => {
      db.auth.signOut();
      showAuth();
    };
  }
  screen.classList.add('active');
  finishStartupScreen();
}

async function updatePasswordFromReset(e) {
  e.preventDefault();
  const pw = document.getElementById('new-password').value;
  const confirm = document.getElementById('confirm-new-password').value;
  const status = document.getElementById('reset-status');
  if (pw.length < 8) {
    status.textContent = 'Password must be at least 8 characters';
    status.style.color = '#dc2626';
    return;
  }
  if (pw !== confirm) {
    status.textContent = 'Passwords do not match';
    status.style.color = '#dc2626';
    return;
  }
  const { error } = await setPasswordWithSession(pw);
  if (error) {
    status.textContent = error.message;
    status.style.color = '#dc2626';
    return;
  }
  status.textContent = 'Password updated. Log in with Business login or Employee login.';
  status.style.color = '#16a34a';
  setTimeout(() => {
    showAuth();
  }, 1200);
}

function showChooser() {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById('chooser-screen').classList.add('active');
  finishStartupScreen();
}
window.showChooser = showChooser;

async function exitAdmin() {
  const buttons = ['exit-admin', 'exit-manager', 'exit-manager-invite']
    .map((id) => document.getElementById(id))
    .filter(Boolean);
  buttons.forEach((btn) => {
    if (!btn.dataset.exitLabel) btn.dataset.exitLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Signing out…';
  });
  const restoreExitButtons = () => {
    buttons.forEach((btn) => {
      btn.disabled = false;
      btn.textContent = btn.dataset.exitLabel || 'Exit';
    });
  };
  const accessToken = readStoredAccessToken();
  // Drop the saved login before any waiting, so a reload cannot reopen the dashboard.
  try { db.auth.stopAutoRefresh(); } catch (err) { /* refresh may already be stopped */ }
  markBusinessSignedOut();
  currentUser = null;
  managerAccess = null;
  clearKeypadSession();
  closeBusinessLogin();
  showAuth();
  try {
    await db.auth.signOut({ scope: 'local' });
  } catch (err) { /* the stored login is already gone */ }
  clearLocalAuth();
  if (accessToken) {
    try {
      await fetch(SUPABASE_URL + '/auth/v1/logout?scope=global', {
        method: 'POST',
        keepalive: true,
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: 'Bearer ' + accessToken,
          'Content-Type': 'application/json'
        }
      });
    } catch (err) { /* this browser is already signed out */ }
  }
  clearLocalAuth();
  restoreExitButtons();
}

function readStoredAccessToken() {
  try {
    const raw = localStorage.getItem('sb-bpljlflxkntyhyoekpkd-auth-token');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed.access_token || parsed.currentSession?.access_token || null;
  } catch (err) {
    return null;
  }
}

function clearLocalAuth() {
  const prefix = 'sb-bpljlflxkntyhyoekpkd-auth-token';
  const keys = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(prefix)) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
  } catch (err) { /* sign-out already requested */ }
}

const SIGNED_OUT_FLAG = 'timerogue_signed_out';

function markBusinessSignedOut() {
  try { sessionStorage.setItem(SIGNED_OUT_FLAG, '1'); } catch (err) { /* storage may be blocked */ }
  clearLocalAuth();
}

function businessJustSignedOut() {
  try { return sessionStorage.getItem(SIGNED_OUT_FLAG) === '1'; } catch (err) { return false; }
}

function clearBusinessSignedOutFlag() {
  try { sessionStorage.removeItem(SIGNED_OUT_FLAG); } catch (err) { /* already clear */ }
}

async function consumeBusinessSignOut() {
  if (!businessJustSignedOut()) return false;
  try { db.auth.stopAutoRefresh(); } catch (err) { /* refresh may already be stopped */ }
  clearLocalAuth();
  try { await db.auth.signOut({ scope: 'local' }); } catch (err) { /* storage is already clear */ }
  clearLocalAuth();
  clearBusinessSignedOutFlag();
  currentUser = null;
  return true;
}

function closeBusinessLogin() {
  const modal = document.getElementById('login-modal');
  if (modal) modal.style.display = 'none';
  const email = document.getElementById('email');
  const password = document.getElementById('password');
  if (email) email.value = '';
  if (password) password.value = '';
  const form = document.getElementById('auth-form');
  if (form) form.reset();
}

function restoreKeypadSession(path) {
  if (path === '/employee' || path === '/portal' || path === '/login') return false;
  const ownerId = localStorage.getItem('timerogue_keypad_owner');
  if (!ownerId) return false;
  window._keypadOwnerId = ownerId;
  currentUser = { id: ownerId };
  showKiosk();
  return true;
}

function clearKeypadSession() {
  window._keypadOwnerId = null;
  localStorage.removeItem('timerogue_keypad_owner');
}

const KEYPAD_DEVICE_KEY = 'timerogue_keypad_device';

function readKeypadDeviceToken() {
  try { return localStorage.getItem(KEYPAD_DEVICE_KEY) || ''; } catch (err) { return ''; }
}

function showKeypadUnset(message) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  const screen = document.getElementById('keypad-unset-screen');
  if (screen) screen.classList.add('active');
  finishStartupScreen();
  const title = document.getElementById('keypad-unset-title');
  const text = document.getElementById('keypad-unset-text');
  if (message) {
    if (title) title.textContent = 'This keypad is not available';
    if (text) text.textContent = message;
  } else {
    if (title) title.textContent = "This device isn't set up yet";
    if (text) text.textContent = 'Ask your manager to set it up from Settings.';
  }
}

function keypadDbMissing(error) {
  return /schema cache|does not exist|could not find the function|PGRST202/i.test(error?.message || '');
}

function keypadWasRemoved(error) {
  return /removed|set it up again/i.test(error?.message || '');
}

function dropRemovedKeypad(error) {
  if (!keypadWasRemoved(error)) return false;
  try { localStorage.removeItem(KEYPAD_DEVICE_KEY); } catch (err) { /* still leave the pad */ }
  window._keypadDeviceToken = null;
  window._keypadDeviceLogo = null;
  window._keypadGeo = null;
  showKeypadUnset('This keypad has been removed. Ask your manager to set it up again from Settings.');
  return true;
}

async function openKeypadPath() {
  const token = readKeypadDeviceToken();
  if (!token) {
    showKeypadUnset();
    return;
  }
  const { data, error } = await db.rpc('keypad_device_open', { p_token: token });
  if (error) {
    if (keypadDbMissing(error) || /failed to fetch|network|load failed/i.test(error.message || '')) {
      showKeypadUnset(keypadDbMissing(error)
        ? "This device isn't set up yet. Ask your manager to set it up from Settings."
        : 'Could not reach Time Rogue. Check the connection and open this page again.');
      return;
    }
    try { localStorage.removeItem(KEYPAD_DEVICE_KEY); } catch (err) { /* show the unset screen anyway */ }
    showKeypadUnset();
    return;
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    try { localStorage.removeItem(KEYPAD_DEVICE_KEY); } catch (err) { /* token is already useless */ }
    showKeypadUnset();
    return;
  }
  window._keypadDeviceToken = token;
  window._keypadDeviceLogo = row.logo_url || null;
  window._keypadGeo = {
    geofence_enabled: !!row.geofence_enabled,
    geofence_lat: row.geofence_lat,
    geofence_lng: row.geofence_lng
  };
  window._keypadOwnerId = null;
  currentUser = null;
  try { localStorage.removeItem('timerogue_keypad_owner'); } catch (err) { /* username fallback is unused here */ }
  showKiosk();
}

async function pairThisKeypadDevice() {
  if (!currentUser) return alert('Log in as the business owner on this tablet first.');
  const ok = await appConfirm('This tablet will show the PIN pad only. The business login will be signed out on this device. Staff will clock in with their PIN and will not see pay or timesheets.');
  if (!ok) return;
  const typed = await askKeypadName();
  if (typed === null) {
    alert('Keypad setup was cancelled. This tablet was not paired.');
    return;
  }
  const name = typed.trim() || 'Shop tablet';
  const button = document.getElementById('pair-keypad-btn');
  if (button) button.disabled = true;
  const { data, error } = await db.rpc('keypad_pair_device', { p_name: name });
  if (error) {
    if (button) button.disabled = false;
    if (keypadDbMissing(error)) {
      return alert('The database update still needs to be run before a keypad can be paired.');
    }
    return alert(error.message || 'Could not set up this keypad.');
  }
  const row = Array.isArray(data) ? data[0] : data;
  const token = row?.token;
  const id = row?.id;
  if (!token) {
    if (button) button.disabled = false;
    return alert('The keypad was not created. Try again.');
  }
  try {
    localStorage.setItem(KEYPAD_DEVICE_KEY, token);
    localStorage.removeItem('timerogue_keypad_owner');
  } catch (err) {
    if (id) await db.rpc('keypad_revoke_device', { p_id: id });
    if (button) button.disabled = false;
    return alert('This browser blocked saving the keypad, so it was not left active.');
  }
  try {
    const { error: signErr } = await db.auth.signOut({ scope: 'local' });
    if (signErr) throw signErr;
    clearLocalAuth();
  } catch (err) {
    try { localStorage.removeItem(KEYPAD_DEVICE_KEY); } catch (e) { /* revoke below */ }
    if (id) {
      try { await db.rpc('keypad_revoke_device', { p_id: id }); } catch (e) { /* owner is still signed in */ }
    }
    if (button) button.disabled = false;
    return alert('Could not sign the business out, so this keypad was not left on the tablet. Try again.');
  }
  currentUser = null;
  window._keypadOwnerId = null;
  window.location.href = '/keypad';
}

function formatDeviceLastUsed(value) {
  if (!value) return 'Not used yet';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'Not used yet';
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
}

function htmlEscape(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&',
    '<': '<',
    '>': '>',
    '"': '"',
    "'": '&#39;'
  }[c]));
}

async function renderKeypadDevices() {
  const box = document.getElementById('keypad-devices');
  if (!box) return;
  const { data, error } = await db.rpc('keypad_list_devices');
  if (error) {
    box.innerHTML = keypadDbMissing(error)
      ? '<p style="color:#b45309;">The database update still needs to be run before devices can be listed or paired.</p>'
      : `<p style="color:#dc2626;">${htmlEscape(error.message || 'Could not load devices')}</p>`;
    return;
  }
  const rows = Array.isArray(data) ? data : [];
  if (!rows.length) {
    box.innerHTML = '<p style="color:#64748b;">No keypad devices yet.</p>';
    return;
  }
  box.innerHTML = rows.map((d) => `
    <div style="display:flex; justify-content:space-between; gap:0.75rem; align-items:center; padding:0.6rem 0; border-bottom:1px solid #e2e8f0;">
      <div>
        <strong>${htmlEscape(d.name || 'Shop tablet')}</strong>
        <div style="color:#64748b; font-size:0.85rem;">Last used: ${htmlEscape(formatDeviceLastUsed(d.last_used_at))}</div>
      </div>
      <button type="button" data-revoke="${htmlEscape(d.id)}" style="background:white; color:#b91c1c; border:1px solid #fecaca;">Remove</button>
    </div>
  `).join('');
  box.querySelectorAll('[data-revoke]').forEach((btn) => {
    btn.onclick = async () => {
      if (!(await appConfirm('Remove this keypad? That tablet will stop clocking people in straight away.'))) return;
      btn.disabled = true;
      const { error: revErr } = await db.rpc('keypad_revoke_device', { p_id: btn.dataset.revoke });
      if (revErr) {
        btn.disabled = false;
        return alert(revErr.message || 'Could not remove that keypad.');
      }
      renderKeypadDevices();
    };
  });
}

function askKeypadName() {
  return new Promise((resolve) => {
    let modal = document.getElementById('keypad-name-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'keypad-name-modal';
      modal.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.55); z-index:400; display:none; align-items:center; justify-content:center; padding:1rem; font-family:Inter,system-ui,sans-serif;';
      modal.innerHTML = `
        <div style="background:#fff; color:#0f172a; border-radius:12px; padding:1.5rem; max-width:380px; width:100%; text-align:center; box-shadow:0 12px 40px rgba(0,0,0,0.18);">
          <h3 style="margin:0 0 0.5rem;">Name this keypad</h3>
          <p style="color:#64748b; font-size:0.9rem; margin:0 0 1rem;">This name is shown in Settings so you can tell tablets apart.</p>
          <input type="text" id="keypad-name-input" maxlength="80" style="width:100%; padding:0.6rem; margin-bottom:0.75rem; box-sizing:border-box;">
          <div style="display:flex; gap:0.5rem; justify-content:center;">
            <button type="button" id="keypad-name-cancel" style="background:#fff; color:#0f172a; border:1px solid #e2e8f0;">Cancel</button>
            <button type="button" id="keypad-name-ok" style="background:#0f172a; color:#fff; border:none;">Set up keypad</button>
          </div>
        </div>`;
      document.body.appendChild(modal);
    }
    const input = document.getElementById('keypad-name-input');
    const finish = (value) => {
      modal.style.display = 'none';
      input.onkeydown = null;
      resolve(value);
    };
    input.value = 'Shop tablet';
    modal.style.display = 'flex';
    document.getElementById('keypad-name-ok').onclick = () => finish((input.value || '').trim() || 'Shop tablet');
    document.getElementById('keypad-name-cancel').onclick = () => finish(null);
    input.onkeydown = (e) => {
      if (e.key === 'Enter') finish((input.value || '').trim() || 'Shop tablet');
      if (e.key === 'Escape') finish(null);
    };
    setTimeout(() => { input.focus(); input.select(); }, 0);
  });
}

function drawKeypadQr() {
  const image = document.getElementById('keypad-qr');
  if (!image) return;
  image.src = 'keypad-qr.svg?v=1';
  image.alt = 'QR code for https://timerogue.app/keypad';
}

async function leaveKeypadDevice() {
  const email = (document.getElementById('keypad-leave-email')?.value || '').trim();
  const password = document.getElementById('keypad-leave-password')?.value || '';
  const status = document.getElementById('keypad-leave-status');
  const setStatus = (msg, color) => {
    if (!status) return;
    status.textContent = msg;
    status.style.color = color || '#64748b';
  };
  if (!email.includes('@')) {
    setStatus("That doesn't look like an email. If you're trying to clock in, use the shop keypad.", '#b45309');
    return;
  }
  if (!password) {
    setStatus('Enter the owner password.', '#b45309');
    return;
  }
  const token = window._keypadDeviceToken || readKeypadDeviceToken();
  setStatus('Checking…', '#64748b');
  const signedIn = await db.auth.signInWithPassword({ email, password });
  if (signedIn.error) {
    setStatus('That email or password is not the owner login.', '#dc2626');
    return;
  }
  const userId = signedIn.data?.user?.id;
  const profile = userId
    ? await db.from('profiles').select('id').eq('id', userId).maybeSingle()
    : { data: null };
  if (!profile.data) {
    try { await db.auth.signOut({ scope: 'local' }); } catch (err) { /* staff session must not stay */ }
    clearLocalAuth();
    setStatus('That email or password is not the owner login.', '#dc2626');
    return;
  }
  const revoked = await db.rpc('keypad_revoke_token', { p_token: token });
  try { await db.auth.signOut({ scope: 'local' }); } catch (err) { /* still clear the local business session */ }
  clearLocalAuth();
  currentUser = null;
  if (revoked.error) {
    setStatus(revoked.error.message || 'Only the business owner can remove this keypad.', '#dc2626');
    return;
  }
  try { localStorage.removeItem(KEYPAD_DEVICE_KEY); } catch (err) { /* server already revoked it */ }
  window._keypadDeviceToken = null;
  window._keypadDeviceLogo = null;
  window._keypadGeo = null;
  window._keypadOwnerId = null;
  const modal = document.getElementById('keypad-leave-modal');
  if (modal) modal.style.display = 'none';
  const emailEl = document.getElementById('keypad-leave-email');
  const passwordEl = document.getElementById('keypad-leave-password');
  if (emailEl) emailEl.value = '';
  if (passwordEl) passwordEl.value = '';
  showKeypadUnset();
}

function formatHHMM(date) {
  const d = date instanceof Date ? date : new Date(date);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function showKiosk() {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById('kiosk-screen').classList.add('active');
  finishStartupScreen();
  const paired = !!window._keypadDeviceToken;
  const other = document.getElementById('keypad-other-logins');
  const leave = document.getElementById('keypad-leave-wrap');
  if (other) other.style.display = paired ? 'none' : '';
  if (leave) leave.style.display = paired ? 'block' : 'none';
  showPin();
  updateShopLogo();
}

function showAdminPassword() {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById('admin-password-screen').classList.add('active');
  finishStartupScreen();
  const pwInput = document.getElementById('admin-password');
  if (pwInput) {
    pwInput.value = '';
    pwInput.minLength = 8;
    pwInput.placeholder = 'Access code';
    pwInput.minLength = 4;
  }
}

function checkAdminPassword(e) {
  e.preventDefault();
  const pw = document.getElementById('admin-password').value;
  // Use the kiosk access code stored in profile, or fall back to default
  const code = window._kioskAccessCode || '1234';
  if (pw === code) {
    showAdmin();
  } else {
    alert('Incorrect access code');
  }
}

function showAdmin() {
  closeBusinessLogin();
  clearBusinessSignedOutFlag();
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById('admin-screen').classList.add('active');
  finishStartupScreen();
  renderTrialBanner();
  updateShopLogo();
  document.querySelectorAll('#admin-screen .tab, #admin-screen .tab-content').forEach((el) => el.classList.remove('active'));
  const dashTab = document.querySelector('#admin-screen .tab[data-tab="dashboard"]');
  const dashPanel = document.getElementById('dashboard-tab');
  if (dashTab) dashTab.classList.add('active');
  if (dashPanel) dashPanel.classList.add('active');
  if (!isPaid()) {
    showPlanLock(dashPanel, { kind: 'essentials', audience: 'owner' });
    showPlanChoice();
    return;
  }
  loadDashboard();
}

async function openBusinessHome() {
  try {
    await routeBusinessHome();
  } catch (err) {
    if (isStartupSlow(err) || isStartupNetwork(err)) {
      failStartupSlow();
      return;
    }
    throw err;
  }
}

async function routeBusinessHome() {
  managerAccess = null;
  const accessPromise = startupCall(db.rpc('my_manager_access')).then((res) => {
    if (res && isStartupNetwork(res.error)) return { network: true };
    if (res && !res.error && res.data && res.data.owner_id) return { access: res.data };
    return { access: null };
  }, (err) => {
    if (isStartupSlow(err)) throw err;
    if (isStartupNetwork(err)) return { network: true };
    return { access: null };
  });
  const ownedPromise = currentUser
    ? startupCall(db.from('staff').select('id').eq('owner_id', currentUser.id).limit(1)).then((owned) => {
      if (owned && isStartupNetwork(owned.error)) throw slowNetworkError();
      return { owns: !!(owned && owned.data && owned.data.length) };
    }, (err) => {
      if (isStartupSlow(err) || isStartupNetwork(err)) throw (isStartupSlow(err) ? err : slowNetworkError());
      throw err;
    })
    : Promise.resolve({ owns: false });
  const [accessResult, ownedResult] = await Promise.all([accessPromise, ownedPromise]);
  if (ownedResult.network) throw slowNetworkError();
  const access = accessResult.network ? null : accessResult.access;
  const ownsStaff = !!ownedResult.owns;

  if (access && !ownsStaff && typeof showManagerHome === 'function') {
    managerAccess = access;
    await showManagerHome();
    return;
  }

  if (!ownsStaff && typeof showManagerInvites === 'function') {
    try {
      const pending = await startupCall(db.rpc('my_pending_manager_invites'));
      throwIfStartupNetwork(pending && pending.error);
      const invites = !pending.error && Array.isArray(pending.data) ? pending.data : [];
      if (invites.length) {
        showManagerInvites(invites);
        return;
      }
    } catch (err) {
      if (isStartupSlow(err) || isStartupNetwork(err)) throw (isStartupSlow(err) ? err : slowNetworkError());
    }
  }

  let staffProfile = null;
  try {
    const rpc = await startupCall(db.rpc('my_staff_profile'));
    throwIfStartupNetwork(rpc && rpc.error);
    staffProfile = Array.isArray(rpc.data) ? rpc.data[0] : rpc.data;
    if (staffProfile && !staffProfile.id) staffProfile = null;
  } catch (err) {
    if (isStartupSlow(err) || isStartupNetwork(err)) throw (isStartupSlow(err) ? err : slowNetworkError());
  }

  const existing = await existingBusinessProfile();
  if (ownsStaff || (existing && !staffProfile && !access)) {
    await startupCall(refreshPaidStatus());
    showAdmin();
    return;
  }

  holdStartupBackdrop();
  const yes = await appConfirm('Create a new business with this email?', 'Yes');
  if (!yes) {
    if (access && typeof showManagerHome === 'function') {
      managerAccess = access;
      await showManagerHome();
      return;
    }
    if (staffProfile && typeof showMemberPortal === 'function') {
      showMemberPortal(staffProfile);
      return;
    }
    showAuth();
    return;
  }
  showStartupLoading();
  armSlowNotice();
  await startupCall(refreshPaidStatus());
  showAdmin();
}

async function existingBusinessProfile() {
  if (!currentUser) return false;
  const result = await startupCall(db.from('profiles')
    .select('paid, plan, trial_ends_at, essential_paid, subscription_status')
    .eq('id', currentUser.id)
    .maybeSingle());
  throwIfStartupNetwork(result && result.error);
  const data = result ? result.data : null;
  if (!data) return false;
  if (data.paid || data.essential_paid) return true;
  if (data.plan === 'essential' || data.plan === 'full' || data.plan === 'expired') return true;
  if (data.subscription_status === 'active' || data.subscription_status === 'trialing') return true;
  if (data.plan === 'trial' && data.trial_ends_at) return true;
  if (data.trial_ends_at && !data.plan) return true;
  return false;
}

function renderTrialBanner() {
  const admin = document.getElementById('admin-screen');
  if (!admin) return;
  let bar = document.getElementById('trial-banner');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'trial-banner';
    admin.prepend(bar);
  }
  if (window._inTrial && window._trialEnds) {
    const days = Math.max(1, Math.ceil((window._trialEnds - new Date()) / 86400000));
    bar.style.cssText = 'background:#0f172a; color:white; padding:0.75rem 1rem; display:flex; gap:0.75rem; align-items:center; justify-content:space-between; flex-wrap:wrap;';
    bar.innerHTML = `<span>Full trial: ${days} day${days === 1 ? '' : 's'} left. Then choose Essentials (£19.95 once) or Full (£9.95/month).</span><button type="button" id="trial-choose" style="background:white; color:#0f172a;">Choose plan</button>`;
    document.getElementById('trial-choose').onclick = showPlanChoice;
  } else if (!isUserPaid) {
    bar.style.cssText = 'background:#0f172a; color:white; padding:0.75rem 1rem; display:flex; gap:0.75rem; align-items:center; justify-content:space-between; flex-wrap:wrap;';
    bar.innerHTML = `<span>Your trial has ended. Essentials keeps clock-in and timesheets. Full keeps everything.</span><button type="button" id="trial-choose" style="background:white; color:#0f172a;">Choose plan</button>`;
    document.getElementById('trial-choose').onclick = showPlanChoice;
  } else {
    bar.style.display = 'none';
  }
}

function showMemberLogin() {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById('member-login-screen').classList.add('active');
  finishStartupScreen();
  document.getElementById('member-email').value = '';
  document.getElementById('member-password').value = '';
}

function showPortalSetup(email, kind) {
  finishStartupScreen();
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  const overlay = document.getElementById('portal-setup-overlay');
  if (!overlay) return;
  overlay.style.display = 'flex';
  overlay.style.background = '#f8fafc';
  const emailInput = document.getElementById('portal-setup-email');
  const kindInput = document.getElementById('portal-setup-kind');
  if (emailInput && email) emailInput.value = email;
  if (kindInput) kindInput.value = kind === 'recovery' ? 'recovery' : 'invite';
  const form = document.getElementById('portal-setup-form');
  if (form && !form.dataset.bound) {
    form.dataset.bound = '1';
    form.onsubmit = submitPortalSetup;
  }
}

async function setPasswordWithSession(password) {
  const { data: { session } } = await db.auth.getSession();
  if (!session?.access_token) return { error: { message: 'The code was accepted, but the login did not start. Ask your manager to send the invite again.' } };
  const res = await fetch(SUPABASE_URL + '/auth/v1/user', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
      Authorization: 'Bearer ' + session.access_token
    },
    body: JSON.stringify({ password })
  });
  if (res.ok) return { error: null };
  const body = await res.json().catch(() => ({}));
  return { error: { message: body.msg || body.error_description || body.message || 'Could not save the password' } };
}

function withTimeout(promise, ms, message) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms))
  ]);
}

function portalCodeError(message) {
  const text = String(message || '');
  if (/expired|invalid|otp/i.test(text)) {
    return 'That code has expired or was already used. Ask your manager to press Send invite again, then use the new email.';
  }
  return text || 'That code was not accepted. Ask your manager to send the invite again.';
}

async function submitPortalSetup(e) {
  e.preventDefault();
  const form = e.target;
  const button = form.querySelector('button[type="submit"]');
  const email = document.getElementById('portal-setup-email').value.trim();
  const token = document.getElementById('portal-setup-code').value.trim();
  const password = document.getElementById('portal-setup-password').value;
  const confirm = document.getElementById('portal-setup-confirm').value;
  const kind = document.getElementById('portal-setup-kind').value || 'invite';
  if (password.length < 8) return alert('Password must be at least 8 characters');
  if (password !== confirm) return alert('Passwords do not match');
  if (button) { button.disabled = true; button.textContent = 'Saving…'; }
  try {
    let result = await withTimeout(
      db.auth.verifyOtp({ email, token, type: kind }),
      20000,
      'Checking the code took too long. Try again.'
    );
    if (result.error) {
      const other = kind === 'invite' ? 'recovery' : 'invite';
      result = await withTimeout(
        db.auth.verifyOtp({ email, token, type: other }),
        20000,
        'Checking the code took too long. Try again.'
      );
    }
    if (result.error) return alert(portalCodeError(result.error.message));
    const saved = await withTimeout(
      setPasswordWithSession(password),
      20000,
      'Saving the password took too long. Try again.'
    );
    if (saved.error) return alert(saved.error.message);
    db.auth.signOut({ scope: 'local' }).catch(() => {});
    const overlay = document.getElementById('portal-setup-overlay');
    if (overlay) overlay.style.display = 'none';
    history.replaceState(null, '', window.location.pathname);
    showMemberLogin();
    const emailInput = document.getElementById('member-email');
    if (emailInput) emailInput.value = email;
    alert('Password saved. On the member portal, log in with this email and the password you just typed. Your clock-in code is the 4-digit number in the email, not this password and not the setup code.');
  } catch (err) {
    alert(err.message || 'Could not save the password');
  } finally {
    if (button) { button.disabled = false; button.textContent = 'Save password'; }
  }
}

async function memberLogin(e) {
  e.preventDefault();
  const email = document.getElementById('member-email').value.trim();
  const password = document.getElementById('member-password').value;
  if (!email.includes('@')) {
    alert("That doesn't look like an email. If you're trying to clock in, use the shop keypad.");
    return;
  }
  const { data, error } = await db.auth.signInWithPassword({ email, password });
  if (error) {
    if (/confirm/i.test(error.message)) {
      return alert('This email is not confirmed yet. Ask your manager to press Send Invite once more, then log in with the password you already chose.');
    }
    return alert(error.message);
  }
  currentUser = data.user;
  let staff = null;
  const rpc = await db.rpc('my_staff_profile');
  if (!rpc.error) {
    staff = Array.isArray(rpc.data) ? rpc.data[0] : rpc.data;
  }
  if (!staff) {
    const fallback = await db.from('staff').select('*').ilike('email', email).limit(1);
    staff = fallback.data?.[0] || null;
  }
  if (!staff) return alert('No employee profile found for this email. Ask your manager to check the email on your employee profile matches this one.');
  currentUser = { id: staff.owner_id, email: data.user.email };
  showMemberPortal(staff);
}

function showMemberPortal(staff) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById('member-screen').classList.add('active');
  finishStartupScreen();
  const content = document.getElementById('member-content');
  let formSection = '';
  if (!staff.starter_form_completed) {
    const [first = '', ...rest] = (staff.name || '').split(' ');
    const last = rest.join(' ');
    const data = staff.starter_form_data || {};
    formSection = `
      <h3 style="margin-top:1.5rem;">New Starter Details Form</h3>
      <p style="color:#64748b; font-size:0.9rem;">All sections are required. Complete and submit before your first shift.</p>
      <form id="starter-form" style="display:flex; flex-direction:column; gap:1.25rem; max-width:560px; text-align:left;">
        <div>
          <h4 style="background:#f1f5f9; padding:0.5rem; margin:0;">Agreed details</h4>
          <div style="padding:0.75rem 0;">
            <input type="hidden" id="sf-start-date" value="${data.agreed_start_date || ''}">
            <input type="hidden" id="sf-pay-rate" value="${data.agreed_pay_rate || staff.hourly_rate || ''}">
            <p style="margin:0 0 0.35rem;"><strong>Start date:</strong> ${data.agreed_start_date ? new Date(data.agreed_start_date + 'T00:00:00').toLocaleDateString('en-GB') : 'Not set by your manager yet'}</p>
            <p style="margin:0;"><strong>Pay rate:</strong> ${(data.agreed_pay_rate || staff.hourly_rate) ? '£' + (data.agreed_pay_rate || staff.hourly_rate) + ' per hour' : 'Not set by your manager yet'}</p>
            <p style="margin:0.5rem 0 0; font-size:0.85rem; color:#64748b;">Set by your manager. You cannot change these.</p>
          </div>
        </div>
        <div>
          <h4 style="background:#f1f5f9; padding:0.5rem; margin:0;">1. You</h4>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.75rem; padding:0.75rem 0;">
            <label>First name<br><input type="text" id="sf-first" value="${data.first_name || first}" required style="width:100%;"></label>
            <label>Last name<br><input type="text" id="sf-last" value="${data.last_name || last}" required style="width:100%;"></label>
            <label>Preferred name (if different)<br><input type="text" id="sf-preferred" value="${data.preferred_name || ''}" style="width:100%;"></label>
            <label>Date of birth (DD/MM/YYYY)<br><input type="date" id="sf-dob" value="${data.dob || staff.dob || ''}" required style="width:100%;"></label>
            <label>Mobile<br><input type="tel" id="sf-mobile" value="${data.mobile || staff.phone || ''}" required style="width:100%;"></label>
            <label>Email<br><input type="email" id="sf-email" value="${data.email || staff.email || ''}" required style="width:100%;"></label>
            <label style="grid-column:1 / -1;">Home address<br><textarea id="sf-address" required style="width:100%; min-height:60px;">${data.home_address || staff.address || ''}</textarea></label>
            <label>Town / city<br><input type="text" id="sf-town" value="${data.town || ''}" required style="width:100%;"></label>
            <label>Postcode<br><input type="text" id="sf-postcode" value="${data.postcode || ''}" required style="width:100%;"></label>
          </div>
        </div>
        <div>
          <h4 style="background:#f1f5f9; padding:0.5rem; margin:0;">2. Emergency contact</h4>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.75rem; padding:0.75rem 0;">
            <label>Name<br><input type="text" id="sf-em-name" value="${data.emergency_name || staff.emergency_contact || ''}" required style="width:100%;"></label>
            <label>Relationship<br><input type="text" id="sf-em-rel" value="${data.emergency_relationship || ''}" required style="width:100%;"></label>
            <label>Phone<br><input type="tel" id="sf-em-phone" value="${data.emergency_phone || staff.emergency_phone || ''}" required style="width:100%;"></label>
          </div>
        </div>
        <div>
          <h4 style="background:#f1f5f9; padding:0.5rem; margin:0;">3. Pay (so we can pay you)</h4>
          <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:0.75rem; padding:0.75rem 0;">
            <label>Account holder name<br><input type="text" id="sf-bank-name" value="${data.bank_account_name || staff.bank_account_name || ''}" required style="width:100%;"></label>
            <label>Sort code<br><input type="text" id="sf-sort" value="${data.bank_sort_code || staff.bank_sort_code || ''}" placeholder="00-00-00" required style="width:100%;"></label>
            <label>Account number<br><input type="text" id="sf-acc" value="${data.bank_account_number || staff.bank_account_number || ''}" required style="width:100%;"></label>
            <label>National Insurance number<br><input type="text" id="sf-ni" value="${data.ni_number || staff.ni_number || ''}" required style="width:100%;"></label>
            <label>Student loan to repay?<br>
              <select id="sf-student-loan" required style="width:100%;">
                <option value="">Select</option>
                <option value="yes" ${data.student_loan === 'yes' ? 'selected' : ''}>Yes</option>
                <option value="no" ${data.student_loan === 'no' ? 'selected' : ''}>No</option>
              </select>
            </label>
          </div>
        </div>
        <div>
          <h4 style="background:#f1f5f9; padding:0.5rem; margin:0;">5. Previous employment & P45 (HMRC)</h4>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.75rem; padding:0.75rem 0;">
            <label style="grid-column:1 / -1;">Have you been employed before?<br>
              <select id="sf-prev-employed" required style="width:100%;">
                <option value="">Select</option>
                <option value="yes" ${data.previously_employed === 'yes' ? 'selected' : ''}>Yes</option>
                <option value="no" ${data.previously_employed === 'no' ? 'selected' : ''}>No</option>
              </select>
            </label>
            <label style="grid-column:1 / -1;">Do you have a P45 from your previous employer?<br>
              <select id="sf-has-p45" required style="width:100%;">
                <option value="">Select</option>
                <option value="yes" ${data.has_p45 === 'yes' ? 'selected' : ''}>Yes</option>
                <option value="no" ${data.has_p45 === 'no' ? 'selected' : ''}>No</option>
              </select>
            </label>
            <label style="grid-column:1 / -1;">If yes, upload your P45 (PDF or photo)<br>
              <input type="file" id="sf-p45-file" accept=".pdf,image/*" style="width:100%;">
            </label>
            <label style="grid-column:1 / -1;">If no P45, please tick the statement that applies (HMRC starter checklist):<br>
              <select id="sf-p45-statement" style="width:100%;">
                <option value="">Select if no P45</option>
                <option value="A" ${data.p45_statement === 'A' ? 'selected' : ''}>A – This is my first job since 6 April and I have not been receiving taxable Jobseeker’s Allowance, Employment and Support Allowance, taxable Incapacity Benefit, State or Occupational Pension.</option>
                <option value="B" ${data.p45_statement === 'B' ? 'selected' : ''}>B – This is now my only job, but since 6 April I have had another job, or received taxable Jobseeker’s Allowance, Employment and Support Allowance or taxable Incapacity Benefit. I do not receive a State or Occupational Pension.</option>
                <option value="C" ${data.p45_statement === 'C' ? 'selected' : ''}>C – I have another job or receive a State or Occupational Pension.</option>
              </select>
            </label>
            <label style="grid-column:1 / -1;">Upload photo ID (passport or UK driving licence)<br>
              <input type="file" id="sf-id-file" accept=".pdf,image/*" style="width:100%;">
            </label>
          </div>
        </div>
        <div>
          <p style="margin:0.5rem 0; font-size:0.9rem;">Bring original documents or a share code on or before day one. Tick what you will use:</p>
          <label><input type="checkbox" id="sf-rtw-passport" ${data.rtw_passport ? 'checked' : ''}> UK / Irish passport</label><br>
          <label><input type="checkbox" id="sf-rtw-share" ${data.rtw_share_code ? 'checked' : ''}> Home Office share code</label><br>
          <label><input type="checkbox" id="sf-rtw-other" ${data.rtw_other ? 'checked' : ''}> Other accepted document</label><br>
          <label style="margin-top:0.5rem; display:block;">Share code (if you have one)<br><input type="text" id="sf-share-code" value="${data.share_code || ''}" style="width:100%;"></label>
        </div>
        <div>
          <h4 style="background:#f1f5f9; padding:0.5rem; margin:0;">5. Work and availability</h4>
          <label>Days you can usually work<br><input type="text" id="sf-days" value="${data.days_available || ''}" required style="width:100%;"></label>
          <label style="margin-top:0.5rem; display:block;">Do you have another job? If yes, where and which days?<br><textarea id="sf-other-job" style="width:100%; min-height:50px;">${data.other_job || ''}</textarea></label>
          <label style="margin-top:0.5rem; display:block;"><input type="checkbox" id="sf-hygiene-yes" ${data.hygiene_level2 ? 'checked' : ''}> I already hold Level 2 Food Hygiene</label>
          <label><input type="checkbox" id="sf-hygiene-no" ${data.hygiene_will_complete ? 'checked' : ''}> I do not — I will complete it within 2 weeks</label>
        </div>
        <div>
          <h4 style="background:#f1f5f9; padding:0.5rem; margin:0;">6. Health note for food handling (optional)</h4>
          <textarea id="sf-health" style="width:100%; min-height:60px;">${data.health_note || ''}</textarea>
        </div>
        <div>
          <h4 style="background:#f1f5f9; padding:0.5rem; margin:0;">7. Photos and video at work</h4>
          <p style="margin:0.5rem 0; font-size:0.9rem;">The shop photographs and films the workplace for social media and promotion. Staff may appear.</p>
          <label><input type="checkbox" id="sf-photos" required ${data.photos_consent ? 'checked' : ''}> I understand I may appear in workplace photos and video used to promote the shop</label>
        </div>
        <div>
          <h4 style="background:#f1f5f9; padding:0.5rem; margin:0;">8. Confirm</h4>
          <label><input type="checkbox" id="sf-true" required ${data.confirm_true ? 'checked' : ''}> The details on this form are true</label><br>
          <label><input type="checkbox" id="sf-contract" required ${data.confirm_contract ? 'checked' : ''}> I understand I will be sent a contract to read and must confirm it before I start</label><br>
          <label><input type="checkbox" id="sf-phones" required ${data.confirm_phones ? 'checked' : ''}> I understand there are no personal phones on the shop floor</label><br>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.75rem; margin-top:0.75rem;">
            <label>Full name (acts as your signature)<br><input type="text" id="sf-signature" value="${data.signature_name || ''}" required style="width:100%;"></label>
            <label>Date<br><input type="date" id="sf-sig-date" value="${data.signature_date || ''}" required style="width:100%;"></label>
          </div>
        </div>
        <button type="submit" style="margin-top:0.5rem;">Submit Form</button>
      </form>
    `;
  } else {
    formSection = `<p style="margin-top:1.5rem; color:#16a34a; font-weight:600;">Your starter form has been submitted and locked.</p>
      <p style="color:#64748b;">Contact your manager if you need to update any details.</p>`;
  }
  content.innerHTML = `
    <h2>${esc(staff.name)}</h2>
    <div id="member-news"></div>
    <div id="member-remote-clock"></div>
    <div style="margin:1rem 0; padding:0.9rem 1rem; border:1px solid #e2e8f0; border-radius:8px; max-width:420px; text-align:left;">
      <strong>Clock-in code</strong>
      <p style="font-size:1.4rem; letter-spacing:0.2em; margin:0.4rem 0;">${staff.pin || '—'}</p>
      <p style="font-size:0.8rem; color:#64748b; margin:0 0 0.6rem;">This code is not encrypted. Your manager can see it.</p>
      <form id="member-pin-form" style="display:flex; gap:0.5rem; flex-wrap:wrap;">
        <input type="text" id="member-new-pin" inputmode="numeric" maxlength="4" placeholder="New 4-digit code" style="width:160px;">
        <button type="submit">Update code</button>
      </form>
    </div>
    ${formSection}
    <h3 style="margin-top:2rem;">Notifications</h3>
    <label style="display:flex; align-items:center; gap:0.5rem; margin:0.4rem 0;">
      <input type="checkbox" id="notify-holiday-result" ${staff.notify_holiday_result ? 'checked' : ''} onchange="saveMemberNotifications('${staff.id}')"> Holiday approvals and rejections
    </label>
    <label style="display:flex; align-items:center; gap:0.5rem; margin:0.4rem 0 0.75rem;">
      <input type="checkbox" id="notify-shift-start" ${staff.notify_shift_start ? 'checked' : ''} onchange="saveMemberNotifications('${staff.id}')"> Shift start reminders
    </label>
    <h3 style="margin-top:2rem;">Holiday requests</h3>
    <p style="color:#64748b; font-size:0.9rem; max-width:560px;">Request full days off. Add a short note if you want. You can cancel a request until it is decided.</p>
    <div id="member-holiday-requests" style="margin-top:0.5rem;">Loading...</div>
    <h3 style="margin-top:2rem;">My documents</h3>
    <div id="member-documents" style="margin-top:0.5rem;">Loading...</div>
    <h3 style="margin-top:2rem;">My Shifts</h3>
    <div id="member-shifts" style="margin-top:0.5rem;">Loading...</div>
    <h3 style="margin-top:2rem;">My Hours</h3>
    <div id="member-hours" style="margin-top:0.5rem;">Loading...</div>
    <button onclick="showKiosk()" style="margin-top:1.5rem;">Back to Kiosk</button>
  `;
  if (!staff.starter_form_completed) {
    document.getElementById('starter-form').onsubmit = (e) => submitStarterForm(e, staff.id);
  }
  document.getElementById('member-pin-form').onsubmit = (e) => updateMyPin(e, staff.id);
  loadMemberRemoteClock();
  loadMemberNews();
  loadMemberHolidayRequests(staff);
  loadMemberDocuments(staff);
  loadMemberShifts(staff.name);
  loadMemberHours();
}

// A phone can report a false location. The database keeps the result, not the coordinates. This is a record, not proof.
function readPhoneLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('This phone cannot share its location. Allow location for this site, or ask your manager to turn the location check off.'));
      return;
    }
    navigator.geolocation.getCurrentPosition((pos) => {
      if (!pos || !pos.coords) {
        reject(new Error('Could not read your location. Move to an open area and try again.'));
        return;
      }
      resolve(pos.coords);
    }, (err) => {
      if (err && err.code === 1) {
        reject(new Error('Location is blocked. In your phone settings, allow location for this site, then try again.'));
        return;
      }
      reject(new Error('Could not read your location. Move to an open area and try again.'));
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  });
}

async function loadMemberRemoteClock() {
  const box = document.getElementById('member-remote-clock');
  if (!box) return;
  const res = await db.rpc('my_remote_clock_state');
  if (res.error || !res.data || !res.data.show) {
    box.innerHTML = '';
    return;
  }
  const state = res.data;
  const last = state.last_type || null;
  const actions = [
    { type: 'in', label: 'Clock in', show: !last || last === 'out' },
    { type: 'break_start', label: 'Start break', show: last === 'in' },
    { type: 'break_end', label: 'End break', show: last === 'break_start' },
    { type: 'out', label: 'Clock out', show: last === 'in' || last === 'break_end' }
  ];
  const notice = state.geofence
    ? 'When you clock in from your phone, Time Rogue checks your location once at that moment to confirm you\'re at work. We store only whether you were inside the work area, roughly how far away you were, and how accurate your phone\'s reading was. We do not store your exact location or track you at any other time.'
    : 'Location is not checked.';
  box.innerHTML = `
    <div style="margin:1rem 0; padding:0.9rem 1rem; border:1px solid #e2e8f0; border-radius:8px; max-width:520px; text-align:left;">
      <strong>Clock from this phone</strong>
      <p style="color:#64748b; font-size:0.9rem;">${esc(notice)}</p>
      <div id="member-remote-actions" style="display:flex; flex-wrap:wrap; gap:0.5rem;"></div>
      <p id="member-remote-status" style="min-height:1.2em; font-size:0.9rem;"></p>
    </div>`;
  const actionsBox = document.getElementById('member-remote-actions');
  actions.filter((action) => action.show).forEach((action) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = action.label;
    btn.onclick = () => memberRemoteClock(action.type, !!state.geofence);
    actionsBox.appendChild(btn);
  });
}

async function memberRemoteClock(type, geofence) {
  const status = document.getElementById('member-remote-status');
  const buttons = document.getElementById('member-remote-actions');
  if (buttons) buttons.querySelectorAll('button').forEach((btn) => { btn.disabled = true; });
  let lat = null;
  let lng = null;
  let accuracy = null;
  if (geofence) {
    if (status) status.textContent = 'Checking location…';
    try {
      const coords = await readPhoneLocation();
      lat = coords.latitude;
      lng = coords.longitude;
      accuracy = coords.accuracy;
    } catch (err) {
      if (status) status.textContent = '';
      if (buttons) buttons.querySelectorAll('button').forEach((btn) => { btn.disabled = false; });
      alert(err.message || 'Could not read your location');
      return;
    }
  }
  const res = await db.rpc('staff_remote_clock', {
    p_type: type,
    p_lat: lat,
    p_lng: lng,
    p_accuracy_m: accuracy
  });
  if (res.error) {
    if (buttons) buttons.querySelectorAll('button').forEach((btn) => { btn.disabled = false; });
    alert(res.error.message || 'Could not clock');
    return;
  }
  const data = res.data || {};
  if (data.ok === false) {
    if (buttons) buttons.querySelectorAll('button').forEach((btn) => { btn.disabled = false; });
    alert(data.message || 'Could not clock');
    return;
  }
  if (status) status.textContent = 'Recorded.';
  loadMemberRemoteClock();
  loadMemberHours();
}

async function loadMemberDocuments(staff) {
  const box = document.getElementById('member-documents');
  if (!box || !staff) return;
  if (staff.archived) {
    box.innerHTML = '<p style="color:#94a3b8;">No documents yet.</p>';
    return;
  }
  const personalQuery = await db.from('documents')
    .select('id, staff_id, type, file_name, title, file_url, shared_at, shared_with_staff')
    .eq('staff_id', staff.id)
    .eq('shared_with_staff', true);
  const receiptQuery = await db.from('team_document_receipts')
    .select('team_document_id, shared_at')
    .eq('staff_id', staff.id);
  const problems = [];
  if (personalQuery.error) problems.push(personalQuery.error.message || 'Could not load documents');
  if (receiptQuery.error) problems.push(receiptQuery.error.message || 'Could not load documents');
  const personal = (personalQuery.data || []).filter((doc) => doc.shared_with_staff && String(doc.staff_id) === String(staff.id));
  let team = [];
  if (!receiptQuery.error && (receiptQuery.data || []).length) {
    const ids = [...new Set(receiptQuery.data.map((row) => row.team_document_id).filter(Boolean))];
    const teamQuery = ids.length
      ? await db.from('team_documents').select('id, title, doc_type, file_path, archived_at').in('id', ids)
      : { data: [] };
    if (teamQuery.error) problems.push(teamQuery.error.message || 'Could not load documents');
    const byId = {};
    (teamQuery.data || []).forEach((row) => { byId[row.id] = row; });
    team = (receiptQuery.data || []).map((row) => {
      const doc = byId[row.team_document_id];
      if (!doc || doc.archived_at) return null;
      return { id: doc.id, title: doc.title, type: doc.doc_type, path: doc.file_path, shared_at: row.shared_at, kind: 'team' };
    }).filter(Boolean);
  }
  const rows = [
    ...personal.map((doc) => ({
      id: doc.id,
      title: doc.title || doc.file_name || docTypeLabel(doc.type),
      type: doc.type,
      path: doc.file_url,
      shared_at: doc.shared_at,
      kind: 'personal'
    })),
    ...team.map((doc) => ({
      id: doc.id,
      title: doc.title || docTypeLabel(doc.type),
      type: doc.type,
      path: doc.path,
      shared_at: doc.shared_at,
      kind: 'team'
    }))
  ];
  const problemHtml = problems.filter(Boolean).map((msg) => `<p style="color:#b45309;">${esc(msg)}</p>`).join('');
  if (!rows.length) {
    box.innerHTML = problemHtml || '<p style="color:#94a3b8;">No documents yet.</p>';
    return;
  }
  box.innerHTML = problemHtml + rows.map((doc) => `
    <div style="padding:0.45rem 0; border-bottom:1px solid #f1f5f9;">
      <button type="button" data-member-doc="${esc(doc.kind)}" data-member-id="${esc(doc.id)}" data-member-path="${esc(doc.path || '')}" style="background:transparent; color:#2563eb; border:none; padding:0; text-align:left;">${esc(doc.title)}</button>
      <div style="color:#64748b; font-size:0.85rem;">${esc(docTypeLabel(doc.type))}${doc.shared_at ? ' · Shared ' + esc(formatStamp(doc.shared_at)) : ''}</div>
    </div>
  `).join('');
  box.querySelectorAll('[data-member-doc]').forEach((btn) => {
    btn.onclick = () => {
      const popup = prepareDocumentWindow();
      openMemberDocument(btn.getAttribute('data-member-path'), btn.getAttribute('data-member-doc'), btn.getAttribute('data-member-id'), staff, popup, btn, btn.textContent);
    };
  });
}

function prepareDocumentWindow() {
  const popup = window.open('', '_blank');
  if (popup) {
    try { popup.opener = null; } catch (err) { /* the window can still be used */ }
  }
  return popup;
}

function showDocumentOpenFallback(anchor, url, title) {
  const label = title ? `Tap to open ${title}` : 'Tap to open this document';
  let link = anchor && anchor.parentElement ? anchor.parentElement.querySelector('[data-doc-fallback]') : null;
  if (!link) {
    link = document.createElement('a');
    link.setAttribute('data-doc-fallback', '1');
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.style.cssText = 'display:block; margin:0.25rem 0; color:#2563eb;';
    if (anchor && anchor.parentElement) anchor.insertAdjacentElement('afterend', link);
  }
  link.href = url;
  link.textContent = label;
}

async function finishDocumentOpen(popup, path, title, anchor) {
  try {
    const stored = documentStoragePath(path);
    const signed = stored
      ? await db.storage.from('documents').createSignedUrl(stored, 60 * 60)
      : { error: { message: 'Could not open this file' } };
    if (signed.error || !signed.data || !signed.data.signedUrl) {
      if (popup && !popup.closed) popup.close();
      alert((signed.error && signed.error.message) || 'Could not open this file');
      return '';
    }
    if (popup && !popup.closed) {
      popup.location = signed.data.signedUrl;
      return 'window';
    }
    showDocumentOpenFallback(anchor, signed.data.signedUrl, title);
    return 'fallback';
  } catch (err) {
    if (popup && !popup.closed) popup.close();
    alert(err.message || 'Could not open this file');
    return '';
  }
}

async function openMemberDocument(path, kind, id, staff, popup, anchor, title) {
  const opened = await finishDocumentOpen(popup, path, title, anchor);
  if (!opened) return;
  const marked = await db.rpc('mark_my_document_opened', { p_kind: kind, p_id: id });
  if (marked.error) alert(marked.error.message);
  if (opened === 'window' && staff) loadMemberDocuments(staff);
}

function holidayRequestsNeedUpdate(error) {
  const msg = String((error && (error.message || error.details || error.hint)) || '');
  return /holiday_requests|decide_holiday_request|schema cache|does not exist|could not find the function|could not find the table/i.test(msg);
}

function formatHolidayRequestDate(value) {
  const raw = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const d = parseLocalDate(raw);
  if (!d || Number.isNaN(d.getTime())) return raw;
  return formatDate(d);
}

function holidayRequestStatusLabel(status) {
  if (status === 'approved') return 'Approved';
  if (status === 'rejected') return 'Rejected';
  if (status === 'cancelled') return 'Cancelled';
  return 'Pending';
}

function holidayRequestRowsHtml(rows, options) {
  const mode = options.mode;
  const nameFor = options.nameFor || null;
  const isOwn = options.isOwn || (() => false);
  const list = rows || [];
  const pending = list.filter((row) => row.status === 'pending');
  const history = list.filter((row) => row.status !== 'pending').slice(0, 40);
  const line = (row) => {
    const dates = `${esc(formatHolidayRequestDate(row.start_date))} – ${esc(formatHolidayRequestDate(row.end_date))}`;
    const note = row.note ? esc(row.note) : '<span style="color:#94a3b8;">No note</span>';
    let action = esc(holidayRequestStatusLabel(row.status));
    if (row.status === 'pending' && mode === 'employee') {
      action = `Pending <button type="button" data-holiday-cancel="${esc(row.id)}" style="margin-left:0.35rem; background:white; color:#0f172a; border:1px solid #e2e8f0;">Cancel</button>`;
    } else if (row.status === 'pending' && (mode === 'owner' || mode === 'manager')) {
      action = isOwn(row.staff_id)
        ? 'Pending <span style="color:#64748b; margin-left:0.35rem;">You cannot decide your own request</span>'
        : `Pending <button type="button" data-holiday-decide="${esc(row.id)}" data-holiday-choice="approved" style="margin-left:0.35rem; background:#0f172a; color:white;">Approve</button><button type="button" data-holiday-decide="${esc(row.id)}" data-holiday-choice="rejected" style="margin-left:0.35rem; background:white; color:#0f172a; border:1px solid #e2e8f0;">Reject</button>`;
    }
    const who = nameFor ? `<td style="padding:0.45rem; border-bottom:1px solid #f1f5f9;">${esc(nameFor(row.staff_id) || 'Employee')}</td>` : '';
    return `<tr>${who}<td style="padding:0.45rem; border-bottom:1px solid #f1f5f9; white-space:nowrap;">${dates}</td><td style="padding:0.45rem; border-bottom:1px solid #f1f5f9;">${note}</td><td style="padding:0.45rem; border-bottom:1px solid #f1f5f9; text-align:right;">${action}</td></tr>`;
  };
  const head = `<tr style="background:#f8fafc;">${nameFor ? '<th style="text-align:left; padding:0.45rem;">Name</th>' : ''}<th style="text-align:left; padding:0.45rem;">Dates</th><th style="text-align:left; padding:0.45rem;">Note</th><th style="text-align:right; padding:0.45rem;">Status</th></tr>`;
  const table = (title, items, empty) => `<h4 style="margin:0.9rem 0 0.35rem;">${title}</h4>${items.length ? `<div style="overflow-x:auto;"><table style="width:100%; border-collapse:collapse; background:white;">${head}${items.map(line).join('')}</table></div>` : `<p style="color:#64748b; margin:0.25rem 0 0.5rem;">${empty}</p>`}`;
  return table('Pending requests', pending, 'No pending requests.') + table('Decided requests', history, 'None yet.');
}

function holidayRequestBlock(query, options) {
  if (query.error) {
    const missing = holidayRequestsNeedUpdate(query.error);
    const text = missing
      ? 'Holiday requests need the database update. It has not been run yet.'
      : (query.error.message || 'Could not load holiday requests.');
    return `<p style="color:${missing ? '#b45309' : '#dc2626'};">${esc(text)}</p>`;
  }
  const flash = options.flash
    ? `<p id="holiday-request-flash" role="status" style="font-weight:700; color:${options.flashOk ? '#166534' : '#991b1b'}; background:${options.flashOk ? '#dcfce7' : '#fee2e2'}; border:1px solid ${options.flashOk ? '#86efac' : '#fca5a5'}; display:inline-block; padding:0.35rem 0.75rem; border-radius:8px; margin:0.5rem 0;">${esc(options.flash)}</p>`
    : '';
  const intro = options.mode === 'employee'
    ? ''
    : '<p style="color:#64748b; font-size:0.9rem; margin:0.35rem 0 0;">Approve adds those dates as a booked period. Reject leaves booked periods unchanged. A request can only be decided once.</p>';
  return `${flash}${intro}<div id="holiday-request-board">${holidayRequestRowsHtml(query.data || [], options)}</div>`;
}

function bindHolidayRequestActions(root, handlers) {
  if (!root) return;
  root.querySelectorAll('[data-holiday-cancel]').forEach((btn) => {
    btn.onclick = () => handlers.onCancel && handlers.onCancel(btn.getAttribute('data-holiday-cancel'));
  });
  root.querySelectorAll('[data-holiday-decide]').forEach((btn) => {
    btn.onclick = () => handlers.onDecide && handlers.onDecide(btn.getAttribute('data-holiday-decide'), btn.getAttribute('data-holiday-choice'));
  });
}

function paintMemberHolidayMessage(text, ok) {
  const msg = document.getElementById('member-hol-msg');
  if (!msg) return;
  msg.textContent = text || '';
  msg.style.color = ok ? '#166534' : '#991b1b';
}

async function loadMemberHolidayRequests(staff, flash) {
  const el = document.getElementById('member-holiday-requests');
  if (!el) return;
  try {
    const query = await db.from('holiday_requests')
      .select('id, start_date, end_date, note, status, created_at')
      .eq('staff_id', staff.id)
      .order('created_at', { ascending: false });
    if (query.error) {
      const missing = holidayRequestsNeedUpdate(query.error);
      const text = missing
        ? 'Holiday requests need the database update. It has not been run yet.'
        : (query.error.message || 'Could not load holiday requests.');
      el.innerHTML = `<p style="color:${missing ? '#b45309' : '#dc2626'};">${esc(text)}</p>`;
      return;
    }
    el.innerHTML = `
      <form id="member-holiday-form" style="display:flex; flex-wrap:wrap; gap:0.75rem; align-items:end; margin:0.75rem 0;">
        <label>Start<br><input type="date" id="member-hol-start" required></label>
        <label>End<br><input type="date" id="member-hol-end" required></label>
        <label>Note (optional)<br><input type="text" id="member-hol-note" maxlength="500" style="width:220px;"></label>
        <button type="submit">Request holiday</button>
      </form>
      <p id="member-hol-msg" role="status" style="font-weight:700; min-height:1.2rem; margin:0.15rem 0 0.35rem;"></p>
      ${holidayRequestRowsHtml(query.data || [], { mode: 'employee' })}
    `;
    if (flash) paintMemberHolidayMessage(flash, true);
    const form = document.getElementById('member-holiday-form');
    if (form) form.onsubmit = (event) => submitMemberHolidayRequest(event, staff);
    bindHolidayRequestActions(el, {
      onCancel: (id) => cancelMemberHolidayRequest(id, staff)
    });
  } catch (err) {
    el.innerHTML = `<p style="color:#dc2626;">${esc(err.message || 'Could not load holiday requests.')}</p>`;
  }
}

async function submitMemberHolidayRequest(event, staff) {
  event.preventDefault();
  const start = document.getElementById('member-hol-start')?.value || '';
  const end = document.getElementById('member-hol-end')?.value || '';
  const note = (document.getElementById('member-hol-note')?.value || '').trim().slice(0, 500);
  if (!start || !end || end < start) {
    paintMemberHolidayMessage('Pick a start date and an end date on or after it.', false);
    return;
  }
  const button = event.submitter || event.target.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  const { error } = await db.from('holiday_requests').insert({
    owner_id: staff.owner_id,
    staff_id: staff.id,
    start_date: start,
    end_date: end,
    note,
    status: 'pending'
  });
  if (button) button.disabled = false;
  if (error) {
    paintMemberHolidayMessage(
      holidayRequestsNeedUpdate(error)
        ? 'Holiday requests need the database update. It has not been run yet.'
        : (error.message || 'Could not send the request.'),
      false
    );
    return;
  }
  try { await notifyHolidayRequest('submitted'); } catch (err) { /* no holiday sender yet */ }
  await loadMemberHolidayRequests(staff, 'Request sent. It is pending.');
}

async function cancelMemberHolidayRequest(id, staff) {
  const { data, error } = await db.from('holiday_requests')
    .update({ status: 'cancelled' })
    .eq('id', id)
    .eq('staff_id', staff.id)
    .eq('status', 'pending')
    .select('id');
  if (error) {
    paintMemberHolidayMessage(
      holidayRequestsNeedUpdate(error)
        ? 'Holiday requests need the database update. It has not been run yet.'
        : (error.message || 'Could not cancel the request.'),
      false
    );
    return;
  }
  if (!data || !data.length) {
    await loadMemberHolidayRequests(staff);
    paintMemberHolidayMessage('That request is no longer pending.', false);
    return;
  }
  await loadMemberHolidayRequests(staff, 'Request cancelled.');
}

async function loadMemberShifts() {
  const el = document.getElementById('member-shifts');
  if (!el) return;
  const { data, error } = await db.rpc('my_shifts');
  if (error || !data?.length) {
    el.innerHTML = '<p>No published timetable yet.</p>';
    return;
  }
  const weeks = [];
  data.forEach(row => {
    const key = String(row.week_start).slice(0, 10);
    let week = weeks.find(w => w.start === key);
    if (!week) {
      week = { start: key, shifts: [] };
      weeks.push(week);
    }
    if (row.date) week.shifts.push(row);
  });
  let html = '';
  weeks.forEach(week => {
    const start = parseLocalDate(week.start);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    html += `<div style="margin-bottom:1.5rem; padding:0.75rem; background:#f8fafc; border-radius:8px;">
      <strong>${formatDate(start)} – ${formatDate(end)}</strong>
      <table style="width:100%; margin-top:0.5rem; border-collapse:collapse;">`;
    for (let i = 0; i < 7; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const dateStr = toDateString(d);
      const dayShifts = week.shifts.filter(s => String(s.date).slice(0, 10) === dateStr && (s.start_time || s.end_time));
      const label = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
      const times = dayShifts.length
        ? dayShifts.map(s => `${(s.start_time || '').slice(0, 5)} – ${(s.end_time || '').slice(0, 5)}`).join('<br>')
        : 'Off';
      html += `<tr>
        <td style="padding:0.4rem 0; border-bottom:1px solid #e2e8f0;">${label}</td>
        <td style="padding:0.4rem 0; border-bottom:1px solid #e2e8f0; text-align:right;">${times}</td>
      </tr>`;
    }
    html += '</table></div>';
  });
  el.innerHTML = html;
}

async function loadMemberHours() {
  const el = document.getElementById('member-hours');
  if (!el) return;
  const { data, error } = await db.rpc('my_hours');
  if (error || !data?.length) {
    el.innerHTML = '<p>No hours recorded yet.</p>';
    return;
  }
  const now = new Date();
  const dates = [...new Set(data.map(c => toDateString(new Date(c.timestamp))))].sort().reverse();
  let html = '<table style="border-collapse:collapse; width:100%; background:white;"><thead><tr><th style="border:1px solid #e2e8f0; padding:0.4rem;">Date</th><th style="border:1px solid #e2e8f0; padding:0.4rem;">Hours</th></tr></thead><tbody>';
  let grand = 0;
  dates.forEach(date => {
    const figures = dayFigures(data, date, now);
    const shown = shownHours(figures.hours);
    if (!(shown > 0) && !figures.notOut) return;
    if (shown > 0) grand += shown;
    const label = figures.notOut ? 'Not out' : formatHours(shown);
    html += `<tr><td style="border:1px solid #e2e8f0; padding:0.4rem;">${parseLocalDate(date).toLocaleDateString('en-GB')}</td><td style="border:1px solid #e2e8f0; padding:0.4rem; text-align:center;">${label}</td></tr>`;
  });
  html += `<tr style="font-weight:600;"><td style="border:1px solid #e2e8f0; padding:0.4rem;">Total</td><td style="border:1px solid #e2e8f0; padding:0.4rem; text-align:center;">${formatHours(grand)}</td></tr></tbody></table>`;
  el.innerHTML = html;
}

async function submitStarterForm(e, staffId) {
  e.preventDefault();
  if (!(await appConfirm('Confirm all info is correct as this can\'t be undone. Submit now?'))) return;
  const agreedStart = document.getElementById('sf-start-date').value;
  const agreedRate = document.getElementById('sf-pay-rate').value;
  if (!agreedStart || !(parseFloat(agreedRate) > 0)) {
    return alert('Your manager needs to set your start date and pay rate before you can submit this form.');
  }
  const formData = {
    agreed_start_date: agreedStart,
    agreed_pay_rate: agreedRate,
    first_name: document.getElementById('sf-first').value.trim(),
    last_name: document.getElementById('sf-last').value.trim(),
    preferred_name: document.getElementById('sf-preferred').value.trim(),
    dob: document.getElementById('sf-dob').value,
    mobile: document.getElementById('sf-mobile').value.trim(),
    email: document.getElementById('sf-email').value.trim(),
    home_address: document.getElementById('sf-address').value.trim(),
    town: document.getElementById('sf-town').value.trim(),
    postcode: document.getElementById('sf-postcode').value.trim(),
    emergency_name: document.getElementById('sf-em-name').value.trim(),
    emergency_relationship: document.getElementById('sf-em-rel').value.trim(),
    emergency_phone: document.getElementById('sf-em-phone').value.trim(),
    bank_account_name: document.getElementById('sf-bank-name').value.trim(),
    bank_sort_code: document.getElementById('sf-sort').value.trim(),
    bank_account_number: document.getElementById('sf-acc').value.trim(),
    ni_number: document.getElementById('sf-ni').value.trim(),
    student_loan: document.getElementById('sf-student-loan').value,
    rtw_passport: document.getElementById('sf-rtw-passport').checked,
    rtw_share_code: document.getElementById('sf-rtw-share').checked,
    rtw_other: document.getElementById('sf-rtw-other').checked,
    share_code: document.getElementById('sf-share-code').value.trim(),
    days_available: document.getElementById('sf-days').value.trim(),
    other_job: document.getElementById('sf-other-job').value.trim(),
    hygiene_level2: document.getElementById('sf-hygiene-yes').checked,
    hygiene_will_complete: document.getElementById('sf-hygiene-no').checked,
    health_note: document.getElementById('sf-health').value.trim(),
    photos_consent: document.getElementById('sf-photos').checked,
    confirm_true: document.getElementById('sf-true').checked,
    confirm_contract: document.getElementById('sf-contract').checked,
    confirm_phones: document.getElementById('sf-phones').checked,
    signature_name: document.getElementById('sf-signature').value.trim(),
    signature_date: document.getElementById('sf-sig-date').value,
    previously_employed: document.getElementById('sf-prev-employed')?.value || '',
    has_p45: document.getElementById('sf-has-p45')?.value || '',
    p45_statement: document.getElementById('sf-p45-statement')?.value || '',
    p45_filename: document.getElementById('sf-p45-file')?.files[0]?.name || '',
    id_filename: document.getElementById('sf-id-file')?.files[0]?.name || ''
  };
  if (!formData.rtw_passport && !formData.rtw_share_code && !formData.rtw_other) {
    return alert('Please tick at least one right-to-work option');
  }
  if (!formData.hygiene_level2 && !formData.hygiene_will_complete) {
    return alert('Please tick one food hygiene option');
  }
  const updates = {
    name: `${formData.first_name} ${formData.last_name}`,
    dob: formData.dob || null,
    address: formData.home_address,
    phone: formData.mobile,
    email: formData.email,
    ni_number: formData.ni_number,
    emergency_contact: formData.emergency_name,
    emergency_phone: formData.emergency_phone,
    bank_account_name: formData.bank_account_name,
    bank_sort_code: formData.bank_sort_code,
    bank_account_number: formData.bank_account_number,
    hourly_rate: parseFloat(formData.agreed_pay_rate) || 0,
    starter_form_completed: true,
    starter_form_data: formData,
    starter_form_completed_at: new Date().toISOString()
  };
  const { data: ownerId, error } = await db.rpc('submit_starter_form', {
    p_staff_id: staffId,
    p_data: formData
  });
  if (error) {
    if (/submit_starter_form/i.test(error.message)) {
      return alert('The form could not be saved yet. Ask your manager to finish the setup, then submit again.');
    }
    return alert(error.message);
  }
  const uploads = [
    [document.getElementById('sf-p45-file')?.files[0], 'p45'],
    [document.getElementById('sf-id-file')?.files[0], 'photo_id']
  ];
  for (const [file, type] of uploads) {
    if (!file || !ownerId) continue;
    const path = `${ownerId}/${staffId}/${type}-${Date.now()}-${file.name}`;
    const { error: upErr } = await db.storage.from('documents').upload(path, file);
    if (upErr) {
      alert('Form saved, but the file could not be stored: ' + upErr.message);
      continue;
    }
    const attached = await db.rpc('attach_staff_document', {
      p_staff_id: staffId,
      p_type: type,
      p_path: path,
      p_file_name: file.name
    });
    if (attached.error) alert('Form saved, but the file was not linked: ' + attached.error.message);
  }
  alert('Form submitted and locked. Thank you!');
  showMemberPortal({ ...updates, id: staffId, name: updates.name });
}

function showPin() {
  document.getElementById('pin-section').style.display = 'block';
  document.getElementById('welcome-section').style.display = 'none';
  currentPin = '';
  currentStaff = null;
  updatePinDots();
}

async function login(e) {
  if (e) e.preventDefault();
  const emailEl = document.getElementById('email');
  const passwordEl = document.getElementById('password');
  const submitBtn = document.querySelector('#auth-form button[type="submit"], #auth-form button:not([type])');
  const email = emailEl?.value?.trim();
  const password = passwordEl?.value;

  if (!email || !password) {
    alert('Please enter both email and password');
    return;
  }
  if (!email.includes('@')) {
    alert("That doesn't look like an email. If you're trying to clock in, use the shop keypad.");
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.dataset.originalText = submitBtn.textContent;
    submitBtn.textContent = 'Signing in…';
  }

  try {
    const { data, error } = await db.auth.signInWithPassword({ email, password });
    if (error) {
      alert(error.message || 'Login failed');
      return;
    }
    currentUser = data.user;
    await openBusinessHome();
  } catch (err) {
    console.error('Login error:', err);
    alert('Login failed. Please check your connection and try again.');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = submitBtn.dataset.originalText || 'Log in';
    }
  }
}

async function signup() {
  const email = document.getElementById('signup-email')?.value?.trim() || document.getElementById('email')?.value?.trim();
  const password = document.getElementById('signup-password')?.value || document.getElementById('password')?.value;
  if (!email || !password) return alert('Enter email and password');
  if (password.length < 8) return alert('Password must be at least 8 characters');
  const { data, error } = await db.auth.signUp({ email, password });
  if (error) return alert(error.message);
  const modal = document.getElementById('signup-modal');
  if (modal) modal.style.display = 'none';
  if (data.session) {
    currentUser = data.user;
    await openBusinessHome();
    return;
  }
  alert('Account created. Check your email to confirm, then log in. Your 14-day trial starts when you first log in.');
}

function showSignup() {
  let modal = document.getElementById('signup-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'signup-modal';
    modal.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.5); z-index:200; display:flex; align-items:center; justify-content:center; padding:1rem;';
    modal.innerHTML = `
      <div style="background:white; border-radius:12px; padding:1.5rem; max-width:380px; width:100%;">
        <h3 style="margin:0 0 0.5rem; text-align:center;">Start your 14-day trial</h3>
        <p style="color:#64748b; font-size:0.9rem; text-align:center; margin:0 0 1rem;">Everything is included. No card needed. After 14 days, choose Essentials (£19.95 once) or Full (£9.95/month).</p>
        <input type="email" id="signup-email" placeholder="Email" style="width:100%; padding:0.6rem; margin-bottom:0.5rem; box-sizing:border-box;">
        <input type="password" id="signup-password" placeholder="Password (min 8 characters)" style="width:100%; padding:0.6rem; margin-bottom:0.75rem; box-sizing:border-box;">
        <button type="button" id="signup-submit" style="width:100%; margin-bottom:0.5rem;">Create account</button>
        <button type="button" id="signup-cancel" style="width:100%; background:transparent; color:#64748b;">Cancel</button>
      </div>
    `;
    document.body.appendChild(modal);
    document.getElementById('signup-submit').onclick = signup;
    document.getElementById('signup-cancel').onclick = () => { modal.style.display = 'none'; };
  }
  modal.style.display = 'flex';
}
window.showSignup = showSignup;

function showKioskLoginPanel() {
  const modal = document.getElementById('keypad-modal');
  if (!modal) return alert('Modal missing');
  modal.style.display = 'flex';
  modal.style.zIndex = '9999';
  document.getElementById('keypad-username').value = '';
  document.getElementById('keypad-password').value = '';
  document.getElementById('kiosk-login-status').textContent = '';
  document.getElementById('keypad-username').focus();
}
window.showKioskLoginPanel = showKioskLoginPanel;

function hideKioskLoginPanel() {
  document.getElementById('kiosk-login-panel').style.display = 'none';
}

window.keypadLogin = async function keypadLogin() {
  const username = document.getElementById('keypad-username').value.trim().toLowerCase();
  const password = document.getElementById('keypad-password').value;
  const status = document.getElementById('kiosk-login-status');
  if (!status) return;
  if (username.length < 6 || password.length < 6) {
    status.textContent = 'Username and password must be at least 6 characters';
    status.style.color = '#dc2626';
    return;
  }
  status.textContent = 'Checking…';
  status.style.color = '#64748b';
  try {
    const { data, error } = await db.rpc('keypad_login', {
      p_username: username,
      p_password: password
    });
    if (error) {
      status.textContent = 'Error: ' + error.message;
      status.style.color = '#dc2626';
      return;
    }
    if (!data) {
      status.textContent = 'Incorrect username or password';
      status.style.color = '#dc2626';
      return;
    }
    window._keypadOwnerId = data;
    currentUser = { id: data };
    localStorage.setItem('timerogue_keypad_owner', data);
    document.getElementById('keypad-modal').style.display = 'none';
    showKiosk();
    status.textContent = '';
  } catch (err) {
    status.textContent = 'Failed: ' + err.message;
    status.style.color = '#dc2626';
  }
}

async function forgotPassword() {
  const email = document.getElementById('email').value;
  if (!email) return alert('Enter your email first');
  const { error } = await db.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin
  });
  if (error) return alert(error.message);
  alert('Password reset email sent. Check your inbox.');
}

function handleKey(d) {
  if (d === 'C') currentPin = '';
  else if (d === '\u2713') { validatePin(); return; }
  else if (currentPin.length < 4) currentPin += d;
  updatePinDots();
}

async function validatePin() {
  if (currentPin.length !== 4) return;
  if (!window._keypadDeviceToken && !currentUser) return;
  let data;
  let error;
  if (window._keypadDeviceToken) {
    ({ data, error } = await db.rpc('keypad_device_verify_pin', {
      p_token: window._keypadDeviceToken,
      p_pin: currentPin
    }));
  } else {
    const ownerId = window._keypadOwnerId || currentUser.id;
    ({ data, error } = await db.rpc('keypad_verify_pin', {
      p_owner_id: ownerId,
      p_pin: currentPin
    }));
  }
  const staff = Array.isArray(data) ? data[0] : data;
  if (error || !staff) {
    if (dropRemovedKeypad(error)) return;
    showStatus(error?.message || 'Invalid PIN', 'error');
    currentPin = '';
    updatePinDots();
    return;
  }
  currentStaff = staff;
  document.getElementById('pin-section').style.display = 'none';
  document.getElementById('welcome-section').style.display = 'block';
  document.getElementById('welcome-message').textContent = `Welcome, ${staff.name}`;
  showActions();
}

async function showActions() {
  let last = null;
  if (window._keypadDeviceToken) {
    const { data, error } = await db.rpc('keypad_device_last_clock', {
      p_token: window._keypadDeviceToken,
      p_staff_id: currentStaff.id
    });
    if (error) {
      if (dropRemovedKeypad(error)) return;
      showStatus(error.message || 'Could not load the last clock', 'error');
      return;
    }
    if (data) last = { type: data };
  } else if (window._keypadOwnerId) {
    const { data } = await db.rpc('keypad_last_clock', {
      p_owner_id: window._keypadOwnerId,
      p_staff_id: currentStaff.id
    });
    if (data) last = { type: data };
  } else {
    showStatus('Refresh the page and open the shop keypad again.', 'error');
    return;
  }
  const buttons = document.getElementById('action-buttons');
  buttons.innerHTML = '';
  const actions = [
    { type: 'in', label: 'Clock In', cls: 'clock-in', show: !last || last.type === 'out' },
    { type: 'break_start', label: 'Start Break', cls: 'start-break', show: last && last.type === 'in' },
    { type: 'break_end', label: 'End Break', cls: 'end-break', show: last && last.type === 'break_start' },
    { type: 'out', label: 'Clock Out', cls: 'clock-out', show: last && (last.type === 'in' || last.type === 'break_end') }
  ];
  actions.filter(a => a.show).forEach(a => {
    const btn = document.createElement('button');
    btn.className = `action-btn ${a.cls}`;
    btn.textContent = a.label;
    btn.onclick = () => recordAction(a.type);
    buttons.appendChild(btn);
  });
}

function readTabletLocation() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition((pos) => {
      const coords = pos && pos.coords;
      if (!coords || typeof coords.latitude !== 'number' || typeof coords.longitude !== 'number') return resolve(null);
      resolve({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy });
    }, () => resolve(null), { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
  });
}

function geofenceIsOn(geo) {
  return !!(geo && geo.geofence_enabled && geo.geofence_lat != null && geo.geofence_lng != null);
}

async function clockLocationArgs(geo) {
  if (!geofenceIsOn(geo)) return { p_lat: null, p_lng: null, p_accuracy_m: null };
  showStatus('Checking location…');
  if (statusTimer) {
    clearTimeout(statusTimer);
    statusTimer = null;
  }
  const reading = await readTabletLocation();
  if (!reading) return { p_lat: null, p_lng: null, p_accuracy_m: null };
  return { p_lat: reading.lat, p_lng: reading.lng, p_accuracy_m: reading.accuracy };
}

async function recordAction(type) {
  const buttons = document.getElementById('action-buttons');
  if (buttons) buttons.innerHTML = '';
  showStatus('Recording…');
  let where = { p_lat: null, p_lng: null, p_accuracy_m: null };
  if (window._keypadDeviceToken) {
    if (type === 'in' || type === 'out') where = await clockLocationArgs(window._keypadGeo);
    const { error } = await db.rpc('keypad_device_clock', {
      p_token: window._keypadDeviceToken,
      p_staff_id: currentStaff.id,
      p_type: type,
      p_pin: currentPin,
      p_lat: where.p_lat,
      p_lng: where.p_lng,
      p_accuracy_m: where.p_accuracy_m
    });
    if (error) {
      if (dropRemovedKeypad(error)) return;
      showStatus(error.message || 'Error recording', 'error');
      showActions();
      return;
    }
  } else {
  const ownerId = window._keypadOwnerId || currentUser.id;
  if (type === 'in' || type === 'out') {
    const { data: allowed } = await db.rpc('keypad_can_clock', { p_owner_id: ownerId });
    if (allowed === false) {
      showStatus('Clock-in is locked. The site trial has ended or the plan does not include it.', 'error');
      showActions();
      return;
    }
    const { data: geo } = await db.rpc('keypad_geofence', { p_owner_id: ownerId });
    where = await clockLocationArgs(geo);
  }
  const { error } = await db.rpc('keypad_clock', {
    p_owner_id: ownerId,
    p_staff_id: currentStaff.id,
    p_type: type,
    p_pin: currentPin,
    p_lat: where.p_lat,
    p_lng: where.p_lng,
    p_accuracy_m: where.p_accuracy_m
  });
  if (error) {
    showStatus(error.message || 'Error recording', 'error');
    showActions();
    return;
  }
  }
  const labels = { in: 'Clocked in', out: 'Clocked out', break_start: 'Break started', break_end: 'Break ended' };
  showStatus(`${labels[type] || 'Recorded'} at ${formatHHMM(new Date())}, ${currentStaff.name}`);
  setTimeout(showPin, 2500);
}

let statusTimer = null;
function showStatus(msg, type = '') {
  const el = document.getElementById('status-message');
  if (!el) return;
  el.textContent = msg;
  el.className = `status ${type}`;
  if (statusTimer) clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { el.textContent = ''; }, 4000);
}

async function updateShopLogo() {
  if (window._keypadDeviceToken) {
    paintShopLogo(window._keypadDeviceLogo || null);
    return;
  }
  const ownerId = window._keypadOwnerId || currentUser?.id;
  if (!ownerId) return;
  const { data, error } = await db.rpc('keypad_logo', { p_owner_id: ownerId });
  paintShopLogo(error ? null : (data || null));
}

function paintShopLogo(logoUrl) {
  document.querySelectorAll('.shop-logo-placeholder').forEach(el => {
    if (logoUrl) {
      el.classList.add('has-logo');
      el.style.display = 'flex';
      el.innerHTML = `<img src="${logoUrl}" alt="">`;
    } else {
      el.classList.remove('has-logo');
      el.style.display = 'none';
      el.textContent = '';
    }
  });
}

async function applyClockStyle() {
  const el = document.getElementById('current-time');
  if (!el) return;
  const style = localStorage.getItem('clock_style') || 'plain';
  el.classList.remove('clock-flap', 'clock-neon', 'clock-plain');
  el.classList.add('clock-' + style);

  // Update the three static previews if present
  document.querySelectorAll('.clock-preview-item').forEach(p => {
    const s = p.dataset.style;
    if (s) {
      p.classList.remove('clock-flap', 'clock-neon', 'clock-plain');
      p.classList.add('clock-' + s);
    }
  });
}

function holidayDate(value) {
  if (!value) return null;
  const match = String(value).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function holidayYearWindow(yearStart, today) {
  const [mm, dd] = String(yearStart || '01-01').split('-').map(Number);
  const start = new Date(today.getFullYear(), (mm || 1) - 1, dd || 1);
  start.setHours(0, 0, 0, 0);
  if (start > today) start.setFullYear(start.getFullYear() - 1);
  const end = new Date(start);
  end.setFullYear(end.getFullYear() + 1);
  return { start, end };
}

function roundHoliday(n) {
  return Math.round(n * 10) / 10;
}

function formatHolidayDays(n) {
  if (n == null || Number.isNaN(Number(n))) return '—';
  const rounded = roundHoliday(Number(n));
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function hoursInWindow(entries, from, until) {
  const sorted = [...(entries || [])].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  let total = 0;
  let lastIn = null;
  sorted.forEach((entry) => {
    const ts = new Date(entry.timestamp);
    if (Number.isNaN(ts.getTime())) return;
    if (entry.type === 'in' || entry.type === 'break_end') lastIn = ts;
    else if ((entry.type === 'out' || entry.type === 'break_start') && lastIn) {
      const clipStart = lastIn < from ? from : lastIn;
      const clipEnd = ts > until ? until : ts;
      if (clipEnd > clipStart) total += (clipEnd - clipStart) / 3600000;
      lastIn = null;
    }
  });
  return total;
}

function weekdayCount(windowStart, windowEndExclusive, periodStart, periodEnd) {
  if (!windowStart || !windowEndExclusive || !periodStart || !periodEnd) return 0;
  const startMs = Math.max(windowStart.getTime(), periodStart.getTime());
  const endMs = Math.min(windowEndExclusive.getTime() - 86400000, periodEnd.getTime());
  if (endMs < startMs) return 0;
  const cursor = new Date(startMs);
  cursor.setHours(0, 0, 0, 0);
  const last = new Date(endMs);
  last.setHours(0, 0, 0, 0);
  let count = 0;
  while (cursor <= last) {
    const day = cursor.getDay();
    if (day !== 0 && day !== 6) count += 1;
    cursor.setDate(cursor.getDate() + 1);
  }
  return count;
}

const HOLIDAY_OPENING_HELP = 'Opening balance (days): extra days added to this employee\'s holiday for the current holiday year, for example missed sign-ins or days carried over. It is added to what they have earned so far. Holiday already taken is still taken off. Hours worked before they started signing in: multiply the hours by 0.1207, divide by 8, and enter the days.';
const HOLIDAY_LEFT_TIP = 'Left to book = earned so far + opening balance - holiday taken - holiday booked for later this holiday year.';
const HOLIDAY_OWED_DAYS_TIP = 'Holiday owed is the same without taking off booked days still to come, shown in days and as a £ estimate (excludes employer NI and pension).';
const HOLIDAY_PAY_NOTE = 'Holiday owed (£) is an estimate: days owed x hourly rate x average hours in a working day (from the last 12 weeks of clocks, or 8 hours if there is no history). It excludes employer National Insurance and pension.';
const HOLIDAY_ACCRUED_TIP = 'Days earned this holiday year, plus any opening balance. Hourly staff earn 12.07% of hours worked, counting 8 hours as one day. Salaried staff earn a share of the year\'s entitlement (5.6 × days worked per week, capped at 28). The figure in the cell is the total; the note underneath shows earned + opening.';
const HOLIDAY_BOOKED_TIP = 'Weekdays booked for later in this holiday year that have not been taken yet. These come off Left to book, but they still count in Holiday owed.';
const HOLIDAY_TAKEN_TIP = 'Weekdays of booked holiday in this holiday year that have already passed.';

let infoTipPop = null;
let infoTipOpenBtn = null;
let infoTipPinned = false;
let infoTipHideTimer = null;
let infoTipsBound = false;

function infoTip(label, text) {
  return `<span class="info-tip"><button type="button" class="info-tip-btn" aria-label="${esc('About ' + label)}" aria-expanded="false" data-info-tip="${esc(text)}">i</button></span>`;
}

function ensureInfoTipPop() {
  if (infoTipPop) return infoTipPop;
  infoTipPop = document.createElement('div');
  infoTipPop.id = 'info-tip-pop';
  infoTipPop.className = 'info-tip-pop';
  infoTipPop.setAttribute('role', 'tooltip');
  infoTipPop.hidden = true;
  infoTipPop.addEventListener('pointerenter', () => clearTimeout(infoTipHideTimer));
  infoTipPop.addEventListener('pointerleave', (event) => {
    if (event.pointerType && event.pointerType !== 'mouse') return;
    if (event.relatedTarget && infoTipOpenBtn && (event.relatedTarget === infoTipOpenBtn || infoTipOpenBtn.contains(event.relatedTarget))) return;
    scheduleInfoTipHide();
  });
  infoTipPop.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  document.body.appendChild(infoTipPop);
  return infoTipPop;
}

function placeInfoTip() {
  if (!infoTipPop || !infoTipOpenBtn) return;
  const rect = infoTipOpenBtn.getBoundingClientRect();
  const margin = 8;
  infoTipPop.style.maxWidth = Math.min(280, window.innerWidth - margin * 2) + 'px';
  infoTipPop.style.visibility = 'hidden';
  infoTipPop.hidden = false;
  const pop = infoTipPop.getBoundingClientRect();
  let left = rect.left;
  let top = rect.bottom + 6;
  if (left + pop.width > window.innerWidth - margin) left = window.innerWidth - margin - pop.width;
  if (left < margin) left = margin;
  if (top + pop.height > window.innerHeight - margin) top = rect.top - pop.height - 6;
  if (top < margin) top = margin;
  infoTipPop.style.left = left + 'px';
  infoTipPop.style.top = top + 'px';
  infoTipPop.style.visibility = 'visible';
}

function closeInfoTip() {
  clearTimeout(infoTipHideTimer);
  if (infoTipOpenBtn) {
    infoTipOpenBtn.setAttribute('aria-expanded', 'false');
    infoTipOpenBtn.removeAttribute('aria-describedby');
  }
  infoTipOpenBtn = null;
  infoTipPinned = false;
  if (infoTipPop) infoTipPop.hidden = true;
}

function scheduleInfoTipHide() {
  clearTimeout(infoTipHideTimer);
  infoTipHideTimer = setTimeout(() => {
    if (infoTipPop && infoTipPop.matches(':hover')) return;
    if (infoTipOpenBtn && infoTipOpenBtn.matches(':hover')) return;
    closeInfoTip();
  }, 180);
}

function openInfoTip(btn, pin) {
  clearTimeout(infoTipHideTimer);
  const pop = ensureInfoTipPop();
  if (infoTipOpenBtn && infoTipOpenBtn !== btn) {
    infoTipOpenBtn.setAttribute('aria-expanded', 'false');
    infoTipOpenBtn.removeAttribute('aria-describedby');
  }
  infoTipOpenBtn = btn;
  infoTipPinned = !!pin;
  pop.textContent = btn.getAttribute('data-info-tip') || '';
  btn.setAttribute('aria-expanded', 'true');
  btn.setAttribute('aria-describedby', 'info-tip-pop');
  placeInfoTip();
}

function bindInfoTips(root) {
  if (!root) return;
  ensureInfoTipPop();
  if (infoTipOpenBtn && !infoTipOpenBtn.isConnected) closeInfoTip();
  let skipTipClick = false;
  root.querySelectorAll('[data-info-tip]').forEach((btn) => {
    if (btn.dataset.infoBound) return;
    btn.dataset.infoBound = '1';
    let downX = 0;
    let downY = 0;
    btn.addEventListener('pointerdown', (event) => {
      event.stopPropagation();
      downX = event.clientX;
      downY = event.clientY;
    });
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (skipTipClick) { skipTipClick = false; return; }
      if (Math.abs(event.clientX - downX) > 8 || Math.abs(event.clientY - downY) > 8) return;
      const shown = infoTipOpenBtn === btn && infoTipPop && !infoTipPop.hidden;
      if (shown && infoTipPinned) closeInfoTip();
      else openInfoTip(btn, true);
    });
    btn.addEventListener('pointerenter', (event) => {
      if (event.pointerType && event.pointerType !== 'mouse') return;
      openInfoTip(btn, false);
    });
    btn.addEventListener('pointerleave', (event) => {
      if (event.pointerType && event.pointerType !== 'mouse') return;
      if (event.relatedTarget && infoTipPop && infoTipPop.contains(event.relatedTarget)) return;
      scheduleInfoTipHide();
    });
    btn.addEventListener('focus', () => {
      if (infoTipPinned && infoTipOpenBtn === btn) return;
      openInfoTip(btn, false);
    });
    btn.addEventListener('blur', () => scheduleInfoTipHide());
    btn.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') {
        closeInfoTip();
        return;
      }
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      skipTipClick = true;
      setTimeout(() => { skipTipClick = false; }, 0);
      const shown = infoTipOpenBtn === btn && infoTipPop && !infoTipPop.hidden;
      if (shown) closeInfoTip();
      else openInfoTip(btn, true);
    });
  });
  if (infoTipsBound) return;
  infoTipsBound = true;
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeInfoTip();
  });
  document.addEventListener('pointerdown', (event) => {
    if (!infoTipOpenBtn) return;
    const target = event.target;
    if (target && target.closest && (target.closest('.info-tip-btn') || target.closest('.info-tip-pop'))) return;
    closeInfoTip();
  });
  window.addEventListener('scroll', () => closeInfoTip(), true);
}

function bindHolidayRows(root, open, panelId) {
  if (!root || typeof open !== 'function') return;
  root.querySelectorAll('tr.holiday-staff-row').forEach((row) => {
    const id = row.getAttribute('data-staff');
    let downX = 0;
    let downY = 0;
    let dragged = false;
    let fromKey = false;
    row.addEventListener('pointerdown', (event) => {
      downX = event.clientX;
      downY = event.clientY;
      dragged = false;
    });
    row.addEventListener('pointermove', (event) => {
      if (Math.abs(event.clientX - downX) > 8 || Math.abs(event.clientY - downY) > 8) dragged = true;
    });
    const go = () => {
      const result = open(id);
      const scroll = () => {
        const panel = document.getElementById(panelId);
        if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
      if (result && typeof result.then === 'function') result.then(scroll, scroll);
      else scroll();
    };
    row.addEventListener('click', (event) => {
      if (fromKey) { fromKey = false; return; }
      if (dragged) return;
      if (event.target.closest('button, a, input, select, textarea, .info-tip, .info-tip-pop')) return;
      go();
    });
    row.addEventListener('keydown', (event) => {
      if (event.target !== row) return;
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      fromKey = true;
      setTimeout(() => { fromKey = false; }, 0);
      go();
    });
  });
}

function holidayHeaderCell(label) {
  const tips = {
    'Accrued (days)': HOLIDAY_ACCRUED_TIP,
    'Taken (days)': HOLIDAY_TAKEN_TIP,
    'Booked (not yet taken)': HOLIDAY_BOOKED_TIP,
    'Left to book': HOLIDAY_LEFT_TIP,
    'Holiday owed (days)': HOLIDAY_OWED_DAYS_TIP,
    'Holiday owed (£)': HOLIDAY_PAY_NOTE
  };
  const tip = tips[label];
  if (!tip) return esc(label);
  return `<span class="info-head">${esc(label)}${infoTip(label, tip)}</span>`;
}

function londonParts(date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date);
  const map = {};
  parts.forEach((part) => { map[part.type] = part.value; });
  return {
    y: Number(map.year),
    m: Number(map.month),
    d: Number(map.day),
    h: Number(map.hour),
    min: Number(map.minute),
    s: Number(map.second)
  };
}

function londonMidnight(y, m, d) {
  const guess = Date.UTC(y, m - 1, d, 0, 0, 0);
  const offsetAt = (ms) => {
    const z = londonParts(new Date(ms));
    return Date.UTC(z.y, z.m - 1, z.d, z.h, z.min, z.s) - ms;
  };
  let midnight = guess - offsetAt(guess);
  midnight = guess - offsetAt(midnight);
  return new Date(midnight);
}

function nextLondonMidnight(date) {
  const z = londonParts(date);
  const utc = new Date(Date.UTC(z.y, z.m - 1, z.d));
  utc.setUTCDate(utc.getUTCDate() + 1);
  return londonMidnight(utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate());
}

function holidayPayWindow(today) {
  const z = londonParts(today);
  const back = new Date(Date.UTC(z.y, z.m - 1, z.d));
  back.setUTCDate(back.getUTCDate() - 84);
  return {
    from: londonMidnight(back.getUTCFullYear(), back.getUTCMonth() + 1, back.getUTCDate()),
    until: today
  };
}

function holidayFetchFrom(year, today) {
  const payFrom = new Date(holidayPayWindow(today).from.getTime() - 36 * 3600000);
  const yearFrom = new Date(year.start.getTime() - 48 * 3600000);
  return payFrom < yearFrom ? payFrom : yearFrom;
}

function hoursByLondonDay(entries, from, until) {
  const sorted = [...(entries || [])].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  const days = {};
  let lastIn = null;
  sorted.forEach((entry) => {
    const ts = new Date(entry.timestamp);
    if (Number.isNaN(ts.getTime())) return;
    if (entry.type === 'in' || entry.type === 'break_end') {
      lastIn = ts;
      return;
    }
    if ((entry.type === 'out' || entry.type === 'break_start') && lastIn) {
      let cursor = lastIn < from ? from : lastIn;
      const end = ts > until ? until : ts;
      while (cursor < end) {
        const boundary = nextLondonMidnight(cursor);
        const sliceEnd = boundary < end ? boundary : end;
        const hours = (sliceEnd - cursor) / 3600000;
        if (hours > 0) {
          const key = londonParts(cursor);
          const ymd = String(key.y) + '-' + String(key.m).padStart(2, '0') + '-' + String(key.d).padStart(2, '0');
          days[ymd] = (days[ymd] || 0) + hours;
        }
        if (sliceEnd <= cursor) break;
        cursor = sliceEnd;
      }
      lastIn = null;
    }
  });
  return days;
}

function averageDailyHours(clocks, today) {
  const window = holidayPayWindow(today);
  const days = hoursByLondonDay(clocks, window.from, window.until);
  const worked = Object.values(days).filter((hours) => hours > 0);
  if (!worked.length) return 8;
  const total = worked.reduce((sum, hours) => sum + hours, 0);
  return total / worked.length;
}

function holidayOpeningSave(loadedDays, loadedDate, rawValue) {
  const next = rawValue === '' || rawValue == null ? 0 : Number(rawValue);
  if (!Number.isFinite(next)) return { error: 'Opening balance must be a number of days.' };
  const prev = loadedDays === '' || loadedDays == null ? 0 : Number(loadedDays);
  const prevDays = Number.isFinite(prev) ? prev : 0;
  if (next === prevDays) return { days: next, date: loadedDate || null };
  if (next === 0) return { days: 0, date: null };
  return { days: next, date: toDateString(new Date()) };
}

function validHolidayYearStart(value) {
  const match = /^(\d{2})-(\d{2})$/.exec(value || '');
  if (!match) return false;
  const month = Number(match[1]);
  const day = Number(match[2]);
  if (month < 1 || month > 12) return false;
  const probe = new Date(Date.UTC(2023, month - 1, day));
  return probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
}

function holidayBalance(staff, clocks, yearStart, today, rateHistory) {
  const year = holidayYearWindow(yearStart, today);
  const asAt = holidayDate(staff.holiday_opening_date);
  const storedOpening = Number(staff.holiday_opening_days);
  const storedOpeningDays = Number.isFinite(storedOpening) ? storedOpening : 0;
  // holiday_opening_date only says which holiday year an opening balance belongs to.
  // It does not reset accrual or hide holiday already taken. There is no archived-style
  // as-at date: older rows with a blank date still count for this year.
  let openingDays = 0;
  let openingExpired = false;
  const inThisYear = !asAt || (asAt >= year.start && asAt < year.end);
  if (!inThisYear) {
    openingDays = 0;
    openingExpired = !!(asAt && asAt < year.start);
  } else {
    openingDays = storedOpeningDays;
  }
  const typeRaw = String(staff.worker_type || '').trim();
  const hourly = typeRaw === 'hourly' || typeRaw === 'irregular';
  const salaried = typeRaw === 'salaried';
  const typeLabel = hourly ? (typeRaw === 'irregular' ? 'Irregular' : 'Hourly') : (salaried ? 'Salaried' : 'Not set');
  const storedWeek = Number(staff.holiday_days_per_week);
  const daysPerWeek = Number.isFinite(storedWeek) ? Math.min(7, Math.max(0, storedWeek)) : 5;
  const started = holidayDate(staff.starter_form_data && staff.starter_form_data.agreed_start_date);
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const hoursUntil = today < year.end ? today : year.end;
  let accrualFrom = new Date(year.start);
  if (salaried && started && started > accrualFrom) accrualFrom = new Date(started);
  const hoursFrom = hourly ? new Date(year.start) : accrualFrom;
  const hours = hoursInWindow(clocks, hoursFrom, hoursUntil);
  let entitlement = null;
  let accrued = null;
  if (hourly) {
    accrued = roundHoliday(hours * 0.1207 / 8);
  } else if (salaried) {
    entitlement = roundHoliday(Math.min(28, 5.6 * daysPerWeek));
    const elapsedEnd = today < year.end ? today : year.end;
    const elapsed = Math.max(0, elapsedEnd - accrualFrom);
    const yearMs = year.end - year.start;
    accrued = yearMs > 0 && elapsed > 0 ? roundHoliday(entitlement * (elapsed / yearMs)) : 0;
    if (accrued > entitlement) accrued = entitlement;
  }
  let taken = 0;
  let upcoming = 0;
  (staff.holiday_booked || []).forEach((period) => {
    const periodStart = holidayDate(period.start);
    const periodEnd = holidayDate(period.end);
    if (!periodStart || !periodEnd) return;
    taken += weekdayCount(year.start, todayStart, periodStart, periodEnd);
    upcoming += weekdayCount(todayStart, year.end, periodStart, periodEnd);
  });
  const accruedDays = accrued == null ? 0 : accrued;
  const owedDays = roundHoliday(openingDays + accruedDays - taken);
  const remaining = roundHoliday(openingDays + accruedDays - taken - upcoming);
  const fallbackRate = parseFloat(staff.hourly_rate) || 0;
  const hourlyRate = rateForDay(rateHistory || null, staff.id, toDateString(today), fallbackRate);
  const dayHours = averageDailyHours(clocks, today);
  const owedPay = hourlyRate > 0 ? Math.round(owedDays * hourlyRate * dayHours * 100) / 100 : null;
  return {
    typeLabel,
    hourly,
    salaried,
    hours: roundHoliday(hours),
    entitlement,
    accrued,
    taken,
    upcoming,
    remaining,
    owedDays,
    owedPay,
    opening: storedOpeningDays,
    openingDays,
    openingExpired,
    daysPerWeek
  };
}

function holidayAccruedHtml(balance) {
  if (balance.accrued == null) return 'Not set';
  const total = roundHoliday((balance.accrued || 0) + (balance.openingDays || 0));
  let html = formatHolidayDays(total);
  if (balance.openingDays) {
    html += `<div style="font-size:0.75rem; color:#64748b;">${formatHolidayDays(balance.accrued)} earned + ${formatHolidayDays(balance.openingDays)} opening</div>`;
  }
  if (balance.entitlement != null) {
    html += `<div style="font-size:0.75rem; color:#64748b;">entitlement ${formatHolidayDays(balance.entitlement)} days</div>`;
  }
  return html;
}

function holidayAccruedPlain(balance) {
  if (balance.accrued == null) return 'Not set';
  const total = formatHolidayDays(roundHoliday((balance.accrued || 0) + (balance.openingDays || 0)));
  if (!balance.openingDays) return total;
  return total + ' (' + formatHolidayDays(balance.accrued) + ' earned + ' + formatHolidayDays(balance.openingDays) + ' opening)';
}

function holidayMoneyText(balance) {
  if (balance.owedPay == null) return '—';
  return '£' + formatPay(balance.owedPay);
}

let holidayCsvModel = null;

function holidayFiguresBlock(entries) {
  const th = 'padding:0.5rem; border-bottom:1px solid #e2e8f0;';
  const td = 'padding:0.5rem; text-align:center; border-bottom:1px solid #f1f5f9;';
  const headers = ['Name', 'Type', 'Hours worked', 'Accrued (days)', 'Taken (days)', 'Booked (not yet taken)', 'Left to book', 'Holiday owed (days)', 'Holiday owed (£)'];
  let owedDaysSum = 0;
  let owedPaySum = 0;
  let anyPay = false;
  const csv = [];
  let body = '';
  (entries || []).forEach((entry) => {
    const balance = entry.balance;
    const over = balance.taken + balance.upcoming > balance.openingDays + (balance.accrued || 0);
    const red = over ? 'color:#dc2626; font-weight:600;' : '';
    const money = holidayMoneyText(balance);
    owedDaysSum += Number(balance.owedDays) || 0;
    if (balance.owedPay != null) {
      owedPaySum += balance.owedPay;
      anyPay = true;
    }
    body += `<tr${entry.staffId ? ` class="holiday-staff-row" tabindex="0" data-staff="${esc(entry.staffId)}" aria-label="${esc('Holiday details for ' + entry.name)}"` : ''}>
      <td style="padding:0.5rem; text-align:left; border-bottom:1px solid #f1f5f9;">${esc(entry.name)}</td>
      <td style="${td}">${esc(balance.typeLabel)}</td>
      <td style="${td}">${formatHolidayDays(balance.hours)}</td>
      <td style="${td}">${holidayAccruedHtml(balance)}</td>
      <td style="${td}">${formatHolidayDays(balance.taken)}</td>
      <td style="${td} ${red}">${formatHolidayDays(balance.upcoming)}</td>
      <td style="${td} ${red}">${formatHolidayDays(balance.remaining)}</td>
      <td style="${td}">${formatHolidayDays(balance.owedDays)}</td>
      <td style="${td}">${esc(money)}</td>
    </tr>`;
    csv.push([
      entry.name,
      balance.typeLabel,
      formatHolidayDays(balance.hours),
      holidayAccruedPlain(balance),
      formatHolidayDays(balance.taken),
      formatHolidayDays(balance.upcoming),
      formatHolidayDays(balance.remaining),
      formatHolidayDays(balance.owedDays),
      money
    ]);
  });
  owedDaysSum = roundHoliday(owedDaysSum);
  owedPaySum = Math.round(owedPaySum * 100) / 100;
  const payTotal = anyPay ? '£' + formatPay(owedPaySum) : '—';
  if (entries && entries.length) {
    body += `<tr style="font-weight:700;">
      <td style="padding:0.5rem; text-align:left;">Total</td>
      <td></td><td></td><td></td><td></td><td></td><td></td>
      <td style="${td}">${formatHolidayDays(owedDaysSum)}</td>
      <td style="${td}">${esc(payTotal)}</td>
    </tr>`;
    csv.push(['Total', '', '', '', '', '', '', formatHolidayDays(owedDaysSum), payTotal]);
  } else {
    body = '<tr><td colspan="9" style="padding:0.5rem; color:#64748b;">No employees.</td></tr>';
  }
  holidayCsvModel = csv;
  return `
    <div style="margin:0.75rem 0;"><button type="button" onclick="exportHolidayCsv()">Export CSV</button></div>
    <div style="overflow-x:auto;"><table style="width:100%; min-width:980px; border-collapse:collapse; background:white;">
      <thead><tr style="background:#f8fafc;">
        ${headers.map((label, index) => {
          const inner = holidayHeaderCell(label);
          const hasTip = inner.indexOf('info-tip') !== -1;
          const align = index === 0 ? 'text-align:left;' : '';
          const corner = hasTip ? 'padding-right:1.35rem;' : '';
          return `<th${hasTip ? ' class="info-th"' : ''} style="${th} ${align} ${corner}">${inner}</th>`;
        }).join('')}
      </tr></thead>
      <tbody>${body}</tbody>
    </table></div>`;
}

function exportHolidayCsv() {
  if (!holidayCsvModel) return;
  const headers = ['Name', 'Type', 'Hours worked', 'Accrued (days)', 'Taken (days)', 'Booked (not yet taken)', 'Left to book', 'Holiday owed (days)', 'Holiday owed (£)'];
  const lines = [headers.map(csvField).join(',')];
  holidayCsvModel.forEach((row) => lines.push(row.map(csvField).join(',')));
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'holiday-owed.csv';
  a.click();
}
window.exportHolidayCsv = exportHolidayCsv;

function documentStoragePath(value) {
  if (!value) return '';
  const raw = String(value).split('?')[0];
  const markers = ['/object/public/documents/', '/object/sign/documents/', '/documents/'];
  for (const marker of markers) {
    const at = raw.indexOf(marker);
    if (at >= 0) {
      const path = raw.slice(at + marker.length);
      try { return decodeURIComponent(path); } catch (err) { return path; }
    }
  }
  return raw.replace(/^\/+/, '');
}

function staffPhotoPath(value) {
  if (!value) return '';
  const raw = String(value).split('?')[0];
  const markers = ['/object/public/photos/', '/object/sign/photos/', '/object/authenticated/photos/'];
  for (const marker of markers) {
    const at = raw.indexOf(marker);
    if (at >= 0) {
      const path = raw.slice(at + marker.length);
      try { return decodeURIComponent(path); } catch (err) { return path; }
    }
  }
  if (/^https?:\/\//i.test(raw)) return '';
  return raw.replace(/^\/+/, '');
}

async function staffPhotoSrc(value) {
  const path = staffPhotoPath(value);
  if (!path) return '';
  const { data } = await db.storage.from('photos').createSignedUrl(path, 60 * 60);
  return data?.signedUrl || '';
}

function formatStamp(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${String(d.getFullYear()).slice(-2)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

let holidayRequestFlash = '';
let holidayRequestFlashOk = true;
let holidayDecisionBusy = false;

async function decideHolidayRequest(id, decision) {
  const { data, error } = await db.rpc('decide_holiday_request', { p_id: id, p_decision: decision });
  if (error) return { error };
  try { await notifyHolidayRequest(decision); } catch (err) { /* no holiday sender yet */ }
  let payload = data || {};
  if (typeof data === 'string') {
    try { payload = JSON.parse(data); } catch (err) { payload = {}; }
  }
  if (decision === 'approved' && payload.already_booked) {
    return { message: 'Those dates were already booked. The request is approved.' };
  }
  if (decision === 'approved') return { message: 'Request approved. The dates are booked.' };
  return { message: 'Request rejected. No booked period was added.' };
}

async function decideOwnerHolidayRequest(id, decision) {
  if (holidayDecisionBusy) return;
  holidayDecisionBusy = true;
  try {
    const result = await decideHolidayRequest(id, decision);
    if (result.error) {
      holidayRequestFlashOk = false;
      holidayRequestFlash = holidayRequestsNeedUpdate(result.error)
        ? 'Holiday requests need the database update. It has not been run yet.'
        : (result.error.message || 'Could not update the request.');
    } else {
      holidayRequestFlashOk = true;
      holidayRequestFlash = result.message;
    }
    await loadHoliday();
  } finally {
    holidayDecisionBusy = false;
  }
}

async function loadHoliday() {
  const tab = document.getElementById('holiday-tab');
  if (!tab) return;
  const { data: profile } = await db.from('profiles').select('holiday_year_start').eq('id', currentUser.id).maybeSingle();
  const yearStart = profile?.holiday_year_start || '01-01';
  const today = new Date();
  const year = holidayYearWindow(yearStart, today);
  const { data: staff } = await db.from('staff').select('*').eq('owner_id', currentUser.id).eq('archived', false).order('name');
  const ids = (staff || []).map((s) => s.id);
  const clocksByStaff = {};
  const fetchFrom = holidayFetchFrom(year, today).toISOString();
  const rateQuery = await db.from('pay_rates').select('staff_id, hourly_rate, effective_from').eq('owner_id', currentUser.id);
  const rateHistory = rateQuery.error ? null : (rateQuery.data || []);
  if (ids.length) {
    const { data: clocks } = await db.from('clocks').select('staff_id, timestamp, type').in('staff_id', ids).gte('timestamp', fetchFrom).order('timestamp');
    (clocks || []).forEach((clock) => {
      if (!clocksByStaff[clock.staff_id]) clocksByStaff[clock.staff_id] = [];
      clocksByStaff[clock.staff_id].push(clock);
    });
  }
  const holidayNames = {};
  (staff || []).forEach((person) => { holidayNames[person.id] = person.name; });
  const requestQuery = await db.from('holiday_requests')
    .select('id, staff_id, start_date, end_date, note, status, created_at, decided_at')
    .eq('owner_id', currentUser.id)
    .order('created_at', { ascending: false });
  const requestBlock = holidayRequestBlock(requestQuery, {
    mode: 'owner',
    nameFor: (id) => holidayNames[id] || 'Employee',
    flash: holidayRequestFlash,
    flashOk: holidayRequestFlashOk
  });
  holidayRequestFlash = '';
  let html = `<h3>Holiday</h3>
    ${requestBlock}
    ${holidayFiguresBlock((staff || []).map((s) => {
      const balance = holidayBalance(s, clocksByStaff[s.id] || [], yearStart, today, rateHistory);
      return { name: s.name, balance, staffId: s.id };
    }))}
    <div id="holiday-detail" style="margin-top:1.5rem;"></div>`;
  tab.innerHTML = html;
  bindInfoTips(tab);
  bindHolidayRows(tab, openHolidayDetail, 'holiday-detail');
  bindHolidayRequestActions(tab, {
    onDecide: (id, choice) => decideOwnerHolidayRequest(id, choice)
  });
  const holidayFlash = document.getElementById('holiday-request-flash');
  if (holidayFlash) setTimeout(() => { if (holidayFlash.isConnected) holidayFlash.remove(); }, 6000);
}

async function openHolidayDetail(staffId) {
  const { data: s } = await db.from('staff').select('*').eq('id', staffId).eq('owner_id', currentUser.id).single();
  if (!s) return;
  const { data: profile } = await db.from('profiles').select('holiday_year_start').eq('id', currentUser.id).maybeSingle();
  const yearStart = profile?.holiday_year_start || '01-01';
  const today = new Date();
  const year = holidayYearWindow(yearStart, today);
  const fetchFrom = holidayFetchFrom(year, today).toISOString();
  const { data: clocks } = await db.from('clocks').select('timestamp, type').eq('staff_id', staffId).gte('timestamp', fetchFrom).order('timestamp');
  const rateQuery = await db.from('pay_rates').select('staff_id, hourly_rate, effective_from').eq('owner_id', currentUser.id);
  const balance = holidayBalance(s, clocks || [], yearStart, today, rateQuery.error ? null : (rateQuery.data || []));
  const periods = s.holiday_booked || [];
  const loadedDate = s.holiday_opening_date ? String(s.holiday_opening_date).slice(0, 10) : '';
  const box = document.getElementById('holiday-detail');
  if (!box) return;
  box.innerHTML = `
    <h4 style="margin-bottom:0.25rem;">${esc(s.name)}</h4>
    <p style="color:#64748b; font-size:0.9rem; margin-top:0;">Left to book ${formatHolidayDays(balance.remaining)} days. Holiday owed ${formatHolidayDays(balance.owedDays)} days. ${balance.entitlement != null ? `Entitlement ${formatHolidayDays(balance.entitlement)} days this holiday year.` : ''} Staff cannot see this.</p>
    ${balance.openingExpired && balance.opening ? '<p style="color:#b45309; font-size:0.9rem;">The opening balance you entered was for a previous holiday year, so it is not counted. Enter a new one if days carry over.</p>' : ''}
    <div style="display:flex; flex-wrap:wrap; gap:0.75rem; align-items:end; margin:0.75rem 0 1rem;">
      <div><span class="info-field-label">Opening balance (days) ${infoTip('Opening balance', HOLIDAY_OPENING_HELP)}</span><br><input type="number" step="0.1" id="hol-open-days-${s.id}" data-loaded="${esc(balance.opening)}" data-date="${esc(loadedDate)}" value="${esc(balance.opening)}" style="padding:0.3rem; width:120px;"></div>
      <label>Days worked per week<br><input type="number" min="0" max="7" step="0.5" id="hol-days-week-${s.id}" value="${balance.daysPerWeek}" style="padding:0.3rem; width:80px;"></label>
      <button type="button" onclick="saveHolidaySettings('${s.id}')">Save holiday balance</button>
    </div>
    <h4 style="margin-bottom:0.35rem;">Booked periods</h4>
    <div>${periods.map((p, i) => `<div>${esc(p.start)} → ${esc(p.end)} <button type="button" onclick="removeHolidayPeriod('${s.id}',${i})" style="font-size:0.75rem;">Remove</button></div>`).join('') || '<span style="color:#94a3b8;">None booked</span>'}</div>
    <div style="margin-top:0.5rem; display:flex; gap:0.4rem; flex-wrap:wrap; align-items:center;">
      <input type="date" id="hol-start-${s.id}" style="padding:0.3rem;">
      <input type="date" id="hol-end-${s.id}" style="padding:0.3rem;">
      <button type="button" onclick="addHolidayPeriod('${s.id}')">Add booked period</button>
    </div>
  `;
  bindInfoTips(box);
}
window.openHolidayDetail = openHolidayDetail;

async function saveHolidaySettings(staffId) {
  const openingInput = document.getElementById('hol-open-days-' + staffId);
  const openingRaw = openingInput?.value ?? '';
  const weekRaw = document.getElementById('hol-days-week-' + staffId)?.value ?? '';
  const openingSaved = holidayOpeningSave(openingInput?.dataset.loaded, openingInput?.dataset.date, openingRaw);
  const week = weekRaw === '' ? 5 : Number(weekRaw);
  if (openingSaved.error) return alert(openingSaved.error);
  if (!Number.isFinite(week) || week < 0 || week > 7) return alert('Days worked per week must be between 0 and 7.');
  const { error } = await db.from('staff').update({
    holiday_opening_days: openingSaved.days,
    holiday_opening_date: openingSaved.date,
    holiday_days_per_week: week
  }).eq('id', staffId).eq('owner_id', currentUser.id);
  if (error) {
    if (/column|schema cache|holiday_opening|holiday_days_per_week/i.test(error.message || '')) {
      return alert('The holiday database update still needs to be run before opening balances can be saved.');
    }
    return alert(error.message);
  }
  await loadHoliday();
  openHolidayDetail(staffId);
}
window.saveHolidaySettings = saveHolidaySettings;

async function addHolidayPeriod(staffId) {
  const start = document.getElementById('hol-start-' + staffId).value;
  const end = document.getElementById('hol-end-' + staffId).value;
  if (!start || !end || end < start) return alert('Pick a start and end date');
  const { data: s } = await db.from('staff').select('holiday_booked').eq('id', staffId).eq('owner_id', currentUser.id).single();
  const periods = [...(s.holiday_booked || []), { start, end }];
  await db.from('staff').update({ holiday_booked: periods }).eq('id', staffId).eq('owner_id', currentUser.id);
  await loadHoliday();
  openHolidayDetail(staffId);
}
async function removeHolidayPeriod(staffId, index) {
  const { data: s } = await db.from('staff').select('holiday_booked').eq('id', staffId).eq('owner_id', currentUser.id).single();
  const periods = (s.holiday_booked || []).filter((_, i) => i !== index);
  await db.from('staff').update({ holiday_booked: periods }).eq('id', staffId).eq('owner_id', currentUser.id);
  await loadHoliday();
  openHolidayDetail(staffId);
}
window.addHolidayPeriod = addHolidayPeriod;
window.removeHolidayPeriod = removeHolidayPeriod;

function safeFileName(name) {
  const base = String(name || 'file').split(/[/\\]/).pop();
  const cleaned = base.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
  return cleaned || 'file';
}

function docTypeLabel(type) {
  const labels = {
    contract: 'Contract',
    written_statement: 'Written statement',
    other: 'Other',
    right_to_work: 'Right to Work',
    handbook: 'Handbook',
    policy: 'Policy',
    written_statement_template: 'Written statement template',
    p45: 'P45',
    photo_id: 'Photo ID'
  };
  return labels[String(type || '').trim().toLowerCase()] || type || 'Document';
}

function profileDocumentsHtml(docs, options) {
  if (!docs || !docs.length) return '<p style="color:#94a3b8;">No documents</p>';
  const allowUnshare = !!(options && options.allowUnshare);
  return docs.map((doc) => {
    const name = doc.title || doc.file_name || docTypeLabel(doc.type);
    let status = 'On file only';
    if (doc.shared_with_staff) {
      const shared = doc.shared_at ? `Shared ${formatStamp(doc.shared_at)}` : 'Shared';
      const opened = doc.first_opened_at ? `Opened ${formatStamp(doc.first_opened_at)}` : 'Not opened yet';
      status = `${shared} · ${opened}`;
    }
    const unshare = allowUnshare && doc.shared_with_staff
      ? ` <button type="button" data-unshare-doc="${esc(doc.id)}" style="font-size:0.8rem;">Unshare</button>`
      : '';
    return `<div style="margin:0.45rem 0;">
      <button type="button" data-doc-open="${esc(doc.file_url || '')}" style="background:transparent; color:#2563eb; border:none; padding:0; text-align:left;">${esc(name)}</button>
      <span style="color:#64748b; font-size:0.85rem;"> · ${esc(docTypeLabel(doc.type))} · ${esc(status)}</span>${unshare}
    </div>`;
  }).join('');
}

function bindDocumentOpenButtons(root) {
  if (!root) return;
  root.querySelectorAll('[data-doc-open]').forEach((btn) => {
    btn.onclick = () => {
      const popup = prepareDocumentWindow();
      finishDocumentOpen(popup, btn.getAttribute('data-doc-open'), btn.textContent, btn);
    };
  });
}

const DOCUMENT_EMAIL_NOTICE_ENABLED = false;
window.DOCUMENT_EMAIL_NOTICE_ENABLED = DOCUMENT_EMAIL_NOTICE_ENABLED;

function documentEmailField(id, dataAttr) {
  if (!DOCUMENT_EMAIL_NOTICE_ENABLED) return '';
  const attr = dataAttr ? ` ${dataAttr}` : '';
  const fieldId = id ? ` id="${id}"` : '';
  return `<label style="display:block; margin-top:0.5rem; font-size:0.9rem;"><input type="checkbox"${fieldId}${attr}> Also email a notice</label>`;
}

function emailNoticeFailure(message) {
  const msg = String(message || '');
  if (!DOCUMENT_EMAIL_NOTICE_ENABLED || /unknown action/i.test(msg)) {
    return " The document is shared. Email notices aren't switched on yet.";
  }
  return ' The document is shared, but the email was not sent.';
}

async function discardUploadedDocument(path) {
  try {
    await db.storage.from('documents').remove([path]);
  } catch (err) { /* the save error is the one to show */ }
}

async function emailDocumentNotice(staffIds, title, kind, documentId) {
  if (!DOCUMENT_EMAIL_NOTICE_ENABLED) return emailNoticeFailure('Unknown action');
  const ids = staffIds || [];
  const failures = [];
  for (const staffId of ids) {
    try {
      await sendEmail({
        action: 'document-shared',
        staff_id: staffId,
        title: title || 'A document',
        kind: kind || 'personal',
        document_id: documentId
      });
    } catch (err) {
      failures.push(err.message || 'Email failed');
    }
  }
  if (!failures.length) return ' Email sent.';
  return emailNoticeFailure(failures[0]);
}

async function submitSharedStaffDocument(input) {
  const type = String(input.type || '').trim().toLowerCase();
  if (!['contract', 'written_statement', 'other'].includes(type)) return { error: 'That type cannot be shared' };
  if (!input.file) return { error: 'Choose a file' };
  const ok = await appConfirm(`Share ${input.file.name} with ${input.staffName}? Only they will see it.`);
  if (!ok) return { cancelled: true };
  const path = `${input.ownerId}/${input.staffId}/${type}-${Date.now()}-${safeFileName(input.file.name)}`;
  const up = await db.storage.from('documents').upload(path, input.file);
  if (up.error) return { error: up.error.message || 'Could not store the file' };
  const saved = await db.from('documents').insert({
    owner_id: input.ownerId,
    staff_id: input.staffId,
    type,
    file_url: path,
    file_name: input.file.name,
    title: input.title || null,
    shared_with_staff: true,
    shared_at: new Date().toISOString(),
    shared_by: input.sharedBy || null
  }).select('id').single();
  if (saved.error) {
    await discardUploadedDocument(path);
    return { error: saved.error.message || 'Could not save the document' };
  }
  let extra = '';
  if (DOCUMENT_EMAIL_NOTICE_ENABLED && input.emailNotice) extra = await emailDocumentNotice([input.staffId], input.title || input.file.name, 'personal', saved.data.id);
  return { ok: true, message: `Shared with ${input.staffName}.` + extra };
}

async function unshareStaffDocument(docId, staffId) {
  if (!(await appConfirm('Stop sharing this document? It stays on file. They will no longer see it in the portal.'))) return;
  const saved = await db.from('documents').update({ shared_with_staff: false }).eq('id', docId).eq('staff_id', staffId).eq('owner_id', currentUser.id);
  if (saved.error) return alert(saved.error.message);
  openEmployeeProfile(staffId);
}

async function submitPrivateStaffDocument(input) {
  if (!input.file) return { error: 'Choose a file' };
  const type = String(input.type || 'other').trim().toLowerCase();
  const path = `${input.ownerId}/${input.staffId}/${type}-${Date.now()}-${safeFileName(input.file.name)}`;
  const up = await db.storage.from('documents').upload(path, input.file);
  if (up.error) return { error: up.error.message || 'Could not store the file' };
  const saved = await db.from('documents').insert({
    owner_id: input.ownerId,
    staff_id: input.staffId,
    type,
    file_url: path,
    file_name: input.file.name
  });
  if (saved.error) {
    await discardUploadedDocument(path);
    return { error: saved.error.message || 'Could not save the document' };
  }
  return { ok: true, message: 'Kept on file. It is not in the employee portal.' };
}
window.submitSharedStaffDocument = submitSharedStaffDocument;
window.submitPrivateStaffDocument = submitPrivateStaffDocument;

async function loadStatutory() {
  const tab = document.getElementById('statutory-tab');
  if (!tab) return;
  const { data: staff, error } = await db.from('staff').select('id, name, archived').eq('owner_id', currentUser.id).order('name');
  if (error) {
    tab.innerHTML = `<p style="color:#dc2626;">${esc(error.message || 'Could not load staff')}</p>`;
    return;
  }
  await renderTeamDocuments(tab, {
    ownerId: currentUser.id,
    staff: staff || [],
    canArchive: true,
    canUnshare: true,
    canDelete: true,
    reload: loadStatutory
  });
}

async function renderTeamDocuments(host, options) {
  if (!host) return;
  const ownerId = options.ownerId;
  const staff = options.staff || [];
  const active = staff.filter((person) => !person.archived);
  const names = {};
  staff.forEach((person) => { names[person.id] = person.name; });
  const docs = await db.from('team_documents').select('*').eq('owner_id', ownerId).order('uploaded_at', { ascending: false });
  const receipts = await db.from('team_document_receipts').select('team_document_id, staff_id, shared_at, first_opened_at').eq('owner_id', ownerId);
  if (docs.error || receipts.error) {
    const messages = [docs.error, receipts.error].filter(Boolean).map((err) => err.message || 'Could not load documents');
    host.innerHTML = `<h3>Team documents</h3>${messages.map((msg) => `<p style="color:#b45309;">${esc(msg)}</p>`).join('')}`;
    return;
  }
  const byDoc = {};
  (receipts.data || []).forEach((row) => {
    if (!byDoc[row.team_document_id]) byDoc[row.team_document_id] = [];
    byDoc[row.team_document_id].push(row);
  });
  const rows = docs.data || [];
  const ordered = rows.filter((doc) => !doc.archived_at).concat(rows.filter((doc) => doc.archived_at));
  host.innerHTML = `
    <h3>Team documents</h3>
    <p style="color:#64748b; max-width:640px;">Upload a handbook or policy here. Nothing is shared until you choose the staff. Uploading again adds a new copy. Archive the old one when staff should stop seeing it. A contract for one person is shared from that employee's profile.</p>
    <form id="team-doc-upload" style="display:flex; flex-wrap:wrap; gap:0.5rem; align-items:end; margin:1rem 0;">
      <label>Title<br><input id="team-doc-title" required style="padding:0.4rem;"></label>
      <label>Type<br>
        <select id="team-doc-type" style="padding:0.4rem;">
          <option value="handbook">Handbook</option>
          <option value="policy">Policy</option>
          <option value="written_statement_template">Written statement template</option>
          <option value="other">Other</option>
        </select>
      </label>
      <input id="team-doc-file" type="file" required>
      <button type="submit">Upload</button>
    </form>
    <div id="team-doc-list">
      ${ordered.map((doc) => teamDocumentCard(doc, byDoc[doc.id] || [], active, names, options.canArchive, options.canUnshare, options.canDelete)).join('') || '<p style="color:#94a3b8;">No team documents yet.</p>'}
    </div>
  `;
  const form = document.getElementById('team-doc-upload');
  if (form) form.onsubmit = (e) => uploadTeamDocument(e, ownerId, options.reload);
  host.querySelectorAll('[data-team-doc]').forEach((card) => {
    const id = card.getAttribute('data-team-doc');
    const doc = rows.find((row) => String(row.id) === String(id));
    if (!doc) return;
    const open = card.querySelector('[data-open-team]');
    if (open) open.onclick = () => {
      const popup = prepareDocumentWindow();
      finishDocumentOpen(popup, doc.file_path, doc.title || 'this document', open);
    };
    const all = card.querySelector('[data-team-all]');
    if (all) all.onchange = () => {
      card.querySelectorAll('[data-team-staff]').forEach((box) => { box.checked = all.checked; });
    };
    const selected = card.querySelector('[data-share-selected]');
    if (selected) selected.onclick = () => {
      const ids = [...card.querySelectorAll('[data-team-staff]:checked')].map((box) => box.value);
      shareTeamDocument(doc, ids, card.querySelector('[data-email-notice]')?.checked, ownerId, options.reload);
    };
    const archive = card.querySelector('[data-archive-team]');
    if (archive) archive.onclick = () => archiveTeamDocument(doc, ownerId, options.reload);
    const remove = card.querySelector('[data-delete-team]');
    if (remove) remove.onclick = () => deleteTeamDocument(doc, byDoc[doc.id] || [], ownerId, options.reload, remove);
    card.querySelectorAll('[data-unshare-staff]').forEach((btn) => {
      btn.onclick = () => unshareTeamReceipt(doc, btn.getAttribute('data-unshare-staff'), ownerId, options.reload);
    });
  });
}
window.renderTeamDocuments = renderTeamDocuments;

function missingStaffIds(doc, got, active) {
  const have = new Set((got || []).map((row) => String(row.staff_id)));
  return (active || []).filter((person) => !have.has(String(person.id))).map((person) => person.id);
}

function teamDocumentCard(doc, got, active, names, canArchive, canUnshare, canDelete) {
  const archived = !!doc.archived_at;
  const missing = missingStaffIds(doc, got, active);
  const who = got.length
    ? got.map((row) => {
      const opened = row.first_opened_at ? `Opened ${formatStamp(row.first_opened_at)}` : 'Not opened yet';
      const unshare = canUnshare
        ? ` <button type="button" data-unshare-staff="${esc(row.staff_id)}" style="font-size:0.8rem;">Unshare</button>`
        : '';
      return `<div>${esc(names[row.staff_id] || 'Employee')} · ${esc(opened)}${unshare}</div>`;
    }).join('')
    : '<div style="color:#94a3b8;">Not shared yet</div>';
  let share = '';
  if (!archived) {
    if (!active.length) {
      share = '<p style="color:#64748b; font-size:0.9rem; margin:0.75rem 0 0;">No employees to share with yet.</p>';
    } else if (missing.length) {
      share = `<div style="margin-top:0.75rem;">
        <label style="display:block;"><input type="checkbox" data-team-all> Select all</label>
        ${missing.map((id) => `<label style="display:block; margin:0.2rem 0;"><input type="checkbox" data-team-staff value="${esc(id)}"> ${esc(names[id] || 'Employee')}</label>`).join('')}
        <button type="button" data-share-selected style="margin-top:0.5rem;">Share with selected staff</button>
        ${documentEmailField('', 'data-email-notice')}
      </div>`;
    }
  }
  return `<article data-team-doc="${esc(doc.id)}" style="border:1px solid #e2e8f0; border-radius:8px; padding:1rem; margin:0 0 1rem; max-width:640px;">
    <strong>${esc(doc.title || 'Document')}</strong>
    <span style="color:#64748b; font-size:0.85rem;"> · ${esc(docTypeLabel(doc.doc_type))}${archived ? ' · Archived' : ''}</span>
    <div style="margin:0.35rem 0;"><button type="button" data-open-team style="background:transparent; color:#2563eb; border:none; padding:0;">Open</button></div>
    <div style="font-size:0.9rem; margin-top:0.35rem;"><strong>Who has it</strong>${who}</div>
    ${archived ? '<p style="color:#64748b; font-size:0.85rem;">Staff no longer see this. The record of who had it stays.</p>' : ''}
    ${share}
    <div style="display:flex; gap:0.4rem; flex-wrap:wrap; margin-top:0.6rem;">
      ${canArchive && !archived ? '<button type="button" data-archive-team style="background:#fff; color:#0f172a; border:1px solid #e2e8f0;">Archive</button>' : ''}
      ${canDelete ? '<button type="button" data-delete-team style="color:#b91c1c; border:1px solid #fecaca; background:#fff;">Delete</button>' : ''}
    </div>
  </article>`;
}

async function uploadTeamDocument(e, ownerId, reload) {
  e.preventDefault();
  const title = document.getElementById('team-doc-title').value.trim();
  const type = document.getElementById('team-doc-type').value;
  const file = document.getElementById('team-doc-file').files[0];
  if (!title || !file) return alert('Add a title and a file');
  if (!['handbook', 'policy', 'written_statement_template', 'other'].includes(type)) return alert('Choose a team document type');
  const path = `${ownerId}/team/${type}-${Date.now()}-${safeFileName(file.name)}`;
  const up = await db.storage.from('documents').upload(path, file);
  if (up.error) return alert(up.error.message || 'Could not store the file');
  const saved = await db.from('team_documents').insert({
    owner_id: ownerId,
    title,
    doc_type: type,
    file_path: path,
    uploaded_by: currentUser && currentUser.id
  });
  if (saved.error) {
    await discardUploadedDocument(path);
    return alert(saved.error.message || 'Could not save the document');
  }
  alert('Uploaded. It is not shared until you choose the staff.');
  if (reload) reload();
}

async function shareTeamDocument(doc, staffIds, emailNotice, ownerId, reload) {
  if (!staffIds.length) return alert('Select at least one employee');
  const title = doc.title || 'this document';
  if (!(await appConfirm(`Share ${title} with ${staffIds.length} staff?`))) return;
  const rows = staffIds.map((id) => ({
    team_document_id: doc.id,
    staff_id: id,
    owner_id: ownerId
  }));
  const saved = await db.from('team_document_receipts').upsert(rows, {
    onConflict: 'team_document_id,staff_id',
    ignoreDuplicates: true
  });
  if (saved.error) return alert(saved.error.message || 'Could not share');
  let extra = '';
  if (DOCUMENT_EMAIL_NOTICE_ENABLED && emailNotice) extra = await emailDocumentNotice(staffIds, title, 'team', doc.id);
  alert(`Shared with ${staffIds.length} staff.` + extra);
  if (reload) reload();
}

async function unshareTeamReceipt(doc, staffId, ownerId, reload) {
  const title = doc.title || 'this document';
  if (!(await appConfirm(`Stop sharing ${title} with this employee?`))) return;
  const saved = await db.from('team_document_receipts').delete().eq('team_document_id', doc.id).eq('staff_id', staffId).eq('owner_id', ownerId);
  if (saved.error) return alert(saved.error.message);
  if (reload) reload();
}

async function archiveTeamDocument(doc, ownerId, reload) {
  if (!(await appConfirm('Archive this document? Staff will no longer see it. The record of who had it stays.'))) return;
  const saved = await db.from('team_documents').update({ archived_at: new Date().toISOString() }).eq('id', doc.id).eq('owner_id', ownerId);
  if (saved.error) return alert(saved.error.message || 'Could not archive');
  if (reload) reload();
}

async function deleteTeamDocument(doc, receipts, ownerId, reload, button) {
  const shared = (receipts || []).length;
  let message = 'Delete this document for good? Staff will lose access and the record of who had it will be removed. This cannot be undone.';
  if (shared > 0) message += ` It is shared with ${shared} ${shared === 1 ? 'person' : 'people'}.`;
  const statutory = doc.doc_type === 'handbook' || doc.doc_type === 'written_statement' || doc.doc_type === 'written_statement_template';
  if (statutory) message += " People who only had this one will lose their 'documents received' tick.";
  if (!(await appConfirm(message))) return;
  if (button) button.disabled = true;
  try {
    const removed = await db.from('team_documents').delete().eq('id', doc.id).eq('owner_id', ownerId).select('id');
    if (removed.error || !removed.data || !removed.data.length) {
      alert((removed.error && removed.error.message) || 'Could not delete');
      return;
    }
    let fileWarning = false;
    const path = doc.file_path;
    if (path) {
      const team = await db.from('team_documents').select('id').eq('file_path', path);
      const personal = await db.from('documents').select('id').eq('file_url', path);
      const checkFailed = !!(team.error || personal.error);
      const stillUsed = !!((team.data && team.data.length) || (personal.data && personal.data.length));
      if (checkFailed || stillUsed) {
        if (checkFailed) {
          console.error(team.error || personal.error);
          fileWarning = true;
        }
      } else {
        const file = await db.storage.from('documents').remove([path]);
        if (file.error) {
          console.error(file.error);
          fileWarning = true;
        }
      }
    }
    if (reload) await reload();
    alert(fileWarning ? 'Document deleted, but the stored file could not be removed' : 'Document deleted');
  } finally {
    if (button && button.isConnected) button.disabled = false;
  }
}

async function loadSettings() {
  const tab = document.getElementById('settings-tab');
  const { data: profile } = await db.from('profiles').select('*').eq('id', currentUser.id).single();
  const currentStyle = localStorage.getItem('clock_style') || 'plain';
  const now = formatHHMM(new Date());
  tab.innerHTML = `
    <h3>Holiday year</h3>
    <label>Starts on (MM-DD, for example 09-01 for 1 September)<br>
      <input type="text" id="holiday-year-start" value="${esc(profile?.holiday_year_start || '01-01')}" style="width:120px;">
    </label>
    <button type="button" id="save-holiday-year" style="margin:0.5rem 0 1.5rem;">Save</button>
    <h3>Notifications</h3>
    <label style="display:flex; align-items:center; gap:0.5rem; margin:0.5rem 0;">
      <input type="checkbox" id="notify-clockin" ${profile?.notify_clockin ? 'checked' : ''} onchange="saveAdminNotifications()">
      Clock-in alerts
    </label>
    <label style="display:flex; align-items:center; gap:0.5rem; margin:0.5rem 0 1rem;">
      <input type="checkbox" id="notify-holiday" ${profile?.notify_holiday_request ? 'checked' : ''} onchange="saveAdminNotifications()">
      New holiday requests
    </label>
    <h3 style="margin-top:1.5rem;">Shop keypad geofence</h3>
    <p style="color:#64748b; font-size:0.9rem; max-width:640px;">This setting is only for the shop keypad. Phone clock-in has its own setting below.</p>
    <label style="display:flex; align-items:center; gap:0.5rem; margin:0.5rem 0 0.75rem;">
      <input type="checkbox" id="geofence-enabled" ${profile?.geofence_enabled ? 'checked' : ''} onchange="saveGeofence()">
      Only allow the shop tablet to clock in near the workplace
    </label>
    <div id="geofence-address-wrap" style="margin-bottom:1rem; ${profile?.geofence_enabled ? '' : 'display:none;'}">
      <input type="text" id="geofence-address" placeholder="Workplace address" style="width:100%; max-width:320px; padding:0.5rem; margin-bottom:0.4rem;">
      <button type="button" onclick="setGeofenceAddress()">Set location</button>
      <p id="geofence-status" style="font-size:0.85rem; color:#64748b; margin-top:0.3rem;"></p>
    </div>
    <h3 style="margin-top:1.5rem;">Remote clock-in (phones)</h3>
    <p style="color:#64748b; font-size:0.9rem; max-width:640px;">Allow staff to clock in from their phone. This doesn't change the shop keypad. Each employee stays off until you tick them.</p>
    <label style="display:flex; align-items:center; gap:0.5rem; margin:0.5rem 0 0.75rem;">
      <input type="checkbox" id="remote-clock-enabled" ${profile?.remote_clock_enabled ? 'checked' : ''} onchange="saveRemoteClock()">
      Allow staff to clock in from their phone
    </label>
    <div id="remote-clock-options" style="${profile?.remote_clock_enabled ? '' : 'display:none;'}">
      <label style="display:flex; align-items:center; gap:0.5rem; margin:0.5rem 0;">
        <input type="checkbox" id="remote-geofence-enabled" ${profile?.remote_geofence_enabled ? 'checked' : ''} onchange="saveRemoteClock()">
        Only allow it near a location
      </label>
      <div style="margin:0.5rem 0 1rem;">
        <input type="text" id="remote-address" placeholder="Workplace address" style="width:100%; max-width:320px; padding:0.5rem; margin-bottom:0.4rem;">
        <button type="button" onclick="setRemoteClockLocation()">Set location</button>
        <button type="button" onclick="useRemoteClockDeviceLocation()">Use my current location</button>
        <p id="remote-location-status" style="font-size:0.85rem; color:#64748b; margin-top:0.3rem;"></p>
        <label style="display:block; margin-top:0.6rem;">Radius (metres)<br>
          <input type="number" id="remote-radius" min="50" max="2000" value="${profile?.remote_geofence_radius_m || 150}" style="width:120px;" onchange="saveRemoteClock()">
        </label>
        <label style="display:block; margin-top:0.6rem;">Minimum location accuracy (metres)<br>
          <input type="number" id="remote-accuracy" min="20" max="500" value="${profile?.remote_max_accuracy_m || 100}" style="width:120px;" onchange="saveRemoteClock()">
        </label>
        <p id="remote-settings-error" role="alert" style="color:#b45309; min-height:1.2em; margin:0.35rem 0 0;"></p>
        <p style="font-size:0.8rem; color:#64748b; margin:0.35rem 0 0;">A reading worse than this is refused. Default 100 m.</p>
      </div>
    </div>
    <h3 style="margin-top:1.5rem;">Passkey</h3>
    <p style="color:#64748b; font-size:0.9rem;">Add a passkey so you can sign in with fingerprint, face, or device PIN.</p>
    <button type="button" id="add-passkey-btn" style="margin:0.5rem 0 1rem;">Add passkey</button>
    <p id="passkey-status" style="font-size:0.85rem; color:#64748b;"></p>
    <h3>Clock Style</h3>
    <p>Choose how the time appears on the kiosk screen.</p>
    <div style="display:flex; gap:0.75rem; flex-wrap:wrap; margin:1rem 0 0.5rem;">
      <button type="button" class="clock-style-btn" data-style="plain" style="padding:0.6rem 1rem; background:${currentStyle==='plain'?'#2563eb':'#e2e8f0'}; color:${currentStyle==='plain'?'white':'#0f172a'};">Plain</button>
      <button type="button" class="clock-style-btn" data-style="flap" style="padding:0.6rem 1rem; background:${currentStyle==='flap'?'#2563eb':'#e2e8f0'}; color:${currentStyle==='flap'?'white':'#0f172a'};">Split-flap</button>
      <button type="button" class="clock-style-btn" data-style="neon" style="padding:0.6rem 1rem; background:${currentStyle==='neon'?'#2563eb':'#e2e8f0'}; color:${currentStyle==='neon'?'white':'#0f172a'};">Neon</button>
    </div>
    <div style="margin:0.5rem 0 1.5rem; text-align:center;">
      <p style="font-size:0.85rem; color:#64748b; margin-bottom:0.4rem;">Preview of each style</p>
      <div style="display:flex; justify-content:center; gap:1rem; flex-wrap:wrap;">
        <div class="clock-preview-item clock-plain" data-style="plain">${now}</div>
        <div class="clock-preview-item clock-flap" data-style="flap">${now}</div>
        <div class="clock-preview-item clock-neon" data-style="neon">${now}</div>
      </div>
    </div>

    <h3>Business Logo</h3>
    <p>Upload your logo to appear next to the Time Rogue logo. Max size 2 MB.</p>
    ${profile?.logo_url ? `<img src="${profile.logo_url}" style="height:64px; width:180px; object-fit:contain; margin:1rem 0; border:1px solid #e2e8f0;">` : '<p>No logo uploaded yet.</p>'}
    <form id="logo-form" style="margin-top:1rem;">
      <input type="file" id="logo-file" accept="image/*" required>
      <button type="submit" style="margin-left:0.5rem;">Upload Logo</button>
    </form>

    <h3 style="margin-top:2rem;">Shop keypad</h3>
    <p style="color:#64748b; font-size:0.9rem;">On the shop tablet, while you are logged in, set this device up as the keypad. Staff then only enter their PIN. You are logged out of the business account on that tablet.</p>
    <button type="button" id="pair-keypad-btn" style="background:#0f172a; color:white; margin:0.5rem 0;">Set up this device as the keypad</button>
    <p style="margin:0.75rem 0 0.25rem;">Keypad address</p>
    <p style="margin:0 0 0.5rem;"><a href="https://timerogue.app/keypad">https://timerogue.app/keypad</a></p>
    <img id="keypad-qr" src="keypad-qr.svg?v=1" width="180" height="180" alt="QR code for https://timerogue.app/keypad" style="width:180px; height:180px; background:#fff; display:block;">
    <div id="keypad-devices" style="margin-top:1rem; max-width:420px;"></div>

    <h3 style="margin-top:2rem;">Managers</h3>
    <p style="color:#64748b; font-size:0.9rem; max-width:640px;">Invite someone to help with this business. They sign in with their own email. They never see bank details, National Insurance, or starter-form files.</p>
    <div id="owner-managers"></div>

    <h3 style="margin-top:2rem;">Clock-In Keypad Login</h3>
    <p style="color:#64748b; font-size:0.9rem;">Fallback if a tablet is not paired. Username must be unique and at least 6 characters. Staff should not use this.</p>
    <form id="keypad-login-form" style="display:flex; flex-direction:column; gap:0.5rem; max-width:320px; margin-top:0.5rem;">
      <input type="text" id="keypad-username-set" placeholder="Username (min 6 characters)" minlength="6" value="${profile?.keypad_username || ''}" required>
      <input type="password" id="keypad-password-set" placeholder="Password (min 6 characters)" minlength="6" required>
      <button type="submit">Save keypad login</button>
      <p id="keypad-save-note" style="min-height:1.2em; margin:0; font-size:0.9rem;"></p>
    </form>
  `;
  document.getElementById('save-holiday-year').onclick = async () => {
    const val = document.getElementById('holiday-year-start').value.trim() || '01-01';
    if (!validHolidayYearStart(val)) return alert('Use MM-DD, for example 09-01 for 1 September.');
    if (!(await appConfirm('This will affect all holiday calculations. Confirm these changes?'))) return;
    const { error } = await db.from('profiles').update({ holiday_year_start: val }).eq('id', currentUser.id);
    if (error) return alert('Could not save: ' + error.message);
    alert('Holiday year start saved');
    loadSettings();
  };
async function saveAdminNotifications() {
  const clockin = document.getElementById('notify-clockin').checked;
  const holiday = document.getElementById('notify-holiday').checked;
  await db.from('profiles').update({
    notify_clockin: clockin,
    notify_holiday_request: holiday
  }).eq('id', currentUser.id);
  if ((clockin || holiday) && window.OneSignal) {
    try { await OneSignal.Notifications.requestPermission(); } catch(e) {}
  }
}
window.saveGeofence = async function() {
  const enabled = document.getElementById('geofence-enabled').checked;
  document.getElementById('geofence-address-wrap').style.display = enabled ? 'block' : 'none';
  await db.from('profiles').update({ geofence_enabled: enabled }).eq('id', currentUser.id);
};

window.setGeofenceAddress = async function() {
  const address = document.getElementById('geofence-address').value.trim();
  const status = document.getElementById('geofence-status');
  if (!address) return status.textContent = 'Enter an address';
  status.textContent = 'Looking up…';
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(address)}&limit=1`);
    const data = await res.json();
    if (!data.length) return status.textContent = 'Address not found';
    const lat = parseFloat(data[0].lat);
    const lng = parseFloat(data[0].lon);
    await db.from('profiles').update({
      geofence_lat: lat,
      geofence_lng: lng,
      geofence_enabled: true
    }).eq('id', currentUser.id);
    status.textContent = 'Location set (50m radius)';
  } catch (err) {
    status.textContent = 'Could not look up address';
  }
};

window.saveRemoteClock = async function() {
  const enabled = document.getElementById('remote-clock-enabled').checked;
  const options = document.getElementById('remote-clock-options');
  if (options) options.style.display = enabled ? 'block' : 'none';
  const geo = document.getElementById('remote-geofence-enabled');
  const radiusRaw = document.getElementById('remote-radius').value;
  const accuracyRaw = document.getElementById('remote-accuracy').value;
  const errorBox = document.getElementById('remote-settings-error');
  const payload = {
    remote_clock_enabled: enabled,
    remote_geofence_enabled: !!(geo && geo.checked)
  };
  const problems = [];
  if (!/^\d+$/.test(String(radiusRaw).trim())) {
    problems.push('Radius must be between 50 and 2000 metres.');
  } else {
    const radius = Number(radiusRaw);
    if (radius < 50 || radius > 2000) problems.push('Radius must be between 50 and 2000 metres.');
    else payload.remote_geofence_radius_m = radius;
  }
  const accuracy = Number(String(accuracyRaw).trim());
  if (String(accuracyRaw).trim() === '' || !Number.isFinite(accuracy) || accuracy < 20 || accuracy > 500) {
    problems.push('Minimum accuracy must be between 20 and 500 metres.');
  } else {
    payload.remote_max_accuracy_m = Math.round(accuracy);
  }
  const { error } = await db.from('profiles').update(payload).eq('id', currentUser.id);
  if (error) {
    if (errorBox) errorBox.textContent = error.message || 'Could not save remote clock-in';
    return;
  }
  if (errorBox) {
    errorBox.textContent = problems.length ? problems.join(' ') : 'Saved';
    errorBox.style.color = problems.length ? '#b45309' : '#166534';
    errorBox.style.fontWeight = problems.length ? '600' : '700';
  }
};

async function saveRemoteGeofencePoint(lat, lng) {
  const clockOn = document.getElementById('remote-clock-enabled');
  const enableGeo = !!(clockOn && clockOn.checked);
  const payload = {
    remote_geofence_lat: lat,
    remote_geofence_lng: lng
  };
  if (enableGeo) payload.remote_geofence_enabled = true;
  const { error } = await db.from('profiles').update(payload).eq('id', currentUser.id);
  if (error) return error;
  if (enableGeo) {
    const geo = document.getElementById('remote-geofence-enabled');
    if (geo) geo.checked = true;
  }
  return null;
}

window.setRemoteClockLocation = async function() {
  const address = document.getElementById('remote-address').value.trim();
  const status = document.getElementById('remote-location-status');
  if (!address) return status.textContent = 'Enter an address';
  status.textContent = 'Looking up…';
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(address)}&limit=1`);
    const data = await res.json();
    if (!data.length) return status.textContent = 'Address not found';
    const lat = parseFloat(data[0].lat);
    const lng = parseFloat(data[0].lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return status.textContent = 'Address not found';
    const error = await saveRemoteGeofencePoint(lat, lng);
    if (error) return status.textContent = error.message || 'Could not save the location';
    status.textContent = 'Location set';
  } catch (err) {
    status.textContent = 'Could not look up address';
  }
};

window.useRemoteClockDeviceLocation = async function() {
  const status = document.getElementById('remote-location-status');
  if (!status) return;
  status.textContent = 'Reading location…';
  try {
    const coords = await readPhoneLocation();
    const lat = coords.latitude;
    const lng = coords.longitude;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      status.textContent = 'Could not read your location. Move to an open area and try again.';
      return;
    }
    const error = await saveRemoteGeofencePoint(lat, lng);
    if (error) {
      status.textContent = error.message || 'Could not save the location';
      return;
    }
    const accuracy = Number(coords.accuracy);
    const about = Number.isFinite(accuracy) ? ` (accuracy about ${Math.round(accuracy)} m)` : '';
    let message = 'Location set from this device' + about;
    if (Number.isFinite(accuracy) && accuracy > 100) {
      message += '. This reading is not very accurate; try again outdoors or type the address.';
    }
    status.textContent = message;
  } catch (err) {
    status.textContent = (err && err.message) || 'Could not read your location. Move to an open area and try again.';
  }
};

async function saveMemberNotifications(staffId) {
  const holiday = document.getElementById('notify-holiday-result').checked;
  const shift = document.getElementById('notify-shift-start').checked;
  await db.from('staff').update({
    notify_holiday_result: holiday,
    notify_shift_start: shift
  }).eq('id', staffId);
  if ((holiday || shift) && window.OneSignal) {
    try { await OneSignal.Notifications.requestPermission(); } catch(e) {}
  }
}
window.saveMemberNotifications = saveMemberNotifications;
  document.getElementById('logo-form').onsubmit = uploadLogo;
  document.getElementById('keypad-login-form').onsubmit = saveKeypadLogin;
  document.getElementById('pair-keypad-btn').onclick = pairThisKeypadDevice;
  renderKeypadDevices();
  drawKeypadQr();
  if (typeof renderOwnerManagers === 'function') renderOwnerManagers();
  document.querySelectorAll('.clock-style-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      localStorage.setItem('clock_style', btn.dataset.style);
      applyClockStyle();
      loadSettings();
    });
  });
  applyClockStyle();
}

async function registerPasskey() {
  const status = document.getElementById('passkey-status');
  status.textContent = 'Follow the prompt…';
  const { data, error } = await db.auth.registerPasskey();
  if (error) {
    status.textContent = error.message || 'Could not add passkey';
    status.style.color = '#dc2626';
    return;
  }
  status.textContent = 'Passkey added';
  status.style.color = '#16a34a';
}
window.registerPasskey = registerPasskey;

async function signInWithPasskey() {
  const { data, error } = await db.auth.signInWithPasskey();
  if (error) return alert(error.message || 'Passkey sign-in failed');
  currentUser = data.user;
  await openBusinessHome();
}
window.signInWithPasskey = signInWithPasskey;

async function saveKeypadLogin(e) {
  e.preventDefault();
  const username = document.getElementById('keypad-username-set').value.trim().toLowerCase();
  const password = document.getElementById('keypad-password-set').value;
  if (username.length < 6) return alert('Username must be at least 6 characters');
  if (password.length < 6) return alert('Password must be at least 6 characters');
  const note = document.getElementById('keypad-save-note');
  const { error } = await db.from('profiles').update({
    keypad_username: username,
    keypad_password: password
  }).eq('id', currentUser.id);
  if (error) {
    const message = (error.code === '23505' || /unique|duplicate/i.test(error.message))
      ? 'That username is already taken. Please choose another.'
      : (error.message || 'Could not save the keypad login');
    if (note) {
      note.style.color = '#dc2626';
      note.textContent = message;
    }
    return;
  }
  if (note) {
    note.style.color = '#16a34a';
    note.textContent = 'Keypad login saved';
  }
  document.getElementById('keypad-password-set').value = '';
}

async function uploadLogo(e) {
  e.preventDefault();
  const file = document.getElementById('logo-file').files[0];
  if (!file) return;
  if (file.size > MAX_LOGO_SIZE) {
    return alert('Logo must be under 2 MB');
  }
  const path = `${currentUser.id}/logo-${Date.now()}-${file.name}`;
  const { error: upErr } = await db.storage.from('logos').upload(path, file);
  if (upErr) return alert(upErr.message);
  const { data } = db.storage.from('logos').getPublicUrl(path);
  const { error } = await db.from('profiles').update({ logo_url: data.publicUrl }).eq('id', currentUser.id);
  if (error) return alert(error.message);
  alert('Logo uploaded');
  loadSettings();
  updateShopLogo();
}

async function loadPortalStatuses() {
  try {
    const res = await db.rpc('staff_portal_status');
    if (res.error) return null;
    const byId = {};
    (res.data || []).forEach((row) => { byId[String(row.staff_id)] = row; });
    return byId;
  } catch (err) {
    return null;
  }
}

function portalStatusBadge(map, staffId) {
  if (!map) return '';
  const row = map[String(staffId)];
  if (!row || row.status === 'not_invited') {
    return '<span style="color:#94a3b8; font-size:0.75rem; margin-left:0.45rem;" title="No portal invite sent yet.">Not invited</span>';
  }
  if (row.status === 'active') {
    const when = row.activated_at ? formatStamp(row.activated_at) : '';
    const title = when ? `Joined the portal on ${when}.` : 'Joined the portal.';
    return `<span title="${esc(title)}" style="color:#16a34a; font-size:0.75rem; margin-left:0.45rem; white-space:nowrap;">Active ✓</span>`;
  }
  if (row.status === 'invited') {
    const when = row.invited_at ? formatStamp(row.invited_at) : '';
    const title = when
      ? `Invite sent ${when}. Waiting for them to set a password and log in.`
      : 'Invite sent. Waiting for them to set a password and log in.';
    return `<span title="${esc(title)}" style="display:inline-block; background:#fef3c7; color:#92400e; font-size:0.75rem; margin-left:0.45rem; padding:0.1rem 0.45rem; border-radius:999px; white-space:nowrap;">Invited</span>`;
  }
  return '';
}

function portalStatusNote(map, staffId) {
  if (!map) return '<p id="invite-sent-note" style="min-height:1.2em;"></p>';
  const row = map[String(staffId)];
  if (!row || row.status === 'not_invited') {
    return '<p id="invite-sent-note" style="color:#94a3b8; font-size:0.85rem; min-height:1.2em;">Not invited</p>';
  }
  if (row.status === 'active') {
    const when = row.activated_at ? formatStamp(row.activated_at) : '';
    return `<p id="invite-sent-note" style="color:#16a34a; font-size:0.85rem; min-height:1.2em;">Active since ${esc(when)} ✓</p>`;
  }
  const when = row.invited_at ? formatStamp(row.invited_at) : '';
  return `<p id="invite-sent-note" style="color:#92400e; font-size:0.85rem; min-height:1.2em;">Invited${when ? ' ' + esc(when) : ''}</p>`;
}

async function loadStaff() {
  const { data: staff } = await db.from('staff').select('*').eq('owner_id', currentUser.id).eq('archived', false).order('name');
  const tab = document.getElementById('staff-tab');
  tab.innerHTML = `
    <h3>Employees</h3>
    <input type="text" id="staff-search" placeholder="Search employees…" style="width:100%; max-width:400px; margin-bottom:1rem; padding:0.6rem;">
    <button type="button" id="show-add-staff" style="margin-bottom:1rem;">Add Employee</button>
    <form id="add-staff" style="display:none; flex-direction:column; gap:0.5rem; max-width:400px; margin-bottom:1rem;">
      <input type="text" id="staff-first" placeholder="First Name" required>
      <input type="text" id="staff-last" placeholder="Last Name" required>
      <input type="text" id="staff-pin" placeholder="4-digit PIN" maxlength="4" required>
      <label>Pay type<br>
        <select id="staff-worker-type">
          <option value="hourly" selected>Hourly</option>
          <option value="salaried">Salaried</option>
        </select>
      </label>
      <button type="submit">Add Employee</button>
      <button type="button" id="cancel-add-staff" style="background:transparent; color:#64748b;">Cancel</button>
    </form>
    <div id="staff-list" style="margin-top:1rem;"></div>
    <button type="button" id="show-archived" style="margin-top:2rem; background:transparent; color:#64748b;">Archived Employees</button>
  `;
  document.getElementById('add-staff').onsubmit = addStaff;
  document.getElementById('show-add-staff').onclick = () => {
    document.getElementById('add-staff').style.display = 'flex';
    document.getElementById('show-add-staff').style.display = 'none';
  };
  document.getElementById('show-archived')?.addEventListener('click', loadArchived);
  document.getElementById('cancel-add-staff').onclick = () => {
    document.getElementById('add-staff').style.display = 'none';
    document.getElementById('show-add-staff').style.display = 'inline-block';
  };
  const photoSrc = {};
  const portal = await loadPortalStatuses();
  await Promise.all((staff || []).map(async (person) => {
    photoSrc[person.id] = await staffPhotoSrc(person.photo_url);
  }));
  const list = document.getElementById('staff-list');
  list.innerHTML = staff?.map(s => `
    <div class="staff-item" onclick="openEmployeeProfile('${s.id}')" style="cursor:pointer;">
      <div class="staff-item-main">
        ${photoSrc[s.id] ? `<img src="${esc(photoSrc[s.id])}" alt="" style="width:40px;height:40px;border-radius:50%;object-fit:cover;">` : '<div style="width:40px;height:40px;border-radius:50%;background:#e2e8f0;flex-shrink:0;"></div>'}
        <span>${esc(s.name)}</span>
        ${portalStatusBadge(portal, s.id)}
        ${s.starter_form_completed ? '<span style="color:#16a34a; font-size:0.8rem;">Form done</span>' : ''}
      </div>
      <button type="button" class="btn-compact" onclick="event.stopPropagation(); archiveStaff('${s.id}')">Archive</button>
    </div>
  `).join('') || '<p>No employees yet</p>';
}

async function addStaff(e) {
  e.preventDefault();
  const first = document.getElementById('staff-first').value.trim();
  const last = document.getElementById('staff-last').value.trim();
  const pin = document.getElementById('staff-pin').value;
  const name = `${first} ${last}`;
  const workerType = document.getElementById('staff-worker-type')?.value === 'salaried' ? 'salaried' : 'hourly';
  const { error } = await db.from('staff').insert({ owner_id: currentUser.id, name, pin, worker_type: workerType });
  if (error) return alert(error.message);
  loadStaff();
}

async function loadArchived() {
  const { data: staff } = await db.from('staff').select('*').eq('owner_id', currentUser.id).eq('archived', true).order('name');
  const portal = await loadPortalStatuses();
  const tab = document.getElementById('staff-tab');
  tab.innerHTML = `
    <h3>Archived Employees</h3>
    <button type="button" onclick="loadStaff()" style="margin-bottom:1rem;">← Back to employees</button>
    <div id="archived-list">
      ${staff?.map(s => `
        <div class="staff-item" style="display:flex; align-items:center; gap:0.75rem; padding:0.5rem 0;">
          <div class="staff-item-main">
            <span>${esc(s.name)}</span>
            ${portalStatusBadge(portal, s.id)}
          </div>
          <button type="button" class="btn-compact" onclick="reinstateStaff('${s.id}')">Reinstate</button>
        </div>
      `).join('') || '<p>No archived employees</p>'}
    </div>
  `;
}
async function reinstateStaff(id) {
  await db.from('staff').update({ archived: false }).eq('id', id);
  loadArchived();
}
window.reinstateStaff = reinstateStaff;
window.loadStaff = loadStaff;

async function archiveStaff(id) {
  if (!(await appConfirm('Archive this employee? They will be hidden from the main list but all records are kept.'))) return;
  await db.from('staff').update({ archived: true }).eq('id', id);
  loadStaff();
}
window.archiveStaff = archiveStaff;
function isHourlyWorker(type) {
  return type === 'hourly' || type === 'irregular';
}

function setWorkerTypeSelect(staffId, stored) {
  const select = document.getElementById('worker-type-' + staffId);
  if (!select) return;
  const value = String(stored || '').trim();
  select.replaceChildren();
  const add = (val, label) => {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = label;
    select.appendChild(opt);
  };
  if (value && value !== 'hourly' && value !== 'salaried' && value !== 'irregular') {
    add(value, 'Saved value: ' + value);
  }
  add('hourly', 'Hourly');
  add('salaried', 'Salaried');
  if (!value) add('', 'Not set');
  if (value === 'irregular') select.value = 'hourly';
  else select.value = value === 'hourly' || value === 'salaried' || (value && value !== 'irregular') ? value : '';
}

async function saveWorkerType(staffId) {
  const type = document.getElementById('worker-type-' + staffId).value;
  if (!type) return;
  const { error } = await db.from('staff').update({ worker_type: type }).eq('id', staffId).eq('owner_id', currentUser.id);
  if (error) alert(error.message);
}
async function saveHourlyRate(staffId) {
  await saveAgreedTerms(staffId);
}
async function saveAgreedTerms(staffId) {
  const rate = parseFloat(document.getElementById('edit-rate').value) || 0;
  const start = document.getElementById('edit-start')?.value || '';
  const { data: existing } = await db.from('staff').select('starter_form_data, hourly_rate').eq('id', staffId).eq('owner_id', currentUser.id).single();
  const previous = parseFloat(existing?.hourly_rate) || 0;
  const starter = { ...(existing?.starter_form_data || {}), agreed_start_date: start, agreed_pay_rate: rate ? String(rate) : '' };
  await db.from('staff').update({ hourly_rate: rate, starter_form_data: starter }).eq('id', staffId).eq('owner_id', currentUser.id);
  await recordPayRate(staffId, rate, previous, start || existing?.starter_form_data?.agreed_start_date || '');
}
window.saveHourlyRate = saveHourlyRate;
window.saveAgreedTerms = saveAgreedTerms;

async function resetStarterForm(staffId) {
  if (!(await appConfirm('Allow this employee to fill out the starter form again? Previous answers will be kept in the record.'))) return;
  const { error } = await db.from('staff').update({
    starter_form_completed: false
  }).eq('id', staffId);
  if (error) return alert(error.message);
  alert('Form unlocked. Employee can submit a new one.');
  openEmployeeProfile(staffId);
}
window.resetStarterForm = resetStarterForm;

function renderStarterFormMirror(data, completedAt) {
  if (!data) return '<p>No starter form data.</p>';
  const tick = (v) => v ? '\u2713' : '';
  return `
    <div style="border:1px solid #e2e8f0; padding:1rem; margin-top:1rem; background:#fafafa; max-width:600px;">
      <h3 style="margin-top:0;">New Starter Details Form (recorded)</h3>
      <p style="color:#64748b; font-size:0.85rem;">Completed: ${completedAt ? new Date(completedAt).toLocaleString('en-GB') : 'Unknown'}</p>
      <h4>Agreed details</h4>
      <p><strong>Start date:</strong> ${data.agreed_start_date || '—'} &nbsp; <strong>Pay rate:</strong> £${data.agreed_pay_rate || '—'}/hr</p>
      <h4>1. You</h4>
      <p><strong>Name:</strong> ${data.first_name || ''} ${data.last_name || ''} ${data.preferred_name ? '(Preferred: ' + data.preferred_name + ')' : ''}<br>
      <strong>DOB:</strong> ${data.dob || '—'} &nbsp; <strong>Mobile:</strong> ${data.mobile || '—'} &nbsp; <strong>Email:</strong> ${data.email || '—'}<br>
      <strong>Address:</strong> ${data.home_address || '—'}, ${data.town || ''}, ${data.postcode || ''}</p>
      <h4>2. Emergency contact</h4>
      <p><strong>Name:</strong> ${data.emergency_name || '—'} (${data.emergency_relationship || '—'}) &nbsp; <strong>Phone:</strong> ${data.emergency_phone || '—'}</p>
      <h4>3. Pay</h4>
      <p><strong>Account:</strong> ${data.bank_account_name || '—'} &nbsp; <strong>Sort:</strong> ${data.bank_sort_code || '—'} &nbsp; <strong>Acc:</strong> ${data.bank_account_number || '—'}<br>
      <strong>NI:</strong> ${data.ni_number || '—'} &nbsp; <strong>Student loan:</strong> ${data.student_loan || '—'}</p>
      <h4>4. Right to work</h4>
      <p>${tick(data.rtw_passport)} UK/Irish passport &nbsp; ${tick(data.rtw_share_code)} Share code &nbsp; ${tick(data.rtw_other)} Other<br>
      Share code: ${data.share_code || '—'}</p>
      <h4>5. Work and availability</h4>
      <p><strong>Days:</strong> ${data.days_available || '—'}<br>
      <strong>Other job:</strong> ${data.other_job || '—'}<br>
      ${tick(data.hygiene_level2)} Level 2 Food Hygiene &nbsp; ${tick(data.hygiene_will_complete)} Will complete within 2 weeks</p>
      <h4>6. Health note</h4>
      <p>${data.health_note || '—'}</p>
      <h4>7. Photos and video</h4>
      <p>${tick(data.photos_consent)} I understand I may appear in workplace photos and video</p>
      <h4>8. Confirm</h4>
      <p>${tick(data.confirm_true)} Details are true &nbsp; ${tick(data.confirm_contract)} Will confirm contract &nbsp; ${tick(data.confirm_phones)} No personal phones on floor<br>
      <strong>Signature:</strong> ${data.signature_name || '—'} &nbsp; <strong>Date:</strong> ${data.signature_date || '—'}</p>
    </div>
  `;
}

async function openEmployeeProfile(staffId) {
  if (!hasSubscription()) {
    showPaywall('Employee details, starter form and documents');
    return;
  }
  const { data: staff } = await db.from('staff').select('*').eq('id', staffId).single();
  const { data: docs } = await db.from('documents').select('*').eq('staff_id', staffId).order('uploaded_at', { ascending: false });
  const portal = await loadPortalStatuses();
  const remoteBiz = await db.from('profiles').select('remote_clock_enabled').eq('id', currentUser.id).maybeSingle();
  const remoteBusinessOn = !remoteBiz.error && !!(remoteBiz.data && remoteBiz.data.remote_clock_enabled);
  const [first = '', ...rest] = (staff.name || '').split(' ');
  const last = rest.join(' ');
  const tab = document.getElementById('staff-tab');
  const docsHtml = profileDocumentsHtml(docs, { allowUnshare: true });

  const photoSrc = await staffPhotoSrc(staff.photo_url);
  tab.innerHTML = `
    <button onclick="loadStaff()" style="margin-bottom:1rem;">← Back to list</button>
    <h2 style="text-align:left; margin:0 0 1.5rem;">${staff.name}</h2>
    ${photoSrc ? `<img src="${esc(photoSrc)}" alt="" style="width:72px;height:72px;border-radius:50%;object-fit:cover;margin-bottom:1rem;">` : ''}
    ${staff.starter_form_completed ? '<p style="color:#16a34a;">Starter form completed</p>' : '<p style="color:#d97706;">Starter form not yet submitted</p>'}
    ${staff.statutory_received ? '<p style="color:#16a34a;">Documents received</p>' : ''}
    <label style="display:block; margin:0.75rem 0;">Worker type
      <select id="worker-type-${staffId}" style="margin-left:0.5rem;" onchange="saveWorkerType('${staffId}')"></select>
    </label>
    ${remoteBusinessOn ? `<label style="display:flex; align-items:center; gap:0.5rem; margin:0.75rem 0;">
      <input type="checkbox" id="remote-clock-allowed" ${staff.remote_clock_allowed ? 'checked' : ''}>
      Can clock in remotely from their phone
    </label>` : ''}
    ${staff.starter_form_completed ? `<button onclick="resetStarterForm('${staffId}')" style="margin-bottom:1rem;">Send another form</button>` : ''}
    <form id="edit-profile" style="text-align:left; display:flex; flex-direction:column; gap:0.75rem; max-width:480px;">
      <label>First Name<br><input type="text" id="edit-first" value="${first}" style="width:100%;"></label>
      <label>Last Name<br><input type="text" id="edit-last" value="${last}" style="width:100%;"></label>
      <label>Date of Birth<br><input type="date" id="edit-dob" value="${staff.dob || ''}" style="width:100%;"></label>
      <label>Address<br><textarea id="edit-address" style="width:100%; min-height:80px;">${staff.address || ''}</textarea></label>
      <label>Email<br><input type="email" id="edit-email" value="${staff.email || ''}" style="width:100%;"></label>
      <label>Clock-in PIN<br>
        <span style="display:flex; gap:0.5rem; align-items:center;">
          <input type="password" id="edit-pin" inputmode="numeric" maxlength="4" autocomplete="off" value="${staff.pin || ''}" style="width:120px;">
          <button type="button" id="show-pin-btn">Show</button>
        </span>
      </label>
      <p style="font-size:0.8rem; color:#64748b; margin:0;">This code is not encrypted. Anyone who can open this profile can see it.</p>
      <button type="button" onclick="resetStaffPin('${staffId}')">Reset PIN</button>
      <label>Agreed start date<br><input type="date" id="edit-start" value="${staff.starter_form_data?.agreed_start_date || ''}" style="width:100%;" onchange="saveAgreedTerms('${staffId}')"></label>
      <label>Agreed pay rate (£ per hour)<br><input type="number" id="edit-rate" step="0.01" min="0" value="${staff.starter_form_data?.agreed_pay_rate || staff.hourly_rate || ''}" style="width:100%;" onchange="saveAgreedTerms('${staffId}')"></label>
      <p style="font-size:0.8rem; color:#64748b; margin:0;">Shown to the employee on their invite and starter form. They cannot change these.</p>
      <span class="info-field-label">Opening holiday balance (days) ${infoTip('Opening balance', HOLIDAY_OPENING_HELP)}</span><br><input type="number" step="0.1" id="edit-hol-open" data-loaded="${esc(staff.holiday_opening_days ?? 0)}" data-date="${esc(staff.holiday_opening_date ? String(staff.holiday_opening_date).slice(0, 10) : '')}" value="${staff.holiday_opening_days ?? 0}" style="width:100%;">
      <label>Days worked per week<br><input type="number" min="0" max="7" step="0.5" id="edit-hol-days" value="${staff.holiday_days_per_week ?? 5}" style="width:100%;"></label>
      <p style="font-size:0.8rem; color:#64748b; margin:0;">Staff cannot see this.</p>
      <label>Photo<br><input type="file" id="photo-upload" accept="image/*"></label>
      <button type="submit">Save Details</button>
    </form>
    <button type="button" id="send-invite-btn" style="margin-top:1rem;">Send Invite / Reset Password</button>
    ${portalStatusNote(portal, staffId)}
    ${staff.starter_form_completed ? renderStarterFormMirror(staff.starter_form_data, staff.starter_form_completed_at) : ''}
    <h4 style="margin-top:2rem;">Documents</h4>
    <div id="docs-list">${docsHtml}</div>
    ${staff.archived ? `
      <p style="color:#64748b; max-width:480px;">This employee is archived. Reinstate them to share documents.</p>
    ` : `
      <h4 style="margin-top:1.25rem;">Share a document with ${esc(staff.name)}</h4>
      <p style="color:#64748b; font-size:0.9rem; max-width:480px;">Only ${esc(staff.name)} will see this in their portal.</p>
      <form id="share-doc" style="margin-top:0.5rem; display:flex; flex-direction:column; gap:0.5rem; max-width:480px;">
        <select id="share-doc-type">
          <option value="contract">Contract</option>
          <option value="written_statement">Written statement</option>
          <option value="other">Other</option>
        </select>
        <input id="share-doc-title" placeholder="Title (optional)">
        <input id="share-doc-file" type="file" required>
        ${documentEmailField('share-doc-email')}
        <button type="submit">Share a document with ${esc(staff.name)}</button>
      </form>
    `}
    <h4 style="margin-top:1.25rem;">Keep on file (not shared)</h4>
    <p style="color:#64748b; font-size:0.9rem; max-width:480px;">Stays with the business. Right to Work is never shown in the employee portal.</p>
    <form id="keep-doc" style="margin-top:0.5rem; display:flex; flex-direction:column; gap:0.5rem; max-width:480px;">
      <select id="keep-doc-type">
        <option value="right_to_work">Right to Work</option>
        <option value="contract">Contract</option>
        <option value="other">Other</option>
      </select>
      <input id="keep-doc-file" type="file" required>
      <button type="submit">Keep on file</button>
    </form>
  `;
  document.getElementById('edit-profile').onsubmit = (e) => saveProfile(e, staffId);
  setWorkerTypeSelect(staffId, staff.worker_type);
  const remoteAllowed = document.getElementById('remote-clock-allowed');
  if (remoteAllowed) remoteAllowed.onchange = async () => {
    const { error } = await db.from('staff').update({ remote_clock_allowed: remoteAllowed.checked }).eq('id', staffId).eq('owner_id', currentUser.id);
    if (error) {
      remoteAllowed.checked = !remoteAllowed.checked;
      alert(error.message || 'Could not save');
    }
  };
  bindDocumentOpenButtons(tab);
  tab.querySelectorAll('[data-unshare-doc]').forEach((btn) => {
    btn.onclick = () => unshareStaffDocument(btn.getAttribute('data-unshare-doc'), staffId);
  });
  const shareForm = document.getElementById('share-doc');
  if (shareForm) shareForm.onsubmit = async (e) => {
    e.preventDefault();
    const file = document.getElementById('share-doc-file').files[0];
    const emailBox = document.getElementById('share-doc-email');
    const result = await submitSharedStaffDocument({
      staffId,
      staffName: staff.name,
      ownerId: currentUser.id,
      type: document.getElementById('share-doc-type').value,
      title: document.getElementById('share-doc-title').value.trim(),
      file,
      emailNotice: !!(DOCUMENT_EMAIL_NOTICE_ENABLED && emailBox && emailBox.checked),
      sharedBy: currentUser.id
    });
    if (!result || result.cancelled) return;
    if (result.error) return alert(result.error);
    alert(result.message);
    openEmployeeProfile(staffId);
  };
  document.getElementById('keep-doc').onsubmit = async (e) => {
    e.preventDefault();
    const file = document.getElementById('keep-doc-file').files[0];
    const result = await submitPrivateStaffDocument({
      staffId,
      ownerId: currentUser.id,
      type: document.getElementById('keep-doc-type').value,
      file
    });
    if (result.error) return alert(result.error);
    alert(result.message);
    openEmployeeProfile(staffId);
  };
  document.getElementById('show-pin-btn').onclick = () => {
    const input = document.getElementById('edit-pin');
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    document.getElementById('show-pin-btn').textContent = showing ? 'Show' : 'Hide';
  };
  document.getElementById('send-invite-btn').onclick = () => sendPasswordInvite(staffId);
  bindInfoTips(tab);
}

async function sendPasswordInvite(staffId) {
  const button = document.getElementById('send-invite-btn');
  const { data: staff } = await db.from('staff').select('email, starter_form_data, hourly_rate').eq('id', staffId).single();
  if (!staff?.email) return alert('Add an email address first');
  const start = staff.starter_form_data?.agreed_start_date || '';
  const rate = staff.starter_form_data?.agreed_pay_rate || staff.hourly_rate || '';
  if (!start || !(parseFloat(rate) > 0)) return alert('Set the agreed start date and pay rate before sending the invite.');
  if (button) {
    button.disabled = true;
    button.textContent = 'Sending…';
  }
  try {
    await sendEmail({ action: 'portal-invite', staff_id: staffId });
  } catch (err) {
    if (button) {
      button.disabled = false;
      button.textContent = 'Send Invite / Reset Password';
    }
    return alert('Invite failed: ' + (err.message || err));
  }
  const sentAt = new Date().toISOString();
  await db.from('staff').update({
    starter_form_data: { ...(staff.starter_form_data || {}), invite_sent_at: sentAt }
  }).eq('id', staffId);
  alert('Invite sent to ' + staff.email + '.');
  openEmployeeProfile(staffId);
}
window.sendPasswordInvite = sendPasswordInvite;

async function resetStaffPin(staffId) {
  if (!(await appConfirm('Set a new 4-digit clock-in code for this employee?'))) return;
  const pin = String(Math.floor(1000 + Math.random() * 9000));
  const { error } = await db.from('staff').update({ pin }).eq('id', staffId);
  if (error) return alert(error.message);
  alert('New clock-in code: ' + pin);
  openEmployeeProfile(staffId);
}
window.resetStaffPin = resetStaffPin;

async function updateMyPin(e, staffId) {
  e.preventDefault();
  const pin = document.getElementById('member-new-pin').value.trim();
  if (!/^\d{4}$/.test(pin)) return alert('Enter a 4-digit code');
  const { error } = await db.rpc('set_my_clock_pin', { p_staff_id: staffId, p_pin: pin });
  if (error) return alert(error.message);
  alert('Clock-in code updated');
  const { data: staff } = await db.rpc('my_staff_profile');
  const mine = Array.isArray(staff) ? staff[0] : staff;
  if (mine) showMemberPortal(mine);
}
window.updateMyPin = updateMyPin;

async function saveProfile(e, staffId) {
  e.preventDefault();
  const pin = document.getElementById('edit-pin').value.trim();
  if (!/^\d{4}$/.test(pin)) return alert('Clock-in PIN must be 4 digits');
  const first = document.getElementById('edit-first').value.trim();
  const last = document.getElementById('edit-last').value.trim();
  const updates = {
    name: `${first} ${last}`,
    dob: document.getElementById('edit-dob').value || null,
    address: document.getElementById('edit-address').value,
    email: document.getElementById('edit-email').value,
    pin: document.getElementById('edit-pin').value.trim(),
    hourly_rate: parseFloat(document.getElementById('edit-rate').value) || 0
  };
  const workerType = document.getElementById('worker-type-' + staffId)?.value;
  if (workerType) updates.worker_type = workerType;
  const openingRaw = document.getElementById('edit-hol-open')?.value;
  const weekRaw = document.getElementById('edit-hol-days')?.value;
  if (openingRaw != null) {
    const week = weekRaw === '' || weekRaw == null ? 5 : Number(weekRaw);
    const openingInput = document.getElementById('edit-hol-open');
    const openingSaved = holidayOpeningSave(openingInput?.dataset.loaded, openingInput?.dataset.date, openingRaw);
    if (openingSaved.error) return alert(openingSaved.error);
    if (!Number.isFinite(week) || week < 0 || week > 7) return alert('Days worked per week must be between 0 and 7.');
    updates.holiday_opening_days = openingSaved.days;
    updates.holiday_opening_date = openingSaved.date;
    updates.holiday_days_per_week = week;
  }
  const { data: existing } = await db.from('staff').select('starter_form_data, hourly_rate').eq('id', staffId).eq('owner_id', currentUser.id).single();
  const previous = parseFloat(existing?.hourly_rate) || 0;
  updates.starter_form_data = {
    ...(existing?.starter_form_data || {}),
    agreed_start_date: document.getElementById('edit-start')?.value || '',
    agreed_pay_rate: updates.hourly_rate ? String(updates.hourly_rate) : ''
  };
  const photoFile = document.getElementById('photo-upload').files[0];
  if (photoFile) {
    const path = `${currentUser.id}/${staffId}/photo-${Date.now()}`;
    const { error: upErr } = await db.storage.from('photos').upload(path, photoFile);
    if (!upErr) updates.photo_url = path;
  }
  const holidayUpdate = {};
  if (Object.prototype.hasOwnProperty.call(updates, 'holiday_opening_days')) {
    holidayUpdate.holiday_opening_days = updates.holiday_opening_days;
    holidayUpdate.holiday_opening_date = updates.holiday_opening_date;
    holidayUpdate.holiday_days_per_week = updates.holiday_days_per_week;
    delete updates.holiday_opening_days;
    delete updates.holiday_opening_date;
    delete updates.holiday_days_per_week;
  }
  const { error } = await db.from('staff').update(updates).eq('id', staffId).eq('owner_id', currentUser.id);
  if (error) return alert(error.message);
  let holidayNote = '';
  if (Object.keys(holidayUpdate).length) {
    const saved = await db.from('staff').update(holidayUpdate).eq('id', staffId).eq('owner_id', currentUser.id);
    if (saved.error) {
      if (/column|schema cache|holiday_opening|holiday_days_per_week/i.test(saved.error.message || '')) {
        holidayNote = ' The holiday database update still needs to be run before opening balances can be saved.';
      } else {
        return alert(saved.error.message);
      }
    }
  }
  await recordPayRate(staffId, updates.hourly_rate, previous, updates.starter_form_data.agreed_start_date);
  alert('Saved.' + holidayNote);
  openEmployeeProfile(staffId);
}

async function showEmployeeProfile(staffId) {
  const { data: staff } = await db.from('staff').select('*').eq('id', staffId).single();
  const { data: clocks } = await db.from('clocks').select('*').eq('staff_id', staffId).order('timestamp', { ascending: false });
  const hours = calculateHours(clocks || []);
  alert(`${staff.name}\nTotal hours logged: ${hours.toFixed(2)}\n\n(Full document upload available in admin for now)`);
}

function calculateHours(entries) {
  let total = 0;
  let lastIn = null;
  entries.forEach(e => {
    const ts = new Date(e.timestamp);
    if (e.type === 'in' || e.type === 'break_end') lastIn = ts;
    else if ((e.type === 'out' || e.type === 'break_start') && lastIn) {
      total += (ts - lastIn) / (1000 * 60 * 60);
      lastIn = null;
    }
  });
  return total;
}

function workedHours(entries, now) {
  const sorted = [...(entries || [])].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  let hours = calculateHours(sorted);
  const last = sorted.at(-1);
  const open = !!(last && last.type !== 'out');
  let running = false;
  if (open && (last.type === 'in' || last.type === 'break_end')) {
    const extra = (now - new Date(last.timestamp)) / 3600000;
    if (extra > 0) {
      hours += extra;
      running = true;
    }
  }
  return { hours, open, running };
}

function shiftsFromClocks(entries) {
  const sorted = [...(entries || [])].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  const shifts = [];
  let current = null;
  sorted.forEach(entry => {
    if (entry.type === 'in') {
      current = { events: [entry], start: new Date(entry.timestamp) };
      shifts.push(current);
      return;
    }
    if (!current) return;
    current.events.push(entry);
    if (entry.type === 'out') current = null;
  });
  return shifts;
}

function dayFigures(entries, dateStr, now) {
  const today = toDateString(now);
  const shifts = shiftsFromClocks(entries).filter(shift => toDateString(shift.start) === dateStr);
  let hours = 0;
  let open = false;
  let running = false;
  shifts.forEach(shift => {
    const closed = shift.events.some(entry => entry.type === 'out');
    if (!closed && dateStr < today) {
      open = true;
      return;
    }
    hours += workedHours(shift.events, now).hours;
    if (!closed) {
      open = true;
      running = true;
    }
  });
  return { hours, open, running, notOut: open && dateStr < today };
}

function rateForDay(history, staffId, dateStr, fallback) {
  if (!history) return fallback > 0 ? fallback : 0;
  const rows = history
    .filter(r => r.staff_id === staffId && parseFloat(r.hourly_rate) > 0)
    .sort((a, b) => String(a.effective_from).localeCompare(String(b.effective_from)));
  if (!rows.length) return fallback > 0 ? fallback : 0;
  const applicable = rows.filter(r => String(r.effective_from).slice(0, 10) <= dateStr);
  const chosen = applicable.length ? applicable.at(-1) : rows[0];
  return parseFloat(chosen.hourly_rate) || 0;
}

function shownHours(hours) {
  return Math.round((hours || 0) * 10) / 10;
}

function formatHours(hours) {
  return shownHours(hours).toFixed(1);
}

function formatPay(amount) {
  return (Math.round(amount * 100) / 100).toFixed(2);
}

async function recordPayRate(staffId, newRate, previousRate, startDate) {
  const today = toDateString(new Date());
  const { data: existing, error } = await db.from('pay_rates')
    .select('effective_from, hourly_rate')
    .eq('staff_id', staffId)
    .eq('owner_id', currentUser.id);
  if (error) {
    if (/pay_rates|schema cache|relation|does not exist/i.test(error.message || '')) return;
    alert(error.message);
    return;
  }
  const rows = existing || [];
  if (!(newRate > 0) && !rows.length) return;
  const start = /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? startDate : '2000-01-01';
  const effective = rows.length ? today : start;
  const { error: saveError } = await db.from('pay_rates').upsert({
    owner_id: currentUser.id,
    staff_id: staffId,
    hourly_rate: newRate,
    effective_from: effective
  }, { onConflict: 'staff_id,effective_from' });
  if (saveError && !/pay_rates|schema cache|relation|does not exist/i.test(saveError.message || '')) {
    alert(saveError.message);
  }
}

async function ownerSession() {
  const { data } = await db.auth.getSession();
  const userId = data?.session?.user?.id;
  if (!userId || !currentUser || userId !== currentUser.id) return null;
  return userId;
}

function hoursBetween(start, end) {
  if (!start || !end) return 0;
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  let mins = (eh * 60 + em) - (sh * 60 + sm);
  if (mins < 0) mins += 24 * 60;
  return mins / 60;
}

function getWeekRange(offsetWeeks = 0) {
  const now = new Date();
  const day = now.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(now);
  monday.setDate(now.getDate() + diffToMonday + (offsetWeeks * 7));
  monday.setHours(0, 0, 0, 0);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  sunday.setHours(23, 59, 59, 999);
  return { start: monday, end: sunday };
}

function toDateString(d) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseLocalDate(str) {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function formatDate(d) {
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

function timesheetShowsPay() {
  return !timesheetActor || !!timesheetActor.canPay;
}

function timesheetPayHidden() {
  if (!timesheetActor) return false;
  if (!timesheetShowsPay()) return true;
  return !!(timesheetGrid && timesheetGrid.omitPay);
}

function timesheetBusinessId() {
  if (timesheetActor && timesheetActor.ownerId) return timesheetActor.ownerId;
  return currentUser && currentUser.id;
}

function timesheetRoot() {
  const id = timesheetActor && timesheetActor.rootId ? timesheetActor.rootId : 'timesheets-tab';
  return document.getElementById(id);
}

function timesheetEl(id) {
  const root = timesheetRoot();
  if (!root) return null;
  return root.querySelector('#' + id);
}

function timesheetLockedStaff(staffId) {
  return !!(timesheetActor && timesheetActor.selfStaffId && String(timesheetActor.selfStaffId) === String(staffId));
}

function getDateRange() {
  if (selectedRange === 'custom') {
    const from = timesheetEl('date-from')?.value;
    const to = timesheetEl('date-to')?.value;
    if (!from || !to) return null;
    const start = parseLocalDate(from); start.setHours(0,0,0,0);
    const end = parseLocalDate(to); end.setHours(23,59,59,999);
    if (start > end) return null;
    return { start, end };
  }
  return getWeekRange(timesheetWeekOffset);
}

function timesheetRangeMessage() {
  if (selectedRange !== 'custom') return '';
  const from = timesheetEl('date-from')?.value;
  const to = timesheetEl('date-to')?.value;
  if (!from || !to) return 'Select start and end dates';
  if (parseLocalDate(from) > parseLocalDate(to)) return 'Start date must be on or before the end date';
  return '';
}

function rangeKey(range) {
  if (!range) return '';
  return toDateString(range.start) + '|' + toDateString(range.end);
}

function updateRangeDisplay() {
  const display = timesheetEl('range-display');
  if (!display) return;
  const waiting = timesheetRangeMessage();
  if (waiting) {
    display.textContent = waiting;
    return;
  }
  const range = getDateRange();
  display.textContent = range ? `${formatDate(range.start)} – ${formatDate(range.end)}` : '';
}

function onTimesheetDates() {
  updateRangeDisplay();
  loadTimesheetSummary();
}
window.onTimesheetDates = onTimesheetDates;

function shiftTimesheetWeek(delta) {
  if (selectedRange === 'custom') {
    const fromEl = timesheetEl('date-from');
    const toEl = timesheetEl('date-to');
    const from = fromEl && fromEl.value;
    const to = toEl && toEl.value;
    if (!from || !to || parseLocalDate(from) > parseLocalDate(to)) {
      updateRangeDisplay();
      loadTimesheetSummary();
      return;
    }
    const start = parseLocalDate(from);
    const end = parseLocalDate(to);
    start.setDate(start.getDate() + delta * 7);
    end.setDate(end.getDate() + delta * 7);
    fromEl.value = toDateString(start);
    toEl.value = toDateString(end);
    updateRangeDisplay();
    loadTimesheetSummary();
    return;
  }
  timesheetWeekOffset += delta;
  updateRangeDisplay();
  loadTimesheetSummary();
}
window.shiftTimesheetWeek = shiftTimesheetWeek;

async function loadTimesheets(actor) {
  timesheetActor = actor || null;
  const tab = timesheetRoot();
  if (!tab) return;
  tab.innerHTML = `
    <h3>Hours Export</h3>
    <div style="margin-bottom:1rem;">
      <button onclick="setRange('this-week')">This Week</button>
      <button onclick="setRange('last-week')">Last Week</button>
      <button onclick="setRange('custom')">Custom</button>
      <div style="display:flex; align-items:center; gap:1rem; margin:0.75rem 0;">
        <button type="button" onclick="shiftTimesheetWeek(-1)" style="font-size:1.2rem;">${esc('< Previous week')}</button>
        <div id="range-display" style="margin:0; flex:1; text-align:center; font-weight:600; color:#2563eb;"></div>
        <button type="button" onclick="shiftTimesheetWeek(1)" style="font-size:1.2rem;">${esc('Next week >')}</button>
      </div>
      <div id="custom-range" style="display:${selectedRange === 'custom' ? 'block' : 'none'}; margin:0.5rem 0;">
        <label>Start date<br><input type="date" id="date-from" onchange="onTimesheetDates()"></label>
        <label style="margin-left:1rem;">End date<br><input type="date" id="date-to" onchange="onTimesheetDates()"></label>
      </div>
      <button type="button" data-export-button onclick="openExportMenu(this, 'timesheets')">Export</button>
    </div>
    <div id="timesheet-summary" style="margin-top:1.5rem;"></div>
  `;
  updateRangeDisplay();
  loadTimesheetSummary();
  if (timesheetTimer) clearInterval(timesheetTimer);
  timesheetTimer = setInterval(() => {
    if (!timesheetActor) {
      const summary = document.getElementById('timesheet-summary');
      const openTab = document.getElementById('timesheets-tab');
      if (!summary || !openTab || !openTab.contains(summary)) {
        clearInterval(timesheetTimer);
        timesheetTimer = null;
        return;
      }
    } else {
      const summary = timesheetEl('timesheet-summary');
      const root = timesheetRoot();
      const screen = document.getElementById('manager-screen');
      if (!summary || !root || !root.contains(summary) || !screen || !screen.classList.contains('active')) {
        clearInterval(timesheetTimer);
        timesheetTimer = null;
        return;
      }
    }
    loadTimesheetSummary();
  }, 60000);
}

async function buildTimesheetModel() {
  const range = getDateRange();
  if (!range) return null;
  const businessId = timesheetBusinessId();
  if (!businessId) return null;
  if (!timesheetActor && !(await ownerSession())) return null;
  timesheetLoadError = '';
  const now = new Date();
  const today = toDateString(now);
  const fetchStart = new Date(range.start.getTime() - 36 * 60 * 60 * 1000);
  const fetchEnd = new Date(range.end.getTime() + 36 * 60 * 60 * 1000);
  let clocks = [];
  let staff = [];
  let history = null;
  let payMissing = false;
  let payUnavailable = false;
  let payNote = '';
  const showPay = timesheetShowsPay();
  if (!timesheetActor) {
    const clockRes = await db.from('clocks')
      .select('*, staff(name, email)')
      .eq('owner_id', currentUser.id)
      .gte('timestamp', fetchStart.toISOString())
      .lte('timestamp', fetchEnd.toISOString())
      .order('timestamp');
    clocks = clockRes.data;
    const staffRes = await db.from('staff').select('id, name, email, hourly_rate, worker_type, archived').eq('owner_id', currentUser.id).order('name');
    staff = staffRes.data;
    const rateQuery = await db.from('pay_rates').select('staff_id, hourly_rate, effective_from').eq('owner_id', currentUser.id);
    history = rateQuery.error ? null : (rateQuery.data || []);
  } else {
    let clockRes = await db.from('clocks')
      .select('id, staff_id, type, timestamp, source')
      .eq('owner_id', businessId)
      .gte('timestamp', fetchStart.toISOString())
      .lte('timestamp', fetchEnd.toISOString())
      .order('timestamp');
    if (clockRes.error && /source|schema cache|column/i.test(clockRes.error.message || '')) {
      clockRes = await db.from('clocks')
        .select('id, staff_id, type, timestamp')
        .eq('owner_id', businessId)
        .gte('timestamp', fetchStart.toISOString())
        .lte('timestamp', fetchEnd.toISOString())
        .order('timestamp');
    }
    if (clockRes.error) {
      timesheetLoadError = clockRes.error.message || 'Could not load timesheets';
      return null;
    }
    clocks = clockRes.data || [];
    const staffRes = await db.rpc('manager_staff_rows');
    if (staffRes.error) {
      timesheetLoadError = staffRes.error.message || 'Could not load employees';
      return null;
    }
    staff = (staffRes.data || []).slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    if (showPay) {
      const payRes = await db.rpc('manager_pay_rates');
      if (payRes.error) {
        payMissing = true;
        history = null;
        payUnavailable = /manager_pay_rates|schema cache|does not exist|function/i.test(payRes.error.message || '');
        if (!payUnavailable) payNote = payRes.error.message || 'Pay rates could not be loaded.';
      } else {
        let rows = payRes.data;
        if (typeof rows === 'string') {
          try { rows = JSON.parse(rows); } catch (e) { rows = []; }
        }
        if (!Array.isArray(rows)) rows = [];
        const current = {};
        history = [];
        rows.forEach((row) => {
          current[row.staff_id] = parseFloat(row.hourly_rate) || 0;
          (Array.isArray(row.rates) ? row.rates : []).forEach((rate) => {
            history.push({
              staff_id: row.staff_id,
              hourly_rate: rate.hourly_rate,
              effective_from: rate.effective_from
            });
          });
        });
        staff = staff.map((person) => ({ ...person, hourly_rate: current[person.id] || 0 }));
      }
    }
  }
  const includePay = showPay && !payMissing;
  const byStaff = {};
  (staff || []).forEach(s => byStaff[s.id] = { name: s.name, email: s.email, rate: parseFloat(s.hourly_rate) || 0, workerType: s.worker_type || '', archived: s.archived === true, clocks: [] });
  (clocks || []).forEach(c => {
    if (!byStaff[c.staff_id]) return;
    byStaff[c.staff_id].clocks.push(c);
  });
  const dates = [];
  for (let d = new Date(range.start); d <= range.end; d.setDate(d.getDate() + 1)) {
    dates.push({
      key: toDateString(d),
      label: d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
    });
  }
  // staff.archived has no date, so this cannot tell which weeks they were still
  // employed. Show an archived employee only when a clock falls on a visible
  // day in this range. A clock that is only in the 36-hour fetch window does not count.
  const visibleDays = new Set(dates.map(date => date.key));
  const dayHours = {};
  const dayPay = {};
  const daySoFar = {};
  dates.forEach(date => { dayHours[date.key] = 0; dayPay[date.key] = 0; daySoFar[date.key] = false; });
  let weekHours = 0;
  let weekPay = 0;
  let weekSoFar = false;
  const people = Object.entries(byStaff).filter(([, s]) => {
    if (!s.archived) return true;
    return s.clocks.some(clock => visibleDays.has(toDateString(new Date(clock.timestamp))));
  }).map(([id, s]) => {
    let rowHours = 0;
    let rowPay = 0;
    let rowSoFar = false;
    const days = {};
    dates.forEach(date => {
      const figures = dayFigures(s.clocks, date.key, now);
      const phone = s.clocks.some((clock) => clock.source === 'remote' && toDateString(new Date(clock.timestamp)) === date.key);
      const shown = shownHours(figures.hours);
      const notOut = figures.notOut;
      const soFar = figures.running && date.key === today;
      const hourlyPay = isHourlyWorker(s.workerType);
      const rate = includePay ? rateForDay(history, id, date.key, s.rate) : 0;
      const pay = includePay && hourlyPay && shown > 0 && rate > 0 ? shown * rate : 0;
      if (shown > 0) {
        rowHours += shown;
        rowPay += pay;
        dayHours[date.key] += shown;
        dayPay[date.key] += pay;
        weekHours += shown;
        weekPay += pay;
        if (soFar) {
          rowSoFar = true;
          daySoFar[date.key] = true;
          weekSoFar = true;
        }
      }
      let hoursLabel = '';
      let payLabel = '';
      if (!notOut && (shown > 0 || soFar)) {
        hoursLabel = formatHours(shown) + (soFar ? ' so far' : '');
        if (includePay) {
          if (!hourlyPay) payLabel = s.workerType === 'salaried' ? 'Salaried' : (s.workerType || 'Not set');
          else if (pay > 0) payLabel = '£' + formatPay(pay) + (soFar ? ' so far' : '');
        }
      }
      days[date.key] = { notOut, soFar, open: figures.open, hoursLabel, payLabel, phone };
    });
    const totalPayLabel = !includePay
      ? ''
      : (!isHourlyWorker(s.workerType)
        ? (s.workerType === 'salaried' ? 'Salaried' : (s.workerType || 'Not set'))
        : (rowPay > 0 ? '£' + formatPay(rowPay) + (rowSoFar ? ' so far' : '') : ''));
    return {
      id,
      name: s.name,
      email: s.email || '',
      days,
      totalHours: rowHours > 0 ? formatHours(rowHours) + (rowSoFar ? ' so far' : '') : '',
      totalPay: totalPayLabel,
      soFar: rowSoFar
    };
  });
  return {
    rangeLabel: `${formatDate(range.start)} – ${formatDate(range.end)}`,
    rangeKey: rangeKey(range),
    dates,
    people,
    omitPay: !includePay,
    payUnavailable: payUnavailable,
    payNote,
    totals: {
      days: Object.fromEntries(dates.map(date => [date.key, {
        hours: dayHours[date.key] > 0 ? formatHours(dayHours[date.key]) : '',
        pay: includePay && dayPay[date.key] > 0 ? '£' + formatPay(dayPay[date.key]) + (daySoFar[date.key] ? ' so far' : '') : '',
        soFar: daySoFar[date.key]
      }])),
      hours: weekHours > 0 ? formatHours(weekHours) + (weekSoFar ? ' so far' : '') : '',
      pay: includePay && weekPay > 0 ? '£' + formatPay(weekPay) + (weekSoFar ? ' so far' : '') : '',
      soFar: weekSoFar
    }
  };
}

function dayCellParts(cell) {
  if (!cell) return { top: '', bottom: '' };
  if (cell.notOut) return { top: 'Not out', bottom: '' };
  if (cell.hoursLabel !== undefined || cell.payLabel !== undefined) {
    return { top: cell.hoursLabel || '', bottom: cell.payLabel || '' };
  }
  return { top: cell.hours || '', bottom: cell.pay || '' };
}

function timesheetCellPlain(cell) {
  const parts = dayCellParts(cell);
  if (!parts.top && !parts.bottom) return '';
  if (!parts.bottom) return parts.top;
  return parts.top + '\n' + parts.bottom;
}

async function loadTimesheetSummary() {
  const summary = timesheetEl('timesheet-summary');
  if (!summary) return;
  const token = ++timesheetLoadToken;
  const range = getDateRange();
  if (!range) {
    timesheetGrid = null;
    const message = timesheetRangeMessage();
    summary.innerHTML = message ? `<p>${esc(message)}</p>` : '';
    return;
  }
  const model = await buildTimesheetModel();
  if (token !== timesheetLoadToken) return;
  if (rangeKey(getDateRange()) !== rangeKey(range)) return;
  timesheetGrid = model;
  if (!model) {
    summary.innerHTML = timesheetLoadError ? `<p style="color:#dc2626;">${esc(timesheetLoadError)}</p>` : '';
    return;
  }
  if (!model.people.length) {
    summary.innerHTML = '<p>No employees yet.</p>';
    return;
  }
  const hidePay = !!model.omitPay;
  const th = 'border:1px solid #cbd5e1; padding:0.5rem; background:#4b5563; color:#ffffff; text-align:center; font-weight:650;';
  let note = 'Click a day to correct a missed clock-in, break or clock-out.';
  if (!hidePay) note += ' Pay is gross pay for hourly staff only. Salaried staff are shown as hours, not an hourly amount. It excludes employer National Insurance, pension and holiday pay.';
  if (timesheetActor) note += ' You cannot change your own clock times.';
  if (model.payUnavailable) note += ' Pay rates stay hidden until the Pay database update has been run.';
  else if (model.payNote) note += ' ' + model.payNote;
  let html = `<h4>Daily Hours Summary</h4>
    <p style="color:#64748b; margin-top:0;">${esc(note)}</p>
    <div style="overflow-x:auto; margin-bottom:1rem;"><table style="border-collapse:collapse; width:100%; min-width:760px; background:white;"><thead><tr><th style="${th}">Team Member</th>`;
  model.dates.forEach(date => {
    html += `<th style="${th}">${date.label}</th>`;
  });
  html += `<th style="${th}">Total</th>`;
  if (!hidePay) html += `<th style="${th}">Pay</th>`;
  html += `<th style="${th}">Actions</th></tr></thead><tbody>`;
  model.people.forEach((person, index) => {
    const zebra = index % 2 === 0 ? 'background:#f3f4f6;' : '';
    html += `<tr style="${zebra}"><td style="border:1px solid #e2e8f0; padding:0.5rem; font-weight:600; text-align:left;">${esc(person.name)}</td>`;
    const locked = timesheetLockedStaff(person.id);
    model.dates.forEach(date => {
      const cell = person.days[date.key];
      const colour = cell.notOut ? 'background:#fef2f2; color:#b91c1c; font-weight:650;' : (cell.soFar ? 'font-style:italic;' : '');
      const hours = cell.notOut ? 'Not out' : (cell.hoursLabel || '');
      const phone = cell.phone ? '<div style="font-size:0.7rem; color:#64748b;">phone</div>' : '';
      const payLine = !hidePay && !cell.notOut && cell.payLabel ? `<div style="font-size:0.75rem; color:#64748b;">${esc(cell.payLabel)}</div>` : '';
      const title = locked
        ? 'You cannot change your own times'
        : (cell.notOut || cell.open ? 'Not clocked out. Click to add the missing time.' : 'Click to correct times');
      const pointer = locked ? 'cursor:default;' : 'cursor:pointer;';
      html += `<td class="${locked ? '' : 'day-cell'}" data-staff="${person.id}" data-date="${date.key}" data-name="${esc(person.name)}" title="${title}" style="border:1px solid #e2e8f0; padding:0.5rem; text-align:center; ${pointer} ${colour}">${hours}${phone}${payLine}</td>`;
    });
    const rowStyle = person.soFar ? 'font-style:italic;' : '';
    html += `<td style="border:1px solid #e2e8f0; padding:0.5rem; text-align:center; font-weight:600; ${rowStyle}">${esc(person.totalHours)}</td>`;
    if (!hidePay) html += `<td style="border:1px solid #e2e8f0; padding:0.5rem; text-align:center; ${rowStyle}">${esc(person.totalPay)}</td>`;
    html += `<td style="border:1px solid #e2e8f0; padding:0.25rem; text-align:center;"><button onclick="sendTimesheetToMember('${person.id}','${esc(person.name)}','${esc(person.email)}')" style="font-size:0.8rem;">Send to member</button></td></tr>`;
  });
  html += `<tr style="${model.people.length % 2 === 0 ? 'background:#f3f4f6;' : ''} font-weight:700;"><td style="border:1px solid #e2e8f0; padding:0.5rem; text-align:left;">Total</td>`;
  model.dates.forEach(date => {
    const cell = model.totals.days[date.key];
    const style = cell.soFar ? 'font-style:italic;' : '';
    const payLine = !hidePay && cell.pay ? `<div style="font-size:0.75rem;">${esc(cell.pay)}</div>` : '';
    html += `<td style="border:1px solid #e2e8f0; padding:0.5rem; text-align:center; ${style}">${esc(cell.hours)}${payLine}</td>`;
  });
  html += `<td style="border:1px solid #e2e8f0; padding:0.5rem; text-align:center; ${model.totals.soFar ? 'font-style:italic;' : ''}">${esc(model.totals.hours)}</td>`;
  if (!hidePay) html += `<td style="border:1px solid #e2e8f0; padding:0.5rem; text-align:center; ${model.totals.soFar ? 'font-style:italic;' : ''}">${esc(model.totals.pay)}</td>`;
  html += '<td style="border:1px solid #e2e8f0; padding:0.5rem;"></td></tr></tbody></table></div>';
  summary.innerHTML = html;
  summary.querySelectorAll('.day-cell').forEach(cell => {
    cell.onclick = () => openDayEditor(cell.dataset.staff, cell.dataset.date, cell.dataset.name);
  });
}

function csvField(value) {
  return '"' + String(value ?? '').replace(/"/g, '""') + '"';
}

function timesheetFileName(ext, kind, rangeLabel) {
  const who = kind === 'staff' ? 'staff' : 'owner';
  const label = (rangeLabel || '').replace(/[^0-9A-Za-z]+/g, '-').replace(/^-|-$/g, '');
  return `timesheet-${who}-${label || 'export'}.${ext}`;
}

async function timesheetModelForExport(kind) {
  const key = rangeKey(getDateRange());
  if (!key) {
    timesheetGrid = null;
    alert('Select a date range first');
    return null;
  }
  const built = await buildTimesheetModel();
  if (rangeKey(getDateRange()) !== key || !built || built.rangeKey !== key) {
    timesheetGrid = null;
    alert(getDateRange() ? (timesheetActor ? (timesheetLoadError || 'Open Timesheets first.') : 'Open Timesheets while signed in as the business first.') : 'Select a date range first');
    return null;
  }
  timesheetGrid = built;
  const model = timesheetExportModel(kind);
  if (!model || model.rangeKey !== key) {
    alert(timesheetActor ? (timesheetLoadError || 'Open Timesheets first.') : 'Open Timesheets while signed in as the business first.');
    return null;
  }
  if (!model.people.length) {
    alert('No employees to export.');
    return null;
  }
  return model;
}

function timesheetExportModel(kind) {
  if (!timesheetGrid || kind !== 'staff') return timesheetGrid;
  const blankPay = (cell) => ({ ...cell, pay: '', payLabel: '' });
  return {
    ...timesheetGrid,
    omitPay: true,
    title: 'Time Rogue timesheet (staff)',
    note: '',
    people: timesheetGrid.people.map(person => ({
      ...person,
      totalPay: '',
      days: Object.fromEntries(Object.entries(person.days).map(([key, cell]) => [key, blankPay(cell)]))
    })),
    totals: {
      ...timesheetGrid.totals,
      pay: '',
      days: Object.fromEntries(Object.entries(timesheetGrid.totals.days).map(([key, cell]) => [key, blankPay(cell)]))
    }
  };
}

async function exportTimesheetCsv(kind) {
  const model = await timesheetModelForExport(kind);
  if (!model) return;
  const includePay = kind !== 'staff' && !model.omitPay;
  const header = ['Employee', ...model.dates.map(date => date.label), 'Total hours'];
  if (includePay) header.push('Pay');
  const lines = [header.map(csvField).join(',')];
  model.people.forEach(person => {
    const row = [person.name, ...model.dates.map(date => timesheetCellPlain(person.days[date.key])), person.totalHours];
    if (includePay) row.push(person.totalPay);
    lines.push(row.map(csvField).join(','));
  });
  const total = ['Total', ...model.dates.map(date => timesheetCellPlain(model.totals.days[date.key])), model.totals.hours];
  if (includePay) total.push(model.totals.pay);
  lines.push(total.map(csvField).join(','));
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = timesheetFileName('csv', kind, model.rangeLabel);
  a.click();
}
window.exportTimesheetCsv = exportTimesheetCsv;

function pdfTextWidth(value, size) {
  let units = 0;
  for (const ch of String(value || '')) {
    if (ch >= '0' && ch <= '9') units += 556;
    else if (ch === ' ' || ch === '.' || ch === ',') units += 278;
    else if (ch === '£') units += 556;
    else units += 500;
  }
  return units / 1000 * size;
}

function pdfCentered(x, width, value, size) {
  return x + Math.max(2, (width - pdfTextWidth(value, size)) / 2);
}

function pdfEscape(value) {
  return String(value ?? '').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/£/g, '\\243');
}

function buildTimesheetPdf(model) {
  const dayGroups = [];
  for (let i = 0; i < model.dates.length; i += 7) dayGroups.push(model.dates.slice(i, i + 7));
  if (!dayGroups.length) dayGroups.push([]);
  const pageW = 842;
  const pageH = 595;
  const margin = 28;
  const rowH = model.rowH || 34;
  const perPage = rowH > 36 ? 8 : 12;
  const sheets = [];
  dayGroups.forEach((dates, groupIndex) => {
    const lastDays = groupIndex === dayGroups.length - 1;
    const chunks = [];
    for (let i = 0; i < model.people.length; i += perPage) chunks.push(model.people.slice(i, i + perPage));
    if (!chunks.length) chunks.push([]);
    chunks.forEach((people, chunkIndex) => {
      sheets.push({ dates, people, lastDays, showTotals: !model.omitTotals && chunkIndex === chunks.length - 1, rowStart: chunkIndex * perPage });
    });
  });
  const streams = sheets.map(sheet => {
    const headers = [{ text: 'Employee' }, ...sheet.dates.map(date => ({ text: date.label }))];
    if (sheet.lastDays) {
      headers.push({ text: model.hoursHeader || 'Total hours' });
      if (!model.omitPay) headers.push({ text: model.payHeader || 'Pay' });
    }
    const body = sheet.people.map(person => {
      const row = [{ text: person.name }, ...sheet.dates.map(date => ({ split: dayCellParts(person.days[date.key]) }))];
      if (sheet.lastDays) {
        row.push({ text: person.totalHours });
        if (!model.omitPay) row.push({ text: person.totalPay });
      }
      return row;
    });
    if (sheet.showTotals) {
      const total = [{ text: model.totalLabel || 'Total', bold: true }, ...sheet.dates.map(date => ({ split: dayCellParts(model.totals.days[date.key]) }))];
      if (sheet.lastDays) {
        total.push({ text: model.totals.hours });
        if (!model.omitPay) total.push({ text: model.totals.pay });
      }
      body.push(total);
    }
    const nameW = 130;
    const otherW = (pageW - margin * 2 - nameW) / Math.max(1, headers.length - 1);
    let y = pageH - margin;
    let out = '0.5 w\n';
    const textAt = (x, yy, size, line) => `BT /F1 ${size} Tf ${x.toFixed(1)} ${yy.toFixed(1)} Td (${pdfEscape(line)}) Tj ET\n`;
    out += textAt(margin, y - 12, 14, model.title || 'Time Rogue timesheet');
    y -= 22;
    out += textAt(margin, y - 10, 9, model.rangeLabel);
    y -= 16;
    const note = model.note === '' ? '' : (model.note || 'Pay is gross hourly pay only. Salaried staff are hours only. Excludes employer NI, pension and holiday pay.');
    if (note) {
      out += textAt(margin, y - 8, 7, note);
      y -= 18;
    }
    const drawRow = (cells, options) => {
      let x = margin;
      if (options.header) out += '0.32 g\n';
      else if (options.shade) out += '0.945 g\n';
      cells.forEach((cell, index) => {
        const w = index === 0 ? nameW : otherW;
        const bottom = y - rowH;
        if (options.header || options.shade) out += `${x.toFixed(1)} ${bottom.toFixed(1)} ${w.toFixed(1)} ${rowH.toFixed(1)} re f\n`;
        x += w;
      });
      out += '0 g\n0 0 0 RG\n';
      if (options.header) out += '1 1 1 rg\n';
      x = margin;
      cells.forEach((cell, index) => {
        const w = index === 0 ? nameW : otherW;
        const bottom = y - rowH;
        out += `${x.toFixed(1)} ${bottom.toFixed(1)} ${w.toFixed(1)} ${rowH.toFixed(1)} re S\n`;
        if (cell.split) {
          const topLines = String(cell.split.top || '').split('\n').map(line => line.trim()).filter(Boolean).slice(0, 2);
          const bottomText = String(cell.split.bottom || '').slice(0, 22);
          const mid = y - rowH / 2;
          out += `${x.toFixed(1)} ${mid.toFixed(1)} m ${(x + w).toFixed(1)} ${mid.toFixed(1)} l S\n`;
          if (topLines.length > 1) {
            out += textAt(pdfCentered(x, w, topLines[0], 7), mid + 14, 7, topLines[0].slice(0, 22));
            out += textAt(pdfCentered(x, w, topLines[1], 7), mid + 4, 7, topLines[1].slice(0, 22));
          } else {
            out += textAt(pdfCentered(x, w, topLines[0] || '', 8), mid + 4, 8, (topLines[0] || '').slice(0, 22));
          }
          out += textAt(pdfCentered(x, w, bottomText, 7), bottom + 5, 7, bottomText);
        } else {
          const size = options.header ? 8 : 7;
          const value = String(cell.text || '').slice(0, 28);
          const left = index === 0 && !options.header ? x + 4 : pdfCentered(x, w, value, size);
          out += textAt(left, bottom + 13, size, value);
        }
        x += w;
      });
      if (options.header) out += '0 0 0 rg\n';
      y -= rowH;
    };
    drawRow(headers, { header: true });
    body.forEach((row, index) => drawRow(row, { shade: (sheet.rowStart + index) % 2 === 0 }));
    if (!out.endsWith('\n')) out += '\n';
    return out;
  });
  const objects = [];
  const add = (body) => { objects.push(body); return objects.length; };
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pageRefs = [];
  streams.forEach(stream => {
    const contentId = add(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
    const pageId = add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Contents ${contentId} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
    pageRefs.push(`${pageId} 0 R`);
  });
  objects[1] = `<< /Type /Pages /Kids [${pageRefs.join(' ')}] /Count ${pageRefs.length} >>`;
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((body, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  offsets.slice(1).forEach(offset => { pdf += `${String(offset).padStart(10, '0')} 00000 n \n`; });
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return pdf;
}

async function exportTimesheetPdf(kind) {
  const model = await timesheetModelForExport(kind);
  if (!model) return;
  const pdf = buildTimesheetPdf(model);
  const blob = new Blob([pdf], { type: 'application/pdf' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = timesheetFileName('pdf', kind, model.rangeLabel);
  a.click();
}
window.exportTimesheetPdf = exportTimesheetPdf;

function closeExportMenu() {
  const menu = document.getElementById('export-menu');
  if (menu) menu.remove();
}

function openExportMenu(button, which) {
  const open = document.getElementById('export-menu');
  if (open && open.dataset.which === which) {
    closeExportMenu();
    return;
  }
  closeExportMenu();
  const rows = which === 'schedule'
    ? [
        ['PDF for staff', 'Shifts and hours only', 'pdf', 'staff'],
        ['CSV for staff', 'Shifts and hours only', 'csv', 'staff'],
        ['PDF for you', 'Includes pay rates and wages', 'pdf', 'owner'],
        ['CSV for you', 'Includes pay rates and wages', 'csv', 'owner']
      ]
    : [
        ['PDF for staff', 'Hours only, no pay', 'pdf', 'staff'],
        ['CSV for staff', 'Hours only, no pay', 'csv', 'staff'],
        ['PDF for you', 'Includes pay', 'pdf', 'owner'],
        ['CSV for you', 'Includes pay', 'csv', 'owner']
      ];
  if (which === 'timesheets' && timesheetPayHidden()) {
    rows.splice(0, rows.length, ...rows.filter((row) => row[3] === 'staff'));
  }
  const menu = document.createElement('div');
  menu.id = 'export-menu';
  menu.dataset.which = which;
  menu.style.cssText = 'position:fixed; z-index:150; background:#fff; color:#0f172a; border:1px solid #e5e1de; border-radius:8px; box-shadow:0 8px 24px rgba(0,0,0,0.12); min-width:240px; padding:0.35rem 0;';
  rows.forEach(([title, detail, format, kind]) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.style.cssText = 'display:block; width:100%; text-align:left; background:transparent; border:none; border-radius:0; padding:0.55rem 0.9rem;';
    const strong = document.createElement('span');
    strong.textContent = title;
    strong.style.cssText = 'display:block; font-weight:600;';
    const sub = document.createElement('span');
    sub.textContent = detail;
    sub.style.cssText = 'display:block; font-size:0.8rem; color:#64748b; font-weight:400;';
    item.append(strong, sub);
    item.onclick = () => {
      closeExportMenu();
      runExport(which, format, kind);
    };
    menu.appendChild(item);
  });
  document.body.appendChild(menu);
  const rect = button.getBoundingClientRect();
  let left = Math.min(rect.left, window.innerWidth - menu.offsetWidth - 8);
  if (left < 8) left = 8;
  let top = rect.bottom + 6;
  if (top + menu.offsetHeight > window.innerHeight - 8) top = Math.max(8, rect.top - menu.offsetHeight - 6);
  menu.style.left = left + 'px';
  menu.style.top = top + 'px';
}
window.openExportMenu = openExportMenu;

function confirmPayExport() {
  try {
    if (localStorage.getItem('timerogue_skip_pay_export_warning') === '1') return Promise.resolve(true);
  } catch (e) {}
  return new Promise(resolve => {
    let modal = document.getElementById('pay-export-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'pay-export-modal';
      modal.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.55); z-index:400; display:flex; align-items:center; justify-content:center; padding:1rem; font-family:Inter,system-ui,sans-serif;';
      modal.innerHTML = `
        <div style="background:#fff; color:#0f172a; border-radius:12px; padding:1.4rem; max-width:420px; width:100%; box-shadow:0 12px 40px rgba(0,0,0,0.18);">
          <div style="display:inline-block; background:#fef2f2; color:#b91c1c; border-radius:999px; padding:0.15rem 0.55rem; font-size:0.8rem; font-weight:700;">Pay included</div>
          <h3 style="margin:0.7rem 0 0.4rem;">Download the copy with wages?</h3>
          <p style="margin:0 0 0.9rem; color:#475569; line-height:1.45;">This file includes hourly rates and gross wages. It is for you only. Use the staff export before sending it to the team.</p>
          <label style="display:flex; gap:0.5rem; align-items:center; font-size:0.9rem; margin-bottom:1rem;"><input type="checkbox" id="pay-export-skip"> Don't show this warning again on this device</label>
          <div style="display:flex; gap:0.5rem; justify-content:flex-end;">
            <button type="button" data-pay-cancel style="background:#fff; color:#0f172a; border:1px solid #e2e8f0; border-radius:8px; padding:0.65rem 1rem;">Cancel</button>
            <button type="button" data-pay-ok style="background:#0f172a; color:#fff; border:none; border-radius:8px; padding:0.65rem 1rem;">Download</button>
          </div>
        </div>`;
      document.body.appendChild(modal);
    }
    const box = document.getElementById('pay-export-skip');
    box.checked = false;
    modal.style.display = 'flex';
    const finish = (ok) => {
      if (ok && box.checked) {
        try { localStorage.setItem('timerogue_skip_pay_export_warning', '1'); } catch (e) {}
      }
      modal.style.display = 'none';
      resolve(ok);
    };
    modal.querySelector('[data-pay-cancel]').onclick = () => finish(false);
    modal.querySelector('[data-pay-ok]').onclick = () => finish(true);
  });
}

async function runExport(which, format, kind) {
  if (which === 'timesheets' && kind !== 'staff' && timesheetPayHidden()) return;
  if (kind !== 'staff') {
    const ok = await confirmPayExport();
    if (!ok) return;
  }
  if (which === 'schedule') {
    if (format === 'csv') exportScheduleCsv(kind);
    else exportSchedulePdf(kind);
    return;
  }
  if (format === 'csv') exportTimesheetCsv(kind);
  else exportTimesheetPdf(kind);
}

function showLegal(which) {
  const terms = document.getElementById('terms');
  const refunds = document.getElementById('refunds');
  if (!terms || !refunds) return;
  terms.style.display = which === 'terms' ? 'block' : 'none';
  refunds.style.display = which === 'refunds' ? 'block' : 'none';
  const el = which === 'terms' ? terms : refunds;
  const admin = document.getElementById('admin-screen');
  if (window.matchMedia('(max-width: 640px)').matches && admin) {
    if (el.parentElement !== admin) admin.appendChild(el);
    admin.scrollTo(0, admin.scrollHeight);
    return;
  }
  window.scrollTo(0, document.body.scrollHeight);
}
window.showLegal = showLegal;

document.addEventListener('mousedown', (event) => {
  const menu = document.getElementById('export-menu');
  if (!menu || menu.contains(event.target)) return;
  if (event.target.closest && event.target.closest('[data-export-button]')) return;
  closeExportMenu();
});

function esc(value) {
  const amp = '&' + 'amp;';
  const lt = '&' + 'lt;';
  const gt = '&' + 'gt;';
  const quot = '&' + 'quot;';
  const apos = '&' + '#39;';
  return String(value ?? '')
    .replace(/&/g, amp)
    .replace(/</g, lt)
    .replace(/>/g, gt)
    .replace(/"/g, quot)
    .replace(/'/g, apos);
}

function dayIsOpen(entries) {
  if (!entries?.length) return false;
  const last = [...entries].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp)).at(-1);
  return last.type !== 'out';
}

function clockTimeValue(ts) {
  return formatHHMM(ts);
}

function normaliseHHMM(value) {
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh > 23 || mm > 59) return null;
  return `${String(hh).padStart(2, '0')}:${match[2]}`;
}

function clockStamp(dateStr, hhmm) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0).toISOString();
}

const CLOCK_LABELS = { in: 'Clock in', break_start: 'Break start', break_end: 'Break end', out: 'Clock out' };

let dayEdit = null;

async function openDayEditor(staffId, date, name) {
  if (timesheetLockedStaff(staffId)) {
    alert('You cannot change your own clock times.');
    return;
  }
  const ownerId = timesheetBusinessId();
  if (!ownerId) return;
  const start = parseLocalDate(date);
  start.setHours(0, 0, 0, 0);
  const end = parseLocalDate(date);
  end.setHours(23, 59, 59, 999);
  const { data, error } = await db.from('clocks')
    .select('*')
    .eq('staff_id', staffId)
    .eq('owner_id', ownerId)
    .gte('timestamp', start.toISOString())
    .lte('timestamp', end.toISOString())
    .order('timestamp');
  if (error) return alert(error.message);
  dayEdit = {
    staffId,
    date,
    name,
    rows: (data || []).map(c => ({
      id: c.id,
      type: c.type,
      time: clockTimeValue(c.timestamp),
      loadedTime: clockTimeValue(c.timestamp),
      loadedType: c.type,
      originalTimestamp: c.original_timestamp || c.timestamp,
      adjusted: !!c.adjusted,
      addedByAdmin: !!c.added_by_admin,
      source: c.source || '',
      isNew: false,
      deleted: false
    }))
  };
  renderDayEditor();
}

function renderDayEditor() {
  let modal = document.getElementById('day-editor');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'day-editor';
    modal.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.55); z-index:4500; display:flex; align-items:center; justify-content:center; padding:1rem; font-family:Inter,system-ui,sans-serif;';
    document.body.appendChild(modal);
  }
  const active = dayEdit.rows.filter(r => !r.deleted);
  const draft = active.map(r => ({ type: r.type, timestamp: clockStamp(dayEdit.date, /^\d{2}:\d{2}$/.test(r.time) ? r.time : '00:00') }));
  draft.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  const hours = calculateHours(draft);
  const open = active.length > 0 && active.slice().sort((a, b) => a.time.localeCompare(b.time)).at(-1).type !== 'out';
  const when = parseLocalDate(dayEdit.date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  const options = Object.entries(CLOCK_LABELS).map(([value, label]) => `<option value="${value}">${label}</option>`).join('');
  modal.innerHTML = `
    <div style="background:#fff; color:#0f172a; border-radius:12px; padding:1.25rem; max-width:560px; width:100%; max-height:90vh; overflow:auto; box-shadow:0 12px 40px rgba(0,0,0,0.18);">
      <h3 style="margin:0;">${esc(when)}</h3>
      <p style="color:#64748b; margin:0.25rem 0 1rem;">${esc(dayEdit.name)}</p>
      <div id="day-editor-rows"></div>
      ${open ? '<p style="background:#fef2f2; color:#b91c1c; border-radius:8px; padding:0.65rem 0.75rem;">Not clocked out. Add a clock-out time to close this day.</p>' : ''}
      ${active.length === 0 ? '<p style="color:#64748b;">No times yet. Add a clock-in.</p>' : ''}
      <button type="button" id="day-editor-add" style="margin:0.5rem 0 1rem;">+ Add a time</button>
      <div style="display:flex; justify-content:space-between; align-items:center; gap:0.75rem;">
        <strong>Paid hours: ${hours.toFixed(1)}</strong>
        <div>
          <button type="button" id="day-editor-cancel">Cancel</button>
          <button type="button" id="day-editor-save">Save</button>
        </div>
      </div>
    </div>`;
  const rows = modal.querySelector('#day-editor-rows');
  dayEdit.rows.forEach((row, index) => {
    if (row.deleted) return;
    const line = document.createElement('div');
    line.style.cssText = 'display:grid; grid-template-columns:150px 110px 1fr auto; gap:0.5rem; align-items:center; padding:0.55rem 0; border-top:1px solid #e2e8f0;';
    const note = row.source === 'remote'
      ? 'Phone'
      : (row.isNew || row.addedByAdmin
        ? 'Added by admin'
        : (row.adjusted && row.originalTimestamp ? `Adjusted · was ${clockTimeValue(row.originalTimestamp)}` : ''));
    line.innerHTML = `
      <select data-field="type" style="padding:0.45rem;">${options}</select>
      <input data-field="time" type="text" inputmode="numeric" maxlength="5" placeholder="HH:MM" value="${esc(row.time)}" style="padding:0.45rem; width:100%; font-variant-numeric:tabular-nums;">
      <span style="color:#b45309; font-size:0.8rem;">${esc(note)}</span>
      <button type="button" data-field="remove" style="background:transparent; color:#94a3b8; border:none;">×</button>`;
    line.querySelector('[data-field="type"]').value = row.type;
    line.querySelector('[data-field="type"]').onchange = (e) => { dayEdit.rows[index].type = e.target.value; renderDayEditor(); };
    line.querySelector('[data-field="time"]').onchange = (e) => {
      const next = normaliseHHMM(e.target.value);
      if (!next) {
        e.target.value = dayEdit.rows[index].time;
        return;
      }
      dayEdit.rows[index].time = next;
      renderDayEditor();
    };
    line.querySelector('[data-field="remove"]').onclick = () => { dayEdit.rows[index].deleted = true; renderDayEditor(); };
    rows.appendChild(line);
  });
  modal.querySelector('#day-editor-add').onclick = () => {
    const last = dayEdit.rows.filter(r => !r.deleted).slice().sort((a, b) => a.time.localeCompare(b.time)).at(-1);
    const next = !last ? 'in' : last.type === 'in' ? 'out' : last.type === 'break_start' ? 'break_end' : last.type === 'break_end' ? 'out' : 'in';
    dayEdit.rows.push({ id: null, type: next, time: '17:00', isNew: true, deleted: false, addedByAdmin: true, adjusted: false });
    renderDayEditor();
  };
  modal.querySelector('#day-editor-cancel').onclick = () => { modal.style.display = 'none'; };
  modal.querySelector('#day-editor-save').onclick = saveDayEditor;
  modal.style.display = 'flex';
}

async function writeClock(op, payload, id) {
  const run = (body) => op === 'insert'
    ? db.from('clocks').insert(body)
    : db.from('clocks').update(body).eq('id', id);
  let res = await run(payload);
  if (res.error && /column|schema cache/i.test(res.error.message)) {
    const slim = { ...payload };
    delete slim.adjusted;
    delete slim.original_timestamp;
    delete slim.added_by_admin;
    delete slim.source;
    res = await run(slim);
  }
  return res;
}

async function saveDayEditor() {
  if (!dayEdit) return;
  if (timesheetLockedStaff(dayEdit.staffId)) {
    alert('You cannot change your own clock times.');
    return;
  }
  const ownerId = timesheetBusinessId();
  if (!ownerId) return;
  const active = dayEdit.rows.filter(r => !r.deleted);
  if (active.some(r => !/^\d{2}:\d{2}$/.test(r.time))) return alert('Enter a time for every row.');
  const seen = new Set();
  for (const row of active) {
    if (seen.has(row.time)) return alert('Two entries cannot have the same time.');
    seen.add(row.time);
  }
  if (active.length && active.slice().sort((a, b) => a.time.localeCompare(b.time))[0].type !== 'in') {
    return alert('The first time of the day should be a clock-in.');
  }
  for (const row of dayEdit.rows) {
    if (row.deleted) {
      if (!row.id) continue;
      const { error } = await db.from('clocks').delete().eq('id', row.id);
      if (error) return alert(error.message);
      continue;
    }
    if (row.isNew) {
      const res = await writeClock('insert', {
        owner_id: ownerId,
        staff_id: dayEdit.staffId,
        type: row.type,
        timestamp: clockStamp(dayEdit.date, row.time),
        added_by_admin: true,
        source: 'admin'
      });
      if (res.error) return alert(res.error.message);
      continue;
    }
    if (row.time === row.loadedTime && row.type === row.loadedType) continue;
    const res = await writeClock('update', {
      type: row.type,
      timestamp: clockStamp(dayEdit.date, row.time),
      adjusted: true,
      original_timestamp: row.originalTimestamp
    }, row.id);
    if (res.error) return alert(res.error.message);
  }
  document.getElementById('day-editor').style.display = 'none';
  loadTimesheetSummary();
}

async function sendTimesheetToMember(staffId, name, email) {
  if (!email) return alert('No email on file for ' + name);
  const range = getDateRange();
  if (!range) return alert('Select a date range first');
  try {
    await sendEmail({
      action: 'timesheet',
      staff_id: staffId,
      start_iso: range.start.toISOString(),
      end_iso: range.end.toISOString()
    });
    alert('Timesheet sent to ' + name);
  } catch (err) {
    alert('Failed to send: ' + (err.message || err));
  }
}
window.sendTimesheetToMember = sendTimesheetToMember;

window.setRange = (r) => {
  selectedRange = r;
  if (r === 'this-week') timesheetWeekOffset = 0;
  if (r === 'last-week') timesheetWeekOffset = -1;
  const custom = timesheetEl('custom-range');
  if (custom) custom.style.display = r === 'custom' ? 'block' : 'none';
  updateRangeDisplay();
  loadTimesheetSummary();
};

async function exportHours() {
  const range = getDateRange();
  if (!range) return alert('Please select a valid date range');
  if (!(await ownerSession())) return;
  const fetchStart = new Date(range.start.getTime() - 36 * 60 * 60 * 1000);
  const fetchEnd = new Date(range.end.getTime() + 36 * 60 * 60 * 1000);
  const { data: clocks } = await db.from('clocks')
    .select('*, staff(name, worker_type, hourly_rate)')
    .eq('owner_id', currentUser.id)
    .gte('timestamp', fetchStart.toISOString())
    .lte('timestamp', fetchEnd.toISOString())
    .order('timestamp');
  const visible = (clocks || []).filter(c => {
    const date = toDateString(new Date(c.timestamp));
    return date >= toDateString(range.start) && date <= toDateString(range.end);
  });
  if (!visible.length) return alert('No data in range');
  const rows = [['Name','Type','Date','Time','Daily Hours','Pay']];
  const now = new Date();
  const rateQuery = await db.from('pay_rates').select('staff_id, hourly_rate, effective_from').eq('owner_id', currentUser.id);
  const history = rateQuery.error ? null : (rateQuery.data || []);
  visible.forEach(c => {
    const d = new Date(c.timestamp);
    const dateStr = toDateString(d);
    const samePerson = clocks.filter(other => other.staff_id === c.staff_id);
    const shown = shownHours(dayFigures(samePerson, dateStr, now).hours);
    const hourlyPay = isHourlyWorker(c.staff?.worker_type);
    let payLabel = 'Salaried';
    if (!c.staff?.worker_type) payLabel = 'Not set';
    else if (c.staff.worker_type !== 'salaried' && !hourlyPay) payLabel = c.staff.worker_type;
    if (hourlyPay) {
      const rate = rateForDay(history, c.staff_id, dateStr, parseFloat(c.staff?.hourly_rate) || 0);
      payLabel = shown > 0 && rate > 0 ? formatPay(shown * rate) : '';
    }
    rows.push([c.staff?.name || '', c.type, d.toLocaleDateString('en-GB'), formatHHMM(d), formatHours(shown), payLabel]);
  });
  const csv = rows.map(r => r.map(c => `"${c}"`).join(',')).join('\n');
  const blob = new Blob([csv], {type: 'text/csv'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `hours-${selectedRange}.csv`;
  a.click();
}
window.exportHours = exportHours;

function downloadScheduleTemplate() {
  const csv = 'name,date,start_time,end_time\nSarah Williams,2026-10-20,09:00,17:00\n';
  const blob = new Blob([csv], {type: 'text/csv'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'schedule-template.csv';
  a.click();
}
window.downloadScheduleTemplate = downloadScheduleTemplate;

function changeWeek(offset) {
  currentWeekOffset += offset;
  loadSchedule();
}
window.changeWeek = changeWeek;

function weekDayDates(week) {
  const dayDates = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(week.start);
    d.setDate(week.start.getDate() + i);
    dayDates.push(toDateString(d));
  }
  return dayDates;
}

function scheduleWeekCosts(staff, schedules, dayDates, history) {
  const dayWages = {};
  const dayHours = {};
  const dayShifts = {};
  dayDates.forEach((date) => {
    dayWages[date] = 0;
    dayHours[date] = 0;
    dayShifts[date] = 0;
  });
  (staff || []).forEach((person) => {
    const fallback = parseFloat(person.hourly_rate) || 0;
    const hourly = isHourlyWorker(person.worker_type);
    dayDates.forEach((date) => {
      const holiday = (person.holiday_booked || []).some((period) => date >= period.start && date <= period.end);
      if (holiday) return;
      const shifts = (schedules || []).filter((shift) => shift.name === person.name && shift.date === date);
      shifts.forEach((shift) => {
        const shown = shownHours(hoursBetween(shift.start_time, shift.end_time));
        const cost = shown * rateForDay(history, person.id, date, fallback);
        if (hourly) {
          if (shift.start_time || shift.end_time) dayShifts[date] += 1;
          dayHours[date] += shown;
          dayWages[date] += cost;
        }
      });
    });
  });
  const weekWage = dayDates.reduce((sum, date) => sum + (dayWages[date] || 0), 0);
  return { dayWages, dayHours, dayShifts, weekWage };
}

let dashboardContext = null;

function ukTodayString() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function addDaysIso(iso, days) {
  const [year, month, day] = String(iso || '').split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function upcomingHeading(dateStr) {
  const today = ukTodayString();
  if (dateStr === today) return 'Today';
  if (dateStr === addDaysIso(today, 1)) return 'Tomorrow';
  const [year, month, day] = String(dateStr || '').split('-').map(Number);
  const date = new Date(Date.UTC(year, (month || 1) - 1, day || 1));
  return date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function shortUkDate(dateStr) {
  const [year, month, day] = String(dateStr || '').split('-').map(Number);
  const date = new Date(Date.UTC(year, (month || 1) - 1, day || 1));
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function dashboardCardError(box, title, error) {
  if (!box) return;
  box.innerHTML = `<h3 style="margin-top:0;">${esc(title)}</h3><p style="color:#b45309;">${esc((error && error.message) || 'Could not load this.')}</p>`;
}

function renderDashboard(host, ctx) {
  if (!host) return;
  stopDashboardCostTimer();
  dashboardSelectedDay = null;
  dashboardContext = ctx;
  const showUpcoming = !(ctx.mode === 'manager' && !ctx.canEmployees && !ctx.canHoliday);
  const showNews = ctx.mode === 'owner' || ctx.canEmployees;
  const leftClass = showNews ? 'dashboard-col' : 'dashboard-col dashboard-span';
  host.innerHTML = `
    <div class="dashboard-grid">
      ${ctx.canSchedule ? '<section id="dashboard-costs" class="dashboard-card dashboard-span"><p>Loading…</p></section>' : ''}
      <div class="${leftClass}">
        ${showUpcoming ? '<section id="dashboard-upcoming" class="dashboard-card"><p>Loading…</p></section>' : ''}
        <section id="dashboard-activity" class="dashboard-card"><p>Loading…</p></section>
      </div>
      ${showNews ? '<div class="dashboard-col"><section id="dashboard-news" class="dashboard-card"><p>Loading…</p></section></div>' : ''}
    </div>`;
  if (ctx.canSchedule) fillDashboardCosts(ctx);
  if (showUpcoming) fillDashboardUpcoming(ctx);
  if (showNews) fillDashboardNews(ctx);
  fillDashboardActivity(ctx);
}
window.renderDashboard = renderDashboard;

function loadDashboard() {
  renderDashboard(document.getElementById('dashboard-tab'), {
    mode: 'owner',
    ownerId: currentUser.id,
    weekOffset: 0,
    canSchedule: true,
    canPay: true,
    canHoliday: true,
    canEmployees: true,
    canDocuments: true,
    canTimesheets: true,
    subscription: hasSubscription()
  });
}

function shiftDashboardWeek(delta) {
  if (!dashboardContext) return;
  dashboardContext.weekOffset += delta;
  dashboardSelectedDay = null;
  if (dashboardContext.mode === 'manager' && typeof setManagerDashboardWeekOffset === 'function') {
    setManagerDashboardWeekOffset(dashboardContext.weekOffset);
  }
  fillDashboardCosts(dashboardContext);
}
window.shiftDashboardWeek = shiftDashboardWeek;

let dashboardCostToken = 0;
let dashboardCostTimer = null;
let dashboardCostSnapshot = null;
let dashboardForecastAmount = null;
let dashboardSelectedDay = null;

function stopDashboardCostTimer() {
  if (dashboardCostTimer) {
    clearInterval(dashboardCostTimer);
    dashboardCostTimer = null;
  }
}

function dashboardCostCardVisible() {
  const box = document.getElementById('dashboard-costs');
  if (!box || !box.isConnected) return false;
  if (dashboardContext && dashboardContext.mode === 'manager') {
    const screen = document.getElementById('manager-screen');
    return !!(screen && screen.classList.contains('active') && screen.contains(box));
  }
  const tab = document.getElementById('dashboard-tab');
  const screen = document.getElementById('admin-screen');
  return !!(tab && tab.classList.contains('active') && tab.contains(box) && screen && screen.classList.contains('active'));
}

function dashboardCanUseClocks(ctx) {
  if (!ctx) return false;
  if (ctx.mode === 'manager') return !!ctx.canTimesheets;
  return true;
}

function clocksByStaffId(clocks) {
  const grouped = {};
  (clocks || []).forEach((row) => {
    if (!grouped[row.staff_id]) grouped[row.staff_id] = [];
    grouped[row.staff_id].push(row);
  });
  return grouped;
}

async function dashboardClockRows(ctx, week) {
  const fetchStart = new Date(week.start.getTime() - 36 * 60 * 60 * 1000);
  const fetchEnd = new Date(week.end.getTime() + 36 * 60 * 60 * 1000);
  let res = await db.from('clocks')
    .select('id, staff_id, type, timestamp, source')
    .eq('owner_id', ctx.ownerId)
    .gte('timestamp', fetchStart.toISOString())
    .lte('timestamp', fetchEnd.toISOString())
    .order('timestamp');
  if (res.error && /source|schema cache|column/i.test(res.error.message || '')) {
    res = await db.from('clocks')
      .select('id, staff_id, type, timestamp')
      .eq('owner_id', ctx.ownerId)
      .gte('timestamp', fetchStart.toISOString())
      .lte('timestamp', fetchEnd.toISOString())
      .order('timestamp');
  }
  return res;
}

function actualDayFigures(staff, grouped, date, history, now) {
  let shifts = 0;
  let hours = 0;
  let wage = 0;
  let notOut = 0;
  let running = false;
  const todayLocal = toDateString(now);
  (staff || []).forEach((person) => {
    const entries = grouped[person.id] || [];
    if (person.archived) {
      const workedThatDay = entries.some((clock) => toDateString(new Date(clock.timestamp)) === date);
      if (!workedThatDay) return;
    }
    const figures = dayFigures(entries, date, now);
    const started = shiftsFromClocks(entries).filter((shift) => toDateString(shift.start) === date);
    shifts += started.length;
    started.forEach((shift) => {
      const closed = shift.events.some((entry) => entry.type === 'out');
      if (!closed && date < todayLocal) notOut += 1;
    });
    if (figures.running) running = true;
    const shown = shownHours(figures.hours);
    if (!(shown > 0)) return;
    hours += shown;
    if (isHourlyWorker(person.worker_type)) {
      const rate = rateForDay(history, person.id, date, parseFloat(person.hourly_rate) || 0);
      if (rate > 0) wage += shown * rate;
    }
  });
  return { shifts, hours, wage, notOut, running };
}

function dashboardDayFigure(snapshot, grouped, date, now, usingActuals) {
  const today = ukTodayString();
  if (date > today || !usingActuals) {
    const active = (snapshot.staff || []).filter((person) => !person.archived);
    const costs = scheduleWeekCosts(active, snapshot.schedules, [date], snapshot.history);
    return {
      shifts: costs.dayShifts[date] || 0,
      hours: costs.dayHours[date] || 0,
      wage: costs.dayWages[date] || 0,
      notOut: 0,
      running: false,
      kind: date < today ? 'scheduled' : (date === today ? 'today' : 'planned'),
      label: date < today ? 'Scheduled' : (date === today ? 'Today' : 'Planned')
    };
  }
  const actual = actualDayFigures(snapshot.staff, grouped, date, snapshot.history, now);
  if (date === today) {
    return {
      ...actual,
      kind: 'today',
      label: actual.running ? 'Today · running' : 'Today · so far'
    };
  }
  return { ...actual, kind: 'done', label: '✓ Done' };
}

function dashboardWeekCostLabel(dayDates, usingActuals) {
  const today = ukTodayString();
  const allPast = dayDates.every((date) => date < today);
  const allFuture = dayDates.every((date) => date > today);
  if (!usingActuals || allFuture) return 'Week cost (planned)';
  if (allPast) return 'Week cost (actual)';
  return 'Week cost (actual so far + planned)';
}

function dashboardCostFootnote(dayDates, usingActuals, clocksNote, showMoney) {
  const today = ukTodayString();
  const hasPastOrToday = dayDates.some((date) => date <= today);
  const hasFuture = dayDates.some((date) => date > today);
  const parts = [];
  if (clocksNote) parts.push(clocksNote);
  if (usingActuals && hasPastOrToday && hasFuture) {
    parts.push('Past days and today use clock-ins. Future days use scheduled shifts. Today counts what has been worked so far; later shifts today are not added.');
  } else if (usingActuals && hasPastOrToday) {
    parts.push(dayDates.includes(today)
      ? 'Today uses clock-ins and counts what has been worked so far; later shifts today are not added.'
      : 'Past days use clock-ins.');
  } else {
    parts.push('Scheduled shifts × pay rate.');
  }
  parts.push(showMoney ? 'Excludes salaried staff, employer NI and pension.' : 'Pay is hidden.');
  return parts.join(' ');
}

function dashboardLongDate(date) {
  const parsed = parseLocalDate(date);
  const parts = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'short' }).formatToParts(parsed);
  const pick = (type) => {
    const part = parts.find((item) => item.type === type);
    return part ? part.value : '';
  };
  return `${pick('weekday')} ${pick('day')} ${pick('month')}`.trim();
}

function dashboardBreakNote(events) {
  let minutes = 0;
  let started = null;
  (events || []).forEach((entry) => {
    if (entry.type === 'break_start') started = new Date(entry.timestamp);
    else if ((entry.type === 'break_end' || entry.type === 'out') && started) {
      minutes += (new Date(entry.timestamp) - started) / 60000;
      started = null;
    }
  });
  if (minutes < 1) return '';
  return `break ${Math.round(minutes)} min`;
}

function dashboardActualLines(snapshot, grouped, date, now) {
  const todayLocal = toDateString(now);
  const lines = [];
  (snapshot.staff || []).forEach((person) => {
    const entries = grouped[person.id] || [];
    if (person.archived) {
      const workedThatDay = entries.some((clock) => toDateString(new Date(clock.timestamp)) === date);
      if (!workedThatDay) return;
    }
    const started = shiftsFromClocks(entries).filter((shift) => toDateString(shift.start) === date);
    if (!started.length) return;
    const figures = dayFigures(entries, date, now);
    const personHours = shownHours(figures.hours);
    const hourly = isHourlyWorker(person.worker_type);
    const rate = rateForDay(snapshot.history, person.id, date, parseFloat(person.hourly_rate) || 0);
    const personPay = snapshot.showMoney && hourly && personHours > 0 && rate > 0 ? personHours * rate : 0;
    const counted = [];
    const missed = [];
    started.forEach((shift) => {
      const closed = shift.events.some((entry) => entry.type === 'out');
      const breakNote = dashboardBreakNote(shift.events);
      if (!closed && date < todayLocal) {
        missed.push('Not clocked out');
        return;
      }
      const raw = workedHours(shift.events, now).hours;
      const last = shift.events[shift.events.length - 1];
      let text;
      if (!closed && last && last.type === 'break_start') text = `On break since ${formatHHMM(last.timestamp)}`;
      else if (!closed) text = `In since ${formatHHMM(shift.start)}`;
      else {
        const out = [...shift.events].reverse().find((entry) => entry.type === 'out');
        text = `${formatHHMM(shift.start)} - ${formatHHMM(out ? out.timestamp : shift.start)}`;
      }
      if (breakNote) text += ` · ${breakNote}`;
      counted.push({ text, raw, running: !closed && !(last && last.type === 'break_start') });
    });
    const shownParts = counted.map((item) => shownHours(item.raw));
    if (counted.length) {
      let drift = Math.round((personHours - shownParts.reduce((sum, hours) => sum + hours, 0)) * 10) / 10;
      for (let i = shownParts.length - 1; i >= 0 && Math.round(drift * 10) !== 0; i--) {
        const next = Math.round((shownParts[i] + drift) * 10) / 10;
        if (next < 0) {
          drift = Math.round((drift + shownParts[i]) * 10) / 10;
          shownParts[i] = 0;
        } else {
          shownParts[i] = next;
          drift = 0;
        }
      }
    }
    let payLeft = personPay;
    counted.forEach((item, index) => {
      const hours = shownParts[index];
      let pay = 0;
      if (personPay > 0 && personHours > 0) {
        pay = index === counted.length - 1 ? payLeft : Math.round(personPay * (hours / personHours) * 100) / 100;
        payLeft = Math.round((payLeft - pay) * 100) / 100;
      }
      let text = item.text;
      if (item.running) text += ` - running ${formatHours(hours)} hrs`;
      const showPay = !!(snapshot.showMoney && hourly);
      lines.push({ name: person.name, text, hours, pay, showPay });
    });
    missed.forEach((text) => lines.push({ name: person.name, text, hours: 0, pay: 0, quiet: true, showPay: false }));
  });
  lines.sort((a, b) => String(a.name).localeCompare(String(b.name)) || String(a.text).localeCompare(String(b.text)));
  return lines;
}

function dashboardScheduledLines(snapshot, date) {
  const active = (snapshot.staff || []).filter((person) => !person.archived);
  const lines = [];
  active.forEach((person) => {
    const one = scheduleWeekCosts([person], snapshot.schedules, [date], snapshot.history);
    if (!(one.dayShifts[date] > 0)) return;
    const shifts = (snapshot.schedules || []).filter((shift) => shift.name === person.name && shift.date === date && (shift.start_time || shift.end_time));
    shifts.forEach((shift) => {
      const hours = shownHours(hoursBetween(shift.start_time, shift.end_time));
      const rate = rateForDay(snapshot.history, person.id, date, parseFloat(person.hourly_rate) || 0);
      const pay = snapshot.showMoney && isHourlyWorker(person.worker_type) && hours > 0 && rate > 0 ? hours * rate : 0;
      const start = shift.start_time || '—';
      const end = shift.end_time || '—';
      lines.push({ name: person.name, text: `${start} - ${end}`, hours, pay, showPay: !!snapshot.showMoney });
    });
  });
  lines.sort((a, b) => String(a.name).localeCompare(String(b.name)) || String(a.text).localeCompare(String(b.text)));
  return lines;
}

function dashboardDayDetailHtml(snapshot, grouped, date, now, usingActuals) {
  if (!date || dashboardSelectedDay !== date) return '';
  const today = ukTodayString();
  const figure = dashboardDayFigure(snapshot, grouped, date, now, usingActuals);
  const useActual = !!(usingActuals && date <= today);
  const lines = useActual ? dashboardActualLines(snapshot, grouped, date, now) : dashboardScheduledLines(snapshot, date);
  const empty = useActual ? 'No clock-ins recorded' : 'Nothing scheduled';
  const scheduledNote = useActual ? '' : '<p style="margin:0.35rem 0; font-weight:700;">Scheduled</p>';
  const permission = !useActual && snapshot.ctx && snapshot.ctx.mode === 'manager' && !snapshot.canUseClocks
    ? '<p style="margin:0.2rem 0 0.4rem; color:#64748b; font-size:0.8rem;">Clock-in figures need the Timesheets permission.</p>'
    : '';
  const body = lines.length
    ? lines.map((line) => {
      const hours = line.quiet ? '' : `<span>${formatHours(line.hours)} hrs</span>`;
      const pay = line.showPay && !line.quiet ? `<span>£${formatPay(line.pay || 0)}</span>` : '';
      return `<div style="display:flex; gap:0.75rem; justify-content:space-between; padding:0.35rem 0; border-top:1px solid #e2e8f0;">
        <span><strong>${esc(line.name)}</strong> ${esc(line.text)}</span>
        <span style="white-space:nowrap;">${hours} ${pay}</span>
      </div>`;
    }).join('')
    : `<p style="color:#64748b; margin:0.4rem 0;">${esc(empty)}</p>`;
  const payTotal = snapshot.showMoney ? ` · £${formatPay(figure.wage || 0)}` : '';
  return `<div id="dashboard-day-detail" role="region" aria-label="${esc(dashboardLongDate(date))}" style="margin-top:0.75rem;">
    <h4 style="margin:0 0 0.35rem;">${esc(dashboardLongDate(date))} · ${esc(figure.label)}</h4>
    ${scheduledNote}
    ${permission}
    ${body}
    <p style="margin:0.55rem 0 0; color:#334155;">${figure.shifts || 0} shifts · ${formatHours(figure.hours || 0)} hrs${payTotal}</p>
  </div>`;
}

function paintDashboardCostBody(snapshot, clocks, usingActuals, clocksNote) {
  const body = document.getElementById('dashboard-cost-body');
  if (!body || !snapshot) return;
  snapshot.lastClocks = clocks || [];
  snapshot.lastUsingActuals = !!usingActuals;
  snapshot.lastClocksNote = clocksNote || '';
  const now = new Date();
  const grouped = clocksByStaffId(snapshot.lastClocks);
  const days = snapshot.dayDates.map((date) => dashboardDayFigure(snapshot, grouped, date, now, usingActuals));
  const weekHours = days.reduce((sum, day) => sum + (day.hours || 0), 0);
  const weekWage = days.reduce((sum, day) => sum + (day.wage || 0), 0);
  snapshot.lastWeekWage = weekWage;
  const tiles = snapshot.dayDates.map((date, index) => {
    const day = days[index];
    const selected = dashboardSelectedDay === date;
    const heading = parseLocalDate(date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    let style = 'background:#f8fafc; color:#334155;';
    if (day.kind === 'done') style = 'background:#dcfce7; color:#166534;';
    else if (day.kind === 'today') style = 'background:#fff; color:#1d4ed8;';
    if (selected) style += ' outline:2px solid #0f172a;';
    else if (day.kind === 'today') style += ' outline:2px solid #2563eb;';
    const money = snapshot.showMoney ? `<div style="font-weight:700;">£${formatPay(day.wage || 0)}</div>` : '';
    const notOut = day.notOut > 0 ? `<div style="font-size:0.75rem;">${day.notOut} not out</div>` : '';
    return `<button type="button" class="dashboard-day" data-day="${esc(date)}" aria-pressed="${selected ? 'true' : 'false'}" aria-expanded="${selected ? 'true' : 'false'}" style="${style}">
      <div style="font-size:0.75rem;">${esc(heading)}</div>
      <div style="font-size:0.75rem; font-weight:700;">${esc(day.label)}</div>
      <div style="font-size:0.85rem;">${day.shifts || 0} shifts</div>
      <div style="font-size:0.85rem;">${formatHours(day.hours || 0)} hrs</div>
      ${money}
      ${notOut}
    </button>`;
  }).join('');
  const detail = dashboardDayDetailHtml(snapshot, grouped, dashboardSelectedDay, now, usingActuals);
  const costLabel = dashboardWeekCostLabel(snapshot.dayDates, usingActuals);
  const moneyTotal = snapshot.showMoney ? `<div>${esc(costLabel)} <strong>£${formatPay(weekWage)}</strong></div>` : '';
  const footnote = dashboardCostFootnote(snapshot.dayDates, usingActuals, clocksNote, snapshot.showMoney);
  body.innerHTML = `
    <div class="dashboard-days">${tiles}</div>
    ${detail}
    <div style="margin-top:0.75rem;">
      ${moneyTotal}
      <div>Week hours <strong>${formatHours(weekHours)}</strong></div>
    </div>
    <p style="color:#94a3b8; font-size:0.8rem;">${esc(footnote)}</p>
    ${snapshot.payError ? `<p style="color:#b45309;">${esc(snapshot.payError.message || 'Pay rates could not be loaded.')}</p>` : ''}`;
  body.querySelectorAll('.dashboard-day').forEach((btn) => {
    btn.onclick = () => {
      const day = btn.getAttribute('data-day');
      dashboardSelectedDay = dashboardSelectedDay === day ? null : day;
      paintDashboardCostBody(snapshot, snapshot.lastClocks, snapshot.lastUsingActuals, snapshot.lastClocksNote);
    };
  });
}

async function fillDashboardCosts(ctx) {
  const box = document.getElementById('dashboard-costs');
  if (!box || !ctx || !ctx.canSchedule) return;
  const full = ctx.mode === 'manager' ? ctx.subscription !== false : hasSubscription();
  if (!full) {
    stopDashboardCostTimer();
    showPlanLock(box, { kind: 'full', feature: 'Scheduling', audience: ctx.mode === 'manager' ? 'manager' : 'owner' });
    return;
  }
  stopDashboardCostTimer();
  const token = ++dashboardCostToken;
  box.innerHTML = '<p>Loading…</p>';
  try {
    const week = getWeekRange(ctx.weekOffset || 0);
    const dayDates = weekDayDates(week);
    const loaded = await dashboardScheduleData(ctx, dayDates);
    if (token !== dashboardCostToken) return;
    if (loaded.error) return dashboardCardError(box, 'Staff costs', loaded.error);
    const canUseClocks = dashboardCanUseClocks(ctx);
    let clocks = [];
    let clocksFailed = false;
    if (canUseClocks) {
      const clockRes = await dashboardClockRows(ctx, week);
      if (token !== dashboardCostToken) return;
      if (clockRes.error) clocksFailed = true;
      else clocks = clockRes.data || [];
    }
    const usingActuals = canUseClocks && !clocksFailed;
    const clocksNote = !canUseClocks && ctx.mode === 'manager'
      ? 'Clock-in figures need the Timesheets permission.'
      : (clocksFailed ? 'Clock-in figures could not be loaded.' : '');
    const showMoney = !!ctx.canPay && !loaded.payError;
    dashboardCostSnapshot = {
      ctx,
      week,
      dayDates,
      staff: loaded.staff,
      schedules: loaded.schedules,
      history: loaded.history,
      payError: loaded.payError,
      canUseClocks,
      showMoney,
      lastWeekWage: 0
    };
    const heading = (ctx.weekOffset || 0) === 0 ? "This week's staff costs" : 'Staff costs';
    box.innerHTML = `
      <div style="display:flex; align-items:center; gap:0.75rem; margin-bottom:0.75rem;">
        <button type="button" id="dashboard-week-prev" aria-label="Previous week">←</button>
        <h3 style="margin:0; flex:1; text-align:center;">${heading}</h3>
        <button type="button" id="dashboard-week-next" aria-label="Next week">→</button>
      </div>
      <p style="text-align:center; color:#64748b; margin-top:0;">${esc(formatDate(week.start))} – ${esc(formatDate(week.end))}</p>
      <div id="dashboard-cost-body"></div>
      <div id="dashboard-forecast"></div>`;
    const prev = document.getElementById('dashboard-week-prev');
    const next = document.getElementById('dashboard-week-next');
    if (prev) prev.onclick = () => shiftDashboardWeek(-1);
    if (next) next.onclick = () => shiftDashboardWeek(1);
    paintDashboardCostBody(dashboardCostSnapshot, clocks, usingActuals, clocksNote);
    if (showMoney) fillDashboardForecast(ctx, mondayDateString(week.start), dashboardCostSnapshot.lastWeekWage, token);
    if (canUseClocks) {
      dashboardCostTimer = setInterval(() => {
        if (!dashboardCostCardVisible()) {
          stopDashboardCostTimer();
          return;
        }
        refreshDashboardClocks();
      }, 60000);
    }
  } catch (err) {
    dashboardCardError(box, "This week's staff costs", err);
  }
}

async function refreshDashboardClocks() {
  const snapshot = dashboardCostSnapshot;
  if (!snapshot || !dashboardCostCardVisible()) {
    stopDashboardCostTimer();
    return;
  }
  if (!snapshot.canUseClocks) return;
  const token = ++dashboardCostToken;
  const clockRes = await dashboardClockRows(snapshot.ctx, snapshot.week);
  if (token !== dashboardCostToken) return;
  const failed = !!clockRes.error;
  paintDashboardCostBody(snapshot, failed ? [] : (clockRes.data || []), !failed, failed ? 'Clock-in figures could not be loaded.' : '');
  if (snapshot.showMoney && document.getElementById('dashboard-forecast-result')) {
    paintForecastResult(dashboardForecastAmount, snapshot.lastWeekWage);
  }
}

async function dashboardScheduleData(ctx, dayDates) {
  if (ctx.mode === 'manager') {
    const staffRes = await db.rpc('manager_staff_rows');
    if (staffRes.error) return { error: staffRes.error };
    const sched = await db.from('schedules').select('name, date, start_time, end_time').eq('owner_id', ctx.ownerId).gte('date', dayDates[0]).lte('date', dayDates[6]);
    if (sched.error) return { error: sched.error };
    let staff = (staffRes.data || []).map((person) => ({ ...person }));
    let history = null;
    let payError = null;
    if (ctx.canPay) {
      const payRes = await db.rpc('manager_pay_rates');
      if (payRes.error) payError = payRes.error;
      else {
        let rows = payRes.data;
        if (typeof rows === 'string') {
          try { rows = JSON.parse(rows); } catch (e) { rows = []; }
        }
        if (!Array.isArray(rows)) rows = [];
        const current = {};
        history = [];
        rows.forEach((row) => {
          current[row.staff_id] = parseFloat(row.hourly_rate) || 0;
          (Array.isArray(row.rates) ? row.rates : []).forEach((rate) => {
            history.push({ staff_id: row.staff_id, hourly_rate: rate.hourly_rate, effective_from: rate.effective_from });
          });
        });
        staff = staff.map((person) => ({ ...person, hourly_rate: current[person.id] || 0 }));
      }
    }
    return { staff, schedules: sched.data || [], history, payError };
  }
  const staffRes = await db.from('staff').select('id, name, hourly_rate, holiday_booked, worker_type, archived').eq('owner_id', ctx.ownerId).order('name');
  if (staffRes.error) return { error: staffRes.error };
  const sched = await db.from('schedules').select('name, date, start_time, end_time').eq('owner_id', ctx.ownerId).gte('date', dayDates[0]).lte('date', dayDates[6]);
  if (sched.error) return { error: sched.error };
  const rateRes = await db.from('pay_rates').select('staff_id, hourly_rate, effective_from').eq('owner_id', ctx.ownerId);
  return {
    staff: staffRes.data || [],
    schedules: sched.data || [],
    history: rateRes.error ? null : (rateRes.data || []),
    payError: null
  };
}

function forecastWeekLabel(weekStart, weekOffset) {
  if (!weekOffset) return 'Forecast revenue this week (£)';
  const [year, month, day] = String(weekStart || '').split('-').map(Number);
  const date = new Date(Date.UTC(year, (month || 1) - 1, day || 1));
  const label = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `Forecast revenue for the week of ${label} (£)`;
}

async function fillDashboardForecast(ctx, weekStart, weekWage, token) {
  const host = document.getElementById('dashboard-forecast');
  if (!host) return;
  const existing = await db.from('revenue_forecasts').select('amount').eq('owner_id', ctx.ownerId).eq('week_start', weekStart).maybeSingle();
  if (token !== dashboardCostToken) return;
  if (existing.error) {
    host.innerHTML = `<p style="color:#b45309;">${esc(existing.error.message || 'Could not load the forecast')}</p>`;
    return;
  }
  const amount = existing.data ? existing.data.amount : null;
  dashboardForecastAmount = amount == null || amount === '' ? null : Number(amount);
  host.innerHTML = `
    <label style="display:block; margin-top:0.75rem;">${esc(forecastWeekLabel(weekStart, ctx.weekOffset || 0))}<br>
      <span style="display:flex; gap:0.5rem; align-items:center; margin-top:0.35rem;">
        <input id="dashboard-forecast-amount" type="number" min="0" step="0.01" value="${amount == null ? '' : esc(amount)}" style="width:140px; padding:0.4rem;">
        <button type="button" id="dashboard-forecast-save">Save</button>
        <span id="dashboard-forecast-note" role="status" aria-live="polite"></span>
      </span>
    </label>
    <div id="dashboard-forecast-result" style="margin-top:0.6rem;"></div>`;
  paintForecastResult(dashboardForecastAmount, weekWage);
  const button = document.getElementById('dashboard-forecast-save');
  if (button) button.onclick = () => saveDashboardForecast(ctx, weekStart, dashboardCostSnapshot ? dashboardCostSnapshot.lastWeekWage : weekWage);
}

function paintForecastResult(amount, weekWage) {
  const result = document.getElementById('dashboard-forecast-result');
  if (!result) return;
  const cost = Number(weekWage) || 0;
  if (amount == null || amount === '') {
    result.innerHTML = '<p style="color:#64748b;">Enter a forecast to see your staff-cost %.</p>';
    return;
  }
  const forecast = Number(amount);
  if (!Number.isFinite(forecast) || forecast < 0) {
    result.innerHTML = '<p style="color:#b45309;">Enter a forecast of 0 or more.</p>';
    return;
  }
  const left = forecast - cost;
  if (forecast === 0) {
    result.innerHTML = `<p>Staff cost: <strong>£${formatPay(cost)}</strong></p><p>Left after staff costs: <strong>£${formatPay(left)}</strong></p>`;
    return;
  }
  const costPct = (cost / forecast) * 100;
  const leftPct = (left / forecast) * 100;
  result.innerHTML = `<p>Staff cost: <strong>£${formatPay(cost)}</strong> = ${costPct.toFixed(1)}% of forecast revenue</p><p>Left after staff costs: <strong>£${formatPay(left)}</strong> (${leftPct.toFixed(1)}%)</p>`;
}

function markForecastNote(note, text, ok) {
  if (!note) return;
  note.textContent = text;
  note.style.color = ok ? '#166534' : '#b45309';
  note.style.fontWeight = ok ? '700' : '600';
}

async function saveDashboardForecast(ctx, weekStart, weekWage) {
  const input = document.getElementById('dashboard-forecast-amount');
  const note = document.getElementById('dashboard-forecast-note');
  const raw = input ? input.value.trim() : '';
  if (raw === '') {
    const removed = await db.from('revenue_forecasts').delete().eq('owner_id', ctx.ownerId).eq('week_start', weekStart);
    if (removed.error) {
      markForecastNote(note, removed.error.message || 'Could not clear', false);
      return;
    }
    dashboardForecastAmount = null;
    if (input) input.value = '';
    markForecastNote(note, 'Cleared', true);
    paintForecastResult(null, weekWage);
    return;
  }
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount < 0) {
    markForecastNote(note, 'Enter 0 or more', false);
    return;
  }
  const saved = await db.from('revenue_forecasts').upsert({
    owner_id: ctx.ownerId,
    week_start: weekStart,
    amount,
    updated_by: currentUser && currentUser.id,
    updated_at: new Date().toISOString()
  }, { onConflict: 'owner_id,week_start' });
  if (saved.error) {
    markForecastNote(note, saved.error.message || 'Could not save', false);
    return;
  }
  dashboardForecastAmount = amount;
  markForecastNote(note, 'Saved', true);
  paintForecastResult(amount, weekWage);
}

function mondayDateString(date) {
  const day = date.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() + diff);
  return toDateString(monday);
}

function upcomingAllowed(rows, ctx) {
  const allowHoliday = ctx.mode === 'manager' ? (ctx.canHoliday && ctx.subscription !== false) : hasSubscription();
  return (rows || [])
    .filter((row) => row.kind === 'birthday' || (row.kind === 'holiday' && allowHoliday))
    .sort((a, b) => String(a.event_date).localeCompare(String(b.event_date)) || String(a.staff_name).localeCompare(String(b.staff_name)));
}

function upcomingEventWhen(dateStr) {
  const [year, month, day] = String(dateStr || '').split('-').map(Number);
  const date = new Date(Date.UTC(year, (month || 1) - 1, day || 1));
  const parts = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC'
  }).formatToParts(date);
  const pick = (type) => {
    const part = parts.find((item) => item.type === type);
    return part ? part.value : '';
  };
  return `${pick('weekday')} ${pick('day')} ${pick('month')}`.trim();
}

function upcomingNextLine(row) {
  const when = upcomingEventWhen(String(row.event_date || '').slice(0, 10));
  if (row.kind === 'holiday') {
    const until = shortUkDate(String(row.end_date || row.event_date || '').slice(0, 10));
    return `${when} - ${row.staff_name || 'Employee'} on holiday until ${until}`;
  }
  return `${when} - ${row.staff_name || 'Employee'}'s birthday`;
}

async function fillDashboardUpcoming(ctx) {
  const box = document.getElementById('dashboard-upcoming');
  if (!box) return;
  try {
    const res = await db.rpc('dashboard_upcoming', { p_owner: ctx.ownerId, p_days: 14 });
    if (res.error) return dashboardCardError(box, 'Coming up', res.error);
    const today = ukTodayString();
    const rows = upcomingAllowed(res.data, ctx);
    const groups = [];
    rows.forEach((row) => {
      let key = String(row.event_date || '').slice(0, 10);
      if (row.kind === 'holiday' && key && key < today) key = today;
      let group = groups.find((item) => item.key === key);
      if (!group) {
        group = { key, items: [] };
        groups.push(group);
      }
      group.items.push(row);
    });
    let body = groups.length
      ? groups.map((group) => `
        <h4 style="margin:0.8rem 0 0.25rem;">${esc(upcomingHeading(group.key))}</h4>
        ${group.items.map((row) => {
          if (row.kind === 'holiday') {
            const until = row.end_date ? shortUkDate(String(row.end_date).slice(0, 10)) : shortUkDate(String(row.event_date || group.key).slice(0, 10));
            return `<div>🌴 ${esc(row.staff_name)} on holiday until ${esc(until)}</div>`;
          }
          return `<div>🎂 ${esc(row.staff_name)}'s birthday</div>`;
        }).join('')}
      `).join('')
      : '<p style="color:#64748b;">Nothing in the next 14 days.</p>';
    if (!rows.length) {
      let next = [];
      try {
        const more = await db.rpc('dashboard_upcoming', { p_owner: ctx.ownerId, p_days: 366 });
        if (!more.error) next = upcomingAllowed(more.data, ctx).slice(0, 3);
      } catch (err) {
        next = [];
      }
      if (next.length) {
        body += `<h4 style="margin:0.8rem 0 0.25rem;">Next up</h4>${next.map((row) => `<div>${esc(upcomingNextLine(row))}</div>`).join('')}`;
      }
    }
    box.innerHTML = `<h3 style="margin-top:0;">Coming up</h3>${body}`;
  } catch (err) {
    dashboardCardError(box, 'Coming up', err);
  }
}

function newsFull(ctx) {
  if (!ctx) return hasSubscription();
  return ctx.mode === 'manager' ? ctx.subscription !== false : hasSubscription();
}

let newsFlash = '';
let newsBusy = false;

function formatUkStamp(iso) {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(date);
  const pick = (type) => {
    const part = parts.find((item) => item.type === type);
    return part ? part.value : '';
  };
  let hour = pick('hour');
  if (hour === '24') hour = '00';
  return `${pick('day')}/${pick('month')}/${pick('year')} ${hour}:${pick('minute')}`;
}

function ukDateFromIso(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

function londonOffsetMinutes(instant) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(instant);
  const pick = (type) => {
    const part = parts.find((item) => item.type === type);
    return Number(part ? part.value : '0');
  };
  let hour = pick('hour');
  if (hour === 24) hour = 0;
  const asUtc = Date.UTC(pick('year'), pick('month') - 1, pick('day'), hour, pick('minute'), pick('second'));
  return Math.round((asUtc - instant.getTime()) / 60000);
}

function newsUntilStamp(value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  let utc = Date.UTC(year, month - 1, day, 23, 59, 59);
  for (let i = 0; i < 3; i++) {
    const next = Date.UTC(year, month - 1, day, 23, 59, 59) - londonOffsetMinutes(new Date(utc)) * 60000;
    if (next === utc) break;
    utc = next;
  }
  return new Date(utc).toISOString();
}

function newsStatusLabel(row) {
  if (row.archived_at) return 'Archived';
  if (!row.published_at) return 'Draft';
  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) return 'Expired';
  return 'Published ' + formatUkStamp(row.published_at);
}

function newsPlain(text) {
  return `<span style="white-space:pre-wrap;">${esc(text || '')}</span>`;
}

async function loadMemberNews() {
  const box = document.getElementById('member-news');
  if (!box) return;
  box.innerHTML = '';
  const nowIso = new Date().toISOString();
  const res = await db.from('staff_news')
    .select('id, title, body, published_at, expires_at, archived_at')
    .not('published_at', 'is', null)
    .is('archived_at', null)
    .lte('published_at', nowIso)
    .or('expires_at.is.null,expires_at.gt.' + nowIso)
    .order('published_at', { ascending: false })
    .limit(10);
  if (res.error || !res.data) return;
  const rows = res.data.filter((row) => {
    if (!row.published_at || row.archived_at) return false;
    if (new Date(row.published_at).getTime() > Date.now()) return false;
    if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) return false;
    return true;
  }).slice(0, 10);
  if (!rows.length) return;
  box.innerHTML = `
    <div style="margin:1rem 0; padding:0.9rem 1rem; border:1px solid #e2e8f0; border-radius:8px; max-width:560px; text-align:left;">
      <strong>News</strong>
      ${rows.map((row) => `
        <div style="margin-top:0.75rem;">
          <div style="font-weight:700;">${newsPlain(row.title)}</div>
          <div style="color:#64748b; font-size:0.8rem;">${esc(formatUkStamp(row.published_at))}</div>
          <div style="margin-top:0.25rem;">${newsPlain(row.body)}</div>
        </div>
      `).join('')}
    </div>`;
}

async function fillDashboardNews(ctx) {
  const box = document.getElementById('dashboard-news');
  if (!box) return;
  if (ctx.mode === 'manager' && !ctx.canEmployees) {
    const col = box.closest('.dashboard-col');
    box.remove();
    if (col && !col.querySelector('.dashboard-card')) col.remove();
    return;
  }
  if (!newsFull(ctx)) {
    showPlanLock(box, { kind: 'full', feature: 'Staff news', audience: ctx.mode === 'manager' ? 'manager' : 'owner' });
    return;
  }
  box.innerHTML = '<p>Loading…</p>';
  try {
    const res = await db.from('staff_news')
      .select('id, title, body, published_at, expires_at, archived_at, created_at')
      .eq('owner_id', ctx.ownerId)
      .order('created_at', { ascending: false })
      .limit(20);
    if (res.error) return dashboardCardError(box, 'Staff news', res.error);
    paintDashboardNews(ctx, res.data || []);
  } catch (err) {
    dashboardCardError(box, 'Staff news', err);
  }
}

function setNewsBusy(on) {
  newsBusy = on;
  const box = document.getElementById('dashboard-news');
  if (!box) return;
  box.querySelectorAll('button').forEach((btn) => { btn.disabled = on; });
  const note = document.getElementById('news-note');
  if (on && note) {
    note.textContent = 'Saving…';
    note.style.color = '#64748b';
    note.style.fontWeight = '600';
  }
}

function newsWriteError(saved) {
  if (!saved || saved.error) return (saved && saved.error && saved.error.message) || 'Could not save';
  if (!saved.data || !saved.data.length) return 'Could not save - nothing was changed';
  return '';
}

function showNewsMessage(text, ok) {
  const note = document.getElementById('news-note');
  if (!note) return;
  note.textContent = text || '';
  note.style.color = ok ? '#166534' : '#b91c1c';
  note.style.fontWeight = ok ? '700' : '600';
}

function refreshNewsFormHint() {
  const id = document.getElementById('news-id');
  const title = document.getElementById('news-title');
  const body = document.getElementById('news-body');
  const hint = document.getElementById('news-inline');
  if (!hint || !title || !body) return;
  const editing = !!(id && id.value);
  const empty = !title.value.trim() || !body.value.trim();
  hint.hidden = editing || !empty;
  if (!hint.hidden) hint.textContent = 'Add a title and a message first';
}

async function commitNewsChange(ctx, work, flash) {
  if (newsBusy) return;
  setNewsBusy(true);
  try {
    const saved = await work();
    const fail = newsWriteError(saved);
    if (fail) {
      console.error(saved && saved.error ? saved.error : fail);
      showNewsMessage(fail, false);
      return;
    }
    newsFlash = flash || 'Saved';
    await fillDashboardNews(ctx);
  } finally {
    setNewsBusy(false);
  }
}

function showNewsEditor(row) {
  const editing = document.getElementById('news-editing');
  const cancel = document.getElementById('news-cancel');
  const publish = document.getElementById('news-publish');
  const draft = document.getElementById('news-draft');
  const save = document.getElementById('news-save');
  const unpublish = document.getElementById('news-unpublish');
  const id = document.getElementById('news-id');
  const title = document.getElementById('news-title');
  const body = document.getElementById('news-body');
  const until = document.getElementById('news-until');
  const form = document.getElementById('dashboard-news-form');
  if (!id || !title || !body || !until) return;
  if (!row) {
    id.value = '';
    title.value = '';
    body.value = '';
    until.value = '';
    if (editing) {
      editing.hidden = true;
      editing.textContent = '';
    }
    if (cancel) cancel.hidden = true;
    if (save) save.hidden = true;
    if (unpublish) unpublish.hidden = true;
    if (draft) draft.hidden = false;
    if (publish) publish.hidden = false;
    refreshNewsFormHint();
    return;
  }
  id.value = row.id;
  title.value = row.title || '';
  body.value = row.body || '';
  until.value = ukDateFromIso(row.expires_at);
  if (editing) {
    editing.hidden = false;
    editing.textContent = 'Editing: ' + (row.title || '');
  }
  if (cancel) cancel.hidden = false;
  if (save) save.hidden = false;
  if (draft) draft.hidden = true;
  if (publish) publish.hidden = !!row.published_at;
  if (unpublish) unpublish.hidden = !row.published_at;
  refreshNewsFormHint();
  if (form && form.scrollIntoView) form.scrollIntoView({ behavior: 'smooth', block: 'center' });
  title.focus();
}

function paintDashboardNews(ctx, rows) {
  const box = document.getElementById('dashboard-news');
  if (!box) return;
  const outline = 'background:#fff; color:#0f172a; border:1px solid #e2e8f0;';
  const primary = 'background:#0f172a; color:#fff; border:1px solid #0f172a;';
  const list = rows.length
    ? rows.map((row) => {
      const id = esc(row.id);
      let buttons = '';
      if (row.archived_at) {
        buttons = `<button type="button" data-news-restore="${id}" style="${outline}">Restore</button>`;
      } else if (!row.published_at) {
        buttons = `<button type="button" data-news-publish="${id}" style="${primary}">Publish</button>
          <button type="button" data-news-edit="${id}" style="${outline}">Edit</button>
          <button type="button" data-news-archive="${id}" style="${outline}">Archive</button>`;
      } else {
        buttons = `<button type="button" data-news-edit="${id}" style="${outline}">Edit</button>
          <button type="button" data-news-unpublish="${id}" style="${outline}">Move back to draft</button>
          <button type="button" data-news-archive="${id}" style="${outline}">Archive</button>`;
      }
      return `<article style="border-top:1px solid #e2e8f0; padding:0.7rem 0;">
        <strong>${newsPlain(row.title)}</strong>
        <div style="color:#64748b; font-size:0.8rem;">${esc(newsStatusLabel(row))}</div>
        <div style="margin:0.35rem 0;">${newsPlain(row.body)}</div>
        <div style="display:flex; gap:0.4rem; flex-wrap:wrap;">${buttons}</div>
      </article>`;
    }).join('')
    : '<p style="color:#64748b;">No news posts yet.</p>';
  box.innerHTML = `
    <h3 style="margin-top:0;">Staff news</h3>
    <form id="dashboard-news-form" style="display:flex; flex-direction:column; gap:0.45rem; max-width:520px;">
      <p id="news-editing" hidden style="margin:0; font-weight:700;"></p>
      <input type="hidden" id="news-id" value="">
      <input id="news-title" maxlength="120" required placeholder="Title" style="padding:0.45rem;">
      <textarea id="news-body" maxlength="2000" required placeholder="Message" style="min-height:90px; padding:0.45rem;"></textarea>
      <label>Show until (optional)<br><input id="news-until" type="date"></label>
      <div style="display:flex; gap:0.5rem; flex-wrap:wrap; align-items:center;">
        <button type="button" id="news-publish">Publish now</button>
        <button type="button" id="news-draft" style="${outline}">Save as draft</button>
        <button type="button" id="news-save" hidden>Save changes</button>
        <button type="button" id="news-unpublish" hidden style="${outline}">Move back to draft</button>
        <button type="button" id="news-cancel" hidden style="background:transparent; color:#64748b;">Cancel</button>
        <p id="news-inline" role="alert" style="color:#b91c1c; margin:0; font-weight:700;">Add a title and a message first</p>
      </div>
      <p id="news-note" role="alert" style="min-height:1.2em; margin:0;"></p>
    </form>
    <div id="dashboard-news-list">${list}</div>`;
  const form = box.querySelector('#dashboard-news-form');
  if (form) form.onsubmit = (event) => event.preventDefault();
  box.querySelector('#news-title').addEventListener('input', refreshNewsFormHint);
  box.querySelector('#news-body').addEventListener('input', refreshNewsFormHint);
  box.querySelector('#news-publish').onclick = () => saveDashboardNews(ctx, 'publish');
  box.querySelector('#news-draft').onclick = () => saveDashboardNews(ctx, 'draft');
  box.querySelector('#news-save').onclick = () => saveDashboardNews(ctx, 'save');
  box.querySelector('#news-unpublish').onclick = () => saveDashboardNews(ctx, 'unpublish');
  box.querySelector('#news-cancel').onclick = () => showNewsEditor(null);
  refreshNewsFormHint();
  if (newsFlash) {
    showNewsMessage(newsFlash, true);
    newsFlash = '';
  }
  box.querySelectorAll('[data-news-edit]').forEach((btn) => {
    btn.onclick = () => {
      const row = rows.find((item) => String(item.id) === btn.getAttribute('data-news-edit'));
      if (row) showNewsEditor(row);
    };
  });
  box.querySelectorAll('[data-news-publish]').forEach((btn) => {
    btn.onclick = () => publishNewsFromRow(ctx, btn.getAttribute('data-news-publish'));
  });
  box.querySelectorAll('[data-news-unpublish]').forEach((btn) => {
    btn.onclick = () => unpublishNewsFromRow(ctx, btn.getAttribute('data-news-unpublish'));
  });
  box.querySelectorAll('[data-news-archive]').forEach((btn) => {
    btn.onclick = () => archiveDashboardNews(ctx, btn.getAttribute('data-news-archive'));
  });
  box.querySelectorAll('[data-news-restore]').forEach((btn) => {
    btn.onclick = () => restoreDashboardNews(ctx, btn.getAttribute('data-news-restore'));
  });
}

async function saveDashboardNews(ctx, action) {
  const title = (document.getElementById('news-title').value || '').trim();
  const body = (document.getElementById('news-body').value || '').trim();
  const until = document.getElementById('news-until').value;
  const id = document.getElementById('news-id').value;
  if (!title || title.length > 120 || !body || body.length > 2000) {
    const hint = document.getElementById('news-inline');
    if (hint) {
      hint.hidden = false;
      hint.textContent = 'Add a title and a message first';
      hint.style.color = '#b91c1c';
    }
    return;
  }
  if (action === 'unpublish') {
    if (!(await appConfirm('Move this post back to draft? Staff will no longer see it.'))) return;
  }
  const payload = {
    title,
    body,
    expires_at: newsUntilStamp(until)
  };
  if (!id) payload.published_at = action === 'publish' ? new Date().toISOString() : null;
  else if (action === 'publish') payload.published_at = new Date().toISOString();
  else if (action === 'unpublish') payload.published_at = null;
  const flash = action === 'publish' ? 'Published' : 'Saved';
  await commitNewsChange(ctx, () => {
    if (id) return db.from('staff_news').update(payload).eq('id', id).eq('owner_id', ctx.ownerId).select('id');
    return db.from('staff_news').insert({ ...payload, owner_id: ctx.ownerId, created_by: currentUser.id }).select('id');
  }, flash);
}

async function publishNewsFromRow(ctx, id) {
  if (newsBusy) return;
  if (!(await appConfirm('Publish this post? Staff will see it straight away.'))) return;
  await commitNewsChange(ctx, () => db.from('staff_news').update({ published_at: new Date().toISOString() }).eq('id', id).eq('owner_id', ctx.ownerId).select('id'), 'Published');
}

async function unpublishNewsFromRow(ctx, id) {
  if (newsBusy) return;
  if (!(await appConfirm('Move this post back to draft? Staff will no longer see it.'))) return;
  await commitNewsChange(ctx, () => db.from('staff_news').update({ published_at: null }).eq('id', id).eq('owner_id', ctx.ownerId).select('id'), 'Saved');
}

async function archiveDashboardNews(ctx, id) {
  if (newsBusy) return;
  if (!(await appConfirm('Archive this news post? Staff will no longer see it.'))) return;
  await commitNewsChange(ctx, () => db.from('staff_news').update({ archived_at: new Date().toISOString() }).eq('id', id).eq('owner_id', ctx.ownerId).select('id'), 'Saved');
}

async function restoreDashboardNews(ctx, id) {
  if (newsBusy) return;
  if (!(await appConfirm('Restore this post? If it is published and not expired, staff will see it again.'))) return;
  await commitNewsChange(ctx, () => db.from('staff_news').update({ archived_at: null }).eq('id', id).eq('owner_id', ctx.ownerId).select('id'), 'Saved');
}
function showOwnerEmployeesTab() {
  document.querySelectorAll('#admin-screen .tab, #admin-screen .tab-content').forEach((el) => el.classList.remove('active'));
  const tab = document.querySelector('#admin-screen .tab[data-tab="staff"]');
  const content = document.getElementById('staff-tab');
  if (tab) tab.classList.add('active');
  if (content) content.classList.add('active');
  if (!isPaid()) {
    showPlanLock(content, { kind: 'essentials', audience: 'owner' });
    showPlanChoice();
    return false;
  }
  return true;
}

function activityWhen(iso) {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const mins = Math.round((Date.now() - then) / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return mins === 1 ? '1 minute ago' : mins + ' minutes ago';
  const hours = Math.round(mins / 60);
  if (hours < 24) return hours === 1 ? '1 hour ago' : hours + ' hours ago';
  const days = Math.round(hours / 24);
  return days === 1 ? '1 day ago' : days + ' days ago';
}

function activityExact(iso) {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function activitySeenKey() {
  return 'timerogue-activity-seen:' + (currentUser && currentUser.id ? currentUser.id : '');
}

async function fillDashboardActivity(ctx) {
  const box = document.getElementById('dashboard-activity');
  if (!box) return;
  box.innerHTML = '<p>Loading…</p>';
  try {
    const res = await db.rpc('business_activity', { p_owner: ctx.ownerId, p_limit: 50 });
    if (res.error) return dashboardCardError(box, 'Activity', res.error);
    const rows = res.data || [];
    let last = '';
    try { last = localStorage.getItem(activitySeenKey()) || ''; } catch (err) { last = ''; }
    const fresh = [];
    const older = [];
    rows.forEach((row) => {
      if (last && new Date(row.occurred_at).getTime() > new Date(last).getTime()) fresh.push(row);
      else older.push(row);
    });
    const line = (row) => {
      const holiday = row.kind === 'holiday_request' && (ctx.mode === 'owner' || ctx.canHoliday);
      const docs = (row.kind === 'document_opened' || row.kind === 'document_uploaded') && ctx.mode === 'owner' && row.staff_id;
      const link = holiday
        ? '<button type="button" data-activity="holiday" style="background:transparent; color:#2563eb; border:none; padding:0;">Open holiday</button>'
        : (docs ? `<button type="button" data-activity-staff="${esc(row.staff_id)}" style="background:transparent; color:#2563eb; border:none; padding:0;">Open documents</button>` : '');
      return `<div style="padding:0.45rem 0; border-top:1px solid #e2e8f0;">
        <div><strong>${esc(row.staff_name || 'Employee')}</strong> ${esc(row.detail || '')}</div>
        <div style="color:#64748b; font-size:0.8rem;" title="${esc(activityExact(row.occurred_at))}">${esc(activityWhen(row.occurred_at))}</div>
        ${link}
      </div>`;
    };
    const freshBlock = fresh.length ? `<h4 style="margin:0.5rem 0 0.2rem;">New since your last visit</h4>${fresh.map(line).join('')}` : '';
    const olderBlock = older.length ? older.map(line).join('') : (fresh.length ? '' : '<p style="color:#64748b;">No new activity in the last 30 days.</p>');
    box.innerHTML = `<h3 style="margin-top:0;">Activity</h3>${freshBlock}${olderBlock}`;
    box.querySelectorAll('[data-activity="holiday"]').forEach((btn) => {
      btn.onclick = () => {
        if (ctx.mode === 'manager' && typeof openManagerSection === 'function') openManagerSection('holiday');
        else document.querySelector('#admin-screen .tab[data-tab="holiday"]')?.click();
      };
    });
    box.querySelectorAll('[data-activity-staff]').forEach((btn) => {
      btn.onclick = () => {
        const staffId = btn.getAttribute('data-activity-staff');
        if (showOwnerEmployeesTab()) openEmployeeProfile(staffId);
      };
    });
    try { localStorage.setItem(activitySeenKey(), new Date().toISOString()); } catch (err) { /* the feed still shows */ }
  } catch (err) {
    dashboardCardError(box, 'Activity', err);
  }
}

async function loadSchedule() {
  const week = getWeekRange(currentWeekOffset);
  const dayDates = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(week.start);
    d.setDate(week.start.getDate() + i);
    dayDates.push(toDateString(d));
  }
  const { data: staff } = await db.from('staff').select('id, name, email, hourly_rate, holiday_booked, worker_type').eq('owner_id', currentUser.id).eq('archived', false).order('name');
  const rateQuery = await db.from('pay_rates').select('staff_id, hourly_rate, effective_from').eq('owner_id', currentUser.id);
  window._payRateHistory = rateQuery.error ? null : (rateQuery.data || []);
  const startDate = toDateString(week.start);
  const endDate = toDateString(week.end);
  const { data: schedules } = await db.from('schedules')
    .select('*')
    .eq('owner_id', currentUser.id)
    .gte('date', startDate)
    .lte('date', endDate);
  const { data: published } = await db.from('published_weeks')
    .select('week_start')
    .eq('owner_id', currentUser.id)
    .eq('week_start', startDate)
    .maybeSingle();
  const tab = document.getElementById('schedule-tab');
  const title = `${formatDate(week.start)} – ${formatDate(week.end)}`;
  const publishBtn = published 
    ? `<button disabled style="background:#94a3b8;">Published</button>` 
    : '';
  let table = `<div style="display:flex; align-items:center; gap:1rem; margin-bottom:1rem;">
      <button onclick="changeWeek(-1)" style="font-size:1.2rem;">←</button>
      <h3 style="margin:0; flex:1; text-align:center;">${title}</h3>
      <button onclick="changeWeek(1)" style="font-size:1.2rem;">→</button>
    </div>
    <div style="margin-bottom:1rem;">${publishBtn}
      <button type="button" data-export-button onclick="openExportMenu(this, 'schedule')" style="margin-left:0.5rem;">Export</button>
    </div>
    <h4 style="margin:0.5rem 0 1rem;">Rota</h4>
    <div style="overflow-x:auto; margin-bottom:1rem;">
      <table style="border-collapse:collapse; width:100%; background:white;">
        <thead><tr>
          <th style="border:1px solid #e2e8f0; padding:0.5rem; text-align:left;">Team Member</th>
          ${dayDates.map(dateStr => {
            const d = parseLocalDate(dateStr);
            const label = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
            return `<th style="border:1px solid #e2e8f0; padding:0.5rem; text-align:center;">${label}</th>`;
          }).join('')}
          <th style="border:1px solid #e2e8f0; padding:0.5rem; text-align:center;">Total Hours</th>
          <th style="border:1px solid #e2e8f0; padding:0.5rem; text-align:center;">Gross Wage</th>
          <th style="border:1px solid #e2e8f0; padding:0.5rem; text-align:center;">Actions</th>
        </tr></thead>
        <tbody>`;
  const scheduleCosts = scheduleWeekCosts(staff || [], schedules || [], dayDates, window._payRateHistory);
  const dayWages = scheduleCosts.dayWages;
  const grandTotalWage = scheduleCosts.weekWage;
  (staff || []).forEach(s => {
    let totalHours = 0;
    table += `<tr data-id="${s.id}" data-name="${s.name}" data-rate="${parseFloat(s.hourly_rate) || 0}" data-worker="${esc(s.worker_type || '')}"><td style="border:1px solid #e2e8f0; padding:0.5rem; font-weight:600;">${s.name}</td>`;
    dayDates.forEach(date => {
      const dayShifts = (schedules || []).filter(sc => sc.name === s.name && sc.date === date);
      const isHoliday = (s.holiday_booked || []).some(p => date >= p.start && date <= p.end);
      table += `<td data-date="${date}" style="border:1px solid #e2e8f0; padding:0.25rem; text-align:center; ${isHoliday ? 'background:#fef3c7;' : ''}">
        ${isHoliday ? '<div style="font-size:0.7rem; color:#92400e; margin-bottom:2px;">Holiday</div>' : ''}
        <div style="display:flex; gap:4px; justify-content:center; flex-wrap:wrap;">`;
      if (!isHoliday) {
        if (dayShifts.length === 0) dayShifts.push({});
        dayShifts.forEach(shift => {
          const start = shift.start_time || '';
          const end = shift.end_time || '';
          const shiftHours = hoursBetween(start, end);
          const shown = shownHours(shiftHours);
          totalHours += shown;
          table += `<div class="shift-slot" style="display:inline-block; margin:0 2px;">
            <div style="font-size:0.65rem; color:#94a3b8;">Shift</div>
            <input type="time" lang="en-GB" class="shift-start shift-time" data-date="${date}" value="${start}">
            <br><input type="time" lang="en-GB" class="shift-end shift-time" data-date="${date}" value="${end}">
          </div>`;
        });
        table += `</div>
          <button type="button" class="add-shift" data-date="${date}" style="margin-top:4px; padding:0 6px; font-size:0.9rem; line-height:1.2;">+</button>`;
      } else {
        table += `</div>`;
      }
      table += `</td>`;
    });
    const rate = parseFloat(s.hourly_rate) || 0;
    let wage = 0;
    dayDates.forEach(date => {
      const isHoliday = (s.holiday_booked || []).some(p => date >= p.start && date <= p.end);
      if (isHoliday) return;
      const dayShifts = (schedules || []).filter(sc => sc.name === s.name && sc.date === date);
      dayShifts.forEach(shift => {
        wage += shownHours(hoursBetween(shift.start_time, shift.end_time)) * rateForDay(window._payRateHistory, s.id, date, rate);
      });
    });
    const wageLabel = isHourlyWorker(s.worker_type)
      ? '£' + wage.toFixed(2)
      : (s.worker_type === 'salaried' ? 'Salaried' : (s.worker_type ? esc(s.worker_type) : 'Not set'));
    table += `<td style="border:1px solid #e2e8f0; padding:0.5rem; text-align:center; font-weight:600;">${totalHours.toFixed(1)}</td>`;
    table += `<td style="border:1px solid #e2e8f0; padding:0.5rem; text-align:center;">${wageLabel}</td>`;
    table += `<td style="border:1px solid #e2e8f0; padding:0.25rem; text-align:center;"><button type="button" onclick="sendShiftsToMember('${s.id}', this)" style="font-size:0.8rem; padding:0.3rem 0.5rem;">Send to member</button></td>`;
    table += '</tr>';
  });
  table += `<tr style="background:#f8fafc; font-weight:700;">
    <td style="border:1px solid #e2e8f0; padding:0.5rem;">Daily cost</td>
    ${dayDates.map(date => `<td class="day-cost" data-date="${date}" style="border:1px solid #e2e8f0; padding:0.5rem; text-align:center;">£${(dayWages[date] || 0).toFixed(2)}</td>`).join('')}
    <td style="border:1px solid #e2e8f0; padding:0.5rem;"></td>
    <td id="schedule-week-total" style="border:1px solid #e2e8f0; padding:0.5rem; text-align:center;">£${grandTotalWage.toFixed(2)}</td>
    <td style="border:1px solid #e2e8f0; padding:0.5rem;"></td>
  </tr>`;
  table += '</tbody></table></div>';
  table += `<div style="margin-bottom:1.5rem;">
    <button type="button" onclick="saveScheduleTable(true)" style="background:#0f172a; color:white;">Save Schedule</button>
    <span id="schedule-saved" role="status" aria-live="polite" style="margin-left:0.75rem; font-weight:700;"></span>
    <button onclick="sendToAllTeam()" style="margin-left:0.5rem; background:#0f172a; color:white;">Send to member portal</button>
  </div>`;
  table += `<div style="border-top:1px solid #e2e8f0; padding-top:1.5rem;">
    <p>Upload a CSV with columns: name, date (YYYY-MM-DD), start_time, end_time 
    <button onclick="downloadScheduleTemplate()" style="margin-left:0.5rem;">Download template</button></p>
    <input type="file" id="schedule-file" accept=".csv" style="margin:1rem 0;">
    <button onclick="uploadSchedule()">Upload Schedule</button>
  </div>`;
  tab.innerHTML = table;
  tab.querySelectorAll('.add-shift').forEach(btn => {
    btn.onclick = () => {
      const cell = btn.parentElement;
      const slots = cell.querySelectorAll('.shift-slot');
      if (slots.length >= 2) return;
      const date = btn.dataset.date;
      const extra = document.createElement('div');
      extra.className = 'shift-slot';
      extra.style.display = 'inline-block';
      extra.style.marginLeft = '4px';
      extra.innerHTML = `
        <input type="time" lang="en-GB" class="shift-start shift-time" data-date="${date}">
        <br><input type="time" lang="en-GB" class="shift-end shift-time" data-date="${date}">
      `;
      const flex = btn.previousElementSibling;
      if (flex) flex.appendChild(extra);
      // auto-save on the new inputs
      extra.querySelectorAll('input').forEach(inp => inp.onchange = () => {
        updateScheduleTotals();
        saveScheduleTable();
      });
    };
  });
  // Auto-save when any existing time changes
  tab.querySelectorAll('.shift-start, .shift-end').forEach(inp => {
    inp.onchange = () => {
      updateScheduleTotals();
      saveScheduleTable();
    };
  });
}

function collectScheduleModel(kind) {
  const staffCopy = kind === 'staff';
  const tab = document.getElementById('schedule-tab');
  const rows = tab ? [...tab.querySelectorAll('tbody tr[data-name]')] : [];
  if (!rows.length) return null;
  const dates = [...rows[0].querySelectorAll('td[data-date]')].map((cell, index) => ({
    key: cell.dataset.date,
    label: tab.querySelectorAll('thead th')[index + 1]?.textContent.trim() || cell.dataset.date
  }));
  const dayHours = {};
  const dayPay = {};
  dates.forEach(date => { dayHours[date.key] = 0; dayPay[date.key] = 0; });
  const people = rows.map(row => {
    const worker = row.dataset.worker || '';
    const hourly = isHourlyWorker(worker);
    const cells = [...row.querySelectorAll('td')];
    const days = {};
    row.querySelectorAll('td[data-date]').forEach(cell => {
      const date = cell.dataset.date;
      const holiday = /Holiday/.test(cell.textContent);
      const starts = [...cell.querySelectorAll('.shift-start')];
      const ends = [...cell.querySelectorAll('.shift-end')];
      const shifts = [];
      let hours = 0;
      starts.forEach((input, index) => {
        const start = input.value;
        const end = ends[index]?.value || '';
        if (!start || !end) return;
        shifts.push(`${start}-${end}`);
        hours += shownHours(hoursBetween(start, end));
      });
      if (hours > 0) dayHours[date] += hours;
      const hoursLabel = holiday ? 'Holiday' : shifts.join('\n');
      let payLabel = '';
      if (staffCopy) {
        payLabel = !holiday && hours > 0 ? formatHours(hours) + ' hrs' : '';
      } else if (!holiday) {
        const rate = rateForDay(window._payRateHistory, row.dataset.id, date, parseFloat(row.dataset.rate) || 0);
        const cost = hourly && hours > 0 ? hours * rate : 0;
        if (cost > 0) dayPay[date] += cost;
        if (!hourly) payLabel = worker === 'salaried' ? 'Salaried' : (worker || 'Not set');
        else if (cost > 0) payLabel = '£' + cost.toFixed(2);
      }
      days[date] = { hoursLabel, payLabel };
    });
    return {
      name: row.dataset.name || cells[0]?.textContent.trim() || '',
      days,
      totalHours: cells[cells.length - 3]?.textContent.trim() || '',
      totalPay: staffCopy ? '' : (cells[cells.length - 2]?.textContent.trim() || '')
    };
  });
  const weekHours = Object.values(dayHours).reduce((sum, hours) => sum + hours, 0);
  const weekPay = staffCopy ? '' : (tab.querySelector('#schedule-week-total')?.textContent.trim() || '');
  return {
    title: staffCopy ? 'Time Rogue schedule (staff)' : 'Time Rogue schedule (owner)',
    note: staffCopy ? '' : 'Gross wage is hourly staff only. Salaried staff show their shifts, not an hourly amount. Excludes employer NI, pension and holiday pay.',
    hoursHeader: 'Total hours',
    payHeader: 'Gross wage',
    totalLabel: 'Daily cost',
    omitPay: staffCopy,
    omitTotals: staffCopy,
    rowH: 48,
    rangeLabel: tab.querySelector('h3')?.textContent.trim() || 'Schedule',
    dates,
    people,
    totals: {
      days: Object.fromEntries(dates.map(date => [date.key, {
        hours: dayHours[date.key] > 0 ? formatHours(dayHours[date.key]) : '',
        pay: !staffCopy && dayPay[date.key] > 0 ? '£' + dayPay[date.key].toFixed(2) : ''
      }])),
      hours: weekHours > 0 ? formatHours(weekHours) : '',
      pay: weekPay
    }
  };
}

function scheduleFileName(model, ext) {
  const who = model.omitPay ? 'staff' : 'owner';
  const label = (model.rangeLabel || 'schedule').replace(/[^0-9A-Za-z]+/g, '-').replace(/^-|-$/g, '');
  return `schedule-${who}-${label || 'export'}.${ext}`;
}

function exportScheduleCsv(kind) {
  const model = collectScheduleModel(kind === 'staff' ? 'staff' : 'owner');
  if (!model) return alert('Open the Schedule first.');
  const header = ['Employee', ...model.dates.map(date => date.label), model.hoursHeader];
  if (!model.omitPay) header.push(model.payHeader);
  const lines = [header.map(csvField).join(',')];
  model.people.forEach(person => {
    const row = [person.name, ...model.dates.map(date => timesheetCellPlain(person.days[date.key])), person.totalHours];
    if (!model.omitPay) row.push(person.totalPay);
    lines.push(row.map(csvField).join(','));
  });
  if (!model.omitTotals) {
    const total = ['Daily cost', ...model.dates.map(date => timesheetCellPlain(model.totals.days[date.key])), model.totals.hours];
    if (!model.omitPay) total.push(model.totals.pay);
    lines.push(total.map(csvField).join(','));
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = scheduleFileName(model, 'csv');
  a.click();
}
window.exportScheduleCsv = exportScheduleCsv;

function exportSchedulePdf(kind) {
  const model = collectScheduleModel(kind === 'staff' ? 'staff' : 'owner');
  if (!model) return alert('Open the Schedule first.');
  const pdf = buildTimesheetPdf(model);
  const blob = new Blob([pdf], { type: 'application/pdf' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = scheduleFileName(model, 'pdf');
  a.click();
}
window.exportSchedulePdf = exportSchedulePdf;

function updateScheduleTotals() {
  const rows = document.querySelectorAll('#schedule-tab tbody tr[data-name]');
  let grand = 0;
  const dayTotals = {};
  rows.forEach(row => {
    let hours = 0;
    let wage = 0;
    const starts = row.querySelectorAll('.shift-start');
    const ends = row.querySelectorAll('.shift-end');
    const worker = row.dataset.worker || '';
    const hourlyPay = isHourlyWorker(worker);
    const fallback = parseFloat(row.dataset.rate) || 0;
    const staffId = row.dataset.id;
    starts.forEach((inp, i) => {
      const shiftHours = shownHours(hoursBetween(inp.value, ends[i]?.value));
      hours += shiftHours;
      const date = inp.dataset.date;
      const rate = rateForDay(window._payRateHistory, staffId, date, fallback);
      if (hourlyPay && date) dayTotals[date] = (dayTotals[date] || 0) + (shiftHours * rate);
      if (hourlyPay) wage += shiftHours * rate;
    });
    if (hourlyPay) grand += wage;
    const cells = row.querySelectorAll('td');
    if (cells.length >= 2) {
      cells[cells.length - 3].textContent = hours.toFixed(1);
      cells[cells.length - 2].textContent = hourlyPay ? '£' + wage.toFixed(2) : (worker === 'salaried' ? 'Salaried' : (worker || 'Not set'));
    }
  });
  document.querySelectorAll('#schedule-tab .day-cost').forEach(cell => {
    cell.textContent = '£' + ((dayTotals[cell.dataset.date] || 0).toFixed(2));
  });
  const weekTotal = document.getElementById('schedule-week-total');
  if (weekTotal) weekTotal.textContent = '£' + grand.toFixed(2);
}

async function publishWeek(weekStart) {
  const { error } = await db.from('published_weeks').upsert({
    owner_id: currentUser.id,
    week_start: weekStart,
    published_at: new Date().toISOString()
  }, { onConflict: 'owner_id,week_start' });
  if (error) return alert(error.message);
  alert('Timetable published to member portals');
  loadSchedule();
}
window.publishWeek = publishWeek;

function buildShiftEmailHtml(shifts, weekStart, weekEnd) {
  const days = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
  let html = `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width:480px; margin:0 auto; color:#1e293b;">
    <h1 style="font-size:1.4rem; margin-bottom:0.25rem;">Your Shifts</h1>
    <p style="color:#64748b; margin-top:0;">${formatDate(weekStart)} – ${formatDate(weekEnd)}</p>
    <table style="width:100%; border-collapse:collapse; margin-top:1rem;">`;
  let totalHours = 0;
  for (let i = 0; i < 7; i++) {
    const d = new Date(weekStart);
    d.setDate(weekStart.getDate() + i);
    const dateStr = toDateString(d);
    const dayShifts = (shifts || []).filter(s => s.date === dateStr && (s.start_time || s.end_time));
    const dayName = days[i];
    const dateLabel = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    const hrs = dayShifts.reduce((sum, s) => sum + hoursBetween(s.start_time, s.end_time), 0);
    totalHours += hrs;
    const times = dayShifts.length
      ? dayShifts.map(s => `<div style="font-size:1.05rem;">${s.start_time || ''} – ${s.end_time || ''}</div>`).join('')
        + `<div style="font-size:0.85rem; color:#64748b;">${hrs.toFixed(1)} hrs</div>`
      : '<div style="color:#94a3b8;">Off</div>';
    html += `<tr>
      <td style="padding:0.75rem 0; border-bottom:1px solid #e2e8f0;">
        <div style="font-size:1.15rem; font-weight:600;">${dayName}</div>
        <div style="font-size:0.9rem; color:#64748b;">${dateLabel}</div>
      </td>
      <td style="padding:0.75rem 0; border-bottom:1px solid #e2e8f0; text-align:right;">
        ${times}
      </td>
    </tr>`;
  }
  html += `<tr>
    <td style="padding:1rem 0; font-weight:600;">Total</td>
    <td style="padding:1rem 0; text-align:right; font-weight:600;">${totalHours.toFixed(1)} hrs</td>
  </tr></table>
  <p style="color:#94a3b8; font-size:0.85rem; margin-top:1.5rem;">Sent from Time Rogue</p>
  </div>`;
  return html;
}

// Holiday notices are not sent yet. Send-Schedule has no holiday action, and
// there is no other mail or push path for requests. Do not add a second toggle
// or a new email product here. When a sender exists, this is the only place
// that should call it:
//   submitted — if the owner's profiles.notify_holiday_request is on
//   approved or rejected — if that employee's staff.notify_holiday_result is on
// Never include pay, bank details, or another employee's details.
async function notifyHolidayRequest(kind) {
  void kind;
}

async function sendEmail(payload) {
  const { data: sessionData } = await db.auth.getSession();
  const token = sessionData?.session?.access_token;
  if (!token) throw new Error('Please log in and try again');
  const url = 'https://bpljlflxkntyhyoekpkd.supabase.co/functions/v1/Send-Schedule';
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      'apikey': SUPABASE_ANON_KEY,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error?.message || data.error || res.statusText || 'Failed to send');
  }
  return data;
}

async function publishCurrentWeek() {
  const week = getWeekRange(currentWeekOffset);
  const { error } = await db.from('published_weeks').upsert({
    owner_id: currentUser.id,
    week_start: toDateString(week.start),
    published_at: new Date().toISOString()
  }, { onConflict: 'owner_id,week_start' });
  return error;
}

async function sendShiftsToMember(staffId, button) {
  const week = getWeekRange(currentWeekOffset);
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
    const published = await publishCurrentWeek();
    if (published) return alert('Email sent, but the portal was not updated: ' + published.message);
    alert('Shifts sent');
  } catch (err) {
    alert('Failed to send: ' + (err.message || err));
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = 'Send to member';
    }
  }
}
window.sendShiftsToMember = sendShiftsToMember;

async function sendToAllTeam() {
  const { data: staff } = await db.from('staff').select('id, email, archived').eq('owner_id', currentUser.id);
  const week = getWeekRange(currentWeekOffset);
  const startDate = toDateString(week.start);
  const endDate = toDateString(week.end);
  let sent = 0;
  for (const s of staff || []) {
    if (!s.email || s.archived === true) continue;
    try {
      await sendEmail({ action: 'shifts', staff_id: s.id, start_date: startDate, end_date: endDate });
      sent++;
    } catch (err) {
      console.error(err);
    }
  }
  await publishCurrentWeek();
  alert(`Sent to ${sent} team members`);
}
window.sendToAllTeam = sendToAllTeam;

let scheduleSaveToken = 0;

function paintScheduleResult(ok, message) {
  const note = document.getElementById('schedule-saved');
  if (!note) return;
  clearTimeout(note._hideTimer);
  note.dataset.state = ok ? 'ok' : 'err';
  note.setAttribute('role', 'status');
  note.textContent = message;
  note.style.display = 'inline-block';
  note.style.marginLeft = '0.75rem';
  note.style.fontWeight = '700';
  note.style.padding = '0.35rem 0.75rem';
  note.style.borderRadius = '8px';
  note.style.color = ok ? '#166534' : '#991b1b';
  note.style.background = ok ? '#dcfce7' : '#fee2e2';
  note.style.border = ok ? '1px solid #86efac' : '1px solid #fca5a5';
  if (ok) {
    note._hideTimer = setTimeout(() => {
      if (note.dataset.state === 'ok' && note.textContent === message) {
        note.textContent = '';
        note.dataset.state = '';
        note.style.background = '';
        note.style.border = '';
        note.style.padding = '';
        note.style.color = '';
      }
    }, 4000);
  }
}

function clearScheduleError() {
  const note = document.getElementById('schedule-saved');
  if (!note || note.dataset.state !== 'err') return;
  clearTimeout(note._hideTimer);
  note.textContent = '';
  note.dataset.state = '';
  note.style.background = '';
  note.style.border = '';
  note.style.padding = '';
  note.style.color = '';
}

async function saveScheduleTable(showMessage) {
  const token = ++scheduleSaveToken;
  const week = getWeekRange(currentWeekOffset);
  const rows = document.querySelectorAll('#schedule-tab tbody tr');
  const toInsert = [];
  rows.forEach(row => {
    const name = row.dataset.name;
    if (!name) return;
    row.querySelectorAll('.shift-start').forEach((input, i) => {
      const date = input.dataset.date;
      const start = input.value;
      const end = row.querySelectorAll('.shift-end')[i].value;
      if (start && end && start !== '00:00' && end !== '00:00') {
        toInsert.push({
          owner_id: currentUser.id,
          staff_id: row.dataset.id || null,
          name,
          date,
          start_time: start,
          end_time: end
        });
      }
    });
  });
  const startDate = toDateString(week.start);
  const endDate = toDateString(week.end);
  const deleted = await db.from('schedules').delete().eq('owner_id', currentUser.id).gte('date', startDate).lte('date', endDate);
  if (token !== scheduleSaveToken) return;
  if (deleted.error) {
    paintScheduleResult(false, 'Could not save the schedule: ' + (deleted.error.message || 'the week could not be updated'));
    return;
  }
  if (toInsert.length) {
    let { error } = await db.from('schedules').insert(toInsert);
    if (error && /staff_id/i.test(error.message || '')) {
      const withoutId = toInsert.map(({ staff_id, ...rest }) => rest);
      ({ error } = await db.from('schedules').insert(withoutId));
    }
    if (token !== scheduleSaveToken) return;
    if (error) {
      paintScheduleResult(false, 'Could not save the schedule: ' + error.message + ' The week was cleared before the new shifts could be written. Press Save Schedule to try again.');
      return;
    }
  }
  if (showMessage) paintScheduleResult(true, 'Schedule saved');
  else clearScheduleError();
}
window.saveScheduleTable = saveScheduleTable;

async function uploadSchedule() {
  const fileInput = document.getElementById('schedule-file');
  const file = fileInput.files[0];
  if (!file) return alert('Choose a CSV file');
  const text = await file.text();
  const lines = text.trim().split('\n').slice(1);
  const rows = lines.map(line => {
    const [name, date, start_time, end_time] = line.split(',').map(s => s.trim().replace(/^"|"$/g, ''));
    return { owner_id: currentUser.id, name, date, start_time, end_time };
  }).filter(r => r.name && r.date);
  if (!rows.length) return alert('No valid rows found');
  const { error } = await db.from('schedules').insert(rows);
  if (error) return alert(error.message);
  alert('Schedule uploaded');
  loadSchedule();
}
window.uploadSchedule = uploadSchedule;
