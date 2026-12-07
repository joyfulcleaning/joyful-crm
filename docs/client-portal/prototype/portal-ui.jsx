/* Joyful Client Portal — shared UI + Login, Home, Calendar */
const { useState, useEffect, useMemo, useRef } = React;

const PT_ICONS = {
  home: '<path d="m3 11 9-8 9 8"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
  bldg: '<path d="M3 21V8l7-4v17"/><path d="M10 21V11l8 4v6"/><path d="M6 10h.01M6 13.5h.01M6 17h.01M14 16h.01"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  chev: '<path d="m9 6 6 6-6 6"/>', chevl: '<path d="m15 6-6 6 6 6"/>',
  out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  eyeoff: '<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6A16.6 16.6 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.3-9.3M17 6l3 3M14.5 8.5l2 2"/>',
  box: '<path d="M21 8 12 3 3 8v8l9 5 9-5V8Z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
  spark: '<path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z"/>',
  star: '<path d="m12 3 2.7 5.6 6.2.9-4.5 4.3 1.1 6.1L12 17l-5.5 2.9 1.1-6.1L3.1 9.5l6.2-.9L12 3Z"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><circle cx="17" cy="9" r="2.6"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M15.5 20c0-2.2 1.2-4 3-4.6"/>',
  tool: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8V21h3.2l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.3-.6-.6-2.3 2.5-2.7Z"/>',
  repeat: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>',
  alert: '<path d="M12 3 2 21h20L12 3Z"/><path d="M12 10v5M12 18h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  cam: '<rect x="3" y="6" width="18" height="14" rx="2"/><circle cx="12" cy="13" r="3.5"/><path d="M8 6l1.5-2h5L16 6"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  msg: '<path d="M21 12a8 8 0 0 1-11.5 7.2L4 21l1.8-5.5A8 8 0 1 1 21 12Z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  doc: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6Z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
  shield: '<path d="M12 3 4 7v5c0 4.5 3.3 8.2 8 9 4.7-.8 8-4.5 8-9V7l-8-4Z"/><path d="m9 12 2 2 4-4"/>'
};
function Ic({ n, fill }) {
  return <svg viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: PT_ICONS[n] }} />;
}
function Chip({ s }) { const st = PT_STATUS[s]; return <span className={'chip ' + st.cls}><i></i>{st.label}</span>; }

/* ── LOGIN ── */
function PortalLogin({ onLogin }) {
  const [code, setCode] = useState('');
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(true);
  const [err, setErr] = useState('');
  const [forgot, setForgot] = useState(false);
  const submit = (e) => {
    e.preventDefault();
    if (!code.trim() || !pw) { setErr('Enter your Property Code and password.'); return; }
    if (code.trim().toUpperCase() !== PT_ACCOUNT.code) { setErr('We couldn’t find that Property Code. Check it and try again.'); return; }
    onLogin(remember);
  };
  return (
    <div className="login">
      <aside className="lg-side">
        <span className="lg-sp" style={{ left: '62%', top: '18%', fontSize: 22 }}>+</span>
        <span className="lg-sp" style={{ left: '84%', top: '42%', fontSize: 15, opacity: .7 }}>+</span>
        <img className="lg-logo" src="assets/joyful-logo-v3.png" alt="Joyful Cleaning Services Corp" />
        <h1 className="fd">Your properties, <em>always ready.</em></h1>
        <p>See every scheduled clean, send new requests and follow each service from request to sparkle.</p>
        <div className="lg-feats">
          <div><span className="fi"><Ic n="cal" /></span><b>Live calendar of confirmed services</b></div>
          <div><span className="fi"><Ic n="list" /></span><b>Requests and changes in one place</b></div>
          <div><span className="fi"><Ic n="cam" /></span><b>Photos from every completed service</b></div>
        </div>
      </aside>
      <main className="lg-main">
        <form className="lg-card" onSubmit={submit} autoComplete="on" method="post" action="#">
          <span className="ey">Client Portal</span>
          <h2 className="fd">Welcome back</h2>
          <p>Sign in with the Property Code and password Joyful sent you.</p>
          {err && <div className="lg-err" role="alert">{err}</div>}
          <div className="fld">
            <label htmlFor="pt-code">Property Code</label>
            <input className="inp" id="pt-code" name="username" autoComplete="username" placeholder="e.g. NAT-2026" value={code} onChange={(e) => { setCode(e.target.value); setErr(''); }} />
          </div>
          <div className="fld">
            <label htmlFor="pt-pw">Password</label>
            <div className="pw">
              <input className="inp" id="pt-pw" name="password" type={show ? 'text' : 'password'} autoComplete="current-password" value={pw} onChange={(e) => { setPw(e.target.value); setErr(''); }} />
              <button type="button" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}><Ic n={show ? 'eyeoff' : 'eye'} /></button>
            </div>
          </div>
          <div className="row-b">
            <label className="chk"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />Remember me</label>
            <button type="button" className="lnk" onClick={() => setForgot(true)}>Forgot password?</button>
          </div>
          {forgot && <div className="lg-hint" style={{ marginTop: 0, marginBottom: 16 }}>We’ll email a reset link to the address on file for your Property Code.</div>}
          <button className="btn btn-p" type="submit">Sign in <Ic n="chev" /></button>
          <div className="lg-hint"><b>Demo:</b> Property Code <b>NAT-2026</b> and any password.</div>
          <p className="lg-foot">Need access? Call <a href="tel:+19193229092">(919) 322-9092</a></p>
        </form>
      </main>
    </div>
  );
}

/* ── HOME ── */
function PortalHome({ reqs, go, open, act }) {
  const week = reqs.filter((r) => ['scheduled', 'progress'].includes(r.status) && ptDate(r.date) >= ptDate('2026-12-01') && ptDate(r.date) <= ptDate('2026-12-07')).sort((a, b) => a.date.localeCompare(b.date));
  const needs = reqs.filter((r) => r.status === 'proposed' || r.status === 'info');
  const rate = reqs.filter((r) => ptDoneish(r) && !r.rating);
  const doneMonth = reqs.filter((r) => ptDoneish(r)).length;
  const overdue = PT_INVOICES.filter(ptOverdue).sort((a, b) => a.due.localeCompare(b.due));
  const overdueTotal = overdue.reduce((t, v) => t + v.amount, 0);
  return (
    <div>
      <section className="hello">
        <small>Monday, December 1</small>
        <h2 className="fd">Good morning, {PT_ACCOUNT.user}.</h2>
        <p>{week.length} services this week · {needs.length} waiting on you</p>
        <div className="stats">
          <div><b>{week.length}</b><span>This week</span></div>
          <div><b>{needs.length}</b><span>Need your reply</span></div>
          <div><b>{doneMonth}</b><span>Completed</span></div>
        </div>
      </section>
      <div className="g2">
        <div className="stack">
          <section className="card">
            <div className="ch"><h3>Waiting on you</h3>{needs.length > 0 && <span className="chip st-info"><i></i>{needs.length}</span>}</div>
            {needs.length === 0 && <div className="empty"><b>All caught up</b>Nothing needs your reply right now.</div>}
            {needs.map((r) => (
              <div className="act" key={r.id}>
                <span className="ai"><Ic n={r.status === 'proposed' ? 'cal' : 'msg'} /></span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b>{r.status === 'proposed' ? 'New date proposed · ' + ptFmt(r.proposed.date) : 'Joyful needs more info'}</b>
                  <p>{ptSvc(r.service).name} · {ptWhere(r)}</p>
                  <div className="bt">
                    {r.status === 'proposed' ? <>
                      <button className="btn btn-p btn-sm" onClick={() => act.accept(r.id)}><Ic n="check" />Accept {ptFmt(r.proposed.date, { month: 'short', day: 'numeric' })}</button>
                      <button className="btn btn-g btn-sm" onClick={() => open(r.id)}>View details</button>
                    </> : <button className="btn btn-p btn-sm" onClick={() => open(r.id)}>Reply</button>}
                  </div>
                </div>
              </div>
            ))}
          </section>
          <section className="card">
            <div className="ch"><h3>This week</h3><button className="lnk" onClick={() => go('calendar')}>Open calendar</button></div>
            {week.map((r) => (
              <button className="row" key={r.id} onClick={() => open(r.id)}>
                <span className="dt"><b>{ptDate(r.date).getDate()}</b><span>{ptFmt(r.date, { weekday: 'short' })}</span></span>
                <span className="tx"><b>{ptSvc(r.service).name}</b><span>{ptWhere(r)} · {r.window}</span></span>
                <Chip s={r.status} />
              </button>
            ))}
          </section>
        </div>
        <div className="stack">
          <section className="card">
            <div className="ch"><h3>Overdue invoices</h3>{overdue.length > 0 && <span className="chip st-can"><i></i>{overdue.length}</span>}</div>
            {overdue.length === 0 ? <div className="empty"><b>All paid up</b>No invoices are past due.</div> : <>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, padding: '10px 14px', borderRadius: 12, background: '#fbe3e7', marginBottom: 8 }}>
                <span style={{ fontSize: 13.5, fontWeight: 600, color: '#8f2436' }}>Total past due</span>
                <b style={{ fontSize: 20, color: '#8f2436' }}>{ptMoney(overdueTotal)}</b>
              </div>
              {overdue.map((v) => (
                <button className="row" key={v.id} onClick={() => go('invoices')}>
                  <span className="tx"><b>{v.id} · {ptMoney(v.amount)}</b><span>{ptProp(v.prop).name} · due {ptFmt(v.due, { month: 'short', day: 'numeric' })}</span></span>
                  <span className="chip st-can"><i></i>{ptDaysLate(v)} days late</span>
                </button>
              ))}
              <button className="lnk" style={{ marginTop: 10 }} onClick={() => go('invoices')}>View all invoices</button>
            </>}
          </section>
          {rate.map((r) => (
            <section className="card" key={r.id}>
              <div className="ch"><h3>How did we do?</h3></div>
              <div className="rate-c">
                {PT_ACCOUNT.photoAccess && r.photos[0] && <img src={r.photos[0]} alt="" />}
                <div><b style={{ color: 'var(--ink)' }}>{ptSvc(r.service).name}</b><p style={{ fontSize: 13.5 }}>{ptWhere(r)} · {ptFmt(r.date)}</p>
                  <button className="btn btn-gold btn-sm" style={{ marginTop: 10 }} onClick={() => open(r.id)}><Ic n="star" />Rate & see photos</button></div>
              </div>
            </section>
          ))}
          <section className="card">
            <div className="ch"><h3>Unit ready to turn?</h3></div>
            <p style={{ fontSize: 14 }}>Send one or several units in a single request. Joyful confirms the date — usually the same business day.</p>
            <button className="btn btn-p" style={{ marginTop: 14 }} onClick={() => go('new')}><Ic n="plus" />Request a Unit Turn</button>
          </section>
        </div>
      </div>
    </div>
  );
}

/* ── CALENDAR ── */
function PortalCalendar({ reqs, open, newOn }) {
  const [view, setView] = useState('month');
  const [anchor, setAnchor] = useState(new Date(PORTAL_NOW));
  const [prop, setProp] = useState('all');
  const ym = [anchor.getFullYear(), anchor.getMonth()];
  const first = new Date(ym[0], ym[1], 1);
  const mStart = new Date(first); mStart.setDate(1 - first.getDay());
  const wStart = new Date(anchor); wStart.setDate(anchor.getDate() - anchor.getDay());
  const days = view === 'month'
    ? Array.from({ length: 42 }, (_, i) => { const d = new Date(mStart); d.setDate(mStart.getDate() + i); return d; })
    : Array.from({ length: 7 }, (_, i) => { const d = new Date(wStart); d.setDate(wStart.getDate() + i); return d; });
  const visible = reqs.filter((r) => r.status !== 'cancelled' && (prop === 'all' || r.prop === prop));
  const byDay = {};
  visible.forEach((r) => { const k = ptShownDate(r); (byDay[k] = byDay[k] || []).push(r); });
  const todayK = ptKey(PORTAL_NOW);
  const shift = (n) => { const d = new Date(anchor); if (view === 'month') { d.setDate(1); d.setMonth(d.getMonth() + n); } else d.setDate(d.getDate() + 7 * n); setAnchor(d); };
  const wEnd = new Date(wStart); wEnd.setDate(wStart.getDate() + 6);
  const title = view === 'month' ? first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
    : wStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' – ' + wEnd.toLocaleDateString('en-US', wStart.getMonth() === wEnd.getMonth() ? { day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
  const inRange = (r) => { const k = ptShownDate(r); return view === 'month' ? ptDate(k).getMonth() === ym[1] && ptDate(k).getFullYear() === ym[0] : k >= ptKey(wStart) && k <= ptKey(wEnd); };
  const listEvents = visible.filter(inRange).sort((a, b) => ptShownDate(a).localeCompare(ptShownDate(b)));
  const evStyle = (r) => ({ background: PT_STATUS[r.status].bg, color: PT_STATUS[r.status].color });
  const unconf = (r) => ['proposed', 'review', 'submitted', 'info'].includes(r.status);
  const short = (r) => r.units[0] + ' · ' + ptSvc(r.service).name.replace(' Cleaning', '').replace('Full Unit ', '');
  return (
    <div>
      <div className="cal-bar">
        <div className="cal-nav"><button className="ib" aria-label={'Previous ' + view} onClick={() => shift(-1)}><Ic n="chevl" /></button><button className="ib" aria-label={'Next ' + view} onClick={() => shift(1)}><Ic n="chev" /></button></div>
        <h2 className="fd">{title}</h2>
        <button className="pill" onClick={() => setAnchor(new Date(PORTAL_NOW))}>Today</button>
        <div className="seg" role="tablist" aria-label="Calendar view"><button className={view === 'month' ? 'on' : ''} onClick={() => setView('month')}>Month</button><button className={view === 'week' ? 'on' : ''} onClick={() => setView('week')}>Week</button></div>
        <div className="pills">
          <button className={'pill' + (prop === 'all' ? ' on' : '')} onClick={() => setProp('all')}>All properties</button>
          {PT_PROPS.map((p) => <button key={p.id} className={'pill' + (prop === p.id ? ' on' : '')} onClick={() => setProp(p.id)}>{p.name}</button>)}
        </div>
      </div>
      {view === 'month' ? (
        <div className="cal">
          <div className="cal-h">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d}>{d}</div>)}</div>
          <div className="cal-g">
            {days.map((d) => {
              const k = ptKey(d); const out = d.getMonth() !== ym[1]; const past = k < todayK; const evs = byDay[k] || [];
              return (
                <div key={k} className={'cd' + (out ? ' out' : '') + (past && !out ? ' past' : '') + (k === todayK ? ' today' : '') + (!past ? ' can' : '')}
                  onClick={(e) => { if (!past && e.target === e.currentTarget) newOn(k); }}>
                  <span className="dn">{d.getDate()}</span>
                  {!past && <span className="add" aria-hidden="true" onClick={() => newOn(k)}>+</span>}
                  {evs.slice(0, 3).map((r) => <button key={r.id} className={'ev' + (unconf(r) ? ' dash' : '')} style={evStyle(r)} onClick={() => open(r.id)} title={ptSvc(r.service).name + ' · ' + ptWhere(r)}>{short(r)}</button>)}
                  {evs.length > 3 && <button className="lnk" style={{ fontSize: 11.5, textAlign: 'left' }} onClick={() => { setAnchor(d); setView('week'); }}>+{evs.length - 3} more</button>}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="wkw"><div className="cal wk">
          {days.map((d) => {
            const k = ptKey(d); const past = k < todayK; const evs = (byDay[k] || []).slice().sort((a, b) => (a.window || 'z').localeCompare(b.window || 'z'));
            return (
              <div key={k} className={'wd' + (k === todayK ? ' today' : '') + (past ? ' past' : '')}>
                <div className="wd-h"><span>{d.toLocaleDateString('en-US', { weekday: 'short' })}</span><b>{d.getDate()}</b></div>
                <div className="wd-b">
                  {evs.map((r) => (
                    <button key={r.id} className={'wev' + (unconf(r) ? ' dash' : '')} style={{ borderLeftColor: PT_STATUS[r.status].bg === '#3F3186' || PT_STATUS[r.status].bg === '#2C2266' ? PT_STATUS[r.status].bg : PT_STATUS[r.status].color }} onClick={() => open(r.id)}>
                      <small>{r.window || (r.status === 'proposed' ? 'Proposed' : 'Not confirmed')}</small>
                      <b>{r.units.join(', ')}</b>
                      <span>{ptSvc(r.service).name}</span>
                      <span className="wp">{ptProp(r.prop).name}</span>
                      <Chip s={r.status} />
                    </button>
                  ))}
                  {!past && <button className="wadd" onClick={() => newOn(k)}><Ic n="plus" />Request</button>}
                </div>
              </div>
            );
          })}
        </div></div>
      )}
      <div className="legend">
        <span><i style={{ background: '#dff3ec', boxShadow: 'inset 0 0 0 1.5px #1f6b55' }}></i>Confirmed</span>
        <span><i style={{ background: '#dbeefe' }}></i>In progress</span>
        <span><i style={{ background: '#3F3186' }}></i>Completed / invoiced</span>
        <span><i style={{ background: '#fff', boxShadow: 'inset 0 0 0 1.5px #4a3aa8' }}></i>Request — not confirmed yet</span>
        <span style={{ marginLeft: 'auto', color: 'var(--mute)' }}>Click any upcoming day to request a unit turn</span>
      </div>
      <div className="agenda">
        <section className="card">
          <div className="ch"><h3>{view === 'month' ? first.toLocaleDateString('en-US', { month: 'long' }) : 'This week'}</h3><button className="btn btn-p btn-sm" onClick={() => newOn(null)}><Ic n="plus" />Request</button></div>
          {listEvents.length === 0 && <div className="empty"><b>Nothing scheduled</b>Tap Request to add a unit turn.</div>}
          {listEvents.map((r) => (
            <button className="row" key={r.id} onClick={() => open(r.id)}>
              <span className="dt"><b>{ptDate(ptShownDate(r)).getDate()}</b><span>{ptFmt(ptShownDate(r), { weekday: 'short' })}</span></span>
              <span className="tx"><b>{ptSvc(r.service).name}</b><span>{ptWhere(r)}{r.window ? ' · ' + r.window : ''}</span></span>
              <Chip s={r.status} />
            </button>
          ))}
        </section>
      </div>
    </div>
  );
}

Object.assign(window, { Ic, Chip, PortalLogin, PortalHome, PortalCalendar });
