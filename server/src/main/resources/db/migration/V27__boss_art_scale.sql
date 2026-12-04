-- The scale of the My tactics card's boss pictures (spec 6.2 `bosses`, 11.1), next to their face
-- points (V20). banner_scale and insane_scale: how high the banner and the Insane illustration are
-- drawn, as a share of the card's height; null means 1. Written by the import from the curation file
-- base-data/boss-art.json with the face point; a picture without a face point has no scale.
-- 0.5 to 1.5, two decimals: a close-up picture is drawn smaller (it then sits on the card's bottom
-- edge), and nothing larger than the card by half is needed.
alter table bosses
  add column banner_scale numeric(3, 2),
  add column insane_scale numeric(3, 2),
  add constraint bosses_banner_scale_check check (
    banner_scale is null or (banner_scale between 0.5 and 1.5 and banner_face_x is not null)
  ),
  add constraint bosses_insane_scale_check check (
    insane_scale is null or (insane_scale between 0.5 and 1.5 and insane_face_x is not null)
  );
