-- 🔴 RGPD — la suppression de compte était bloquée pour tout utilisateur
-- ayant au moins une ligne dans audit_operations : la FK
-- audit_operations_user_id_fkey (20260901090000_audit_operations.sql)
-- référençait auth.users(id) SANS règle ON DELETE (= NO ACTION), donc
-- auth.admin.deleteUser (delete-account, cleanup-expired-guests) échouait
-- en violation de FK. Constaté en prod le 2026-12-04 : 5 comptes concernés.
--
-- Décision explicite de Maëlys (2026-12-04) : ANONYMISATION — à la
-- suppression du compte, les lignes du journal sont conservées et leur
-- user_id passe à NULL (ON DELETE SET NULL). L'historique des opérations
-- reste ; il n'est plus rattaché à une personne. Écart assumé à la RÈGLE
-- "jamais supprimé ni modifié" de audit_operations : seule la base, et
-- seulement à la suppression du compte, met user_id à NULL — toujours
-- aucune policy UPDATE/DELETE côté client.
-- Limite connue : `details` (jsonb) peut encore contenir des identifiants
-- (ex. membre_parti, declenche_par) — non effacés par cette migration.
--
-- Remplacement de contrainte : DROP CONSTRAINT IF EXISTS suivi
-- immédiatement de ADD CONSTRAINT dans le même fichier (même idiome que
-- drop policy if exists + create policy) — à exécuter en une seule
-- transaction. Aucune ligne existante n'est modifiée à l'application.

alter table public.audit_operations
  drop constraint if exists audit_operations_user_id_fkey;

alter table public.audit_operations
  add constraint audit_operations_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete set null;
