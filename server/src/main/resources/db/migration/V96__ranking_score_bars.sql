-- The score bars of a Japan ranking raid (japan ranking stats plan 7 "The score bars"): the clears
-- counted over every rank in steps of 10,000 points, only steps with a clear, as
-- {"width": 10000, "bars": [[from, count], ...]} with the lowest score first. Null for the raids
-- stored before it; the next import fills it.
alter table ranking_raids add column score_bars jsonb;
