import { lienInscription } from './_invitation-artisan.ts'

// Les 8 emails de la séquence « formulaire pas rempli / contrat pas signé ».
// Même fichier pour l'envoi (edge function) et l'aperçu dans le CRM.

export type TypeRelance = 'formulaire' | 'signature'

export type RelanceInscription = {
  type: TypeRelance
  etape: number
  prenom: string
  nom: string
  societe: string
  taux: number | null
  /** Jeton du lien d'inscription (formulaire) ou de l'espace artisan (signature). */
  jeton: string
}

type Texte = { sujet: string; apercu: string; surtitre: string; titre: string; paragraphes: string[] }

export const TEXTES_RELANCE: Record<TypeRelance, [Texte, Texte, Texte, Texte]> = {
  formulaire: [
    {
      sujet: 'Votre inscription Celexia vous attend',
      apercu: 'Quelques informations sur votre entreprise suffisent.',
      surtitre: 'VOTRE INSCRIPTION',
      titre: 'Il ne manque que votre inscription.',
      paragraphes: [
        'Nous vous avons invité à rejoindre le réseau d’entreprises du bâtiment Celexia, mais votre formulaire n’est pas encore rempli.',
        'Présentez votre entreprise, vos métiers et votre zone d’intervention pour que nous puissions vous proposer des projets adaptés.',
      ],
    },
    {
      sujet: 'Quels chantiers recherchez-vous ?',
      apercu: 'Dites-nous vos métiers et votre zone d’intervention.',
      surtitre: 'VOS CHANTIERS',
      titre: 'Dites-nous où vous intervenez.',
      paragraphes: [
        'Sans votre fiche, nous ne savons pas quels projets vous correspondent.',
        'Vos métiers et votre zone d’intervention nous permettent de penser à vous quand un projet se présente près de chez vous.',
      ],
    },
    {
      sujet: 'Une question sur votre inscription ?',
      apercu: 'Répondez à cet email, nous vous répondrons.',
      surtitre: 'À VOTRE ÉCOUTE',
      titre: 'Quelque chose vous retient\u00a0?',
      paragraphes: [
        'Fonctionnement, taux de commission, contrat : si un point n’est pas clair, répondez simplement à cet email.',
        'Si tout est clair, vous pouvez compléter votre inscription dès maintenant.',
      ],
    },
    {
      sujet: 'Dernier rappel pour votre inscription Celexia',
      apercu: 'Nous ne vous relancerons plus à ce sujet.',
      surtitre: 'DERNIER RAPPEL',
      titre: 'C’est notre dernier rappel.',
      paragraphes: [
        'Nous ne vous enverrons plus de rappel automatique au sujet de votre inscription.',
        'Si vous souhaitez rejoindre le réseau, le bouton ci-dessous vous mène au formulaire.',
      ],
    },
  ],
  signature: [
    {
      sujet: 'Votre contrat Celexia reste à signer',
      apercu: 'Votre fiche est créée, il manque votre signature.',
      surtitre: 'VOTRE CONTRAT',
      titre: 'Il ne manque que votre signature.',
      paragraphes: [
        'Votre fiche artisan est créée, mais votre contrat n’est pas encore signé.',
        'Vous pouvez le lire et le signer en ligne, directement depuis votre espace.',
      ],
    },
    {
      sujet: 'Signez pour ouvrir votre espace artisan',
      apercu: 'Les chantiers et les coordonnées clients s’ouvrent après signature.',
      surtitre: 'VOTRE ESPACE',
      titre: 'La signature ouvre votre espace.',
      paragraphes: [
        'Tant que le contrat n’est pas signé, votre espace n’affiche ni le détail des chantiers ni les coordonnées des clients.',
        'Une fois le contrat signé, vous y retrouvez les chantiers qui vous sont confiés.',
      ],
    },
    {
      sujet: 'Une question sur votre contrat ?',
      apercu: 'Posez-la avant de signer, nous vous répondrons.',
      surtitre: 'À VOTRE ÉCOUTE',
      titre: 'Un point à éclaircir\u00a0?',
      paragraphes: [
        'Commission, engagements, fonctionnement : si un article vous interroge, répondez simplement à cet email avant de signer.',
        'Si tout est clair, la signature se fait depuis votre espace.',
      ],
    },
    {
      sujet: 'Dernier rappel pour votre contrat Celexia',
      apercu: 'Nous ne vous relancerons plus à ce sujet.',
      surtitre: 'DERNIER RAPPEL',
      titre: 'C’est notre dernier rappel.',
      paragraphes: [
        'Nous ne vous enverrons plus de rappel automatique au sujet de votre contrat.',
        'Le bouton ci-dessous mène à votre espace si vous souhaitez le signer.',
      ],
    },
  ],
}

const h = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

export function lienRelance(p: Pick<RelanceInscription, 'type' | 'jeton'>, origin: string) {
  if (p.type === 'formulaire') return lienInscription(origin, p.jeton)
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(p.jeton)) throw new Error('Lien d’espace invalide')
  return `${origin.replace(/\/$/, '')}/artisan/${p.jeton}`
}

export function emailRelance(p: RelanceInscription, origin = 'https://crm-ci7k.vercel.app') {
  const t = TEXTES_RELANCE[p.type]?.[p.etape - 1]
  if (!t) throw new Error('Étape de relance inconnue')
  const lien = lienRelance(p, origin)
  const destinataire = [p.prenom, p.nom].map((s) => s.trim()).filter(Boolean).join(' ')
  const bonjour = destinataire ? `Bonjour ${destinataire},` : p.societe ? `Bonjour à l’équipe ${p.societe},` : 'Bonjour,'
  const bouton = p.type === 'formulaire' ? 'Compléter mon inscription →' : 'Lire et signer mon contrat →'
  const taux = p.type === 'formulaire' && p.taux
    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f3ff;border:1px solid #ddd6fe;border-radius:10px;margin:0 0 24px"><tr><td style="padding:16px 20px;font-size:14px;line-height:1.6;color:#51416b">Votre taux de commission : <b style="color:#5b21b6;font-size:18px">${p.taux} %</b> du montant TTC des devis signés.</td></tr></table>`
    : ''
  const html = `<!doctype html><html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(t.sujet)}</title></head>
<body style="margin:0;padding:0;background:#f4f2f8;color:#20202b;font-family:Arial,Helvetica,sans-serif">
<div style="display:none;max-height:0;overflow:hidden">${h(t.apercu)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f2f8"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #e6e1ef">
<tr><td style="height:6px;background:#7c3aed"></td></tr>
<tr><td style="padding:30px 32px 22px"><img src="${h(origin)}/logo.png" width="190" height="31" alt="Celexia" style="display:block;border:0;max-width:100%;height:auto"></td></tr>
<tr><td style="padding:0 32px 30px">
<p style="margin:0 0 14px;font-size:11px;letter-spacing:2px;font-weight:bold;color:#6d28d9">${h(t.surtitre)}</p>
<h1 style="margin:0 0 24px;font-size:28px;line-height:1.25;font-weight:700">${h(t.titre)}</h1>
<p style="margin:0 0 16px;font-size:16px;line-height:1.65">${h(bonjour)}</p>
${t.paragraphes.map((x) => `<p style="margin:0 0 18px;font-size:15px;line-height:1.7;color:#4b455b">${h(x)}</p>`).join('\n')}
${taux}<table role="presentation" cellspacing="0" cellpadding="0"><tr><td bgcolor="#7c3aed" style="border-radius:8px"><a href="${h(lien)}" style="display:inline-block;padding:16px 24px;border:1px solid #7c3aed;border-radius:8px;color:#fff;font-size:15px;font-weight:bold;text-decoration:none">${bouton}</a></td></tr></table>
<p style="margin:22px 0 0;font-size:14px;line-height:1.7;color:#4b455b">Une question ? Répondez simplement à cet email.<br>À bientôt,<br><b>L’équipe Celexia</b></p>
</td></tr><tr><td style="padding:22px 32px;border-top:1px solid #ece8f2;background:#faf9fc;font-size:11px;line-height:1.7;color:#71697e">Si le bouton ne s’ouvre pas, copiez ce lien dans votre navigateur :<br><a href="${h(lien)}" style="color:#6d28d9;word-break:break-all">${h(lien)}</a><br><br>Vous ne souhaitez plus recevoir ces rappels ? Répondez « STOP » à cet email.<br>Celexia · Mise en relation entre clients et entreprises du bâtiment</td></tr>
</table></td></tr></table></body></html>`
  return { subject: t.sujet, html, lien, bonjour }
}
