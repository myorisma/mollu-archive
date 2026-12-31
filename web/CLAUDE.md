# web: design card for builders

Binding for every change under `web/src`. Numbers like §51.4 are sections of the design standard
(direction.md); read only the section you need. `src/design-lint.test.ts` enforces the lines
marked [T]; its counts that may only go down live in `src/testing/design-baseline.json`.

## Before you write markup or CSS

1. Find the need in the table below and use that component or class. Do not write a new look for it.
2. No row fits? Say so in the PR body ("new shared look: …") and ask design; do not invent one in an area file.
3. New CSS goes in the area file of the screen; a file stays at most 600 lines [T] (not `src/styles/tokens.css`, which rule 2 keeps whole); a new file is added to
   `src/styles.css` in order.

## Need → use

| Need                                             | Use                                                                                     | File                                                                  |
| ------------------------------------------------ | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Button that commits / steps / ordinary / removes | `useGameButton('final' \| 'ok' \| 'sub' \| 'danger')` on a `<button>`                   | src/components/GameButton.tsx                                         |
| Form submit                                      | `<SubmitButton>` (stays enabled; focuses the wrong field)                               | src/components/SubmitButton.tsx                                       |
| Quiet action in a row, back link, 초기화         | class `text-action`                                                                     | src/styles/controls.css                                               |
| Editor or admin tool                             | class `tool-button` (nowhere else)                                                       | src/styles/editor-controls.css                                        |
| Copy a value                                     | `<CopyButton>` (icon, never a word) [T]                                                 | src/components/CopyButton.tsx                                         |
| Open in a new window                             | `<PopupButton>`                                                                         | src/components/PopupButton.tsx                                        |
| Help                                             | `<HelpButton>` beside the h1, `<InlineHelp>` in content                                 | src/components/HelpButton.tsx, src/components/InlineHelp.tsx          |
| Text, search, URL, number field; textarea        | `<IgField>`, `<IgTextArea>`                                                             | src/components/IgField.tsx                                            |
| Value edited in place                            | `<InlineEdit>` + `<EditButton>`                                                         | src/components/InlineEdit.tsx                                         |
| Pick one of a list of words                      | `<Dropdown>` (no native select [T])                                                     | src/components/Dropdown.tsx                                           |
| Pick a boss / a season                           | `<BossPicker>` / `<SeasonPicker>`                                                       | src/components/BossPicker.tsx, src/components/editor/SeasonPicker.tsx |
| Number with − and +                              | `<Stepper>` (off at a limit: symbol `--sub-off`, never dashed)                          | src/components/Stepper.tsx                                            |
| Segmented choice, filter group                   | `<TogglePlate>`                                                                         | src/components/TogglePlate.tsx                                        |
| Short label: kind, state, ×n                     | `<Tag>`, `<KindTag>`, `<SoonTag>` (no new *-tag, *-chip, *-badge, *-kind class [T])     | src/components/Tag.tsx                                                |
| EX step mark on a face                           | `<ExTagBadge>` / class `label-tab`                                                      | src/components/ExTagBadge.tsx                                         |
| Student as a card with a name                    | `<StudentPortrait>`, list in `<StudentPortraits>`                                       | src/components/StudentPortrait.tsx                                    |
| Student picture only (same fallbacks)            | `<PortraitPicture>`                                                                     | src/components/StudentPortrait.tsx                                    |
| Student face icon                                | `<StudentFace>`; with a name bubble `<FaceTile>`                                        | src/components/StudentFace.tsx, src/components/NameBubble.tsx         |
| Student face + name chip                         | `<StudentChip>`                                                                         | src/components/StudentChip.tsx                                        |
| Student name in text                             | `<StudentName>` (variant in brackets; breaks only before the bracket)                   | src/components/StudentName.tsx                                        |
| 편성 card                                        | `<FormationCard>`                                                                       | src/components/tactic/FormationCard.tsx                               |
| Terrain, armor, attack type icon                 | `<TerrainIcon>`, `<BossArmorIcon>`, `<BossAttackIcon>` (mask + token)                   | src/components/GameIcons.tsx                                          |
| Line icon (share, pencil, play, flag, heart)     | the icons there                                                                         | src/components/icons.tsx                                              |
| Digits, Latin capitals                           | `<NumText>` or class `num`                                                              | src/components/NumText.tsx                                            |
| Modal, confirm, confirm with a reason            | `<Dialog>`, `<ConfirmDialog>`, `<ReasonDialog>` (no raw `<dialog>`, no `confirm()` [T]) | src/components/Dialog.tsx, src/components/ReasonDialog.tsx            |
| Result of a save or change                       | `useToast()`                                                                            | src/components/Toast.tsx                                              |
| Wide table with sticky columns                   | `<TableScroll>`                                                                         | src/components/TableScroll.tsx                                        |
| Pages                                            | `<Pager>`                                                                               | src/components/Pager.tsx                                              |
| Picture from the asset store that may be missing | `usePicture(url)` + a text or CSS fallback of the same size                             | src/components/StudentFace.tsx                                        |

## The 25 rules

Colour

1. A colour is a token from `src/styles/tokens.css`. No hex, `rgb()` or named colour in an area file [T: hex, `rgb()`] or in TSX. §2.6
2. `light-dark()` only in `src/styles/tokens.css` `:root`; a new token also goes in the `@supports` fallback. §2.6
3. Sky only for the timing band, the selected tab, a checked box, the current nav item and the 4px band line; never text; text on sky is `--on-sky`. `--sun` highlights at most one thing per screen, the one being looked at now, always with the 2px `--sun-edge`; the yellow `ig-final` button has its own rule (12) and the 페스 tag its yellow body (§69). §2.4, §2.5, §69
4. Type colours (`--type-*`) only on type badges and marks, always with the word. §2.5, §64
5. Never fade with `opacity`, no gray shadows, no `backdrop-filter`; shadows only on floating things. §4.3, §7.3
   Type
6. `font-size` is a `--size-*` step (12 to 30px); off the steps only the 15, 17 and 19px figures of 내 모집 기록's 통계 (§63.3), 13px Bold for the home 공식 링크 names and links (§62.9, §74.1), and the 13px inline and 17px page help "?" (§70). 12px is the floor; 11px only for the face label tab, region and kind tags, swatch names, the "↗" mark and the 모집 rate line. Weights 500 and 700 only; slant only with `.slant`. §3.3, §3.4
7. Centre text by layout (flex + min-height), never by a nudge. §3.5
   Shape and space
8. Radius is `--radius-s` (32px tall or less) or `--radius-m`; never a pill; circles only for dots and marks [T]. Game shapes keep their own: the in-game button plate is 6px (§5.2), the shared tag and the portrait panel are slanted (§69, §5.15). §4.1
9. Layout gaps use `--space-*`. §4.6
10. Every control has a 44px press area. Focus ring 2px `--focus`. §4.6, §4.8
11. Motion only answers an action: colour 120ms; no lift, no slide. §4.7
    Controls
12. One `final` (yellow) per screen or dialog; `ok` only before the commit; `sub` for the rest; `danger` for the yes that removes. §5.2
13. Dialog foot: the yes by role, then 취소 as `sub`; the first focus on the safe button. §5.2, §5.8
14. Off = `aria-disabled`, never `disabled`; dashed `--line-off` (the Stepper's symbol takes `--sub-off` instead), no opacity, no not-allowed cursor; prefer enabled + a reason on press [T]. §51.4
15. No native select, datalist, date, time or colour input [T]. §40.4
16. Filter controls are a 36px plate in a 44px press box on the shared plate (§96), apply at once, have no "전체". §40, §51.2c
17. A link has no underline, `--link`; an external link has the icon before it and "(새 탭)" in its name; no "→". §51.2b
    Names and width
18. A name never wraps: one size down from the threshold, then "…" with the full name in `title`; never `overflow-wrap: anywhere` on a name. Test with 미사카 미코토, 쇼쿠호 미사키, KAITEN FX Mk.0. §36, §44, §53
19. Chips and tags break between items, never inside one. §52.1
20. State the layout at 390, 1280, 1440 and 1920: extra width becomes columns or a bigger lead, never an empty half. Columns by container query. §33, §35, §62
21. One 100rem frame; text and forms keep 40rem; no sideways scroll at any width. §33.1
    Pictures and states
22. Student faces are rounded rectangles; a missing picture falls back to a shape or text of the same box. Names stay text, pictures `alt=""`; no new raw `<img>` or `style={{` [T]. §4.2, §1.4
23. Empty: one sentence + one next step. Loading: "불러오는 중" at final size, no shimmer. Error: one panel, `role="alert"`, a retry. §5.4, §63.8
24. A save's result is a toast; field errors stay at the field. §65.4
25. Both themes, forced colours and reduced motion must still work: borders survive, state is never colour alone. §7.3

## Before the PR

- `npm test -- design-lint styles` green; no list or baseline raised without its section in the PR body.
- Screens opened at 390 and 1440 or wider, light and dark, with the longest names; console clean.
- PR body line: "Design: components used …; new classes … (why)".
