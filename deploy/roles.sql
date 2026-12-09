-- One-time setup by a database superuser (spec §4.3). Replace the passwords;
-- never commit real values. Run inside the orienteering database.
CREATE ROLE qgate_migrator LOGIN PASSWORD :'migrator_password';
CREATE ROLE qgate_app LOGIN PASSWORD :'app_password';

CREATE SCHEMA IF NOT EXISTS qgate AUTHORIZATION qgate_migrator;
GRANT USAGE ON SCHEMA public TO qgate_migrator, qgate_app;
GRANT REFERENCES ON public.users TO qgate_migrator;
GRANT USAGE ON SCHEMA qgate TO qgate_app;

-- Tables created later by qgate_migrator become usable by qgate_app.
ALTER DEFAULT PRIVILEGES FOR ROLE qgate_migrator IN SCHEMA qgate
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO qgate_app;
ALTER DEFAULT PRIVILEGES FOR ROLE qgate_migrator IN SCHEMA qgate
    GRANT USAGE, SELECT ON SEQUENCES TO qgate_app;

GRANT SELECT ON public.users, public.config, public.scoring_rules, public.score_events TO qgate_app;
GRANT INSERT ON public.score_events, public.participation_logs TO qgate_app;
