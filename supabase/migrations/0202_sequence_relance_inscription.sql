-- 0202 — Séquence de relance : formulaire d'inscription pas rempli, contrat pas signé.
--
-- 4 emails au maximum, un par soir, entre 18 h et 20 h (Europe/Paris), 7 j / 7.
-- Le premier au premier créneau situé au moins 12 h après le départ.
--
-- Entrent seuls dans la séquence : les invitations envoyées et les inscriptions
-- par formulaire POSTÉRIEURES à cette migration. L'arriéré est ajouté à la main,
-- jamais automatiquement. Dès qu'un chantier est attribué à l'artisan, la
-- séquence s'arrête : ce cas se traite à part.
--
-- Interrupteur `auto_sequence_inscription`, ÉTEINT à l'installation.

create table public.sequences_relance (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('formulaire', 'signature')),
  email text not null check (email = lower(btrim(email)) and email ~ '^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$'),
  prenom text not null default '', nom text not null default '', societe text not null default '',
  invitation_id uuid references public.invitations_artisans(id) on delete set null,
  artisan_id uuid references public.artisans(id) on delete cascade,
  taux integer check (taux in (10, 15, 20)),
  depart_at timestamptz not null,
  etape integer not null default 0 check (etape between 0 and 4),
  prochain_at timestamptz not null,
  etat text not null default 'active' check (etat in ('active', 'terminee', 'arretee')),
  motif text check (motif in ('formulaire_rempli', 'contrat_signe', 'chantier_attribue',
    'artisan_exclu', 'quatre_envois', 'arret_manuel')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Une seule séquence par adresse et par type, pour toujours : une séquence
  -- finie ou arrêtée ne recommence jamais.
  unique (type, email),
  check (type <> 'formulaire' or taux is not null),
  check (type <> 'signature' or artisan_id is not null)
);

create table public.sequences_relance_envois (
  id uuid primary key default gen_random_uuid(),
  sequence_id uuid not null references public.sequences_relance(id) on delete cascade,
  etape integer not null check (etape between 1 and 4),
  etat text not null default 'reserve' check (etat in ('reserve', 'en_cours', 'confirme', 'incertain')),
  gmail_message_id text,
  created_at timestamptz not null default now(),
  pris_at timestamptz,
  envoye_at timestamptz,
  unique (sequence_id, etape)
);

alter table public.sequences_relance enable row level security;
alter table public.sequences_relance_envois enable row level security;
create policy sequences_relance_lecture on public.sequences_relance
  for select to authenticated using (public.est_fondateur());
create policy sequences_relance_envois_lecture on public.sequences_relance_envois
  for select to authenticated using (public.est_fondateur());
revoke all on public.sequences_relance, public.sequences_relance_envois from anon, authenticated;
grant select on public.sequences_relance, public.sequences_relance_envois to authenticated;
grant all on public.sequences_relance, public.sequences_relance_envois to service_role;

insert into public.app_settings(cle, valeur) values ('auto_sequence_inscription', 'off')
on conflict (cle) do nothing;
insert into public.app_settings(cle, valeur) values ('sequence_inscription_depuis', now()::text)
on conflict (cle) do nothing;

-- ---------- Horaires ----------
create function public.creneau_relance(p timestamptz)
returns timestamptz language sql stable set search_path = public, pg_temp as $$
  select case
    when l::time < time '18:00' then (l::date + time '18:00') at time zone 'Europe/Paris'
    when l::time < time '20:00' then p
    else (l::date + 1 + time '18:00') at time zone 'Europe/Paris'
  end
  from (select p at time zone 'Europe/Paris' as l) x
$$;

create function public.soir_suivant_relance(p timestamptz)
returns timestamptz language sql stable set search_path = public, pg_temp as $$
  select ((p at time zone 'Europe/Paris')::date + 1 + time '18:00') at time zone 'Europe/Paris'
$$;

-- ---------- Reconnaître quelqu'un malgré les fiches en double ----------
create function public.texte_compare_relance(p text)
returns text language sql immutable set search_path = public, pg_temp as $$
  select regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]', '', 'g')
$$;

create function public.fiches_relance(p_email text, p_telephone text, p_societe text)
returns setof public.artisans language sql stable set search_path = public, pg_temp as $$
  select a.* from public.artisans a
   where lower(btrim(coalesce(a.email, ''))) = lower(btrim(p_email))
      or (length(regexp_replace(coalesce(p_telephone, ''), '\D', '', 'g')) >= 9
          and right(regexp_replace(coalesce(a.telephone, ''), '\D', '', 'g'), 9)
            = right(regexp_replace(p_telephone, '\D', '', 'g'), 9))
      or (length(public.texte_compare_relance(p_societe)) >= 5
          and public.texte_compare_relance(a.societe) = public.texte_compare_relance(p_societe))
$$;

create function public.artisan_a_signe_relance(p_email text, p_telephone text, p_societe text)
returns boolean language sql stable set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.fiches_relance(p_email, p_telephone, p_societe) f
     where f.contrat_externe
        or exists (select 1 from public.contrats c where c.artisan_id = f.id and c.statut = 'signe'))
$$;

create function public.a_un_chantier_relance(p_email text)
returns boolean language sql stable set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.affectations af
      join public.artisans a on a.id = af.artisan_id
      join public.projets p on p.id = af.projet_id
     where lower(btrim(coalesce(a.email, ''))) = lower(btrim(p_email))
       and af.retire_at is null and af.statut <> 'perdu' and p.deleted_at is null)
$$;

/** Pourquoi cette séquence n'a plus lieu d'être ; null si elle reste due. */
create function public.motif_fin_relance(s public.sequences_relance)
returns text language plpgsql stable set search_path = public, pg_temp as $$
declare a public.artisans;
begin
  if s.type = 'formulaire' then
    if exists (select 1 from public.fiches_relance(s.email, null, s.societe)) then
      return 'formulaire_rempli';
    end if;
    return null;
  end if;
  select * into a from public.artisans where id = s.artisan_id;
  if a.id is null or a.ecarte_at is not null then return 'artisan_exclu'; end if;
  if a.contrat_externe or public.artisan_a_signe_relance(s.email, a.telephone, a.societe) then
    return 'contrat_signe';
  end if;
  if public.a_un_chantier_relance(s.email) then return 'chantier_attribue'; end if;
  return null;
end $$;

-- ---------- Entrées et sorties ----------
create function public.synchroniser_sequences_relance()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_depuis timestamptz := public.cfg('sequence_inscription_depuis', now()::text)::timestamptz;
begin
  update public.sequences_relance s
     set etat = 'terminee', motif = public.motif_fin_relance(s), updated_at = now()
   where s.etat = 'active' and public.motif_fin_relance(s) is not null;

  insert into public.sequences_relance(type, email, prenom, nom, societe, invitation_id, taux, depart_at, prochain_at)
  select distinct on (lower(btrim(i.email)))
         'formulaire', lower(btrim(i.email)), i.prenom, i.nom, i.societe, i.id, i.taux, i.envoye_at,
         public.creneau_relance(i.envoye_at + interval '12 hours')
    from public.invitations_artisans i
   where i.etat = 'confirme' and i.envoye_at > v_depuis
     and not exists (select 1 from public.fiches_relance(i.email, null, i.societe))
   order by lower(btrim(i.email)), i.envoye_at desc
  on conflict (type, email) do nothing;

  insert into public.sequences_relance(type, email, prenom, nom, societe, artisan_id, depart_at, prochain_at)
  select distinct on (lower(btrim(a.email)))
         'signature', lower(btrim(a.email)), coalesce(a.prenom, ''), coalesce(a.nom, ''), coalesce(a.societe, ''),
         a.id, c.created_at, public.creneau_relance(c.created_at + interval '12 hours')
    from public.artisans a
    join public.contrats c on c.artisan_id = a.id and c.statut <> 'signe'
   where a.created_at > v_depuis and a.source like 'auto:%'
     and a.ecarte_at is null and not a.contrat_externe
     and lower(btrim(coalesce(a.email, ''))) ~ '^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$'
     and not public.artisan_a_signe_relance(a.email, a.telephone, a.societe)
     and not public.a_un_chantier_relance(a.email)
   order by lower(btrim(a.email)), a.created_at desc
  on conflict (type, email) do nothing;
end $$;

create function public.avancer_sequence_relance(p_sequence uuid, p_etape integer)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.sequences_relance
     set etape = p_etape,
         prochain_at = public.soir_suivant_relance(now()),
         etat = case when etat = 'active' and p_etape >= 4 then 'terminee' else etat end,
         motif = case when etat = 'active' and p_etape >= 4 then 'quatre_envois' else motif end,
         updated_at = now()
   where id = p_sequence and etape < p_etape
$$;

-- ---------- Envois ----------
/** Réserve les emails dus maintenant. Rien hors créneau ou interrupteur éteint. */
create function public.reserver_envois_relance(p_limite integer default 10)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v record; v_envoi uuid; v_res jsonb := '[]'::jsonb; v_jeton text;
begin
  if not public.automatisation_active('auto_sequence_inscription')
     or public.creneau_relance(now()) <> now() then
    return v_res;
  end if;
  perform pg_advisory_xact_lock(202, 1);
  -- Jamais pris par n8n : Gmail n'a rien reçu, on peut réessayer.
  delete from public.sequences_relance_envois
   where etat = 'reserve' and created_at < now() - interval '15 minutes';
  -- Pris mais jamais confirmé : Gmail a peut-être envoyé. On ne rejoue pas.
  for v in
    update public.sequences_relance_envois set etat = 'incertain'
     where etat = 'en_cours' and pris_at < now() - interval '15 minutes'
    returning sequence_id, etape
  loop
    perform public.avancer_sequence_relance(v.sequence_id, v.etape);
  end loop;
  perform public.synchroniser_sequences_relance();

  for v in
    select s.* from public.sequences_relance s
     where s.etat = 'active' and s.etape < 4 and s.prochain_at <= now()
       and not exists (select 1 from public.sequences_relance_envois e
                        where e.sequence_id = s.id and e.etape = s.etape + 1)
     order by s.prochain_at, s.created_at
     limit greatest(1, least(coalesce(p_limite, 10), 25))
  loop
    if v.type = 'formulaire' then
      select token into v_jeton from public.liens_inscription_artisan
       where canal = 'email' and taux = v.taux and actif;
    else
      select token into v_jeton from public.artisans where id = v.artisan_id;
    end if;
    continue when v_jeton is null;
    insert into public.sequences_relance_envois(sequence_id, etape)
    values (v.id, v.etape + 1) returning id into v_envoi;
    v_res := v_res || jsonb_build_object('id', v_envoi, 'type', v.type, 'etape', v.etape + 1,
      'email', v.email, 'prenom', v.prenom, 'nom', v.nom, 'societe', v.societe,
      'taux', v.taux, 'jeton', v_jeton);
  end loop;
  return v_res;
end $$;

/** Dernier contrôle juste avant Gmail : signé entre-temps, ou coupé ? */
create function public.prendre_envoi_relance(p_id uuid)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.sequences_relance;
begin
  if not public.automatisation_active('auto_sequence_inscription')
     or public.creneau_relance(now()) <> now() then
    return false;
  end if;
  select q.* into s from public.sequences_relance q
    join public.sequences_relance_envois e on e.sequence_id = q.id
   where e.id = p_id and e.etat = 'reserve'
   for update of q;
  if s.id is null or s.etat <> 'active' or public.motif_fin_relance(s) is not null then
    return false;
  end if;
  update public.sequences_relance_envois set etat = 'en_cours', pris_at = now()
   where id = p_id and etat = 'reserve';
  return found;
end $$;

create function public.confirmer_envoi_relance(p_id uuid, p_message text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare v record;
begin
  update public.sequences_relance_envois
     set etat = 'confirme', gmail_message_id = p_message, envoye_at = now()
   where id = p_id and etat in ('en_cours', 'incertain')
  returning sequence_id, etape into v;
  if not found then return false; end if;
  perform public.avancer_sequence_relance(v.sequence_id, v.etape);
  return true;
end $$;

create function public.echec_envoi_relance(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v record;
begin
  delete from public.sequences_relance_envois where id = p_id and etat = 'reserve';
  if found then return; end if;
  update public.sequences_relance_envois set etat = 'incertain'
   where id = p_id and etat = 'en_cours'
  returning sequence_id, etape into v;
  if found then perform public.avancer_sequence_relance(v.sequence_id, v.etape); end if;
end $$;

create function public.arreter_sequence_relance(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.est_fondateur() then raise exception 'reserve_fondateur' using errcode = '42501'; end if;
  update public.sequences_relance
     set etat = 'arretee', motif = 'arret_manuel', updated_at = now()
   where id = p_id and etat = 'active';
end $$;

-- ---------- Planification ----------
create function public.sequence_relance_tick()
returns void language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_cle text;
begin
  -- La file reste juste même interrupteur éteint : entrées et sorties à jour.
  perform public.synchroniser_sequences_relance();
  if not public.automatisation_active('auto_sequence_inscription')
     or public.creneau_relance(now()) <> now()
     or not exists (select 1 from public.sequences_relance where etat = 'active' and prochain_at <= now()) then
    return;
  end if;
  select decrypted_secret into v_cle from vault.decrypted_secrets where name = 'relance_inscription_cle';
  if v_cle is null then return; end if;
  perform net.http_post(
    url := 'https://oymnthijjbwkatrhqzvi.supabase.co/functions/v1/relance-inscription',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cle-relance', v_cle),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end $$;

revoke all on function public.creneau_relance(timestamptz), public.soir_suivant_relance(timestamptz),
  public.texte_compare_relance(text), public.fiches_relance(text, text, text),
  public.artisan_a_signe_relance(text, text, text), public.a_un_chantier_relance(text),
  public.motif_fin_relance(public.sequences_relance), public.synchroniser_sequences_relance(),
  public.avancer_sequence_relance(uuid, integer), public.reserver_envois_relance(integer),
  public.prendre_envoi_relance(uuid), public.confirmer_envoi_relance(uuid, text),
  public.echec_envoi_relance(uuid), public.arreter_sequence_relance(uuid), public.sequence_relance_tick()
  from public, anon, authenticated;
grant execute on function public.synchroniser_sequences_relance(), public.reserver_envois_relance(integer),
  public.prendre_envoi_relance(uuid), public.confirmer_envoi_relance(uuid, text),
  public.echec_envoi_relance(uuid) to service_role;
grant execute on function public.arreter_sequence_relance(uuid) to authenticated;

-- ---------- Interrupteur pilotable depuis l'écran Automatisations ----------
do $migration$
declare d text; ancien text := '''auto_mail_invitation'',''relances_pause''';
begin
  select pg_get_functiondef('public.regler_automatisation(text,text,text)'::regprocedure) into d;
  if d like '%auto_sequence_inscription%' then return; end if;
  if position(ancien in d) = 0 then raise exception 'Liste des réglages : point d’insertion absent'; end if;
  execute replace(d, ancien, '''auto_mail_invitation'',''auto_sequence_inscription'',''relances_pause''');
end
$migration$;

select cron.schedule('sequence_relance_tick', '*/10 * * * *', 'select public.sequence_relance_tick();');
