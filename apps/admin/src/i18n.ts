import { createContext, useContext } from 'react';
import type { Locale } from '@jcc/shared';

const fr = {
  'app.title': 'Back-office',
  'mock.banner': 'MODE SIMULÉ — aucune sécurité réelle. Supabase n’est pas configuré ; à n’utiliser que pour tester l’interface.',
  'mock.role': 'Rôle simulé',
  'mock.none': 'aucun (non membre)',
  'config.title': 'Configuration manquante',
  'config.body': 'Le back-office ne peut pas démarrer sans configuration Supabase valide.',
  'login.title': 'Connexion administrateur',
  'login.email': 'Adresse e-mail',
  'login.password': 'Mot de passe',
  'login.submit': 'Se connecter',
  'login.noSignup': 'L’accès est réservé aux personnes invitées. Il n’existe pas d’inscription publique.',
  'nav.dashboard': 'Tableau de bord',
  'nav.admins': 'Administrateurs',
  'nav.moderation': 'Modération',
  'nav.signOut': 'Se déconnecter',
  'dashboard.title': 'Tableau de bord',
  'dashboard.body': 'Les modules (questions, destinations, joueurs, compétitions…) seront ajoutés étape par étape.',
  'dashboard.role': 'Votre rôle',
  'admins.title': 'Administrateurs et invitations',
  'admins.invite': 'Inviter une personne',
  'admins.role': 'Rôle',
  'admins.send': 'Créer l’invitation',
  'admins.created': 'Invitation créée. Transmettez ce lien à la personne par un canal sûr ; il ne sera plus affiché :',
  'admins.expires': 'Expire le',
  'moderation.title': 'Modération',
  'moderation.body': 'File des signalements et commentaires : à venir (phase F).',
  'forbidden.title': 'Accès refusé',
  'forbidden.body': 'Votre compte n’a pas les droits nécessaires pour cette page.',
  'invite.title': 'Accepter une invitation',
  'invite.invalid': 'Lien d’invitation absent ou invalide.',
  'invite.signInFirst': 'Connectez-vous avec l’adresse e-mail invitée (créez d’abord votre compte joueur si nécessaire), puis revenez sur ce lien.',
  'invite.accept': 'Accepter l’invitation',
  'invite.done': 'Invitation acceptée.',
  'role.moderator': 'Modérateur',
  'role.admin': 'Administrateur',
  'role.super_admin': 'Super administrateur',
  'common.loading': 'Chargement…',
  'common.error': 'Erreur :',
  'common.language': 'Langue',
} as const;

type Key = keyof typeof fr;
const en: { readonly [K in Key]: string } = {
  'app.title': 'Back office',
  'mock.banner': 'SIMULATED MODE — no real security. Supabase is not configured; use only to test the interface.',
  'mock.role': 'Simulated role',
  'mock.none': 'none (not a member)',
  'config.title': 'Missing configuration',
  'config.body': 'The back office cannot start without a valid Supabase configuration.',
  'login.title': 'Administrator sign-in',
  'login.email': 'Email address',
  'login.password': 'Password',
  'login.submit': 'Sign in',
  'login.noSignup': 'Access is by invitation only. There is no public sign-up.',
  'nav.dashboard': 'Dashboard',
  'nav.admins': 'Administrators',
  'nav.moderation': 'Moderation',
  'nav.signOut': 'Sign out',
  'dashboard.title': 'Dashboard',
  'dashboard.body': 'Modules (questions, destinations, players, competitions…) will be added step by step.',
  'dashboard.role': 'Your role',
  'admins.title': 'Administrators and invitations',
  'admins.invite': 'Invite someone',
  'admins.role': 'Role',
  'admins.send': 'Create invitation',
  'admins.created': 'Invitation created. Send this link to the person through a safe channel; it will not be shown again:',
  'admins.expires': 'Expires on',
  'moderation.title': 'Moderation',
  'moderation.body': 'Reports and comments queue: coming later (phase F).',
  'forbidden.title': 'Access denied',
  'forbidden.body': 'Your account does not have the rights required for this page.',
  'invite.title': 'Accept an invitation',
  'invite.invalid': 'Missing or invalid invitation link.',
  'invite.signInFirst': 'Sign in with the invited email address (create your player account first if needed), then come back to this link.',
  'invite.accept': 'Accept invitation',
  'invite.done': 'Invitation accepted.',
  'role.moderator': 'Moderator',
  'role.admin': 'Administrator',
  'role.super_admin': 'Super administrator',
  'common.loading': 'Loading…',
  'common.error': 'Error:',
  'common.language': 'Language',
};

export const adminCatalogs: Record<Locale, { readonly [K in Key]: string }> = { fr, en };
export type AdminMessageKey = Key;

export const LocaleContext = createContext<{ locale: Locale; setLocale: (l: Locale) => void }>({
  locale: 'fr',
  setLocale: () => {},
});

export function useT() {
  const { locale } = useContext(LocaleContext);
  return (key: Key) => adminCatalogs[locale][key];
}
