'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import Icon from './Icon'
import type { PortalServiceView } from '@/lib/portal/services'

type Photo = { id: string; type: string; thumb: string; full: string }

// The pieces of a service page that come from Joyful after the visit: the
// rating (right column), Joyful's note and the completion photos (full width
// below, so many photos read as rows instead of one tall column). Photos only
// when Joyful turned photo access on for the property.

const isDone = (s: PortalServiceView) => s.status === 'done' || s.status === 'invoiced'

export function ServiceNote({ service }: { service: PortalServiceView }) {
  if (!service.note) return null
  return (
    <section className="card">
      <div className="ch"><h3>Note from Joyful</h3></div>
      <p className="svc-note">{service.note}</p>
    </section>
  )
}

export function ServiceRating({ service }: { service: PortalServiceView }) {
  return isDone(service) ? <RateService service={service} /> : null
}

export function ServicePhotos({ service }: { service: PortalServiceView }) {
  return isDone(service) ? <Photos service={service} /> : null
}

function Photos({ service }: { service: PortalServiceView }) {
  const [photos, setPhotos] = useState<Photo[] | null>(null)
  const [lb, setLb] = useState(-1)

  useEffect(() => {
    if (!service.photosAllowed) return
    let cancelled = false
    fetch(`/api/portal/services/${service.id}/photos`)
      .then(res => (res.ok ? res.json() : { photos: [] }))
      .then(data => { if (!cancelled) setPhotos(Array.isArray(data.photos) ? data.photos : []) })
      .catch(() => { if (!cancelled) setPhotos([]) })
    return () => { cancelled = true }
  }, [service.id, service.photosAllowed])

  return (
    <section className="card">
      <div className="ch">
        <h3>Service photos</h3>
        {photos && photos.length > 0 && <span style={{ fontSize: 13, color: 'var(--mute)' }}>{photos.length} photos</span>}
      </div>
      {!service.photosAllowed ? (
        <div className="lock"><Icon n="lock" />Photo access isn’t enabled for this property yet. Ask Joyful to turn it on.</div>
      ) : photos === null ? (
        <p style={{ fontSize: 14 }}>Loading photos…</p>
      ) : photos.length === 0 ? (
        <div className="lock"><Icon n="cam" />No photos were added to this service.</div>
      ) : (
        <div className="gal-groups">
          {(['before', 'after'] as const).map(kind => {
            const group = photos.map((p, i) => ({ p, i })).filter(x => x.p.type === kind)
            if (group.length === 0) return null
            return (
              <div key={kind}>
                <div className="gal-h">{kind === 'before' ? 'Before' : 'After'} <span>{group.length}</span></div>
                <div className="gal wide">
                  {group.map(({ p, i }) => (
                    <button key={p.id} onClick={() => setLb(i)} aria-label={`Open ${p.type} photo ${i + 1}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.thumb} alt={`${kind === 'before' ? 'Before' : 'After'} photo ${i + 1}`} loading="lazy" />
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}
      {photos && lb >= 0 && photos[lb] && (
        <div className="lbx" onClick={e => e.target === e.currentTarget && setLb(-1)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photos[lb].full} alt={`Photo ${lb + 1}`} />
          <button className="ib x" aria-label="Close" onClick={() => setLb(-1)}><Icon n="x" /></button>
          {photos.length > 1 && <>
            <button className="ib nx" style={{ left: 20 }} aria-label="Previous photo" onClick={() => setLb((lb - 1 + photos.length) % photos.length)}><Icon n="chevl" /></button>
            <button className="ib nx" style={{ right: 20 }} aria-label="Next photo" onClick={() => setLb((lb + 1) % photos.length)}><Icon n="chev" /></button>
          </>}
        </div>
      )}
    </section>
  )
}

function RateService({ service }: { service: PortalServiceView }) {
  const router = useRouter()
  const [stars, setStars] = useState(service.rating?.stars ?? 0)
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [thanks, setThanks] = useState(false)
  const rated = service.rating || thanks

  async function send() {
    setBusy(true); setError(null)
    try {
      const res = await fetch(`/api/portal/services/${service.id}/rating`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stars, comment }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data.error || 'Could not save your rating.'); return }
      setThanks(true)
      router.refresh()
    } catch {
      setError('Could not reach Joyful. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card">
      <div className="ch"><h3>{rated ? 'Your rating' : 'Rate this service'}</h3></div>
      <div className="stars">
        {[1, 2, 3, 4, 5].map(n => (
          <button key={n} className={n <= stars ? 'on' : ''} aria-label={`${n} star${n > 1 ? 's' : ''}`} disabled={!!rated || busy} onClick={() => setStars(n)}>
            <Icon n="star" fill />
          </button>
        ))}
      </div>
      {rated ? (
        <>
          {(service.rating?.comment || (thanks && comment)) && <p style={{ marginTop: 10, color: 'var(--ink)' }}>“{service.rating?.comment || comment}”</p>}
          {thanks && <p style={{ marginTop: 8, fontSize: 14 }}>Thanks for your feedback!</p>}
        </>
      ) : (
        <>
          <textarea className="inp" rows={2} style={{ marginTop: 12 }} maxLength={1000} placeholder="Anything we should know? (optional)" value={comment} onChange={e => setComment(e.target.value)} aria-label="Rating comment" />
          {error && <p className="nr-err">{error}</p>}
          <button className="btn btn-p btn-sm" style={{ marginTop: 10 }} disabled={!stars || busy} onClick={send}>Send rating</button>
        </>
      )}
    </section>
  )
}
