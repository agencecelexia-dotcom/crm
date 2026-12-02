import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from '@/components/ui/alert-dialog'
import { formatDateHeure } from '@/lib/format'
import { emailRelance, TEXTES_RELANCE, type TypeRelance } from '../../../supabase/functions/_relance-inscription'

// La file de la séquence « formulaire pas rempli / contrat pas signé » (0202) :
// qui y est, où il en est, l'arrêt par personne et l'aperçu des emails.

interface Sequence {
  id: string; type: TypeRelance; email: string; prenom: string; nom: string; societe: string
  etape: number; prochain_at: string; etat: 'active' | 'terminee' | 'arretee'; motif: string | null
  sequences_relance_envois: { etape: number; etat: string }[]
}

const TYPE: Record<TypeRelance, string> = { formulaire: 'Formulaire pas rempli', signature: 'Contrat pas signé' }
const MOTIF: Record<string, string> = {
  formulaire_rempli: 'Formulaire rempli', contrat_signe: 'Contrat signé', chantier_attribue: 'Chantier attribué',
  artisan_exclu: 'Artisan écarté', quatre_envois: '4 emails envoyés', arret_manuel: 'Arrêtée à la main',
}
const qui = (s: Sequence) => [s.prenom, s.nom].filter(Boolean).join(' ') || s.societe || s.email

export function SequencesRelance({ active }: { active: boolean }) {
  const client = useQueryClient()
  const [aArreter, setAArreter] = useState<Sequence | null>(null)
  const [apercu, setApercu] = useState('formulaire-1')
  const [ouvert, setOuvert] = useState(false)
  const file = useQuery({
    queryKey: ['sequences-relance'],
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('sequences_relance')
        .select('id,type,email,prenom,nom,societe,etape,prochain_at,etat,motif,sequences_relance_envois(etape,etat)')
        .order('prochain_at').limit(500)
      if (error) throw error
      return (data ?? []) as unknown as Sequence[]
    },
  })
  const arreter = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc('arreter_sequence_relance', { p_id: id })
      if (error) throw error
    },
    onSuccess: () => toast.success('Relances arrêtées pour cette personne'),
    onError: () => toast.error('Arrêt non confirmé. Vérifiez la liste avant de réessayer.'),
    onSettled: () => client.invalidateQueries({ queryKey: ['sequences-relance'] }),
  })
  const lignes = file.data ?? []
  const enCours = lignes.filter((s) => s.etat === 'active')
  const finies = lignes.filter((s) => s.etat !== 'active')
  const [type, etape] = apercu.split('-') as [TypeRelance, string]
  const mail = emailRelance({ type, etape: Number(etape), prenom: 'Camille', nom: 'Exemple', societe: 'Entreprise Exemple', taux: 15, jeton: '0'.repeat(64) }, window.location.origin)

  const ligne = (s: Sequence) => {
    const incertains = s.sequences_relance_envois.filter((e) => e.etat === 'incertain').length
    return <li key={s.id} data-sequence={s.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-medium">{qui(s)}</span><Badge variant="secondary">{TYPE[s.type]}</Badge></div>
        <p className="break-all text-xs text-muted-foreground">{[s.societe, s.email].filter(Boolean).join(' · ')}</p>
        <p className="text-xs text-muted-foreground">{s.etape} / 4 envoyés · {s.etat !== 'active' ? MOTIF[s.motif ?? ''] ?? 'Terminée'
          : !active ? 'En attente : automatisation éteinte'
            : new Date(s.prochain_at) <= new Date() ? 'Au prochain créneau du soir' : `Prochain : ${formatDateHeure(s.prochain_at)}`}
          {incertains > 0 && ` · ${incertains} envoi à vérifier dans Gmail`}</p>
      </div>
      {s.etat === 'active' && <Button variant="outline" size="sm" className="shrink-0 self-start sm:self-center" disabled={arreter.isPending} onClick={() => setAArreter(s)}>Arrêter</Button>}
    </li>
  }

  return <details className="rounded-xl border bg-card p-4 sm:p-5" onToggle={(e) => setOuvert(e.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold">Séquence inscription et signature{file.data && ` (${enCours.length} en file)`}</summary>
    {file.isError ? <p role="alert" className="mt-3 text-sm text-destructive">File indisponible.<button className="ml-2 underline" onClick={() => void file.refetch()}>Réessayer</button></p>
      : file.isPending ? <div role="status" className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Lecture de la file…</div>
        : <>
          {enCours.length ? <ul className="mt-2 divide-y">{enCours.map(ligne)}</ul> : <p className="mt-3 text-sm text-muted-foreground">Personne dans la file.</p>}
          {finies.length > 0 && <details className="mt-3"><summary className="cursor-pointer text-sm font-medium">Terminées ou arrêtées ({finies.length})</summary><ul className="divide-y">{finies.map(ligne)}</ul></details>}
        </>}
    {ouvert && <div className="mt-5 space-y-2 border-t pt-4">
      <label htmlFor="apercu-relance" className="text-sm font-medium">Aperçu des emails (nom et lien fictifs)</label>
      <select id="apercu-relance" value={apercu} onChange={(e) => setApercu(e.target.value)} className="h-11 w-full rounded-lg border bg-background px-3 text-sm">
        {(Object.keys(TEXTES_RELANCE) as TypeRelance[]).flatMap((t) => TEXTES_RELANCE[t].map((x, i) => <option key={`${t}-${i}`} value={`${t}-${i + 1}`}>{TYPE[t]} · email {i + 1} : {x.sujet}</option>))}
      </select>
      <p className="text-sm">Objet : <b>{mail.subject}</b></p>
      <iframe title="Aperçu de l’email de relance" sandbox="" srcDoc={mail.html} className="h-[620px] w-full rounded-lg border bg-white" />
    </div>}
    <AlertDialog open={!!aArreter} onOpenChange={(o) => { if (!o) setAArreter(null) }}><AlertDialogContent>
      <AlertDialogHeader><AlertDialogTitle>Arrêter les relances ?</AlertDialogTitle><AlertDialogDescription>{aArreter && `${qui(aArreter)} (${aArreter.email}) ne recevra plus d’email de cette séquence. Cet arrêt est définitif.`}</AlertDialogDescription></AlertDialogHeader>
      <AlertDialogFooter><AlertDialogCancel>Annuler</AlertDialogCancel><AlertDialogAction onClick={() => { if (aArreter) arreter.mutate(aArreter.id) }}>Arrêter les relances</AlertDialogAction></AlertDialogFooter>
    </AlertDialogContent></AlertDialog>
  </details>
}
