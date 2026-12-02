import { createClient } from 'jsr:@supabase/supabase-js@2'
import { emailRelance, type RelanceInscription } from '../_relance-inscription.ts'

// Appelée par la tâche planifiée `sequence_relance_tick` (pg_net), sans JWT.
// Elle n'accepte que la clé partagée RELANCE_INSCRIPTION_CLE (coffre de la base).
// La base décide qui reçoit quoi ; ici on compose et on confie à n8n/Gmail, qui
// vient « prendre » puis « confirmer » chaque envoi via invitation-artisan.

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'methode_invalide' }, 405)
  const cle = Deno.env.get('RELANCE_INSCRIPTION_CLE')
  if (!cle || req.headers.get('x-cle-relance') !== cle) return json({ ok: false }, 403)
  const webhook = Deno.env.get('INSCRIPTION_EMAIL_WEBHOOK_URL')
  const secret = Deno.env.get('INSCRIPTION_EMAIL_WEBHOOK_SECRET')
  if (!webhook || !secret) return json({ ok: false, error: 'service_non_configure' }, 503)
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  const { data, error } = await admin.rpc('reserver_envois_relance', { p_limite: 10 })
  if (error) return json({ ok: false, error: 'reservation_impossible' }, 503)
  let envoyes = 0
  let echecs = 0
  for (const envoi of (data ?? []) as (RelanceInscription & { id: string; email: string })[]) {
    try {
      const email = emailRelance(envoi)
      const reponse = await fetch(webhook, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` }, body: JSON.stringify({ id: envoi.id, email: envoi.email, subject: email.subject, html: email.html }) })
      const accuse = await reponse.json().catch(() => null)
      if (!reponse.ok || accuse?.ok !== true || accuse?.id !== envoi.id) throw new Error('non_confirme')
      envoyes++
    } catch {
      // La base tranche : pas encore pris → nouvel essai ; pris → jamais rejoué.
      await admin.rpc('echec_envoi_relance', { p_id: envoi.id })
      echecs++
    }
  }
  return json({ ok: true, envoyes, echecs })
})
