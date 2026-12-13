CREATE SCHEMA IF NOT EXISTS shop_private;
CREATE TABLE IF NOT EXISTS shop_private.events(store uuid,seq bigint,id uuid UNIQUE,body jsonb NOT NULL,received timestamptz DEFAULT now(),PRIMARY KEY(store,seq));
CREATE TABLE IF NOT EXISTS shop_private.heartbeat(store uuid PRIMARY KEY,seen timestamptz,pending int,tip bigint);
