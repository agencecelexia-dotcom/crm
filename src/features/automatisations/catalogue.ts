/**
 * Catalogue de TOUTES les automatisations du CRM.
 *
 * Règle : toute automatisation ajoutée au CRM — déclencheur base, tâche
 * planifiée, webhook n8n, envoi d'e-mail — doit avoir son entrée ici. C'est
 * cette liste qui donne le contrôle et, tout aussi important, la visibilité :
 * une automatisation absente de cet écran est une automatisation subie.
 *
 * `cle` correspond à une ligne de `app_settings`, lue en base par
 * `automatisation_active()` (migration 0107). L'interrupteur coupe donc
 * réellement l'automatisation — il n'est pas décoratif.
 */

export type FamilleAutomatisation =
  | 'planifie'
  | 'notif_interne'
  | 'mail_externe'
  | 'relance'

export interface FamilleInfo {
  titre: string
  description: string
  couleur: string
}

export const FAMILLES: Record<FamilleAutomatisation, FamilleInfo> = {
  relance: {
    titre: 'Relances',
    description: 'Emails et alertes déclenchés par l’inaction sur un chantier.',
    couleur: '#8B5CF6',
  },
  planifie: {
    titre: 'Tâches planifiées',
    description: 'Traitements récurrents exécutés par la base à heure fixe.',
    couleur: '#0F766E',
  },
  notif_interne: {
    titre: 'Notifications internes',
    description: 'Ce que l’agence reçoit quand un événement survient.',
    couleur: '#3B82F6',
  },
  mail_externe: {
    titre: 'E-mails externes',
    description: 'Ce qui part vers un artisan ou un client.',
    couleur: '#F59E0B',
  },
}

export interface Automatisation {
  cle: string
  famille: FamilleAutomatisation
  titre: string
  /** Ce que ça fait, en clair. Pas de jargon technique. */
  description: string
  /** Ce qui la déclenche, pour situer le moment. */
  declencheur: string

}

export const AUTOMATISATIONS: Automatisation[] = [
  // ---- Relances ------------------------------------------------------
  {
    cle: 'auto_contrat',
    famille: 'relance',
    titre: 'Relance contrat non signé',
    description: 'Relance l’artisan tant qu’il n’a pas signé son contrat, puis alerte l’agence.',
    declencheur: 'Contrat envoyé et non signé au bout du délai réglé',
  },
  {
    cle: 'auto_inaction',
    famille: 'relance',
    titre: 'Relance chantier sans nouvelle',
    description: 'Relance l’artisan qui n’a pas donné suite sur un chantier attribué.',
    declencheur: 'Aucun suivi enregistré depuis le délai réglé',
  },
  {
    cle: 'auto_post_rdv',
    famille: 'relance',
    titre: 'Relance après rendez-vous',
    description: 'Demande à l’artisan le compte rendu de sa visite et le devis.',
    declencheur: 'Rendez-vous passé sans devis déposé',
  },
  {
    cle: 'auto_orphelin',
    famille: 'relance',
    titre: 'Digest des leads non attribués',
    description: 'Récapitulatif des chantiers qui n’ont encore été confiés à personne.',
    declencheur: 'Chaque passage des relances',
  },

  // ---- Tâches planifiées ---------------------------------------------
  {
    cle: 'auto_taches',
    famille: 'planifie',
    titre: 'Rafraîchissement des tâches',
    description: 'Recalcule la liste des tâches du jour et leurs échéances.',
    declencheur: 'Toutes les 30 minutes',
  },
  {
    cle: 'auto_rappels',
    famille: 'planifie',
    titre: 'Envoi des rappels programmés',
    description: 'Envoie les rappels dont l’heure est arrivée.',
    declencheur: 'Toutes les 5 minutes',
  },
  {
    cle: 'auto_recontacts',
    famille: 'planifie',
    titre: 'Recontacts du jour',
    description: 'Sort les clients à rappeler dont la date de recontact est atteinte.',
    declencheur: 'Chaque jour à 7 h UTC',
  },
  {
    cle: 'pont_crm_artisan',
    famille: 'planifie',
    titre: 'Pont vers le CRM des artisans',
    description:
      'Synchronise les attributions, retraits et messages avec les CRM externes des artisans.',
    declencheur: 'À chaque événement, livré dans la minute',
  },
  {
    cle: 'auto_coherence',
    famille: 'planifie',
    titre: 'Contrôle de cohérence',
    description:
      'Vérifie chaque jour que les montants, statuts et commissions concordent, et signale les écarts.',
    declencheur: 'Chaque jour à 7 h UTC',
  },
  {
    cle: 'auto_pre_metre',
    famille: 'planifie',
    titre: 'Pré-mesure des chantiers',
    description:
      'Prépare les mesures du toit, des façades et du terrain des chantiers éligibles.',
    declencheur: 'Toutes les 10 minutes, six chantiers au plus',
  },
  {
    cle: 'auto_materiaux',
    famille: 'planifie',
    titre: 'Matériau du toit',
    description:
      'Identifie le matériau du toit sur la photo aérienne pendant la pré-mesure.',
    declencheur: 'Avec la pré-mesure, une fois par maison',
  },

  // ---- Notifications internes ----------------------------------------
  {
    cle: 'auto_notif_assignation',
    famille: 'notif_interne',
    titre: 'Chantier attribué',
    description: 'Prévient quand un chantier est confié à un artisan.',
    declencheur: 'Attribution d’un chantier',
  },
  {
    cle: 'auto_notif_inscription',
    famille: 'notif_interne',
    titre: 'Nouvel artisan inscrit',
    description: 'Prévient quand un artisan s’inscrit via un lien public.',
    declencheur: 'Inscription depuis /rejoindre',
  },
  {
    cle: 'auto_notif_contrat',
    famille: 'notif_interne',
    titre: 'Contrat signé',
    description: 'Prévient dès qu’un artisan signe son contrat de partenariat.',
    declencheur: 'Signature électronique validée',
  },
  {
    cle: 'auto_notif_devis',
    famille: 'notif_interne',
    titre: 'Devis déposé',
    description: 'Prévient quand un artisan dépose un devis sur son espace.',
    declencheur: 'Dépôt d’un devis',
  },
  {
    cle: 'auto_notif_suivi',
    famille: 'notif_interne',
    titre: 'Avancement signalé par un artisan',
    description: 'Prévient l’agence lorsqu’un artisan change l’étape de son chantier.',
    declencheur: 'Changement d’étape, hors pause et chantier perdu',
  },
  {
    cle: 'auto_notif_retrait',
    famille: 'notif_interne',
    titre: 'Chantier rendu par un artisan',
    description: 'Prévient quand un artisan se retire d’un chantier, avec son motif.',
    declencheur: 'Retrait depuis l’espace artisan',
  },
  {
    cle: 'auto_notif_perdu',
    famille: 'notif_interne',
    titre: 'Chantier perdu',
    description: 'Signale les chantiers perdus et ceux qui n’ont plus d’artisan.',
    declencheur: 'Chantier marqué perdu',
  },

  // ---- E-mails externes -----------------------------------------------
  {
    cle: 'auto_sequence_inscription',
    famille: 'mail_externe',
    titre: 'Séquence inscription et signature',
    description:
      'Relance par email les invités qui n’ont pas rempli le formulaire et les inscrits qui n’ont pas signé. 4 emails au plus.',
    declencheur: 'Un par soir, entre 18 h et 20 h, 7 jours sur 7',
  },
  {
    cle: 'auto_mail_invitation',
    famille: 'mail_externe',
    titre: 'Invitation d’un commercial',
    description: 'Envoie le lien de création de mot de passe à un commercial invité.',
    declencheur: 'Invitation depuis la page Équipe',
  },
]
