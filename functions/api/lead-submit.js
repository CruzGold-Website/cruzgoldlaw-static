/**
 * POST /api/lead-submit — first-party HTML form intake collector (Cloudflare Pages Function).
 *
 * Captures the submitter's edge IP (CF-Connecting-IP), postal ZIP, ISP/ASN, and
 * links the browser's cg_visit_v1 sessionId before forwarding to the CRM's
 * /api/leads/intake endpoint (falling back to cg-lead-proxy if CRM env vars are unset).
 */
import { cleanIp, geoFromCf, isSameSite } from './visit.js';

const FALLBACK_PROXY_URL = 'https://cg-lead-proxy.bilal-17f.workers.dev/submit';
const MAX_BODY_CHARS = 16000;
const SESSION_ID = /^web_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const VALID_SOURCES = [
  'google_ads', 'philadelphia_lsa', 'website', 'voicemail', 'referral',
  'referral_bilal', 'facebook_ads', 'walk_in', 'hackensack', 'houston',
  'philadelphia', 'ewing', 'other',
];

function cleanStr(value, max) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!isSameSite(request)) {
    return new Response(JSON.stringify({ error: 'Forbidden' }), {
      status: 403,
      headers: { 'content-type': 'application/json' },
    });
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY_CHARS) {
    return new Response(JSON.stringify({ error: 'Payload too large' }), {
      status: 413,
      headers: { 'content-type': 'application/json' },
    });
  }

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON' }), {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
  }

  // Honeypot check: silently succeed for bots without forwarding
  if (typeof body?.website === 'string' && body.website.trim() !== '') {
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }

  const firstName = cleanStr(body?.first_name, 120);
  const lastName = cleanStr(body?.last_name, 120);
  const source = cleanStr(body?.source, 40);
  if (!firstName || !lastName || !source || !VALID_SOURCES.includes(source)) {
    return new Response(JSON.stringify({ error: 'Missing required fields' }), {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
  }

  const sessionId = typeof body?.session_id === 'string' && SESSION_ID.test(body.session_id)
    ? body.session_id
    : null;
  const ipAddress = cleanIp(request.headers.get('cf-connecting-ip'));
  const geo = geoFromCf(request.cf);

  if (env.CRM_API_URL && env.LEAD_WEBHOOK_KEY) {
    const crmUrl = env.CRM_API_URL.replace(/\/+$/, '') + '/api/leads/intake';
    const crmPayload = {
      first_name: firstName,
      last_name: lastName,
      ...(cleanStr(body.email, 200) ? { email: cleanStr(body.email, 200) } : {}),
      ...(cleanStr(body.phone, 40) ? { phone: cleanStr(body.phone, 40) } : {}),
      ...(cleanStr(body.message, 4000) ? { message: cleanStr(body.message, 4000) } : {}),
      source,
      ...(sessionId ? { session_id: sessionId } : {}),
      ...(ipAddress ? { ip_address: ipAddress } : {}),
      ...(geo ? { geo } : {}),
    };

    try {
      const upstream = await fetch(crmUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': env.LEAD_WEBHOOK_KEY,
        },
        body: JSON.stringify(crmPayload),
      });
      const textBody = await upstream.text();
      return new Response(textBody || JSON.stringify({ ok: upstream.ok }), {
        status: upstream.status,
        headers: { 'content-type': 'application/json' },
      });
    } catch (err) {
      console.error('[lead-submit] Direct CRM intake failed, falling back to proxy:', err && err.message);
    }
  }

  // Fallback to legacy proxy worker if CRM_API_URL is unset or unreachable
  const fallbackRes = await fetch(FALLBACK_PROXY_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      first_name: firstName,
      last_name: lastName,
      ...(cleanStr(body.email, 200) ? { email: cleanStr(body.email, 200) } : {}),
      ...(cleanStr(body.phone, 40) ? { phone: cleanStr(body.phone, 40) } : {}),
      ...(cleanStr(body.message, 4000) ? { message: cleanStr(body.message, 4000) } : {}),
      source,
      website: '',
    }),
  });
  const fbText = await fallbackRes.text();
  return new Response(fbText || JSON.stringify({ ok: fallbackRes.ok }), {
    status: fallbackRes.status,
    headers: { 'content-type': 'application/json' },
  });
}
