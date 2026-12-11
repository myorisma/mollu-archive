import type { TacticDocument } from '../../api';
import { partyName } from '../../tactic/format';
import type { TacticNames } from '../../tactic/names';
import { NumText } from '../NumText';
import { PartyLineup } from './PartyLineup';
import { PartyTabs, partyPanelId, partyTabId } from './PartyTabs';
import { StepList } from './StepList';

/** The pressed card of each party, by the party's place: one shows, since one panel shows. */
export type PressedCards = ReadonlyMap<number, string>;

/**
 * [pressed] after a press on card [stepId] of party [party]: the card is marked and the party's
 * other one let go, and a press on the marked card lets it go (aria-pressed's meaning). The other
 * parties keep theirs.
 */
export function pressCard(pressed: PressedCards, party: number, stepId: string): PressedCards {
  const next = new Map(pressed);
  if (next.get(party) === stepId) next.delete(party);
  else next.set(party, stepId);
  return next;
}

const HEADING_ID = 'party-heading';

/**
 * A tactic's parties and cards (direction.md 5.5, 5.7): the party tabs, and each party's panel with
 * its members and cards. The faces in the cards, the party chips and the start skills never show
 * their names (29.7, "이름 보기" removed): a face names itself in its bubble and in hidden text; the
 * formation cards keep their names. It knows nothing of addresses or responses: the read screen
 * gives it the document and the names, and so will the editor's preview (step 9) and the popup
 * (step 11). The chosen party and the pressed cards are the caller's state (plan step 7, section
 * 5.3: never in the address).
 */
export function TacticView({
  document,
  names,
  party,
  onPartyChange,
  pressed,
  onPress,
  clearTime,
}: {
  document: TacticDocument;
  names: TacticNames;
  party: number;
  onPartyChange: (party: number) => void;
  pressed: PressedCards;
  onPress: (party: number, stepId: string) => void;
  /** The tactic's clear time, one for the whole tactic: its closing line when set. */
  clearTime?: string | null;
}) {
  const { parties } = document;

  return (
    <section className="tactic-view" aria-labelledby={HEADING_ID}>
      <h2 id={HEADING_ID} className="visually-hidden">
        파티
      </h2>
      {parties.length === 0 ? (
        <>
          <p>파티가 없습니다.</p>
          <ClearTimeLine clearTime={clearTime} />
        </>
      ) : (
        <>
          <div className="party-bar">
            <PartyTabs
              names={parties.map(partyName)}
              selected={party}
              onSelect={onPartyChange}
              labelledBy={HEADING_ID}
            />
          </div>
          {parties.map((each, index) => {
            const hasCard = each.steps.some((step) => step.kind === 'card');
            return (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: a party's place is its identity
                key={index}
                id={partyPanelId(index)}
                className="party-panel"
                role="tabpanel"
                aria-labelledby={partyTabId(index)}
                hidden={index !== party}
                // With no card to focus, the panel itself takes the focus (WAI-ARIA tabs).
                tabIndex={hasCard ? undefined : 0}
              >
                <PartyLineup party={each} index={index} names={names} />
                {/* The cards and the clear time under them, one box: the wide read screen puts
                    it in its right column (styles.css, 33.2). */}
                <div className="party-cards">
                  {each.steps.length === 0 ? (
                    <p className="party-empty">카드가 없습니다.</p>
                  ) : (
                    <StepList
                      steps={each.steps}
                      names={names}
                      pressed={pressed.get(index) ?? null}
                      onPress={(stepId) => onPress(index, stepId)}
                    />
                  )}
                  <ClearTimeLine clearTime={clearTime} />
                </div>
              </div>
            );
          })}
        </>
      )}
    </section>
  );
}

/**
 * "클리어 타임 03:12.345 ┄┄" (direction.md 5.10c "Clear time"): the closing line under the cards,
 * the same whichever tab is open, since the time is the whole tactic's and not one party's; each
 * panel draws it after its cards, so the wide read screen keeps it right under them (user
 * decision 2026-12-11, 37.1). It takes the step divider's grammar (the label, then a dotted rule
 * to the end) and is drawn only when set.
 */
export function ClearTimeLine({ clearTime }: { clearTime?: string | null }) {
  const time = clearTime?.trim() ?? '';
  if (time === '') return null;
  return (
    <p className="step-divider read-clear-time">
      <span className="step-divider-label">
        클리어 타임 <NumText text={time} />
      </span>
    </p>
  );
}
