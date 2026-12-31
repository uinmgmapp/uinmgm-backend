import './shared/fonts';
import './shared/styles.css';
import './app.css';
import { sb, errText, rpc } from './shared/supabase';
import { h, mount, toast, fmtDate, fmtDateTime } from './shared/ui';
import { icon } from './shared/icons';
import { requireStaff, signOut, type Staff } from './auth';

type Invite = { sent_at: string; admin_email: string; by: string | null };
type Payment = { paid_on: string; amount: number | null; note: string | null; by: string | null };
type Company = { id: string; name: string; admin_name: string | null; admin_email: string | null; system: string; status: 'setup_pending' | 'active' | 'suspended' | 'deleting';
  status_reason: string | null; status_at: string | null; delete_on: string | null; delete_asked_by: string | null; restore_asked_at: string | null; deleted_at: string | null; backup_at: string | null; immediate: boolean | null; note: string | null; created_at: string; setup_done: string | null; staff_n: number | null; apps_on: number | null;
  payments: Payment[]; invites: Invite[] };
type Price = { app: string; plan: 'trial' | 'standard' | 'enterprise'; base_fee: number; seat_fee: number; updated_at: string };
type StaffRow = { user_id: string | null; email: string; name: string | null; role: 'owner' | 'support'; active: boolean; added_at: string; mfa: boolean; pending?: boolean; dual?: boolean };
type Lic = { app: string; plan: string; seats: number | null; starts_on: string; ends_on: string | null; active: boolean; added: boolean; note: string | null; trial_used_on: string | null; seats_used: number };
type Req = { id: string; app: string; plan: string; seats: number | null; note: string | null; status: string; requested_at: string; by: string | null; decided_at: string | null; decided_note: string | null };
type TMsg = { from_staff: boolean; author: string | null; body: string; internal: boolean; at: string };
type Ticket = { id: string; no: string; subject: string; kind: string; urgency: string; status: string; app: string | null; raised_by_name: string | null;
  raised_by_email: string | null; company: string | null; assigned_to: string | null; assigned_name: string | null; created_at: string; updated_at: string; messages: TMsg[] };
type LogRow = { at: string; action: string; detail: Record<string, unknown> | null; by: string | null };

const PAGES = [
  { key: 'companies', label: 'Companies', icon: 'building' },
  { key: 'tickets', label: 'Tickets', icon: 'note' },
  { key: 'licences', label: 'Licences', icon: 'idcard' },
  { key: 'pricing', label: 'Pricing', icon: 'coin' },
  { key: 'appinfo', label: 'App info', icon: 'book' },
  { key: 'staff', label: 'Staff', icon: 'users', owner: true },
  { key: 'activity', label: 'Activity', icon: 'list', owner: true },
] as const;
type Page = typeof PAGES[number]['key'];
const APP_NAMES: Record<string, string> = {
  assets: 'Assets', bizdev: 'Business Development', counter: 'Counter Service', delivery: 'Delivery Service', documents: 'Document Center', egrc: 'eGRC',
  facility: 'Facility', hr: 'HR', it: 'IT', mailroom: 'Mailroom Service', procurement: 'Procurement', projects: 'Project Management', suppliers: 'Suppliers', training: 'Training',
};
const PLANS = ['free', 'trial', 'standard', 'enterprise'] as const;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const money = (n: number) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });

const root = document.getElementById('app')!;
let me: Staff;
let page: Page = (PAGES.some((p) => p.key === location.hash.slice(1)) ? location.hash.slice(1) : 'companies') as Page;
const isOwner = () => me.role === 'owner';

async function start() {
  me = await requireStaff(root);
  render();
}

function go(p: Page) { page = p; history.replaceState(null, '', '#' + p); render(); }

function layout(title: string, acts: Node[], body: Node[]) {
  const closeNav = () => document.body.classList.remove('nav-open');
  root.className = 'shell';
  mount(root,
    h('aside', { id: 'side' },
      h('div', { class: 'brand' }, h('div', { class: 'seal' }, 'UIN'), h('div', { class: 'bname' }, h('b', null, 'App Backend'), h('small', null, 'uinmgm workplace'))),
      h('nav', null, PAGES.filter((p) => !('owner' in p) || isOwner()).map((p) =>
        h('button', { class: 'ni' + (p.key === page ? ' on' : ''), title: p.label, onclick: () => { closeNav(); go(p.key); } }, icon(p.icon), h('span', { class: 'lbl' }, p.label)))),
      h('div', { class: 'foot' }, h('span', { class: 'fsp xs mut' }, me.name || me.email || ''), h('button', { onclick: signOut }, 'Sign out'))),
    h('div', { id: 'scrim', onclick: closeNav }),
    h('div', { id: 'main' },
      h('header', { id: 'top' },
        h('button', { class: 'menu', 'aria-label': 'Menu', onclick: () => document.body.classList.toggle('nav-open') }, '☰'),
        h('div', { class: 'tt' }, h('div', { class: 'crumb' }, 'App Backend'), h('h1', null, title)),
        h('div', { class: 'acts' }, acts)),
      h('div', { id: 'view' }, body)));
}

function card(title: string | null, body: Node | Node[], acts?: Node[]) {
  return h('section', { class: 'card' }, title || acts ? h('div', { class: 'hd' }, h('h3', null, title ?? ''), acts ?? []) : null, h('div', { class: 'bd' }, body));
}
function field(label: string, input: HTMLElement, help?: string) {
  return h('div', { class: 'fl full' }, h('label', null, label), input, help ? h('div', { class: 'help' }, help) : null);
}
function sheet(title: string, body: Node[], foot: Node[], onsubmit?: () => void) {
  const dlg = h('dialog', { class: 'sheet' });
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.appendChild(h('form', { onsubmit: (e: Event) => { e.preventDefault(); onsubmit?.(); } },
    h('div', { class: 'hd' }, h('h2', null, title), h('button', { type: 'button', class: 'btn ghost sm', onclick: close, 'aria-label': 'Close' }, '✕')),
    h('div', { class: 'bd' }, body),
    h('div', { class: 'ft' }, foot, h('button', { type: 'button', class: 'btn', onclick: close }, 'Close'))));
  document.body.appendChild(dlg);
  dlg.showModal();
  return { close };
}
async function loading(body: () => Promise<void>) {
  try { await body(); } catch (e) { layout('App Backend', [], [card(null, h('div', { class: 'msg bad' }, errText(e)))]); }
}

function render() {
  if (page === 'companies') return loading(companies);
  if (page === 'tickets') return loading(tickets);
  if (page === 'licences') return loading(licences);
  if (page === 'pricing') return loading(pricing);
  if (page === 'appinfo') return loading(appInfo);
  if (page === 'staff' && isOwner()) return loading(staff);
  if (page === 'activity' && isOwner()) return loading(activity);
  go('companies');
}

/* ---------- App info released to Workplace (More > App info) ---------- */

type Info = { key: string; title: string; body: string; title_th: string | null; body_th: string; version: string | null; published_body: string | null; published_body_th: string | null; published_version: string | null; published_at: string | null; updated_at: string };

async function appInfo() {
  const list = await rpc<Info[]>('vb_app_info');
  const when = (x: Info) => x.published_at ? `${fmtDateTime(x.published_at, 'en')}${x.published_version ? ' · ' + x.published_version : ''}` : '';
  const changedPill = h('span', { class: 'pill blu' }, 'Draft changed');
  // Release from the table: both languages' drafts become what people see
  const release = async (x: Info, e: Event) => {
    e.stopPropagation();
    if (!confirm(`Release "${x.title}" (English${x.body_th ? ' and Thai' : ''}) to every company's Workplace now?`)) return;
    try { await rpc('vb_app_info_save', { p_key: x.key, p_title: x.title, p_body: x.body, p_version: x.version ?? '', p_publish: true, p_title_th: x.title_th ?? '', p_body_th: x.body_th ?? '' }); toast('Released'); render(); }
    catch (err) { toast(errText(err), 'err'); }
  };
  layout('App info', [], [
    card(null, h('table', { class: 't' },
      h('thead', null, h('tr', null, h('th', null, 'Page'), h('th', null, 'Effective'), h('th', null, 'English'), h('th', null, 'Thai'), h('th', null, 'Release'))),
      h('tbody', null, list.map((x) => {
        const enChanged = x.body !== (x.published_body ?? '') || (x.version ?? '') !== (x.published_version ?? '');
        const thChanged = (x.body_th ?? '') !== (x.published_body_th ?? '');
        const en = x.published_at ? h('div', null, h('span', { class: 'pill grn' }, 'Released'), enChanged ? h('div', null, changedPill.cloneNode(true)) : null)
          : x.body ? h('span', { class: 'pill amb' }, 'Draft only') : h('span', { class: 'xs mut' }, 'Not written');
        const th = x.published_body_th ? h('div', null, h('span', { class: 'pill grn' }, 'Released'), thChanged ? h('div', null, changedPill.cloneNode(true)) : null)
          : x.body_th ? h('span', { class: 'pill amb' }, 'Draft only') : h('span', { class: 'xs mut' }, 'None, shows English');
        return h('tr', { class: 'r', onclick: () => infoSheet(x) },
          h('td', null, h('b', null, x.title), h('div', { class: 'xs mut' }, x.key === 'about' ? 'About the app, with its version' : x.key === 'terms' ? 'Terms of service' : 'Privacy policy')),
          h('td', null, x.published_at ? h('span', { class: 'sm' }, when(x)) : h('span', { class: 'xs mut' }, '—')),
          h('td', null, en),
          h('td', null, th),
          h('td', null, (enChanged || thChanged) && x.body
            ? (isOwner() ? h('button', { type: 'button', class: 'btn p sm', onclick: (e: Event) => void release(x, e) }, 'Release') : h('span', { class: 'pill blu' }, 'Changes not released'))
            : h('span', { class: 'xs mut' }, 'Same as released')));
      })))),
    card(null, h('p', { class: 'sm mut' }, 'These pages show in Workplace > More > App info for every company, in English or Thai to match each person\'s language. A page with no Thai text shows English. Open a page to edit its drafts, then press Release here to make both languages the versions people see.')),
  ]);
}

function infoSheet(x: Info) {
  const title = h('input', { value: x.title, maxlength: 120 }) as HTMLInputElement;
  const version = h('input', { value: x.version ?? '', maxlength: 40, placeholder: x.key === 'about' ? 'For example 1.4.0' : 'For example 2027-01' }) as HTMLInputElement;
  const body = h('textarea', { rows: 18 }, x.body) as HTMLTextAreaElement;
  const titleTh = h('input', { value: x.title_th ?? '', maxlength: 120, lang: 'th' }) as HTMLInputElement;
  const bodyTh = h('textarea', { rows: 18, lang: 'th' }, x.body_th ?? '') as HTMLTextAreaElement;
  const enPane = h('div', null, field('Title', title), field('Text', body, 'Plain text. Line breaks are kept.'));
  const thPane = h('div', { style: 'display:none' }, field('Title', titleTh), field('Text', bodyTh, 'Optional. Without it, Thai readers see the English text.'));
  const tabBtn = (label: string, pane: HTMLElement) => h('button', { type: 'button', onclick: (e: Event) => {
    for (const b of (e.currentTarget as HTMLElement).parentElement!.children) b.classList.remove('on');
    (e.currentTarget as HTMLElement).classList.add('on');
    enPane.style.display = pane === enPane ? '' : 'none'; thPane.style.display = pane === thPane ? '' : 'none';
  } }, label);
  const tabs = h('div', { class: 'ptabs inner' }, tabBtn('English', enPane as HTMLElement), tabBtn('Thai', thPane as HTMLElement));
  (tabs.firstChild as HTMLElement).classList.add('on');
  const save = async () => {
    try { await rpc('vb_app_info_save', { p_key: x.key, p_title: title.value, p_body: body.value, p_version: version.value, p_publish: false, p_title_th: titleTh.value, p_body_th: bodyTh.value }); toast('Draft saved'); d.close(); render(); }
    catch (e) { toast(errText(e), 'err'); }
  };
  const d = sheet(x.title, [field(x.key === 'about' ? 'Version' : 'Version or date', version), tabs, enPane, thPane,
    h('p', { class: 'xs mut' }, (x.published_at ? `Released ${fmtDateTime(x.published_at, 'en')}${x.published_version ? ' as ' + x.published_version : ''}. ` : 'Not released yet. ') + 'Release it from the App info table after you save.')],
    isOwner() ? [h('button', { type: 'button', class: 'btn p', onclick: () => void save() }, 'Save draft')] : []);
}

/* ---------- Support tickets ---------- */

const T_STATUS: Record<string, [string, string]> = {
  open: ['New or reopened', 'amb'], in_progress: ['Working on it', 'blu'], waiting: ['Waiting for customer', ''], resolved: ['Resolved', 'grn'], closed: ['Closed', ''],
};
const T_URG: Record<string, [string, string]> = { urgent: ['Urgent', 'red'], high: ['High', 'amb'], normal: ['Normal', ''], low: ['Low', ''] };
const T_KIND: Record<string, string> = { problem: 'Problem', question: 'Question', request: 'Request' };
const tPill = (m: Record<string, [string, string]>, k: string) => h('span', { class: 'pill ' + (m[k]?.[1] ?? '') }, m[k]?.[0] ?? k);
let tFilter: 'active' | 'all' = 'active';

async function tickets() {
  const all = await rpc<Ticket[]>('vb_tickets');
  const list = tFilter === 'all' ? all : all.filter((x) => x.status !== 'resolved' && x.status !== 'closed');
  const nOpen = all.filter((x) => x.status === 'open').length;
  layout('Tickets', [
    h('button', { class: 'btn sm' + (tFilter === 'active' ? ' p' : ''), onclick: () => { tFilter = 'active'; render(); } }, 'Open'),
    h('button', { class: 'btn sm' + (tFilter === 'all' ? ' p' : ''), onclick: () => { tFilter = 'all'; render(); } }, 'All'),
  ], [
    card(null, list.length ? h('table', { class: 't' },
      h('thead', null, h('tr', null, h('th', null, 'Ticket'), h('th', null, 'From'), h('th', null, 'Status'), h('th', null, 'Urgency'), h('th', null, 'Updated'))),
      h('tbody', null, list.map((x) => h('tr', { class: 'r', onclick: () => ticketSheet(x) },
        h('td', null, h('b', null, x.subject), h('div', { class: 'xs mut' }, `${x.no} · ${T_KIND[x.kind] ?? x.kind}${x.app ? ' · ' + x.app : ''}`)),
        h('td', null, x.raised_by_name ?? '-', h('div', { class: 'xs mut' }, x.company ?? '')),
        h('td', null, tPill(T_STATUS, x.status), x.assigned_name ? h('div', { class: 'xs mut' }, x.assigned_name) : ''),
        h('td', null, tPill(T_URG, x.urgency)),
        h('td', null, fmtDateTime(x.updated_at, 'en'))))))
      : h('div', { class: 'empty' }, tFilter === 'active' ? 'No open tickets.' : 'No tickets yet.')),
    card(null, h('p', { class: 'sm mut' }, `${nOpen} new or reopened. Staff send tickets from Workplace > More > Help and support. A reply goes to the person who sent it and sets the ticket to Waiting for customer. An internal note is only seen here.`)),
  ]);
}

async function ticketSheet(x: Ticket) {
  const staffList = isOwner() ? await rpc<StaffRow[]>('vb_staff').catch(() => [] as StaffRow[]) : [];
  const body = h('textarea', { rows: 4, placeholder: 'Write to the customer, or an internal note' }) as HTMLTextAreaElement;
  const internal = h('input', { type: 'checkbox' }) as HTMLInputElement;
  const status = h('select', null, Object.entries(T_STATUS).map(([k, [l]]) => h('option', { value: k, selected: k === x.status || undefined }, l))) as HTMLSelectElement;
  const urgency = h('select', null, Object.entries(T_URG).map(([k, [l]]) => h('option', { value: k, selected: k === x.urgency || undefined }, l))) as HTMLSelectElement;
  const assign = h('select', { disabled: !isOwner() },
    h('option', { value: '' }, 'Nobody yet'),
    (isOwner() ? staffList.filter((s) => s.user_id && s.active) : x.assigned_to ? [{ user_id: x.assigned_to, name: x.assigned_name, email: '' }] : [])
      .map((s) => h('option', { value: s.user_id!, selected: s.user_id === x.assigned_to || undefined }, s.name || s.email))) as HTMLSelectElement;
  const thread = h('div', { class: 'tthread' }, x.messages.map((m) => h('div', { class: 'tmsg' + (m.from_staff ? ' us' : '') + (m.internal ? ' note' : '') },
    h('div', { class: 'xs mut' }, `${m.internal ? 'Internal note · ' : ''}${m.author ?? (m.from_staff ? 'uinmgm support' : 'Customer')} · ${fmtDateTime(m.at, 'en')}`),
    h('div', { class: 'tbody' }, m.body))));
  const d = sheet(`${x.no} ${x.subject}`, [
    h('p', { class: 'xs mut' }, `${x.raised_by_name ?? '-'}${x.raised_by_email ? ' <' + x.raised_by_email + '>' : ''} · ${x.company ?? ''} · ${T_KIND[x.kind] ?? x.kind}${x.app ? ' · ' + x.app : ''} · sent ${fmtDateTime(x.created_at, 'en')}`),
    thread,
    h('p', { class: 'sm mut' }, x.status === 'closed' ? 'Closed. The customer can\'t reply to it.' : ''),
    field('Reply', body), h('label', { class: 'chk' }, internal, 'Internal note (only App Backend staff see it)'),
    h('div', { class: 'row' }, field('Status', status), field('Urgency', urgency), field('Assigned to', assign)),
  ], [
    h('button', { type: 'button', class: 'btn', onclick: async () => {
      try { await rpc('vb_ticket_update', { p_ticket: x.id, p_status: status.value, p_urgency: urgency.value, p_assign: assign.value || null }); toast('Saved'); d.close(); render(); }
      catch (e) { toast(errText(e), 'err'); }
    } }, 'Save status'),
    h('button', { type: 'submit', class: 'btn p' }, 'Send'),
  ], async () => {
    try {
      await rpc('vb_ticket_reply', { p_ticket: x.id, p_body: body.value, p_internal: internal.checked, p_status: status.value !== x.status ? status.value : null });
      toast(internal.checked ? 'Note saved' : 'Reply sent'); d.close(); render();
    } catch (e) { toast(errText(e), 'err'); }
  });
  thread.scrollTop = thread.scrollHeight;
}

/* ---------- Companies and setup invitations ---------- */

const statusPill = (c: Company) => c.status === 'active' ? h('span', { class: 'pill grn' }, 'Active')
  : c.status === 'suspended' ? h('span', { class: 'pill red' }, 'Suspended') : c.status === 'deleting' ? h('span', { class: 'pill red' }, 'Being deleted')
  : h('span', { class: 'pill amb' }, 'Setup pending');

async function companies() {
  const list = await rpc<Company[]>('vb_companies');
  layout('Companies', isOwner() ? [h('button', { class: 'btn p', onclick: () => companySheet(null) }, '+ New company')] : [], [
    card(null, list.length ? h('table', { class: 't' },
      h('thead', null, h('tr', null, h('th', null, 'Company'), h('th', null, 'Customer admin'), h('th', null, 'Status'), h('th', null, 'Setup'), h('th', null, 'Last payment'))),
      h('tbody', null, list.map((c) => h('tr', { class: 'r', onclick: () => companySheet(c) },
        h('td', null, h('b', null, c.name), c.system === 'this' ? h('div', { class: 'xs mut' }, 'Runs on uinmgm-core') : null),
        h('td', null, c.admin_name ?? '', c.admin_email ? h('div', { class: 'xs mut' }, c.admin_email) : null),
        h('td', null, statusPill(c), c.status === 'suspended' && c.status_reason ? h('div', { class: 'xs mut' }, c.status_reason) : null,
          c.status === 'deleting' && c.delete_on ? h('div', { class: 'xs mut' }, `On ${fmtDate(c.delete_on, 'en')}${c.restore_asked_at ? ' · asked to restore' : ''}`) : null,
          c.status === 'setup_pending' && c.deleted_at ? h('div', { class: 'xs mut' }, `Deleted ${fmtDate(c.deleted_at, 'en')}`) : null),
        h('td', null, c.setup_done ? `Done ${fmtDate(c.setup_done, 'en')}` : 'Not yet', c.staff_n != null ? h('div', { class: 'xs mut' }, `${c.staff_n} active staff, ${c.apps_on ?? 0} apps on`) : null),
        h('td', null, c.payments[0] ? `${fmtDate(c.payments[0].paid_on, 'en')}${c.payments[0].amount != null ? ` · ${money(c.payments[0].amount)} THB` : ''}` : 'None recorded'))))) : h('div', { class: 'empty' }, 'No companies yet.')),
    card(null, h('p', { class: 'sm mut' }, 'For now App Backend shares the uinmgm-core system, so it holds one company. Each new company gets its own system in a later phase. Open a company to record a payment or suspend it.')),
  ]);
}

function companySheet(c: Company | null) {
  const ro = !isOwner();
  const name = h('input', { value: c?.name ?? '', required: true, disabled: ro });
  const an = h('input', { value: c?.admin_name ?? '', disabled: ro });
  const ae = h('input', { type: 'email', value: c?.admin_email ?? '', disabled: ro });
  const note = h('textarea', { rows: 2, disabled: ro }, c?.note ?? '');
  const inv = h('div');
  const save = async () => {
    try {
      await rpc('vb_company_save', { p_id: c?.id ?? null, p_name: name.value, p_admin_name: an.value, p_admin_email: ae.value, p_note: note.value });
      toast('Saved'); s.close(); render();
    } catch (e) { toast(errText(e), 'err'); }
  };
  const stat = h('div'); const pay = h('div'); const lic = h('div');
  if (c) { inviteBox(inv, c); statusBox(stat, c); paymentsBox(pay, c); }
  if (c?.system === 'this') void rpc<{ licences: Lic[] }>('vb_licences').then((r) => lic.replaceChildren(h('h3', { class: 'secttl' }, 'Licences on this company'),
    companyLicences(r.licences.filter((l) => l.added)), h('p', { class: 'xs mut' }, 'Apps the company has not added are left out. They add apps in Admin > Marketplace.'))).catch(() => undefined);
  const s = sheet(c ? c.name : 'New company', [
    field('Company name', name), field('Customer admin name', an), field('Customer admin email', ae, 'The setup invitation goes here, and this email becomes their login.'),
    field('Note', note), c ? stat : null, c ? lic : null, c ? pay : null, c ? inv : null,
  ].filter(Boolean) as Node[], ro ? [] : [h('button', { class: 'btn p', type: 'submit' }, 'Save')], ro ? undefined : save);
}

function statusBox(box: HTMLElement, c: Company) {
  const head = h('h3', { class: 'secttl' }, 'Status');
  if (c.status === 'setup_pending') { box.replaceChildren(head, h('p', { class: 'sm mut' }, c.deleted_at ? `Deleted on ${fmtDateTime(c.deleted_at, 'en')}. Send a new setup invitation to start again.` : 'Waiting for the customer admin to finish setup.')); return; }
  if (c.status === 'deleting') { deletingBox(box, head, c); return; }
  const reason = h('input', { placeholder: 'For example: invoice INV-2027-001 unpaid' });
  const act = async (status: 'active' | 'suspended') => {
    if (status === 'suspended' && !confirm(`Suspend ${c.name}? Nobody there can use the workplace until you resume it. Their data is kept.`)) return;
    try { await rpc('vb_company_status', { p_company: c.id, p_status: status, p_reason: reason.value }); toast(status === 'active' ? 'Resumed' : 'Suspended'); document.querySelector('dialog')?.remove(); render(); }
    catch (e) { toast(errText(e), 'err'); }
  };
  box.replaceChildren(head,
    c.status === 'suspended'
      ? h('div', null, h('p', { class: 'sm' }, statusPill(c), ` since ${c.status_at ? fmtDateTime(c.status_at, 'en') : ''}. ${c.status_reason ?? ''}`),
          isOwner() ? h('button', { type: 'button', class: 'btn p', onclick: () => act('active') }, 'Resume') : '')
      : h('div', null, h('p', { class: 'sm' }, statusPill(c), ' Everyone at the company can sign in.'),
          isOwner() ? h('div', { class: 'row' }, reason, h('button', { type: 'button', class: 'btn d', onclick: () => act('suspended') }, 'Suspend')) : null));
}

function deletingBox(box: HTMLElement, head: Node, c: Company) {
  const when = c.delete_on ? new Date(c.delete_on) : null;
  const due = when ? when.getTime() <= Date.now() : false;
  const backupAfter = c.backup_at && when ? new Date(c.backup_at).getTime() > when.getTime() : false;
  const plan = !due ? `Everything is deleted on ${when ? fmtDateTime(when.toISOString(), 'en') : '-'}, right after that night's backup. Nobody there can use the workplace until then.`
    : c.immediate ? (backupAfter ? 'Immediately: the backup is done and the deletion has started. It finishes within a few minutes.'
      : 'Immediately: a fresh backup runs within about 10 minutes, then the deletion starts straight after it.')
    : 'Scheduled: the deletion runs right after the next nightly backup at 02:30 (Thai time).';
  const lines = [
    h('p', { class: 'sm' }, statusPill(c), ` ${c.delete_asked_by ?? 'Their admin'} asked to delete the company on ${c.status_at ? fmtDateTime(c.status_at, 'en') : '-'}.`),
    h('p', { class: 'sm' }, plan),
    c.restore_asked_at ? h('div', { class: 'banner info' }, `Their admin asked to restore it on ${fmtDateTime(c.restore_asked_at, 'en')}.`) : '',
  ];
  const restore = async () => {
    if (!confirm(`Restore ${c.name}? Everyone there can use the workplace again, and nothing is deleted.`)) return;
    try { await rpc('vb_company_status', { p_company: c.id, p_status: 'active', p_reason: '' }); toast('Restored'); document.querySelector('dialog')?.remove(); render(); }
    catch (e) { toast(errText(e), 'err'); }
  };
  const typed = h('input', { placeholder: `Type ${c.name} to confirm`, autocomplete: 'off' }) as HTMLInputElement;
  const code = h('input', { inputmode: 'numeric', maxlength: 6, placeholder: 'Authenticator code', autocomplete: 'one-time-code' }) as HTMLInputElement;
  const whenSel = h('select', null,
    h('option', { value: 'now', selected: true }, 'Immediately (backup first, then delete)'),
    h('option', { value: 'scheduled' }, 'Scheduled (after the 02:30 nightly backup)')) as HTMLSelectElement;
  const go = async () => {
    if (typed.value.trim().toLowerCase() !== c.name.toLowerCase()) { toast('Type the company name exactly as shown.', 'err'); return; }
    const msg = whenSel.value === 'now'
      ? `Delete ${c.name} now? Check the customer has downloaded the data they need. A backup runs within about 10 minutes, then all its data, files and Workplace logins are removed. This can't be undone.`
      : `Delete ${c.name} after tonight's backup? Check the customer has downloaded the data they need. All its data, files and Workplace logins are removed. You can still press Restore before then.`;
    if (!confirm(msg)) return;
    const { data: f } = await sb.auth.mfa.listFactors();
    const totp = f?.totp?.find((x) => x.status === 'verified');
    if (!totp) { toast('No authenticator is set up for this login.', 'err'); return; }
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: totp.id, code: code.value.trim() });
    if (error) { toast(errText(error), 'err'); return; }
    await sb.auth.refreshSession();
    try {
      await rpc('vb_company_delete_now', { p_company: c.id, p_name: typed.value, p_when: whenSel.value });
      toast(whenSel.value === 'now' ? 'Backup and deletion start within about 10 minutes' : 'It will be deleted after the next nightly backup');
      document.querySelector('dialog')?.remove(); render();
    } catch (e) { toast(errText(e), 'err'); }
  };
  const started = due && c.immediate;
  box.replaceChildren(head, ...lines, isOwner() ? h('div', null,
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn p', onclick: restore }, 'Restore')),
    started ? '' : h('div', null, h('div', { class: 'banner bad' }, 'Before you delete: make sure the customer has downloaded the data they need. The final encrypted backup is kept for 30 days, but the company\'s data, files and Workplace logins are gone from the system.'),
      h('p', { class: 'xs mut' }, due ? 'Delete now: pick when it runs. Both need the company name and your authenticator code.'
        : 'Delete now skips the rest of the 30 days. Both choices need the company name and your authenticator code.'),
      h('div', { class: 'row' }, whenSel),
      h('div', { class: 'row' }, typed, code, h('button', { type: 'button', class: 'btn d', onclick: go }, 'Delete now')))) : '');
}

function paymentsBox(box: HTMLElement, c: Company) {
  const day = h('input', { type: 'date', value: new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10) });
  const amt = h('input', { type: 'number', min: 0, step: 'any', placeholder: 'Amount (THB)' });
  const note = h('input', { placeholder: 'Invoice or receipt number' });
  box.replaceChildren(h('h3', { class: 'secttl' }, 'Payments'),
    c.payments.length ? h('ul', { class: 'sm' }, c.payments.slice(0, 6).map((p) => h('li', null,
      `${fmtDate(p.paid_on, 'en')}${p.amount != null ? ` · ${money(p.amount)} THB` : ''}${p.note ? ` · ${p.note}` : ''}${p.by ? ` (${p.by})` : ''}`))) : h('p', { class: 'sm mut' }, 'No payments recorded yet.'),
    isOwner() ? h('div', { class: 'row' }, day, amt, note, h('button', { type: 'button', class: 'btn', onclick: async () => {
      try { await rpc('vb_payment_add', { p_company: c.id, p_paid_on: day.value, p_amount: amt.value === '' ? null : Number(amt.value), p_note: note.value }); toast('Payment recorded'); document.querySelector('dialog')?.remove(); render(); }
      catch (e) { toast(errText(e), 'err'); }
    } }, 'Record payment')) : '');
}

function inviteBox(box: HTMLElement, c: Company) {
  const past = c.invites.length ? h('ul', { class: 'xs mut' }, c.invites.map((i) => h('li', null, `${fmtDateTime(i.sent_at, 'en')} to ${i.admin_email}${i.by ? ` by ${i.by}` : ''}`))) : null;
  if (c.setup_done) {
    box.replaceChildren(h('h3', { class: 'secttl' }, 'Setup invitation'),
      h('p', { class: 'sm' }, `Set up on ${fmtDate(c.setup_done, 'en')}. Their admin now invites staff from Users Management, so no setup invitation is needed.`), past ?? '');
    return;
  }
  const out = h('div');
  const loginBtn = h('button', { type: 'button', class: 'btn', disabled: !isOwner() || !c.admin_email, onclick: async () => {
    loginBtn.disabled = true;
    const { data, error } = await sb.functions.invoke('backend-login', { body: { email: c.admin_email } });
    loginBtn.disabled = false;
    if (error) { toast(await fnErr(error), 'err'); return; }
    const r = data as { exists?: boolean; password?: string };
    out.replaceChildren(r.exists ? h('div', { class: 'msg' }, 'A login for this email already exists, so nothing changed.')
      : h('div', { class: 'msg ok' }, h('div', null, 'Login made. Give them this temporary password by phone or in person, not in the email:'),
        h('div', { class: 'key' }, r.password ?? ''), copyBtn(r.password ?? '')));
  } }, '1. Make their login');
  const sendBtn = h('button', { type: 'button', class: 'btn p', disabled: !isOwner() || !c.admin_email, onclick: async () => {
    try {
      const r = await rpc<{ company: string; admin_name: string | null; admin_email: string; code: string; url: string }>('vb_invite', { p_company: c.id });
      const subject = `Set up ${r.company} on uinmgm workplace`;
      const body = [
        `Hi ${r.admin_name || 'there'},`, '',
        `${r.company} is ready on uinmgm workplace, and you'll set it up as its admin.`, '',
        `1. On a computer, open ${r.url}`,
        `2. Sign in with ${r.admin_email} and the temporary password we gave you.`,
        `3. When asked, enter this setup code: ${r.code}`,
        '4. Set up an authenticator app, then add your company, your first unit and your own details.', '',
        'After that you can invite your staff from Admin > Users Management.', '',
        'uinmgm',
      ].join('\n');
      out.replaceChildren(h('div', { class: 'msg ok' }, 'Your mail app should open with the invitation. If it doesn\'t, copy it from here:'),
        h('pre', { class: 'pre sm' }, `To: ${r.admin_email}\nSubject: ${subject}\n\n${body}`), copyBtn(body));
      location.href = `mailto:${encodeURIComponent(r.admin_email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    } catch (e) { toast(errText(e), 'err'); }
  } }, '2. Send invitation');
  box.replaceChildren(h('h3', { class: 'secttl' }, 'Setup invitation'),
    h('p', { class: 'sm mut' }, c.admin_email ? 'Make their login first, then send the invitation. It carries the setup code for their system.' : 'Add the customer admin\'s email and save first.'),
    h('div', { class: 'row' }, loginBtn, ' ', sendBtn), out, past ?? '');
}

async function fnErr(e: unknown): Promise<string> {
  const ctx = (e as { context?: Response }).context;
  try { const j = await ctx?.json(); if (j?.error) return String(j.error); } catch { /* fall through */ }
  return errText(e);
}
function copyBtn(text: string) {
  return h('button', { type: 'button', class: 'btn sm', onclick: async () => { await navigator.clipboard.writeText(text); toast('Copied'); } }, 'Copy');
}

/* ---------- Licences and buy requests ---------- */

const todayIso = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const plusYear = () => new Date(Date.now() + 7 * 3600e3 + 365 * 86400e3).toISOString().slice(0, 10);
const licState = (l: Lic) => !l.added ? h('span', { class: 'pill' }, 'Not added') : !l.active ? h('span', { class: 'pill' }, 'Off')
  : l.ends_on && l.ends_on < todayIso() ? h('span', { class: 'pill red' }, 'Expired')
  : l.starts_on > todayIso() ? h('span', { class: 'pill blu' }, 'Starts later') : h('span', { class: 'pill grn' }, 'On');

type Total = { app: string; plan: string; companies: number; people: number };

/** One company's licences (today every company on uinmgm-core shares this list). Owners open a row to change it. */
function companyLicences(ls: Lic[]) {
  return h('table', { class: 't' },
    h('thead', null, h('tr', null, h('th', null, 'App'), h('th', null, 'Plan'), h('th', null, 'Seats'), h('th', null, 'Period'), h('th', null, 'State'))),
    h('tbody', null, ls.map((l) => h('tr', { class: isOwner() ? 'r' : '', onclick: isOwner() ? () => licSheet(l) : undefined },
      h('td', null, h('b', null, APP_NAMES[l.app] ?? l.app), l.trial_used_on ? h('div', { class: 'xs mut' }, `Trial used ${fmtDate(l.trial_used_on, 'en')}`) : null),
      h('td', null, cap(l.plan)),
      h('td', null, `${l.seats_used} / ${l.seats ?? 'unlimited'}`),
      h('td', { class: 'sm' }, `${fmtDate(l.starts_on, 'en')} to ${l.ends_on ? fmtDate(l.ends_on, 'en') : 'no end'}`, l.note ? h('div', { class: 'xs mut' }, l.note) : null),
      h('td', null, licState(l))))));
}

async function licences() {
  const r = await rpc<{ licences: Lic[]; requests: Req[]; totals: Total[]; companies: number }>('vb_licences');
  const apps = Object.keys(APP_NAMES).sort((a, b) => APP_NAMES[a].localeCompare(APP_NAMES[b]));
  const n = (app: string, plan: string) => r.totals.find((x) => x.app === app && x.plan === plan)?.companies ?? 0;
  const people = (app: string) => r.totals.filter((x) => x.app === app).reduce((a, x) => a + x.people, 0);
  const waiting = r.requests.filter((q) => q.status === 'pending');
  layout('Licences', [], [
    card(`Buy requests waiting (${waiting.length})`, waiting.length ? h('table', { class: 't' },
      h('thead', null, h('tr', null, h('th', null, 'App'), h('th', null, 'Plan and seats'), h('th', null, 'Asked'), h('th', null, ''))),
      h('tbody', null, waiting.map((q) => h('tr', null,
        h('td', null, h('b', null, APP_NAMES[q.app] ?? q.app), q.note ? h('div', { class: 'xs mut' }, q.note) : null),
        h('td', null, `${cap(q.plan)} · ${q.seats ?? 'seats not set'}`),
        h('td', { class: 'sm' }, fmtDateTime(q.requested_at, 'en'), q.by ? h('div', { class: 'xs mut' }, q.by) : null),
        h('td', null, isOwner() ? h('button', { class: 'btn sm p', onclick: () => decideSheet(q) }, 'Decide') : null))))) : h('div', { class: 'empty' }, 'Nothing waiting.')),
    // 2026-12-31 user: this page counts plans across every company; each company's own licences are in Companies
    card(`Active plans across all companies (${r.companies} ${r.companies === 1 ? 'company' : 'companies'})`, h('table', { class: 't' },
      h('thead', null, h('tr', null, h('th', null, 'App'), ...PLANS.map((p) => h('th', { class: 'n' }, cap(p))), h('th', { class: 'n' }, 'People using it'))),
      h('tbody', null, apps.map((a) => h('tr', null, h('td', null, h('b', null, APP_NAMES[a])),
        ...PLANS.map((p) => h('td', { class: 'n' }, n(a, p) ? String(n(a, p)) : h('span', { class: 'faint' }, '0'))),
        h('td', { class: 'n' }, String(people(a)))))))),
    card(null, h('p', { class: 'sm mut' }, 'The company starts free plans and trials itself in Admin > Marketplace and asks to buy there. Approve a request once payment is in, and its plan turns on straight away. Change a company\'s licences in Companies: open the company, then a row under Licences on this company.')),
  ]);
}

function decideSheet(q: Req) {
  const ends = h('input', { type: 'date', value: plusYear() });
  const note = h('input', { placeholder: 'For example the invoice number' });
  const d = sheet(`${APP_NAMES[q.app] ?? q.app}: ${cap(q.plan)}`, [
    h('p', { class: 'sm' }, `Asked ${fmtDateTime(q.requested_at, 'en')}${q.by ? ` by ${q.by}` : ''} for ${q.seats ?? 'an unset number of'} seats.`),
    field('Paid until', ends), field('Note the company sees', note)],
  [h('button', { class: 'btn d', type: 'button', onclick: async () => {
    try { await rpc('vb_request_decide', { p_id: q.id, p_ok: false, p_ends: null, p_note: note.value }); toast('Declined'); d.close(); render(); } catch (e) { toast(errText(e), 'err'); }
  } }, 'Decline'), h('button', { class: 'btn p', type: 'submit' }, 'Approve and turn on')], async () => {
    try { await rpc('vb_request_decide', { p_id: q.id, p_ok: true, p_ends: ends.value || null, p_note: note.value }); toast('Turned on'); d.close(); render(); } catch (e) { toast(errText(e), 'err'); }
  });
}

function licSheet(l: Lic) {
  const plan = h('select', null, PLANS.map((p) => h('option', { value: p, selected: p === l.plan || undefined }, cap(p))));
  const seats = h('input', { type: 'number', min: 1, value: l.seats ?? '' });
  const starts = h('input', { type: 'date', value: l.active ? l.starts_on : todayIso(), required: true });
  const ends = h('input', { type: 'date', value: l.active ? (l.ends_on ?? '') : plusYear() });
  const on = h('input', { type: 'checkbox', checked: l.active });
  const note = h('input', { value: l.note ?? '' });
  const d = sheet(APP_NAMES[l.app] ?? l.app, [field('Plan', plan), field('Seats', seats, 'Leave empty for unlimited.'), field('Starts', starts), field('Ends', ends, 'Leave empty for no end date.'),
    h('label', { class: 'chk' }, on, 'Licence is on'), field('Note the company sees', note)],
  [h('button', { class: 'btn p', type: 'submit' }, 'Save')], async () => {
    try {
      await rpc('vb_licence_save', { p_app: l.app, p_plan: plan.value, p_seats: seats.value ? Number(seats.value) : null, p_starts: starts.value, p_ends: ends.value || null, p_active: on.checked, p_note: note.value });
      toast('Saved'); d.close(); render();
    } catch (e) { toast(errText(e), 'err'); }
  });
}

/* ---------- Pricing ---------- */

async function pricing() {
  const r = await rpc<{ prices: Price[]; published: string | null; differs: boolean }>('vb_prices');
  const apps = [...new Set(r.prices.map((p) => p.app))].sort((a, b) => (APP_NAMES[a] ?? a).localeCompare(APP_NAMES[b] ?? b));
  const pub = h('button', { class: 'btn p', disabled: !isOwner(), onclick: async () => {
    if (!confirm('Publish this price list to every company\'s Admin > App licences?')) return;
    try { const n = await rpc<number>('vb_prices_publish'); toast(`Published ${n} prices`); render(); } catch (e) { toast(errText(e), 'err'); }
  } }, 'Publish to companies');
  const row = (app: string) => {
    const cells = PLANS.map((plan) => {
      const p = r.prices.find((x) => x.app === app && x.plan === plan);
      const base = h('input', { type: 'number', min: 0, step: 'any', class: 'qn', value: p?.base_fee ?? 0, disabled: !isOwner(), 'aria-label': `${APP_NAMES[app] ?? app} ${plan} base fee` });
      const seat = h('input', { type: 'number', min: 0, step: 'any', class: 'qn', value: p?.seat_fee ?? 0, disabled: !isOwner(), 'aria-label': `${APP_NAMES[app] ?? app} ${plan} per seat` });
      const saveIt = async () => {
        try { await rpc('vb_price_save', { p_app: app, p_plan: plan, p_base: Number(base.value), p_seat: Number(seat.value) }); toast('Saved'); render(); }
        catch (e) { toast(errText(e), 'err'); }
      };
      base.addEventListener('change', saveIt); seat.addEventListener('change', saveIt);
      return h('td', null, h('div', { class: 'pcell' }, h('span', { class: 'xs mut' }, 'Base'), base), h('div', { class: 'pcell' }, h('span', { class: 'xs mut' }, 'Per seat'), seat));
    });
    return h('tr', null, h('td', null, h('b', null, APP_NAMES[app] ?? app), h('div', { class: 'xs mut' }, app)), cells);
  };
  layout('Pricing', isOwner() ? [pub] : [], [
    r.differs ? card(null, h('div', { class: 'msg' }, 'Some prices here differ from what companies see. Press Publish to companies to send them.')) : null,
    card('Monthly price per app (THB)', h('table', { class: 't qlines' },
      h('thead', null, h('tr', null, h('th', null, 'App'), PLANS.map((p) => h('th', null, cap(p))))),
      h('tbody', null, apps.map(row))),
      [h('span', { class: 'xs mut' }, r.published ? `Last published ${fmtDateTime(r.published, 'en')}` : 'Not published from here yet')]),
    card(null, h('p', { class: 'sm mut' }, 'A change saves as soon as you leave the box. Companies see new prices in Admin > App licences after you publish. Licence totals there are base fee plus seats times the per-seat fee, before VAT.')),
  ].filter(Boolean) as Node[]);
}

/* ---------- Staff ---------- */

async function staff() {
  const list = await rpc<StaffRow[]>('vb_staff');
  layout('Staff', [h('button', { class: 'btn p', onclick: () => staffSheet(null) }, '+ Add staff')], [
    card(null, h('table', { class: 't' },
      h('thead', null, h('tr', null, h('th', null, 'Name'), h('th', null, 'Role'), h('th', null, 'Authenticator'), h('th', null, 'Access'))),
      h('tbody', null, list.map((s) => h('tr', { class: 'r', onclick: () => staffSheet(s) },
        h('td', null, h('b', null, s.name ?? s.email), h('div', { class: 'xs mut' }, s.email),
          s.dual ? h('div', { class: 'xs mut' }, 'Also your Workplace login. App Backend access goes once the new owner signs in.') : ''),
        h('td', null, s.role === 'owner' ? 'Owner' : 'Support'),
        h('td', null, s.mfa ? h('span', { class: 'pill grn' }, 'Set up') : h('span', { class: 'pill amb' }, 'Not yet')),
        h('td', null, s.pending ? h('span', { class: 'pill amb' }, 'Waiting for first sign-in') : s.active ? h('span', { class: 'pill grn' }, 'On') : h('span', { class: 'pill' }, 'Off'))))))),
    card(null, h('p', { class: 'sm mut' }, 'Owners do everything. Support staff can look at companies and prices, and will handle tickets. App Backend logins are kept apart from Workplace: an email used by a Workplace employee can\'t be added here. Add the email, then make the login in Supabase > Authentication > Users (Auto Confirm on). They join the list at their first sign-in.')),
  ]);
}

function staffSheet(s: StaffRow | null) {
  const email = h('input', { type: 'email', value: s?.email ?? '', required: true, disabled: Boolean(s) });
  const name = h('input', { value: s?.name ?? '' });
  const role = h('select', null, h('option', { value: 'support', selected: s?.role !== 'owner' || undefined }, 'Support'), h('option', { value: 'owner', selected: s?.role === 'owner' || undefined }, 'Owner'));
  const active = h('input', { type: 'checkbox', checked: s ? s.active : true });
  const d = sheet(s ? (s.name ?? s.email) : 'Add staff', [field('Email', email), field('Name', name), field('Role', role),
    h('label', { class: 'chk' }, active, 'Can sign in to App Backend')],
  [h('button', { class: 'btn p', type: 'submit' }, 'Save')], async () => {
    try { await rpc('vb_staff_save', { p_email: email.value, p_name: name.value, p_role: role.value, p_active: active.checked }); toast('Saved'); d.close(); render(); }
    catch (e) { toast(errText(e), 'err'); }
  });
}

/* ---------- Activity ---------- */

const ACTION: Record<string, string> = { 'company.save': 'Saved a company', 'invitation.send': 'Sent a setup invitation', 'price.save': 'Changed a price',
  'prices.publish': 'Published prices', 'staff.save': 'Saved a staff member', 'licence.save': 'Changed a licence', 'request.approve': 'Approved a buy request', 'request.decline': 'Declined a buy request', 'login.create': 'Made a customer admin login', 'company.suspend': 'Suspended a company', 'company.resume': 'Resumed a company', 'payment.add': 'Recorded a payment', 'company.delete_asked': 'Customer asked to delete their company', 'company.restore_asked': 'Customer asked to restore their company', 'company.restore': 'Restored a company', 'company.delete_now': 'Pressed Delete now (scheduled)', 'company.delete_immediately': 'Pressed Delete now (immediately)', 'company.deleted': 'Company deleted', 'staff.joined': 'Staff member joined', 'staff.separated': 'Workplace login removed from App Backend', 'ticket.reply': 'Replied to a ticket', 'ticket.note': 'Added an internal note', 'ticket.update': 'Changed a ticket', 'appinfo.save': 'Saved an app info draft', 'appinfo.release': 'Released app info' };
async function activity() {
  const list = await rpc<LogRow[]>('vb_log');
  layout('Activity', [], [card(null, list.length ? h('table', { class: 't' },
    h('thead', null, h('tr', null, h('th', null, 'When'), h('th', null, 'Who'), h('th', null, 'What'), h('th', null, 'Details'))),
    h('tbody', null, list.map((l) => h('tr', null, h('td', null, fmtDateTime(l.at, 'en')), h('td', null, l.by ?? ''), h('td', null, ACTION[l.action] ?? l.action),
      h('td', { class: 'xs mut' }, Object.entries(l.detail ?? {}).filter(([k]) => k !== 'company').map(([k, v]) => `${k}: ${typeof v === 'number' ? money(v) : String(v)}`).join(', ')))))) : h('div', { class: 'empty' }, 'Nothing yet.'))]);
}

start();
