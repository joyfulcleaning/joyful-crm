/* Joyful Client Portal — demo data. Spec: Joyful_CRM_Unit_Turn_Portal_Requirements.pdf */
const PORTAL_NOW = new Date(2026, 11, 1, 10, 0);

/* Lifecycle (spec §08): Request Received → Pending Approval → Confirmed → In Progress → Completed → Invoiced · Cancelled.
   "Needs info" and "New date proposed" are sub-states of Pending Approval. */
const PT_STATUS = {
  submitted: { label: 'Request received', cls: 'st-sub', color: '#5A49C0', bg: '#ECE9FB' },
  review:    { label: 'Pending approval', cls: 'st-rev', color: '#4a3aa8', bg: '#e4dff8' },
  info:      { label: 'Needs info', cls: 'st-info', color: '#8a5d06', bg: '#fde8c9' },
  proposed:  { label: 'New date proposed', cls: 'st-prop', color: '#8a5d06', bg: '#fde8c9' },
  scheduled: { label: 'Confirmed', cls: 'st-sch', color: '#1f6b55', bg: '#dff3ec' },
  progress:  { label: 'In progress', cls: 'st-prog', color: '#1e5a8e', bg: '#dbeefe' },
  done:      { label: 'Completed', cls: 'st-done', color: '#ffffff', bg: '#3F3186' },
  invoiced:  { label: 'Invoiced', cls: 'st-inv', color: '#ffffff', bg: '#2C2266' },
  cancelled: { label: 'Cancelled', cls: 'st-can', color: '#b3364a', bg: '#fbe3e7' }
};

/* Service types — same list as Joyful CRM (lib/service-types.ts → SERVICE_TYPES).
   Fee-only types (Cancellation Fee, Inspection Fee) are left out: clients can't request a fee. */
const PT_SERVICES = [
  { id: 'Standard Clean', name: 'Standard Clean', icon: 'spark' },
  { id: 'Deep Clean', name: 'Deep Clean', icon: 'spark' },
  { id: 'Heavy Deep Clean', name: 'Heavy Deep Clean', icon: 'box' },
  { id: 'Move In/Out', name: 'Move In/Out', icon: 'key' },
  { id: 'Touch Up', name: 'Touch Up', icon: 'spark' },
  { id: 'Office Clean', name: 'Office Clean', icon: 'bldg' },
  { id: 'Construction Clean', name: 'Construction Clean', icon: 'tool' },
  { id: 'Airbnb Clean', name: 'Airbnb Clean', icon: 'home' },
  { id: 'Window Cleaning', name: 'Window Cleaning', icon: 'spark' },
  { id: 'Carpet Cleaning', name: 'Carpet Cleaning', icon: 'spark' },
  { id: 'Painting', name: 'Painting', icon: 'tool' },
  { id: 'Monthly Cleaning', name: 'Monthly Cleaning', icon: 'repeat' },
  { id: 'Biweekly Cleaning', name: 'Biweekly Cleaning', icon: 'repeat' },
  { id: 'Weekly Cleaning', name: 'Weekly Cleaning', icon: 'repeat' }
];
/* Bedroom size — same list as Joyful CRM (components/modals/ServiceModal.tsx → ROOM_SIZES) */
const PT_ROOM_SIZES = ['1BR', '2BR', '3BR', 'Office/Amenities', 'Other'];
const PT_ACCESS = ['Keys at leasing office', 'Maintenance provides access', 'Unit unlocked', 'Other'];

/* Property names from spec §09 — exact CRM names/IDs to be verified before launch */
const PT_PROPS = [
  { id: 'p1', name: 'The One at Fayetteville', addr: 'Fayetteville, NC', units: 240, img: 'assets/svc-apartment-turnover.jpeg' },
  { id: 'p2', name: 'West End at Fayetteville', addr: 'Fayetteville, NC', units: 180, img: 'assets/gal-8.jpeg' },
  { id: 'p3', name: 'The One at Hope Mills', addr: 'Hope Mills, NC', units: 156, img: 'assets/gal-10.jpeg' }
];

const PT_ACCOUNT = {
  company: 'Nathasha · Pilot Properties', user: 'Nathasha', code: 'NAT-2026',
  email: 'nathasha@pilotproperties.com', phone: '(910) 555-0142',
  notifyEmail: true, notifySms: true, photoAccess: true,
  /* Assigned property and the maintenance supervisor on the client profile (CRM: Client.contactName / email / contactPhone).
     The Request a Unit Turn form fills both in automatically. Demo values. */
  prop: 'p1',
  supervisor: { name: 'Carlos Rivera', role: 'Maintenance Supervisor', email: 'carlos@pilotproperties.com', phone: '(910) 555-0188' }
};

const h = (at, text, by) => ({ at, text, by });
const A = (type, detail) => ({ type, detail: detail || '' });

const PT_REQUESTS = [
  { id: 'JC-1031', service: 'Move In/Out', prop: 'p1', units: ['1090-106'], size: '2BR', date: '2026-11-24', window: '9:00 – 11:00 AM', crew: 'Team Maria', status: 'invoiced', invoice: 'INV-2611', by: 'Nathasha', access: A('Keys at leasing office'), notes: '', urgent: false,
    photos: ['assets/svc-apartment-turnover.jpeg', 'assets/gal-6.jpeg', 'assets/gal-9.jpeg', 'assets/gal-4.jpeg', 'assets/gal-5.jpeg', 'assets/gal-1.jpeg'], rating: 5, ratingNote: 'Unit looked brand new. Thank you!',
    history: [h('Dec 1 · 8:00 AM', 'Invoiced on INV-2611', 'Joyful'), h('Nov 24 · 1:40 PM', 'Completed — 6 photos added', 'Joyful'), h('Nov 24 · 9:05 AM', 'Service started', 'Joyful'), h('Nov 20 · 3:12 PM', 'Confirmed for Nov 24, 9–11 AM', 'Joyful'), h('Nov 20 · 10:02 AM', 'Request received', 'Nathasha')], msgs: [] },
  { id: 'JC-1036', service: 'Heavy Deep Clean', prop: 'p2', units: ['2204'], size: '3BR', date: '2026-11-28', window: '10:00 AM – 12:00 PM', crew: 'Team Ana', status: 'done', by: 'Carlos (Maintenance)', access: A('Maintenance provides access'), notes: 'Heavy grease in oven.', urgent: false,
    photos: ['assets/gal-5.jpeg', 'assets/gal-4.jpeg', 'assets/gal-2.jpeg', 'assets/gal-3.jpeg'], rating: 0,
    history: [h('Nov 28 · 3:20 PM', 'Completed — 4 photos added', 'Joyful'), h('Nov 28 · 10:10 AM', 'Service started', 'Joyful'), h('Nov 25 · 11:30 AM', 'Confirmed for Nov 28', 'Joyful'), h('Nov 25 · 9:00 AM', 'Request received', 'Carlos (Maintenance)')], msgs: [] },
  { id: 'JC-1041', service: 'Office Clean', prop: 'p1', units: ['Clubhouse'], size: 'Office/Amenities', date: '2026-12-01', window: '8:00 – 10:00 AM', crew: 'Team Maria', status: 'progress', by: 'Nathasha', access: A('Other', 'Clubhouse door code 2580#'), notes: 'Clubhouse + gym + mail room.', urgent: false, photos: [], rating: 0,
    history: [h('Dec 1 · 8:04 AM', 'Service started', 'Joyful'), h('Nov 26 · 2:00 PM', 'Confirmed for Dec 1, 8–10 AM', 'Joyful'), h('Nov 26 · 9:45 AM', 'Request received', 'Nathasha')], msgs: [] },
  { id: 'JC-1043', service: 'Move In/Out', prop: 'p1', units: ['1090-221'], size: '1BR', date: '2026-12-02', window: '9:00 – 11:00 AM', crew: 'Team Ana', status: 'scheduled', group: 'G-77', by: 'Nathasha', access: A('Keys at leasing office'), notes: 'Move-in on Dec 4.', urgent: false, photos: [], rating: 0,
    history: [h('Nov 27 · 4:10 PM', 'Confirmed for Dec 2, 9–11 AM', 'Joyful'), h('Nov 27 · 8:30 AM', 'Request received (2 units)', 'Nathasha')], msgs: [] },
  { id: 'JC-1044', service: 'Move In/Out', prop: 'p1', units: ['1090-224'], size: '1BR', date: '2026-12-02', window: '11:00 AM – 1:00 PM', crew: 'Team Ana', status: 'scheduled', group: 'G-77', by: 'Nathasha', access: A('Keys at leasing office'), notes: '', urgent: false, photos: [], rating: 0,
    history: [h('Nov 27 · 4:10 PM', 'Confirmed for Dec 2, 11 AM–1 PM', 'Joyful'), h('Nov 27 · 8:30 AM', 'Request received (2 units)', 'Nathasha')], msgs: [] },
  { id: 'JC-1045', service: 'Touch Up', prop: 'p2', units: ['1110'], size: '2BR', date: '2026-12-04', window: '1:00 – 2:00 PM', crew: 'Team Maria', status: 'scheduled', by: 'Leasing · Brittany', access: A('Unit unlocked'), notes: 'Tour at 3 PM.', urgent: false, photos: [], rating: 0,
    history: [h('Nov 30 · 9:20 AM', 'Confirmed for Dec 4, 1–2 PM', 'Joyful'), h('Nov 29 · 6:05 PM', 'Request received', 'Leasing · Brittany')], msgs: [] },
  { id: 'JC-1046', service: 'Heavy Deep Clean', prop: 'p3', units: ['7B'], size: '3BR', date: '2026-12-07', window: '', crew: '', status: 'proposed', by: 'Nathasha', access: A('Keys at leasing office'), notes: '', urgent: false, photos: [], rating: 0,
    proposed: { date: '2026-12-08', window: '9:00 – 11:00 AM', note: 'Dec 7 is fully booked. We can do Dec 8, first thing in the morning.' },
    history: [h('Nov 30 · 2:45 PM', 'New date proposed: Dec 8, 9–11 AM', 'Joyful'), h('Nov 30 · 11:00 AM', 'Request received', 'Nathasha')], msgs: [{ by: 'Joyful', at: 'Nov 30 · 2:45 PM', text: 'Dec 7 is fully booked. We can do Dec 8, first thing in the morning.' }] },
  { id: 'JC-1047', service: 'Construction Clean', prop: 'p2', units: ['Bldg C'], size: 'Office/Amenities', date: '2026-12-09', window: '', crew: '', status: 'info', by: 'Carlos (Maintenance)', access: A('Maintenance provides access'), notes: 'Final clean after new flooring.', urgent: false, photos: [], rating: 0,
    infoAsk: 'Could you share the approximate square footage and confirm the flooring crew will be out by Dec 9?',
    history: [h('Nov 30 · 4:30 PM', 'Joyful needs more information', 'Joyful'), h('Nov 30 · 1:15 PM', 'Request received', 'Carlos (Maintenance)')], msgs: [{ by: 'Joyful', at: 'Nov 30 · 4:30 PM', text: 'Could you share the approximate square footage and confirm the flooring crew will be out by Dec 9?' }] },
  { id: 'JC-1048', service: 'Move In/Out', prop: 'p3', units: ['12A'], size: '2BR', date: '2026-12-10', window: '', crew: '', status: 'review', by: 'Nathasha', access: A('Keys at leasing office'), notes: '', urgent: false, photos: [], rating: 0,
    history: [h('Dec 1 · 8:50 AM', 'Request received', 'Nathasha')], msgs: [] },
  { id: 'JC-1049', service: 'Move In/Out', prop: 'p1', units: ['1090-305'], size: '2BR', date: '2026-12-15', window: '9:00 – 11:00 AM', crew: 'Team Ana', status: 'scheduled', by: 'Nathasha', access: A('Keys at leasing office'), notes: '', urgent: false, photos: [], rating: 0,
    history: [h('Dec 1 · 9:10 AM', 'Confirmed for Dec 15, 9–11 AM', 'Joyful'), h('Nov 30 · 5:00 PM', 'Request received', 'Nathasha')], msgs: [] },
  { id: 'JC-1027', service: 'Touch Up', prop: 'p3', units: ['3A'], size: '2BR', date: '2026-11-21', window: '', crew: '', status: 'cancelled', by: 'Nathasha', access: A('Unit unlocked'), notes: '', urgent: false, photos: [], rating: 0,
    history: [h('Nov 19 · 10:00 AM', 'Cancellation approved — no fee (48 h+ notice)', 'Joyful'), h('Nov 18 · 4:00 PM', 'Cancellation requested', 'Nathasha'), h('Nov 15 · 9:00 AM', 'Request received', 'Nathasha')], msgs: [] }
];

/* Demo invoices. Amounts are sample values; the live portal reads them from the CRM invoice. */
const PT_INVOICES = [
  { id: 'INV-2611', prop: 'p1', period: 'Nov 16 – 30, 2026', issued: '2026-12-01', services: 6, status: 'Open', due: '2026-12-31', amount: 1140 },
  { id: 'INV-2598', prop: 'p2', period: 'Nov 16 – 30, 2026', issued: '2026-12-01', services: 4, status: 'Open', due: '2026-12-31', amount: 860 },
  { id: 'INV-2540', prop: 'p1', period: 'Nov 1 – 15, 2026', issued: '2026-11-16', services: 8, status: 'Paid', due: '2026-12-16', amount: 1520 },
  { id: 'INV-2533', prop: 'p3', period: 'Nov 1 – 15, 2026', issued: '2026-11-16', services: 3, status: 'Paid', due: '2026-12-16', amount: 585 },
  { id: 'INV-2502', prop: 'p2', period: 'Oct 16 – 31, 2026', issued: '2026-11-01', services: 5, status: 'Open', due: '2026-11-21', amount: 975 },
  { id: 'INV-2471', prop: 'p3', period: 'Oct 1 – 15, 2026', issued: '2026-10-16', services: 2, status: 'Open', due: '2026-11-05', amount: 390 }
];

const PT_NOTIFS = [
  { id: 1, req: 'JC-1047', kind: 'info', title: 'Joyful needs more info', text: 'Construction Clean · West End Bldg C', at: '17 h ago', unread: true },
  { id: 2, req: 'JC-1046', kind: 'proposed', title: 'New date proposed: Dec 8', text: 'Heavy Deep Clean · Hope Mills 7B', at: '19 h ago', unread: true },
  { id: 3, req: 'JC-1043', kind: 'reminder', title: 'Reminder: service tomorrow', text: 'Move In/Out · 1090-221, 1090-224', at: '1 h ago', unread: true },
  { id: 4, req: 'JC-1036', kind: 'done', title: 'Service completed · 4 photos', text: 'Heavy Deep Clean · West End 2204', at: '3 d ago', unread: false }
];

const ptDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const ptKey = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const ptFmt = (s, o) => ptDate(s).toLocaleDateString('en-US', o || { weekday: 'short', month: 'short', day: 'numeric' });
const ptSvc = (id) => PT_SERVICES.find((s) => s.id === id) || { id, name: id || 'Service', icon: 'spark' };
const ptProp = (id) => PT_PROPS.find((p) => p.id === id) || PT_PROPS[0];
const ptWhere = (r) => ptProp(r.prop).name + (r.units && r.units.length ? ' · ' + r.units.join(', ') : '');
const ptShownDate = (r) => (r.status === 'proposed' && r.proposed ? r.proposed.date : r.date);
const ptDoneish = (r) => r.status === 'done' || r.status === 'invoiced';
const ptActive = (r) => !['done', 'invoiced', 'cancelled'].includes(r.status);
/* Overdue = not paid and past its due date */
const ptOverdue = (v) => v.status !== 'Paid' && ptDate(v.due) < PORTAL_NOW;
const ptDaysLate = (v) => Math.floor((PORTAL_NOW - ptDate(v.due)) / 864e5);
const ptMoney = (n) => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ptFee = (dateStr) => {
  const d = ptDate(dateStr); d.setHours(9);
  if (ptKey(d) === ptKey(PORTAL_NOW)) return 50;
  return (d - PORTAL_NOW) / 36e5 >= 48 ? 0 : 25;
};

Object.assign(window, { PORTAL_NOW, PT_STATUS, PT_SERVICES, PT_ROOM_SIZES, PT_ACCESS, PT_PROPS, PT_ACCOUNT, PT_REQUESTS, PT_INVOICES, PT_NOTIFS, ptDate, ptKey, ptFmt, ptSvc, ptProp, ptWhere, ptShownDate, ptDoneish, ptActive, ptFee, ptOverdue, ptDaysLate, ptMoney });
