-- Séquence de relance inscription / signature (0202). PostgreSQL LOCAL jetable ; tout est annulé.
begin;
do $audit$
declare
  u uuid := gen_random_uuid(); l public.liens_inscription_artisan; r json; j jsonb;
  v_inv uuid := gen_random_uuid(); v_art uuid; v_seq uuid; v_envoi uuid; s public.sequences_relance;
  n integer;
begin
  -- 1. Éteinte à l'installation.
  assert not public.automatisation_active('auto_sequence_inscription'), 'séquence active à l’installation';

  -- 2. Créneau 18 h – 20 h, Europe/Paris (hiver et été).
  assert public.creneau_relance('2026-12-07 07:00+01') = '2026-12-07 18:00+01', 'avant 18 h : attendre 18 h';
  assert public.creneau_relance('2026-12-07 19:00+01') = '2026-12-07 19:00+01', 'dans le créneau : tout de suite';
  assert public.creneau_relance('2026-12-07 20:00+01') = '2026-12-08 18:00+01', 'à 20 h : lendemain';
  assert public.creneau_relance('2026-07-07 21:00+02') = '2026-07-08 18:00+02', 'été : lendemain 18 h';
  assert public.soir_suivant_relance('2026-12-07 19:59+01') = '2026-12-08 18:00+01', 'un par soir';
  assert public.soir_suivant_relance('2027-03-27 19:00+01') = '2027-03-28 18:00+02', 'changement d’heure';

  update public.app_settings set valeur = (now() - interval '10 days')::text where cle = 'sequence_inscription_depuis';
  insert into auth.users(id) values (u);
  insert into public.membres(user_id, role, nom, actif) values (u, 'fondateur', 'Fondateur fictif', true);

  -- 3. Seules les invitations postérieures à l'installation entrent seules.
  insert into public.invitations_artisans(id, created_by, email, societe, taux, etat, envoye_at) values
    (v_inv, u, 'invite@relance.test', 'Société Invitée Fictive', 15, 'confirme', now() - interval '3 days'),
    (gen_random_uuid(), u, 'ancien@relance.test', 'Ancienne Fictive', 15, 'confirme', now() - interval '30 days');
  perform public.synchroniser_sequences_relance();
  select * into s from public.sequences_relance where email = 'invite@relance.test';
  assert s.type = 'formulaire' and s.etape = 0, 'invitation récente absente de la file';
  assert s.prochain_at = public.creneau_relance(s.depart_at + interval '12 hours'), 'premier envoi mal daté';
  assert not exists(select 1 from public.sequences_relance where email = 'ancien@relance.test'), 'arriéré ajouté tout seul';

  -- 4. Formulaire rempli : la séquence s'arrête, celle de signature prend le relais.
  select * into l from public.liens_inscription_artisan where canal = 'email' and taux = 15;
  r := public.inscrire_artisan(jsonb_build_object('nom', 'Invité', 'societe', 'Société Invitée Fictive',
    'email', 'invite@relance.test', 'telephone', '0600000001', 'invitation_token', l.token));
  v_art := (r->>'id')::uuid;
  perform public.synchroniser_sequences_relance();
  assert (select motif from public.sequences_relance where id = s.id) = 'formulaire_rempli', 'formulaire rempli non détecté';
  select id into v_seq from public.sequences_relance where type = 'signature' and email = 'invite@relance.test';
  assert v_seq is not null, 'séquence signature absente';

  -- 5. Une fiche créée par l'agence n'entre pas seule.
  insert into public.artisans(nom, email, source) values ('Agence', 'agence@relance.test', null) returning id into v_art;
  perform public.ensure_engagement_contrat(v_art);
  perform public.synchroniser_sequences_relance();
  assert not exists(select 1 from public.sequences_relance where email = 'agence@relance.test'), 'fiche agence ajoutée seule';

  update public.sequences_relance set prochain_at = now() - interval '1 minute' where id = v_seq;
  -- 6. Éteinte : rien n'est réservé.
  assert public.reserver_envois_relance(10) = '[]'::jsonb, 'réservation interrupteur éteint';

  update public.app_settings set valeur = 'on' where cle = 'auto_sequence_inscription';
  -- Le créneau est vérifié en 2. Ici on le force, pour un résultat identique à
  -- toute heure (annulé avec le reste de la transaction).
  create or replace function public.creneau_relance(p timestamptz)
  returns timestamptz language sql stable as 'select p + interval ''1 hour''';
  assert public.reserver_envois_relance(10) = '[]'::jsonb, 'envoi hors créneau';
  create or replace function public.creneau_relance(p timestamptz)
  returns timestamptz language sql stable as 'select p';
  j := public.reserver_envois_relance(10);
  assert jsonb_array_length(j) = 1 and j->0->>'email' = 'invite@relance.test', 'réservation attendue';
  v_envoi := (j->0->>'id')::uuid;
  assert public.reserver_envois_relance(10) = '[]'::jsonb, 'double réservation';
  assert public.prendre_envoi_relance(v_envoi), 'prise refusée';
  assert not public.prendre_envoi_relance(v_envoi), 'double prise';

  -- 7. Confirmation : une seule avancée, prochain envoi le lendemain à 18 h.
  assert public.confirmer_envoi_relance(v_envoi, 'gmail-fictif'), 'confirmation refusée';
  assert not public.confirmer_envoi_relance(v_envoi, 'gmail-fictif'), 'double confirmation';
  select * into s from public.sequences_relance where id = v_seq;
  assert s.etape = 1 and s.prochain_at = public.soir_suivant_relance(now()), 'avancée incorrecte';

  -- 8. Échec après prise : jamais rejoué. Avant prise : réessai possible.
  insert into public.sequences_relance_envois(sequence_id, etape) values (v_seq, 2) returning id into v_envoi;
  perform public.echec_envoi_relance(v_envoi);
  assert not exists(select 1 from public.sequences_relance_envois where id = v_envoi), 'réservation non libérée';
  insert into public.sequences_relance_envois(sequence_id, etape, etat, pris_at)
  values (v_seq, 2, 'en_cours', now()) returning id into v_envoi;
  perform public.echec_envoi_relance(v_envoi);
  assert (select etape from public.sequences_relance where id = v_seq) = 2, 'envoi incertain rejoué';

  -- 9. Quatrième envoi : fin.
  perform public.avancer_sequence_relance(v_seq, 4);
  assert (select etat || '/' || motif from public.sequences_relance where id = v_seq) = 'terminee/quatre_envois', 'fin manquée';

  -- 10. Doublon déjà signé (même téléphone) et fiche écartée : sortie.
  insert into public.artisans(nom, email, telephone, source) values ('Doublon', 'doublon@relance.test', '06 00 00 00 02', 'auto:email') returning id into v_art;
  perform public.ensure_engagement_contrat(v_art);
  perform public.synchroniser_sequences_relance();
  select id into v_seq from public.sequences_relance where email = 'doublon@relance.test';
  assert v_seq is not null, 'inscrit non signé absent';
  insert into public.artisans(nom, email, telephone, contrat_externe) values ('Signé', 'autre@relance.test', '+33600000002', true);
  perform public.synchroniser_sequences_relance();
  assert (select motif from public.sequences_relance where id = v_seq) = 'contrat_signe', 'doublon signé relancé';

  -- 11. Chacun son droit : arrêt réservé au fondateur, aucune écriture directe.
  insert into public.sequences_relance(type, email, taux, depart_at, prochain_at)
  values ('formulaire', 'stop@relance.test', 15, now(), now()) returning id into v_seq;
  perform set_config('request.jwt.claim.sub', u::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  execute 'set local role authenticated';
  select count(*) into n from public.sequences_relance;
  assert n > 0, 'file illisible par le fondateur';
  begin
    perform public.reserver_envois_relance(10);
    raise exception 'AUDIT: réservation ouverte au navigateur';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.sequences_relance set etape = 0 where id = v_seq;
    raise exception 'AUDIT: écriture directe';
  exception when insufficient_privilege then null;
  end;
  perform public.arreter_sequence_relance(v_seq);
  assert (select motif from public.sequences_relance where id = v_seq) = 'arret_manuel', 'arrêt manuel absent';
  perform public.regler_automatisation('auto_sequence_inscription', 'off', 'on');
  execute 'reset role';
  assert not public.automatisation_active('auto_sequence_inscription'), 'interrupteur sans effet';
end
$audit$;
rollback;
