-- 🔴 RGPD — suppression de compte (auth.admin.deleteUser : delete-account,
-- cleanup-expired-guests) bloquée par deux FK vers auth.users SANS règle
-- ON DELETE (= NO ACTION). Constaté en prod le 2026-12-04 (requête sur
-- pg_constraint couvrant TOUTES les tables de `public`, y
-- compris celles créées depuis le dashboard : ces deux FK étaient les
-- seules en NO ACTION/RESTRICT vers auth.users).
--
-- Décision explicite de Maëlys (2026-12-04) : ANONYMISATION — les lignes
-- sont conservées, la référence à la personne passe à NULL quand son
-- compte est supprimé.
--
-- Ce fichier DOCUMENTE deux changements DÉJÀ APPLIQUÉS en production le
-- 2026-12-04 (vérifiés dans pg_constraint : confdeltype = 'n' pour les
-- deux). Rejouable sans effet : chaque ALTER supprime puis recrée la
-- contrainte à l'identique, en UNE seule commande (atomique, jamais de
-- fenêtre sans FK). Aucune ligne existante modifiée à l'application.
--
-- 1. audit_operations.user_id — aussi dans
--    20261204140000_audit_operations_user_id_set_null.sql (commit f086158,
--    appliqué via apply_migration). Doublon volontaire et idempotent :
--    garde les deux changements RGPD ensemble.
--    Écart assumé à la RÈGLE "jamais supprimé ni modifié" de
--    audit_operations : seule la base met user_id à NULL, et seulement à
--    la suppression du compte ; toujours aucune policy UPDATE/DELETE.
--    Limite : `details` (jsonb) peut encore contenir des identifiants.
--
-- 2. remboursements_espace.rembourse_par — appliqué manuellement par
--    Maëlys dans le dashboard. La RÈGLE append-only de la table
--    (20260905100000_stats_couple_schema.sql) est respectée : aucune ligne
--    supprimée, le remboursement reste compté pour (espace_id, mois,
--    annee) ; seul l'auteur devient inconnu. Colonne déjà nullable, et
--    déjà lue comme `string | null` côté client
--    (utils/espacePartage.ts, remboursePar).

alter table public.audit_operations
  drop constraint if exists audit_operations_user_id_fkey,
  add constraint audit_operations_user_id_fkey
    foreign key (user_id) references auth.users(id) on delete set null;

alter table public.remboursements_espace
  drop constraint if exists remboursements_espace_rembourse_par_fkey,
  add constraint remboursements_espace_rembourse_par_fkey
    foreign key (rembourse_par) references auth.users(id) on delete set null;
