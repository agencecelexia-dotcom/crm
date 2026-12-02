import { describe, expect, it } from 'vitest'
import { emailRelance, TEXTES_RELANCE, type TypeRelance } from '../../supabase/functions/_relance-inscription'

const base = { prenom: 'Sam', nom: 'Durand', societe: 'Atelier', taux: 15, jeton: 'a'.repeat(64) }

describe('emails de relance inscription et signature', () => {
  it.each((['formulaire', 'signature'] as TypeRelance[]).flatMap((type) => [1, 2, 3, 4].map((etape) => ({ type, etape }))))(
    '$type, email $etape : lien correct et sortie possible', ({ type, etape }) => {
      const m = emailRelance({ ...base, type, etape })
      expect(m.lien).toBe(`https://crm-ci7k.vercel.app/${type === 'formulaire' ? 'rejoindre' : 'artisan'}/${base.jeton}`)
      expect(m.subject).toBe(TEXTES_RELANCE[type][etape - 1].sujet)
      expect(m.subject).not.toMatch(/[\r\n]/)
      expect(m.html).toContain('Bonjour Sam Durand,')
      expect(m.html).toContain('STOP')
      expect(m.html.length).toBeLessThan(50_000) // limite du scénario n8n
    })
  it('échappe les champs saisis', () => {
    const m = emailRelance({ ...base, type: 'formulaire', etape: 1, prenom: '<img src=x>' })
    expect(m.html).not.toContain('<img src=x>')
  })
  it('refuse une étape ou un lien invalide', () => {
    expect(() => emailRelance({ ...base, type: 'signature', etape: 5 })).toThrow()
    expect(() => emailRelance({ ...base, type: 'signature', etape: 1, jeton: '../x?y' })).toThrow()
  })
})
