CREATE SCHEMA IF NOT EXISTS reuse_private;
REVOKE ALL ON SCHEMA reuse_private FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS reuse_private.sessions (
  digest text PRIMARY KEY, uid integer NOT NULL REFERENCES public."User"(id) ON DELETE CASCADE,
  expires timestamptz NOT NULL DEFAULT now()+interval '24 hours'
);
CREATE TABLE IF NOT EXISTS reuse_private.posts (
  id serial PRIMARY KEY, uid integer NOT NULL REFERENCES public."User"(id) ON DELETE CASCADE,
  content text NOT NULL, image text, created timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS reuse_private.likes (
  post integer REFERENCES reuse_private.posts(id) ON DELETE CASCADE,
  uid integer REFERENCES public."User"(id) ON DELETE CASCADE, PRIMARY KEY(post,uid)
);
CREATE TABLE IF NOT EXISTS reuse_private.replies (
  id serial PRIMARY KEY, post integer NOT NULL REFERENCES reuse_private.posts(id) ON DELETE CASCADE,
  uid integer NOT NULL REFERENCES public."User"(id) ON DELETE CASCADE, content text NOT NULL
);