# Extensiones que Supabase trae y un Postgres común no. Las migraciones se
# prueban desde cero sin ellas: cron.* es un stub de bootstrap.sql y net.* solo
# se nombra dentro de funciones, que no se ejecutan en el ensayo.
s/create extension if not exists pg_cron;/-- pg_cron (stub)/
s/create extension if not exists pg_net;/-- pg_net (sin stub)/
