// Gmail and Google Calendar, and Outlook mail and calendar through Microsoft
// Graph (Stage 32), behind one interface. Kept free of Electron (fetch, the
// access token and the API addresses are passed in) so it can be tested
// against a fake API.

import { htmlToText, rfc822, type OutgoingMail } from '@shared/mail'

type Fetch = (url: string, init?: RequestInit) => Promise<Response>

export interface MessageSummary {
  id: string
  from: string
  to: string
  date: string
  subject: string
  snippet: string
  /** The conversation it's in (Stage 41: read it all with thread()). */
  threadId?: string
}

export interface FullMessage extends MessageSummary {
  body: string
  /** The Message-ID header, for replies. */
  messageId: string
  threadId?: string
}

export interface CalendarEvent {
  id: string
  title: string
  start: string
  end: string
  location: string
  organizer: string
  attendees: string[]
  /** Your answer to the invitation, if you're invited. */
  response: string
}

export interface NewEvent {
  title: string
  start: string
  end: string
  attendees: string[]
  location: string
  description: string
}

export interface MailClient {
  me(): Promise<string>
  search(query: string, max: number): Promise<MessageSummary[]>
  read(id: string): Promise<FullMessage>
  /** Every email in a conversation, oldest first (Stage 41). */
  thread(threadId: string, max: number): Promise<FullMessage[]>
  /** Save a draft (a reply when `replyTo` is a message id). */
  draft(m: OutgoingMail, replyTo?: string): Promise<{ id: string }>
  /** Send now (a reply when `replyTo` is a message id). */
  send(m: OutgoingMail, replyTo?: string): Promise<{ id: string }>
  events(from: string, to: string, query: string, max: number): Promise<CalendarEvent[]>
  busy(from: string, to: string): Promise<{ start: string; end: string }[]>
  createEvent(e: NewEvent): Promise<{ id: string; link: string }>
  respond(eventId: string, answer: 'accept' | 'decline' | 'tentative', comment: string): Promise<void>
  /** One event (Stage 41), to check what's about to be deleted. */
  event(eventId: string): Promise<CalendarEvent & { organizerIsMe: boolean }>
  /**
   * Delete an event: cancelled for everyone when you organise it, declined
   * (and gone from your calendar) when you were invited.
   */
  deleteEvent(eventId: string, comment: string): Promise<'cancelled' | 'declined'>
}

async function call<T>(fetchFn: Fetch, token: () => Promise<string>, url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetchFn(url, {
    ...init,
    headers: { authorization: `Bearer ${await token()}`, accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.headers ?? {}) }
  })
  if (res.status === 204 || res.status === 202) return undefined as T
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    const e = data.error as { message?: string } | string | undefined
    const msg = typeof e === 'string' ? e : e?.message
    throw new Error(`${res.status === 401 || res.status === 403 ? 'Not allowed' : 'The request failed'} (${res.status})${msg ? `: ${msg}` : ''}`)
  }
  return data as T
}

// ——— Google ———

interface GmailPart {
  mimeType?: string
  body?: { data?: string }
  parts?: GmailPart[]
  headers?: { name: string; value: string }[]
}

const b64 = (s: string): string => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')

/** The best text in a Gmail message: text/plain if there is one, otherwise the HTML as text. */
export function gmailBody(part: GmailPart): string {
  const find = (p: GmailPart, type: string): string | null => {
    if (p.mimeType === type && p.body?.data) return b64(p.body.data)
    for (const c of p.parts ?? []) {
      const r = find(c, type)
      if (r !== null) return r
    }
    return null
  }
  const plain = find(part, 'text/plain')
  if (plain !== null) return plain.trim()
  const html = find(part, 'text/html')
  return html !== null ? htmlToText(html) : ''
}

function headerOf(p: GmailPart, name: string): string {
  return p.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? ''
}

export function googleClient(fetchFn: Fetch, token: () => Promise<string>, base = { gmail: 'https://gmail.googleapis.com', calendar: 'https://www.googleapis.com' }): MailClient {
  const g = `${base.gmail}/gmail/v1/users/me`
  const c = `${base.calendar}/calendar/v3`
  const get = <T>(url: string): Promise<T> => call<T>(fetchFn, token, url)
  const post = <T>(url: string, body: unknown, method = 'POST'): Promise<T> => call<T>(fetchFn, token, url, { method, body: JSON.stringify(body) })
  const raw = (m: OutgoingMail): string => Buffer.from(rfc822(m), 'utf8').toString('base64url')

  const reply = async (m: OutgoingMail, replyTo?: string): Promise<{ msg: OutgoingMail; threadId?: string }> => {
    if (!replyTo) return { msg: m }
    const orig = await get<{ threadId: string; payload: GmailPart }>(`${g}/messages/${encodeURIComponent(replyTo)}?format=metadata&metadataHeaders=Message-ID&metadataHeaders=Subject`)
    const subject = headerOf(orig.payload, 'Subject')
    return {
      msg: { ...m, inReplyTo: headerOf(orig.payload, 'Message-ID') || undefined, subject: m.subject || (subject.startsWith('Re:') ? subject : `Re: ${subject}`) },
      threadId: orig.threadId
    }
  }

  return {
    async me() {
      return (await get<{ emailAddress: string }>(`${g}/profile`)).emailAddress
    },
    async search(query, max) {
      const list = await get<{ messages?: { id: string }[] }>(`${g}/messages?q=${encodeURIComponent(query)}&maxResults=${max}`)
      return Promise.all(
        (list.messages ?? []).map(async ({ id }) => {
          const m = await get<{ id: string; threadId?: string; snippet: string; payload: GmailPart }>(
            `${g}/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`
          )
          return {
            id: m.id,
            from: headerOf(m.payload, 'From'),
            to: headerOf(m.payload, 'To'),
            date: headerOf(m.payload, 'Date'),
            subject: headerOf(m.payload, 'Subject'),
            snippet: m.snippet ?? '',
            ...(m.threadId ? { threadId: m.threadId } : {})
          }
        })
      )
    },
    async read(id) {
      const m = await get<{ id: string; threadId: string; snippet: string; payload: GmailPart }>(`${g}/messages/${encodeURIComponent(id)}?format=full`)
      return {
        id: m.id,
        threadId: m.threadId,
        from: headerOf(m.payload, 'From'),
        to: headerOf(m.payload, 'To'),
        date: headerOf(m.payload, 'Date'),
        subject: headerOf(m.payload, 'Subject'),
        snippet: m.snippet ?? '',
        messageId: headerOf(m.payload, 'Message-ID'),
        body: gmailBody(m.payload)
      }
    },
    async thread(threadId, max) {
      const t = await get<{ messages?: { id: string; threadId: string; snippet: string; payload: GmailPart }[] }>(`${g}/threads/${encodeURIComponent(threadId)}?format=full`)
      return (t.messages ?? []).slice(-max).map((m) => ({
        id: m.id,
        threadId: m.threadId,
        from: headerOf(m.payload, 'From'),
        to: headerOf(m.payload, 'To'),
        date: headerOf(m.payload, 'Date'),
        subject: headerOf(m.payload, 'Subject'),
        snippet: m.snippet ?? '',
        messageId: headerOf(m.payload, 'Message-ID'),
        body: gmailBody(m.payload)
      }))
    },
    async draft(m, replyTo) {
      const r = await reply(m, replyTo)
      const d = await post<{ id: string }>(`${g}/drafts`, { message: { raw: raw(r.msg), ...(r.threadId ? { threadId: r.threadId } : {}) } })
      return { id: d.id }
    },
    async send(m, replyTo) {
      const r = await reply(m, replyTo)
      const s = await post<{ id: string }>(`${g}/messages/send`, { raw: raw(r.msg), ...(r.threadId ? { threadId: r.threadId } : {}) })
      return { id: s.id }
    },
    async events(from, to, query, max) {
      const u = `${c}/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=${max}&timeMin=${encodeURIComponent(from)}&timeMax=${encodeURIComponent(to)}${query ? `&q=${encodeURIComponent(query)}` : ''}`
      const r = await get<{ items?: Record<string, any>[] }>(u)
      return (r.items ?? []).map((e) => ({
        id: e.id,
        title: e.summary ?? '(no title)',
        start: e.start?.dateTime ?? e.start?.date ?? '',
        end: e.end?.dateTime ?? e.end?.date ?? '',
        location: e.location ?? '',
        organizer: e.organizer?.email ?? '',
        attendees: (e.attendees ?? []).map((a: { email: string }) => a.email),
        response: (e.attendees ?? []).find((a: { self?: boolean }) => a.self)?.responseStatus ?? ''
      }))
    },
    async busy(from, to) {
      const r = await post<{ calendars?: { primary?: { busy?: { start: string; end: string }[] } } }>(`${c}/freeBusy`, { timeMin: from, timeMax: to, items: [{ id: 'primary' }] })
      return r.calendars?.primary?.busy ?? []
    },
    async createEvent(e) {
      const r = await post<{ id: string; htmlLink: string }>(`${c}/calendars/primary/events?sendUpdates=all`, {
        summary: e.title,
        description: e.description,
        location: e.location,
        start: { dateTime: e.start },
        end: { dateTime: e.end },
        attendees: e.attendees.map((email) => ({ email }))
      })
      return { id: r.id, link: r.htmlLink ?? '' }
    },
    async event(eventId) {
      const e = await get<Record<string, any>>(`${c}/calendars/primary/events/${encodeURIComponent(eventId)}`)
      return {
        id: e.id,
        title: e.summary ?? '(no title)',
        start: e.start?.dateTime ?? e.start?.date ?? '',
        end: e.end?.dateTime ?? e.end?.date ?? '',
        location: e.location ?? '',
        organizer: e.organizer?.email ?? '',
        attendees: (e.attendees ?? []).map((a: { email: string }) => a.email),
        response: (e.attendees ?? []).find((a: { self?: boolean }) => a.self)?.responseStatus ?? '',
        organizerIsMe: e.organizer?.self === true || (!e.organizer && e.creator?.self === true)
      }
    },
    async deleteEvent(eventId, comment) {
      const e = await this.event(eventId)
      if (!e.organizerIsMe) {
        await this.respond(eventId, 'decline', comment)
        return 'declined'
      }
      await call(fetchFn, token, `${c}/calendars/primary/events/${encodeURIComponent(eventId)}?sendUpdates=all`, { method: 'DELETE' })
      return 'cancelled'
    },
    async respond(eventId, answer, comment) {
      const ev = await get<{ attendees?: { email: string; self?: boolean; responseStatus?: string; comment?: string }[] }>(`${c}/calendars/primary/events/${encodeURIComponent(eventId)}`)
      const status = answer === 'accept' ? 'accepted' : answer === 'decline' ? 'declined' : 'tentative'
      const attendees = (ev.attendees ?? []).map((a) => (a.self ? { ...a, responseStatus: status, ...(comment ? { comment } : {}) } : a))
      if (!attendees.some((a) => a.self)) throw new Error('You aren’t invited to that event.')
      await post(`${c}/calendars/primary/events/${encodeURIComponent(eventId)}?sendUpdates=all`, { attendees }, 'PATCH')
    }
  }
}

// ——— Microsoft Graph ———

const addresses = (list: { emailAddress?: { address?: string; name?: string } }[] | undefined): string =>
  (list ?? []).map((r) => r.emailAddress?.address ?? '').filter(Boolean).join(', ')

/** Graph wants UTC times without an offset, with the time zone said separately. */
export function graphTime(iso: string): { dateTime: string; timeZone: string } {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) throw new Error(`"${iso}" isn’t a date and time.`)
  return { dateTime: d.toISOString().replace(/Z$/, ''), timeZone: 'UTC' }
}

export function microsoftClient(fetchFn: Fetch, token: () => Promise<string>, base = 'https://graph.microsoft.com/v1.0'): MailClient {
  const get = <T>(url: string, headers: Record<string, string> = {}): Promise<T> => call<T>(fetchFn, token, url, { headers })
  const post = <T>(url: string, body: unknown): Promise<T> => call<T>(fetchFn, token, url, { method: 'POST', body: JSON.stringify(body) })
  const message = (m: OutgoingMail): Record<string, unknown> => ({
    subject: m.subject,
    body: { contentType: 'Text', content: m.body },
    toRecipients: m.to.map((address) => ({ emailAddress: { address } })),
    ccRecipients: m.cc.map((address) => ({ emailAddress: { address } }))
  })
  const SELECT = 'id,conversationId,from,toRecipients,receivedDateTime,subject,bodyPreview'
  const summary = (r: Record<string, any>): MessageSummary => ({
    id: r.id,
    from: r.from?.emailAddress?.address ?? '',
    to: addresses(r.toRecipients),
    date: r.receivedDateTime ?? '',
    subject: r.subject ?? '',
    snippet: r.bodyPreview ?? '',
    ...(r.conversationId ? { threadId: r.conversationId } : {})
  })
  const full = (r: Record<string, any>): FullMessage => {
    const body = r.body?.contentType === 'html' ? htmlToText(r.body?.content ?? '') : String(r.body?.content ?? '').trim()
    return { ...summary(r), body, messageId: r.internetMessageId ?? '', threadId: r.conversationId }
  }

  return {
    async me() {
      const r = await get<{ mail?: string; userPrincipalName?: string }>(`${base}/me?$select=mail,userPrincipalName`)
      return r.mail ?? r.userPrincipalName ?? ''
    },
    async search(query, max) {
      const url = query.trim()
        ? `${base}/me/messages?$search=${encodeURIComponent(`"${query.replace(/"/g, '')}"`)}&$top=${max}&$select=${SELECT}`
        : `${base}/me/messages?$orderby=receivedDateTime desc&$top=${max}&$select=${SELECT}`
      const r = await get<{ value?: Record<string, any>[] }>(url, query.trim() ? { ConsistencyLevel: 'eventual' } : {})
      return (r.value ?? []).map(summary)
    },
    async read(id) {
      const r = await get<Record<string, any>>(`${base}/me/messages/${encodeURIComponent(id)}?$select=${SELECT},body,internetMessageId`, {
        Prefer: 'outlook.body-content-type="text"'
      })
      return full(r)
    },
    async thread(threadId, max) {
      const filter = encodeURIComponent(`conversationId eq '${threadId.replace(/'/g, "''")}'`)
      const r = await get<{ value?: Record<string, any>[] }>(`${base}/me/messages?$filter=${filter}&$top=${max}&$select=${SELECT},body,internetMessageId`, {
        Prefer: 'outlook.body-content-type="text"'
      })
      return (r.value ?? []).map(full).sort((a, b) => a.date.localeCompare(b.date))
    },
    async draft(m, replyTo) {
      if (replyTo) {
        const d = await post<{ id: string }>(`${base}/me/messages/${encodeURIComponent(replyTo)}/createReply`, { message: { toRecipients: message(m).toRecipients }, comment: m.body })
        return { id: d.id }
      }
      const d = await post<{ id: string }>(`${base}/me/messages`, message(m))
      return { id: d.id }
    },
    async send(m, replyTo) {
      if (replyTo) await post(`${base}/me/messages/${encodeURIComponent(replyTo)}/reply`, { message: { toRecipients: message(m).toRecipients }, comment: m.body })
      else await post(`${base}/me/sendMail`, { message: message(m), saveToSentItems: true })
      return { id: replyTo ?? 'sent' }
    },
    async events(from, to, query, max) {
      const r = await get<{ value?: Record<string, any>[] }>(
        `${base}/me/calendarView?startDateTime=${encodeURIComponent(from)}&endDateTime=${encodeURIComponent(to)}&$top=${max}&$orderby=start/dateTime&$select=id,subject,start,end,location,organizer,attendees,responseStatus`,
        { Prefer: 'outlook.timezone="UTC"' }
      )
      const q = query.trim().toLowerCase()
      return (r.value ?? [])
        .map((e) => ({
          id: e.id,
          title: e.subject ?? '(no title)',
          start: e.start?.dateTime ? `${e.start.dateTime}Z` : '',
          end: e.end?.dateTime ? `${e.end.dateTime}Z` : '',
          location: e.location?.displayName ?? '',
          organizer: e.organizer?.emailAddress?.address ?? '',
          attendees: (e.attendees ?? []).map((a: { emailAddress?: { address?: string } }) => a.emailAddress?.address ?? '').filter(Boolean),
          response: e.responseStatus?.response ?? ''
        }))
        .filter((e) => !q || e.title.toLowerCase().includes(q) || e.location.toLowerCase().includes(q))
    },
    async busy(from, to) {
      const me = await this.me()
      const r = await post<{ value?: { scheduleItems?: { status: string; start: { dateTime: string }; end: { dateTime: string } }[] }[] }>(`${base}/me/calendar/getSchedule`, {
        schedules: [me],
        startTime: graphTime(from),
        endTime: graphTime(to),
        availabilityViewInterval: 30
      })
      return (r.value?.[0]?.scheduleItems ?? []).filter((i) => i.status !== 'free').map((i) => ({ start: `${i.start.dateTime}Z`, end: `${i.end.dateTime}Z` }))
    },
    async createEvent(e) {
      const r = await post<{ id: string; webLink?: string }>(`${base}/me/events`, {
        subject: e.title,
        body: { contentType: 'Text', content: e.description },
        start: graphTime(e.start),
        end: graphTime(e.end),
        location: { displayName: e.location },
        attendees: e.attendees.map((address) => ({ emailAddress: { address }, type: 'required' }))
      })
      return { id: r.id, link: r.webLink ?? '' }
    },
    async event(eventId) {
      const e = await get<Record<string, any>>(`${base}/me/events/${encodeURIComponent(eventId)}?$select=id,subject,start,end,location,organizer,attendees,responseStatus,isOrganizer`, {
        Prefer: 'outlook.timezone="UTC"'
      })
      return {
        id: e.id,
        title: e.subject ?? '(no title)',
        start: e.start?.dateTime ? `${e.start.dateTime}Z` : '',
        end: e.end?.dateTime ? `${e.end.dateTime}Z` : '',
        location: e.location?.displayName ?? '',
        organizer: e.organizer?.emailAddress?.address ?? '',
        attendees: (e.attendees ?? []).map((a: { emailAddress?: { address?: string } }) => a.emailAddress?.address ?? '').filter(Boolean),
        response: e.responseStatus?.response ?? '',
        organizerIsMe: e.isOrganizer === true
      }
    },
    async deleteEvent(eventId, comment) {
      const e = await this.event(eventId)
      if (!e.organizerIsMe) {
        await this.respond(eventId, 'decline', comment)
        return 'declined'
      }
      // Cancelling tells the people invited; an event with nobody else is just deleted.
      if (e.attendees.length) await post(`${base}/me/events/${encodeURIComponent(eventId)}/cancel`, { comment })
      else await call(fetchFn, token, `${base}/me/events/${encodeURIComponent(eventId)}`, { method: 'DELETE' })
      return 'cancelled'
    },
    async respond(eventId, answer, comment) {
      const verb = answer === 'accept' ? 'accept' : answer === 'decline' ? 'decline' : 'tentativelyAccept'
      await post(`${base}/me/events/${encodeURIComponent(eventId)}/${verb}`, { comment, sendResponse: true })
    }
  }
}
