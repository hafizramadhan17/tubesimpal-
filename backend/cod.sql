CREATE TABLE IF NOT EXISTS reuse_private.cod_events (
  id serial PRIMARY KEY,
  trx text NOT NULL REFERENCES public."Transaksi"(id_transaksi) ON DELETE CASCADE,
  seller integer NOT NULL REFERENCES public."User"(id),
  actor integer NOT NULL REFERENCES public."User"(id),
  action text NOT NULL CHECK (action IN ('BUKTI','KOMPLAIN','TERIMA','LUNAS','BATAL')),
  note text NOT NULL DEFAULT '',
  photo bytea,
  mime text,
  created timestamptz NOT NULL DEFAULT now(),
  UNIQUE(trx,seller,action)
);