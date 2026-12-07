/* Joyful Client Portal — New request, Requests, Detail, Properties, Account, App */

function NewRequest({ prefill, reqs, onSubmit, cancel }) {
  const row = (d) => ({ k: Math.random().toString(36).slice(2), unit: '', plan: '', service: '', date: d || '', note: '' });
  /* Property and requester come from the client profile — not typed in */
  const prop = PT_ACCOUNT.prop;
  const sup = PT_ACCOUNT.supervisor;
  const by = sup.name, email = sup.email, phone = sup.phone;
  const [rows, setRows] = useState([row(prefill)]);
  const [access, setAccess] = useState('');
  const [accessDet, setAccessDet] = useState('');
  const [notes, setNotes] = useState('');
  const [photos, setPhotos] = useState([]);
  const [photoErr, setPhotoErr] = useState('');
  const [tried, setTried] = useState(false);
  const [sent, setSent] = useState(null);
  const setRow = (k, f, v) => setRows((rs) => rs.map((r) => (r.k === k ? { ...r, [f]: v } : r)));
  const rowBad = (r, f) => tried && !String(r[f]).trim();
  const top = { access: !access || (access === 'Other' && !accessDet.trim()) };
  const anyMiss = Object.values(top).some(Boolean) || rows.some((r) => !r.unit.trim() || !r.plan || !r.service || !r.date);
  const dupes = rows.map((r) => r.unit.trim() && reqs.find((x) => x.prop === prop && ptActive(x) && x.units.some((u) => u.toLowerCase() === r.unit.trim().toLowerCase()))).filter(Boolean);
  const addPhotos = (files) => {
    const ok = Array.from(files).filter((f) => /^image\/(jpeg|png|heic|webp)$/.test(f.type) && f.size <= 10 * 1024 * 1024);
    setPhotoErr(ok.length < files.length ? 'Only JPG, PNG, HEIC or WEBP up to 10 MB each.' : '');
    setPhotos((p) => [...p, ...ok.map((f) => URL.createObjectURL(f))].slice(0, 10));
  };
  const send = () => {
    setTried(true); if (anyMiss) return;
    setSent(onSubmit({ prop, by, email, phone, rows, access: { type: access, detail: accessDet }, notes, photos }));
  };
  if (sent) return (
    <div className="card done-s">
      <div className="big"><Ic n="check" /></div>
      <h2 className="fd">Request received</h2>
      <p>{sent.length > 1 ? sent.length + ' linked requests were created:' : 'Your request reference is'} <b>{sent.map((r) => r.id).join(', ')}</b>.</p>
      <p style={{ marginTop: 10, fontSize: 14 }}><b>The requested date is not confirmed yet.</b> Joyful will review availability and email you as soon as it’s approved or if another date is proposed.</p>
      <div className="bt"><button className="btn btn-p" onClick={() => cancel(sent[0].id)}>View request</button><button className="btn btn-g" onClick={() => { setSent(null); setTried(false); setRows([row()]); setNotes(''); setPhotos([]); setAccess(''); setAccessDet(''); }}>Request another unit turn</button></div>
    </div>
  );
  return (
    <div className="nf">
      <header className="nf-h">
        <div><h2>Request a Unit Turn</h2><p>Requested dates are reviewed by Joyful before they’re confirmed.</p></div>
        <button className="nf-x" aria-label="Close" onClick={() => cancel()}><Ic n="x" /></button>
      </header>
      <div className="nf-b">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
          {[['bldg', 'Property', ptProp(prop).name, ptProp(prop).addr], ['user', 'Requested by · ' + sup.role, sup.name, sup.email + ' · ' + sup.phone]].map(([ic, lbl, main, sub]) => (
            <div key={lbl} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '12px 14px', borderRadius: 14, background: 'var(--lav)' }}>
              <span style={{ width: 36, height: 36, borderRadius: 10, background: '#fff', color: 'var(--indigo)', display: 'grid', placeItems: 'center', flex: 'none' }}><Ic n={ic} /></span>
              <div style={{ minWidth: 0 }}>
                <small style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--indigo)' }}>{lbl}</small>
                <b style={{ display: 'block', color: 'var(--ink)' }}>{main}</b>
                <span style={{ display: 'block', fontSize: 13, color: 'var(--ink)', overflowWrap: 'anywhere' }}>{sub}</span>
              </div>
            </div>
          ))}
        </div>
        <small className="nf-sm" style={{ marginTop: -6 }}><Ic n="lock" />Filled in from your client profile. To change it, contact Joyful.</small>

        <div className="nf-units">
          <div className="nf-uh"><span>Building / unit <i>*</i></span><span>Bedroom size <i>*</i></span><span>Service type <i>*</i></span><span>Requested date <i>*</i></span><span></span></div>
          {rows.map((r, i) => (
            <div className="nf-ur" key={r.k}>
              <div className={'nf-f' + (rowBad(r, 'unit') ? ' bad' : '')}><label className="m-lbl">Building / unit *</label><input placeholder="e.g. 1090-106" value={r.unit} onChange={(e) => setRow(r.k, 'unit', e.target.value)} aria-label={'Unit ' + (i + 1)} /></div>
              <div className={'nf-f' + (rowBad(r, 'plan') ? ' bad' : '')}><label className="m-lbl">Bedroom size *</label><select value={r.plan} onChange={(e) => setRow(r.k, 'plan', e.target.value)} aria-label={'Bedroom size ' + (i + 1)}><option value="">Select…</option>{PT_ROOM_SIZES.map((x) => <option key={x}>{x}</option>)}</select></div>
              <div className={'nf-f' + (rowBad(r, 'service') ? ' bad' : '')}><label className="m-lbl">Service type *</label><select value={r.service} onChange={(e) => setRow(r.k, 'service', e.target.value)} aria-label={'Service ' + (i + 1)}><option value="">Select…</option>{PT_SERVICES.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
              <div className={'nf-f' + (rowBad(r, 'date') ? ' bad' : '')}><label className="m-lbl">Requested date *</label><input type="date" min={ptKey(PORTAL_NOW)} value={r.date} onChange={(e) => setRow(r.k, 'date', e.target.value)} aria-label={'Date ' + (i + 1)} /></div>
              <button className="nf-rm" aria-label="Remove unit" disabled={rows.length === 1} onClick={() => setRows(rows.filter((x) => x.k !== r.k))}><Ic n="x" /></button>
              <div className="nf-f nf-rn"><input placeholder="Notes for this unit (optional)" value={r.note} onChange={(e) => setRow(r.k, 'note', e.target.value)} aria-label={'Notes for unit ' + (i + 1)} /></div>
            </div>
          ))}
          <button className="nf-add" onClick={() => setRows([...rows, row(rows[rows.length - 1].date)])}><Ic n="plus" />Add another unit</button>
          {dupes.length > 0 && <div className="nf-warn"><Ic n="alert" /><span>{dupes.map((d) => d.units.join(', ') + ' already has an active request (' + d.id + ')').join(' · ')}. You can still send it — Joyful will review it.</span></div>}
        </div>

        <div className="nf-g2">
          <div className={'nf-f' + (tried && top.access ? ' bad' : '')}><label htmlFor="nf-a">Unit access <i>*</i></label>
            <select id="nf-a" value={access} onChange={(e) => setAccess(e.target.value)}><option value="">Select access…</option>{PT_ACCESS.map((x) => <option key={x}>{x}</option>)}</select></div>
          <div className={'nf-f' + (tried && access === 'Other' && !accessDet.trim() ? ' bad' : '')}><label htmlFor="nf-ad">Access details {access === 'Other' && <i>*</i>}</label>
            <input id="nf-ad" autoComplete="off" placeholder="Lockbox code, contact name…" value={accessDet} onChange={(e) => setAccessDet(e.target.value)} />
            <small className="nf-sm"><Ic n="lock" />Protected — only Joyful sees it.</small></div>
        </div>
        <div className="nf-f"><label htmlFor="nf-n">Special instructions</label>
          <textarea id="nf-n" rows="2" placeholder="Cleaning requirements or unit condition" value={notes} onChange={(e) => setNotes(e.target.value)}></textarea></div>
        <div className="nf-opts">
          <label className="nf-up"><Ic n="cam" />{photos.length ? photos.length + ' photo' + (photos.length > 1 ? 's' : '') + ' attached' : 'Attach photos of unit condition (optional)'}
            <input type="file" accept="image/jpeg,image/png,image/heic,image/webp" multiple className="sr" onChange={(e) => addPhotos(e.target.files)} /></label>
          {photos.length > 0 && <div className="thumbs" style={{ marginTop: 0 }}>{photos.slice(0, 6).map((p) => <img key={p} src={p} alt="" style={{ width: 40, height: 40, borderRadius: 10 }} />)}</div>}
        </div>
        {photoErr && <p className="nr-err">{photoErr}</p>}
        {tried && anyMiss && <p className="nr-err">Please fill in the required fields (*).</p>}
      </div>
      <footer className="nf-ft">
        <button className="btn btn-g" onClick={() => cancel()}>Cancel</button>
        <button className="btn btn-p" onClick={send}><Ic n="plus" />Submit {rows.length > 1 ? rows.length + ' unit turns' : 'request'}</button>
      </footer>
    </div>
  );
}

function RequestsList({ reqs, open, propFilter, setPropFilter }) {
  const [tab, setTab] = useState('all');
  const [q, setQ] = useState('');
  const T = [['all', 'All'], ['reply', 'Needs your reply'], ['upcoming', 'Upcoming'], ['review', 'Pending approval'], ['done', 'Completed'], ['cancelled', 'Cancelled']];
  const match = (r) => ({ all: true, reply: ['proposed', 'info'].includes(r.status), upcoming: ['scheduled', 'progress'].includes(r.status), review: ['submitted', 'review'].includes(r.status), done: ptDoneish(r), cancelled: r.status === 'cancelled' })[tab];
  const rows = reqs.filter((r) => match(r) && (!propFilter || r.prop === propFilter) && (!q || (r.id + ptSvc(r.service).name + ptWhere(r)).toLowerCase().includes(q.toLowerCase()))).sort((a, b) => ptShownDate(b).localeCompare(ptShownDate(a)));
  return (
    <div>
      <div className="cal-bar">
        <div className="tabs" style={{ marginBottom: 0 }}>{T.map(([k, l]) => <button key={k} className={'pill' + (tab === k ? ' on' : '')} onClick={() => setTab(k)}>{l}</button>)}</div>
        <div className="srch"><Ic n="search" /><input className="inp" placeholder="Search unit, service or ID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search requests" /></div>
      </div>
      {propFilter && <p style={{ marginBottom: 12, fontSize: 14 }}>Showing <b style={{ color: 'var(--ink)' }}>{ptProp(propFilter).name}</b> · <button className="lnk" onClick={() => setPropFilter(null)}>Show all properties</button></p>}
      <div className="list">
        <div className="lr h"><span>ID</span><span>Service</span><span className="c-prop">Property · unit</span><span className="c-date">Date</span><span>Status</span><span></span></div>
        {rows.length === 0 && <div className="empty"><b>No requests here</b>Try another filter.</div>}
        {rows.map((r) => (
          <button key={r.id} className="lr" onClick={() => open(r.id)}>
            <span className="id">{r.id}{r.urgent ? ' · ⚑' : ''}</span>
            <span><b>{ptSvc(r.service).name}</b><small className="m-only">{ptWhere(r)} · {ptFmt(ptShownDate(r), { month: 'short', day: 'numeric' })}</small></span>
            <span className="c-prop"><b style={{ fontWeight: 600 }}>{ptProp(r.prop).name}</b><small>{r.units.length ? 'Unit ' + r.units.join(', ') : 'Common areas'}</small></span>
            <span className="c-date"><b style={{ fontWeight: 600 }}>{ptFmt(ptShownDate(r))}</b><small>{r.window || (r.status === 'proposed' ? 'Proposed' : 'Preferred')}</small></span>
            <span><Chip s={r.status} />{r.changeReq && <small style={{ display: 'block', marginTop: 4, color: 'var(--gold-d)', fontWeight: 700 }}>Change requested</small>}</span>
            <Ic n="chev" />
          </button>
        ))}
      </div>
    </div>
  );
}

function ChangeModal({ r, close, send, initial }) {
  const [type, setType] = useState(initial || 'reschedule');
  const [date, setDate] = useState('');
  const [reason, setReason] = useState('');
  const fee = ptFee(r.date);
  return (
    <div className="ov" onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="mod" role="dialog" aria-modal="true" aria-labelledby="cm-t">
        <h3 id="cm-t" className="fd">{type === 'cancel' ? 'Request cancellation' : 'Request reschedule'}</h3>
        <p>{ptSvc(r.service).name} · {ptWhere(r)} · {ptFmt(r.date)}</p>
        <div className="seg" style={{ marginBottom: 16 }}><button className={type === 'reschedule' ? 'on' : ''} onClick={() => setType('reschedule')}>Reschedule</button><button className={type === 'cancel' ? 'on' : ''} onClick={() => setType('cancel')}>Cancel service</button></div>
        {type === 'reschedule' && <div className="fld"><label className="lbl" htmlFor="cm-d">New preferred date</label><input id="cm-d" type="date" className="inp" min={ptKey(PORTAL_NOW)} value={date} onChange={(e) => setDate(e.target.value)} /></div>}
        <div className="fld"><label className="lbl" htmlFor="cm-r">Reason</label><textarea id="cm-r" className="inp" rows="2" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Resident extended their move-out"></textarea></div>
        <div className={'fee f' + fee}>
          <b>{fee === 0 ? 'No fee' : fee + '% of the quoted service price'}</b>
          {fee === 0 ? 'You’re giving 48 hours or more of notice.' : fee === 25 ? 'Less than 48 hours before the service.' : 'Same-day change or cancellation.'} Joyful reviews and approves every change.
        </div>
        <div className="bt"><button className="btn btn-g" onClick={close}>Keep as is</button>
          <button className="btn btn-p" disabled={!reason.trim() || (type === 'reschedule' && !date)} onClick={() => send({ type, date, reason, fee })}>Send to Joyful</button></div>
      </div>
    </div>
  );
}

function Detail({ r, act, toast }) {
  const [reveal, setReveal] = useState(false);
  const [reply, setReply] = useState('');
  const [modal, setModal] = useState(false);
  const [lb, setLb] = useState(-1);
  const [stars, setStars] = useState(r.rating || 0);
  const [note, setNote] = useState(r.ratingNote || '');
  useEffect(() => { setStars(r.rating || 0); setNote(r.ratingNote || ''); setReveal(false); }, [r.id]);
  const s = ptSvc(r.service);
  const canPhotos = PT_ACCOUNT.photoAccess && ptDoneish(r) && r.photos.length > 0;
  return (
    <div>
      <div className="dh">
        <div style={{ flex: 1, minWidth: 0 }}>
          <span className="tag">{r.id}</span>
          <h2 className="fd" style={{ marginTop: 10 }}>{s.name}</h2>
          <div className="meta"><Chip s={r.status} />{r.urgent && <span className="chip urg"><i></i>Urgent</span>}{r.changeReq && <span className="chip st-info"><i></i>Change requested</span>}<span style={{ fontSize: 14 }}>{ptWhere(r)}</span></div>
        </div>
        {r.status === 'scheduled' && !r.changeReq && <><button className="btn btn-g" onClick={() => setModal('reschedule')}><Ic n="cal" />Request reschedule</button><button className="btn btn-g" style={{ color: '#b3364a' }} onClick={() => setModal('cancel')}><Ic n="x" />Request cancellation</button></>}
      </div>

      {r.status === 'proposed' && <div className="banner bn-gold"><span className="bi"><Ic n="cal" /></span><div style={{ flex: 1 }}>
        <b>Joyful proposed {ptFmt(r.proposed.date)}, {r.proposed.window}</b><p>{r.proposed.note}</p>
        <div className="bt"><button className="btn btn-p btn-sm" onClick={() => act.accept(r.id)}><Ic n="check" />Accept new date</button><button className="btn btn-g btn-sm" onClick={() => act.decline(r.id)}>Decline</button></div></div></div>}
      {r.status === 'info' && <div className="banner bn-gold"><span className="bi"><Ic n="msg" /></span><div style={{ flex: 1 }}>
        <b>Joyful needs a bit more information</b><p>{r.infoAsk}</p>
        <textarea className="inp" rows="2" style={{ marginTop: 12 }} placeholder="Type your answer" value={reply} onChange={(e) => setReply(e.target.value)} aria-label="Your reply"></textarea>
        <div className="bt"><button className="btn btn-p btn-sm" disabled={!reply.trim()} onClick={() => { act.reply(r.id, reply); setReply(''); }}>Send reply</button></div></div></div>}
      {(r.status === 'submitted' || r.status === 'review') && <div className="banner bn-lav"><span className="bi"><Ic n="clock" /></span><div><b>Waiting for Joyful to confirm</b><p>Nothing appears as scheduled until Joyful confirms the date. You’ll get an email, text and portal alert.</p></div></div>}
      {r.changeReq && <div className="banner bn-gold"><span className="bi"><Ic n="repeat" /></span><div><b>{r.changeReq.type === 'cancel' ? 'Cancellation' : 'Reschedule to ' + ptFmt(r.changeReq.date)} requested</b><p>The service stays on the calendar until Joyful approves. {r.changeReq.fee ? 'A ' + r.changeReq.fee + '% fee would apply.' : 'No fee applies.'}</p></div></div>}
      {r.status === 'scheduled' && !r.changeReq && <div className="banner bn-sage"><span className="bi"><Ic n="check" /></span><div><b>Confirmed · {ptFmt(r.date)}, {r.window}</b><p>We’ll send a reminder 24 hours before.</p></div></div>}
      {r.status === 'invoiced' && <div className="banner bn-lav"><span className="bi"><Ic n="list" /></span><div><b>Billed on {r.invoice}</b><p>This service is included in your property’s billing cycle.</p></div></div>}
      {r.status === 'progress' && <div className="banner bn-blue"><span className="bi"><Ic n="spark" /></span><div><b>Service in progress</b><p>Photos will appear here when the service is completed.</p></div></div>}

      <div className="g2">
        <div className="stack">
          <section className="card">
            <div className="ch"><h3>Service details</h3></div>
            <div className="facts">
              <div><small>{ptDoneish(r) || ['scheduled', 'progress'].includes(r.status) ? 'Date' : 'Requested date'}</small><b>{ptFmt(r.date)}</b></div>
              <div><small>Arrival window</small><b>{r.window || 'Pending'}</b></div>
              <div><small>Property</small><b>{ptProp(r.prop).name}</b></div>
              <div><small>Building / unit</small><b>{r.units.join(', ')}{r.group ? ' · linked ' + r.group : ''}</b></div>
              <div><small>Bedroom size</small><b>{r.size || '—'}</b></div>
              <div><small>Requested by</small><b>{r.by || '—'}</b></div>
              <div style={{ gridColumn: '1/-1' }}><small>Access</small>
                {r.access && ptActive(r) ? <span className="code"><b>{r.access.type}{r.access.detail ? ' · ' + (reveal ? r.access.detail : '••••••') : ''}</b>{r.access.detail && <button onClick={() => setReveal(!reveal)}>{reveal ? 'Hide' : 'Show'}</button>}</span> : <b>{r.access ? 'Hidden after completion' : '—'}</b>}</div>
              {r.notes && <div style={{ gridColumn: '1/-1' }}><small>Notes</small><b style={{ fontWeight: 500 }}>{r.notes}</b></div>}
            </div>
          </section>
          {ptDoneish(r) && <section className="card">
            <div className="ch"><h3>Service photos</h3>{canPhotos && <span style={{ fontSize: 13, color: 'var(--mute)' }}>{r.photos.length} photos</span>}</div>
            {canPhotos ? <div className="gal">{r.photos.map((p, i) => <button key={p + i} onClick={() => setLb(i)} aria-label={'Open photo ' + (i + 1)}><img src={p} alt={'Service photo ' + (i + 1)} /></button>)}</div>
              : <div className="lock"><Ic n="lock" />Photo access isn’t enabled for your account yet. Ask Joyful to turn it on.</div>}
          </section>}
          {ptDoneish(r) && <section className="card">
            <div className="ch"><h3>{r.rating ? 'Your rating' : 'Rate this service'}</h3></div>
            <div className="stars">{[1, 2, 3, 4, 5].map((n) => <button key={n} className={n <= stars ? 'on' : ''} aria-label={n + ' stars'} disabled={!!r.rating} onClick={() => setStars(n)}><Ic n="star" fill /></button>)}</div>
            {r.rating ? (r.ratingNote && <p style={{ marginTop: 10, color: 'var(--ink)' }}>“{r.ratingNote}”</p>) : <>
              <textarea className="inp" rows="2" style={{ marginTop: 12 }} placeholder="Anything we should know? (optional)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Rating comment"></textarea>
              <button className="btn btn-p btn-sm" style={{ marginTop: 10 }} disabled={!stars} onClick={() => act.rate(r.id, stars, note)}>Send rating</button></>}
          </section>}
        </div>
        <div className="stack">
          <section className="card"><div className="ch"><h3>Activity</h3></div>
            <div className="tl">{r.history.map((x, i) => <div key={i}><i></i><span><b>{x.text}</b><span>{x.at} · {x.by}</span></span></div>)}</div></section>
          {r.msgs.length > 0 && <section className="card"><div className="ch"><h3>Messages</h3></div>
            <div className="msgs">{r.msgs.map((m, i) => <div key={i} className={'msg ' + (m.by === 'You' ? 'me' : 'j')}><small>{m.by} · {m.at}</small>{m.text}</div>)}</div></section>}
          {['submitted', 'review', 'scheduled', 'progress', 'done'].includes(r.status) && <div className="demo"><b>Prototype only — simulate Joyful</b>
            <div className="bt">
              {['submitted', 'review'].includes(r.status) && <><button className="btn btn-g btn-sm" onClick={() => act.sim(r.id, 'confirm')}>Joyful confirms</button><button className="btn btn-g btn-sm" onClick={() => act.sim(r.id, 'propose')}>Joyful proposes new date</button></>}
              {r.status === 'scheduled' && r.changeReq && <button className="btn btn-g btn-sm" onClick={() => act.sim(r.id, 'approve')}>Joyful approves change</button>}
              {r.status === 'scheduled' && !r.changeReq && <button className="btn btn-g btn-sm" onClick={() => act.sim(r.id, 'start')}>Service starts</button>}
              {r.status === 'progress' && <button className="btn btn-g btn-sm" onClick={() => act.sim(r.id, 'complete')}>Complete with photos</button>}
              {r.status === 'done' && <button className="btn btn-g btn-sm" onClick={() => act.sim(r.id, 'invoice')}>Add to invoice</button>}
            </div></div>}
        </div>
      </div>
      {modal && <ChangeModal key={modal} initial={modal} r={r} close={() => setModal(false)} send={(c) => { act.change(r.id, c); setModal(false); }} />}
      {lb >= 0 && <div className="lbx" onClick={(e) => e.target === e.currentTarget && setLb(-1)}>
        <img src={r.photos[lb]} alt={'Service photo ' + (lb + 1)} />
        <button className="ib x" aria-label="Close" onClick={() => setLb(-1)}><Ic n="x" /></button>
        <button className="ib nx" style={{ left: 20 }} aria-label="Previous photo" onClick={() => setLb((lb - 1 + r.photos.length) % r.photos.length)}><Ic n="chevl" /></button>
        <button className="ib nx" style={{ right: 20 }} aria-label="Next photo" onClick={() => setLb((lb + 1) % r.photos.length)}><Ic n="chev" /></button>
      </div>}
    </div>
  );
}

function Properties({ reqs, pick }) {
  return (
    <div className="pg3">
      {PT_PROPS.map((p) => {
        const mine = reqs.filter((r) => r.prop === p.id);
        const up = mine.filter((r) => ['scheduled', 'progress'].includes(r.status)).length;
        const last = mine.filter((r) => ptDoneish(r)).sort((a, b) => b.date.localeCompare(a.date))[0];
        return (
          <div className="prop" key={p.id}>
            <img src={p.img} alt="" />
            <div className="pb"><h3>{p.name}</h3><p className="pa">{p.addr}</p>
              <div className="ps"><div><b>{p.units}</b><span>Units</span></div><div><b>{up}</b><span>Upcoming</span></div><div><b>{last ? ptFmt(last.date, { month: 'short', day: 'numeric' }) : '—'}</b><span>Last clean</span></div></div>
              <button className="btn btn-g btn-sm" onClick={() => pick(p.id)}>See requests <Ic n="chev" /></button></div>
          </div>
        );
      })}
    </div>
  );
}

function Invoices({ toast }) {
  return (
    <div className="list">
      <div className="lr h inv"><span>Invoice</span><span>Property</span><span className="c-date">Period</span><span>Status</span><span></span></div>
      {PT_INVOICES.map((v) => (
        <div className="lr inv" key={v.id}>
          <span className="id">{v.id}</span>
          <span><b>{ptProp(v.prop).name}</b><small>{v.services} services · {ptMoney(v.amount)} · issued {ptFmt(v.issued, { month: 'short', day: 'numeric' })}</small></span>
          <span className="c-date"><b style={{ fontWeight: 600 }}>{v.period}</b><small>Due {ptFmt(v.due, { month: 'short', day: 'numeric' })}{ptOverdue(v) ? ' · ' + ptDaysLate(v) + ' days late' : ''}</small></span>
          <span><span className={'chip ' + (v.status === 'Paid' ? 'st-sch' : ptOverdue(v) ? 'st-can' : 'st-info')}><i></i>{ptOverdue(v) ? 'Overdue' : v.status}</span></span>
          <button className="btn btn-g btn-sm" onClick={() => toast(v.id + '.pdf — download starts in the live portal')}>Download PDF</button>
        </div>
      ))}
    </div>
  );
}

function Account({ logout }) {
  const [e, setE] = useState(PT_ACCOUNT.notifyEmail);
  const [s, setS] = useState(PT_ACCOUNT.notifySms);
  return (
    <div className="g2">
      <section className="card"><div className="ch"><h3>Account</h3></div>
        <div className="facts" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}>
          <div><small>Company</small><b>{PT_ACCOUNT.company}</b></div><div><small>Property Code</small><b>{PT_ACCOUNT.code}</b></div>
          <div><small>Email</small><b>{PT_ACCOUNT.email}</b></div><div><small>Phone</small><b>{PT_ACCOUNT.phone}</b></div>
        </div>
        <div style={{ display: 'flex', gap: 10, marginTop: 20, flexWrap: 'wrap' }}><button className="btn btn-g btn-sm">Change password</button><button className="btn btn-red btn-sm" onClick={logout}><Ic n="out" />Sign out</button></div>
      </section>
      <section className="card"><div className="ch"><h3>Notifications</h3></div>
        <div className="set"><div style={{ flex: 1 }}><b>Email</b><span>Confirmations, changes, reminders and completed services</span></div><span className={'sw' + (e ? ' on' : '')} role="switch" aria-checked={e} tabIndex="0" onClick={() => setE(!e)}></span></div>
        <div className="set"><div style={{ flex: 1 }}><b>Text messages (SMS)</b><span>Same alerts, plus the 24-hour reminder</span></div><span className={'sw' + (s ? ' on' : '')} role="switch" aria-checked={s} tabIndex="0" onClick={() => setS(!s)}></span></div>
        <div className="set"><div style={{ flex: 1 }}><b>Service photos</b><span>{PT_ACCOUNT.photoAccess ? 'Enabled by Joyful — you see photos on every completed service.' : 'Not enabled yet. Joyful turns this on for your account.'}</span></div><span className="chip st-sch"><i></i>{PT_ACCOUNT.photoAccess ? 'On' : 'Off'}</span></div>
      </section>
    </div>
  );
}

function PortalApp() {
  const [authed, setAuthed] = useState(() => localStorage.getItem('jc-portal-remember') === '1');
  const [screen, setScreen] = useState('home');
  const [sel, setSel] = useState(null);
  const [reqs, setReqs] = useState(PT_REQUESTS);
  const [prefill, setPrefill] = useState('');
  const [notifs, setNotifs] = useState(PT_NOTIFS);
  const [np, setNp] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [propFilter, setPropFilter] = useState(null);
  const mainRef = useRef(null);
  const toast = (m) => { setToastMsg(m); clearTimeout(window.__ptT); window.__ptT = setTimeout(() => setToastMsg(''), 3200); };
  const go = (s) => { setScreen(s); setSel(null); setNp(false); if (s !== 'new') setPrefill(''); window.scrollTo(0, 0); };
  const open = (id) => { setSel(id); setScreen('detail'); setNp(false); window.scrollTo(0, 0); };
  const stamp = () => 'Dec 1 · ' + new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const upd = (id, fn) => setReqs((rs) => rs.map((r) => (r.id === id ? fn({ ...r, history: [...r.history] }) : r)));
  const note = (req, kind, title) => setNotifs((n) => [{ id: Date.now(), req, kind, title, text: ptSvc(reqs.find((r) => r.id === req).service).name, at: 'Just now', unread: true }, ...n]);
  const act = {
    accept: (id) => { upd(id, (r) => { r.history.unshift({ at: stamp(), text: 'You accepted ' + ptFmt(r.proposed.date) + ', ' + r.proposed.window, by: 'You' }); return { ...r, status: 'scheduled', date: r.proposed.date, window: r.proposed.window, crew: 'Team Ana', proposed: null }; }); toast('Date accepted — added to your calendar'); },
    decline: (id) => { upd(id, (r) => { r.history.unshift({ at: stamp(), text: 'You declined the proposed date', by: 'You' }); return { ...r, status: 'review', proposed: null }; }); toast('Sent back to Joyful for another date'); },
    reply: (id, text) => { upd(id, (r) => { r.history.unshift({ at: stamp(), text: 'You replied — back in review', by: 'You' }); return { ...r, status: 'review', msgs: [...r.msgs, { by: 'You', at: stamp(), text }] }; }); toast('Reply sent to Joyful'); },
    change: (id, c) => { upd(id, (r) => { r.history.unshift({ at: stamp(), text: c.type === 'cancel' ? 'Cancellation requested' : 'Reschedule to ' + ptFmt(c.date) + ' requested', by: 'You' }); return { ...r, changeReq: c }; }); toast('Change request sent — Joyful will confirm'); },
    rate: (id, n, t) => { upd(id, (r) => { r.history.unshift({ at: stamp(), text: 'You rated this service ' + n + '/5', by: 'You' }); return { ...r, rating: n, ratingNote: t }; }); toast('Thanks for your feedback!'); },
    sim: (id, k) => {
      upd(id, (r) => {
        if (k === 'confirm') { r.history.unshift({ at: stamp(), text: 'Confirmed for ' + ptFmt(r.date) + ', 9–11 AM', by: 'Joyful' }); return { ...r, status: 'scheduled', window: '9:00 – 11:00 AM', crew: 'Team Maria' }; }
        if (k === 'propose') { const d = ptDate(r.date); d.setDate(d.getDate() + 1); r.history.unshift({ at: stamp(), text: 'New date proposed: ' + ptFmt(ptKey(d)), by: 'Joyful' }); return { ...r, status: 'proposed', proposed: { date: ptKey(d), window: '1:00 – 3:00 PM', note: 'Our morning is full that day — we can come the next afternoon.' } }; }
        if (k === 'approve') { const c = r.changeReq; r.history.unshift({ at: stamp(), text: c.type === 'cancel' ? 'Cancellation approved' : 'Rescheduled to ' + ptFmt(c.date), by: 'Joyful' }); return c.type === 'cancel' ? { ...r, status: 'cancelled', changeReq: null } : { ...r, date: c.date, changeReq: null }; }
        if (k === 'start') { r.history.unshift({ at: stamp(), text: 'Service started', by: 'Joyful' }); return { ...r, status: 'progress' }; }
        if (k === 'complete') { r.history.unshift({ at: stamp(), text: 'Completed — 4 photos added', by: 'Joyful' }); return { ...r, status: 'done', photos: ['assets/gal-6.jpeg', 'assets/gal-9.jpeg', 'assets/gal-2.jpeg', 'assets/gal-3.jpeg'] }; }
        if (k === 'invoice') { r.history.unshift({ at: stamp(), text: 'Invoiced on INV-2611', by: 'Joyful' }); return { ...r, status: 'invoiced', invoice: 'INV-2611' }; }
        return r;
      });
      const titles = { confirm: 'Service confirmed', propose: 'New date proposed', approve: 'Change approved', start: 'Service started', complete: 'Service completed · 4 photos', invoice: 'Added to invoice INV-2611' };
      note(id, k === 'complete' ? 'done' : k === 'propose' ? 'proposed' : 'reminder', titles[k]);
      toast(titles[k] + ' — you’d get email + text');
    }
  };
  const submitNew = (f) => {
    const base = 1050 + reqs.filter((r) => r.id >= 'JC-1050').length;
    const group = f.rows.length > 1 ? 'G-' + base : '';
    const made = f.rows.map((row, i) => ({ id: 'JC-' + (base + i), group, service: row.service, prop: f.prop, units: [row.unit.trim()], size: row.plan, date: row.date, window: '', crew: '', status: 'submitted', by: f.by, access: f.access, notes: [row.note, f.notes].filter(Boolean).join(' · '), urgent: false, photos: [], rating: 0,
      history: [{ at: stamp(), text: 'Request received' + (group ? ' (' + f.rows.length + ' linked units)' : ''), by: f.by }], msgs: [] }));
    setReqs((rs) => [...made, ...rs]);
    return made;
  };
  if (!authed) return <PortalLogin onLogin={(rem) => { if (rem) localStorage.setItem('jc-portal-remember', '1'); setAuthed(true); }} />;
  const logout = () => { localStorage.removeItem('jc-portal-remember'); setAuthed(false); go('home'); };
  const cur = reqs.find((r) => r.id === sel);
  const replyN = reqs.filter((r) => ['proposed', 'info'].includes(r.status)).length;
  const unread = notifs.filter((n) => n.unread).length;
  const NAV = [['home', 'Home', 'home'], ['calendar', 'Calendar', 'cal'], ['requests', 'Requests', 'list'], ['properties', 'Properties', 'bldg'], ['invoices', 'Invoices', 'doc'], ['account', 'Account', 'user']];
  const titles = { home: 'Home', calendar: 'Calendar', requests: 'Requests', properties: 'Properties', account: 'Account', invoices: 'Invoices', new: 'Request a Unit Turn', detail: cur ? cur.id : 'Request' };
  const nIcon = { info: ['msg', 'var(--gold-s)', 'var(--gold-d)'], proposed: ['cal', 'var(--gold-s)', 'var(--gold-d)'], reminder: ['clock', 'var(--lav)', 'var(--indigo)'], done: ['cam', 'var(--sage-s)', 'var(--sage)'] };
  return (
    <div className="app">
      <aside className="side">
        <img className="logo" src="assets/joyful-logo-v3.png" alt="Joyful Cleaning Services Corp" />
        <div className="co">Client Portal<b>{PT_ACCOUNT.company}</b></div>
        {NAV.map(([k, l, i]) => <button key={k} className={'nv' + (screen === k || (screen === 'detail' && k === 'requests') ? ' on' : '')} onClick={() => { setPropFilter(null); go(k); }}><Ic n={i} />{l}{k === 'requests' && replyN > 0 && <span className="n">{replyN}</span>}</button>)}
        <button className="btn btn-gold new" onClick={() => go('new')}><Ic n="plus" />Request a Unit Turn</button>
        <div className="bottom">Questions? (919) 322-9092<button onClick={logout}><Ic n="out" />Sign out</button></div>
      </aside>
      <div className="main" ref={mainRef}>
        <header className="top">
          {screen === 'detail' && <button className="back" onClick={() => go('requests')}><Ic n="chevl" />Requests</button>}
          <h1 className="fd">{titles[screen]}</h1>
          <button className="btn btn-p newb" onClick={() => go('new')}><Ic n="plus" />Request a Unit Turn</button>
          <div style={{ position: 'relative' }}>
            <button className="ib" aria-label="Notifications" onClick={() => { setNp(!np); }}><Ic n="bell" />{unread > 0 && <span className="dot"></span>}</button>
            {np && <div className="np"><h4>Notifications</h4>
              {notifs.slice(0, 6).map((n) => { const [ic, bg, col] = nIcon[n.kind]; return (
                <button key={n.id} className={n.unread ? 'unread' : ''} onClick={() => { setNotifs((x) => x.map((y) => (y.id === n.id ? { ...y, unread: false } : y))); open(n.req); }}>
                  <span className="ni" style={{ background: bg, color: col }}><Ic n={ic} /></span><span><b>{n.title}</b><span>{n.text} · {n.at}</span></span>
                </button>); })}
            </div>}
          </div>
          <span className="av" aria-hidden="true">{PT_ACCOUNT.user[0]}</span>
        </header>
        <main className="pg">
          {screen === 'home' && <PortalHome reqs={reqs} go={go} open={open} act={act} />}
          {screen === 'calendar' && <PortalCalendar reqs={reqs} open={open} newOn={(d) => { setPrefill(d || ''); setScreen('new'); setSel(null); window.scrollTo(0, 0); }} />}
          {screen === 'new' && <NewRequest key={prefill + 'nr'} prefill={prefill} reqs={reqs} onSubmit={submitNew} cancel={(id) => (id ? open(id) : go('home'))} />}
          {screen === 'requests' && <RequestsList reqs={reqs} open={open} propFilter={propFilter} setPropFilter={setPropFilter} />}
          {screen === 'detail' && cur && <Detail r={cur} act={act} toast={toast} />}
          {screen === 'properties' && <Properties reqs={reqs} pick={(id) => { setPropFilter(id); setScreen('requests'); window.scrollTo(0, 0); }} />}
          {screen === 'account' && <Account logout={logout} />}
          {screen === 'invoices' && <Invoices toast={toast} />}
        </main>
      </div>
      <nav className="mnav">
        {[NAV[0], NAV[1]].map(([k, l, i]) => <button key={k} className={screen === k ? 'on' : ''} onClick={() => go(k)}><Ic n={i} />{l}</button>)}
        <button className="plus" aria-label="New request" onClick={() => go('new')}><Ic n="plus" /></button>
        {[NAV[2], NAV[5]].map(([k, l, i]) => <button key={k} className={screen === k || (screen === 'detail' && k === 'requests') ? 'on' : ''} onClick={() => go(k)}><Ic n={i} />{l}</button>)}
      </nav>
      {toastMsg && <div className="toast" role="status"><Ic n="check" />{toastMsg}</div>}
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<PortalApp />);
