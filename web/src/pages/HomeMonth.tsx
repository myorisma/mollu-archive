import type { HomeBirthday, HomeUpdateNote } from '../api';
import { StudentPortrait, StudentPortraits } from '../components/StudentPortrait';
import { homeBirthdays, updateNote } from '../forecast';

/**
 * 이번 달 생일 (direction.md 50.5, home plan 4): the 미래시 list portraits, each with "D-3", "오늘"
 * on a strip, or, for one already past this month, its date with only the picture faded. Not a
 * link until the 학생부 detail exists. No birthday draws no block.
 */
export function HomeBirthdays({ birthdays, now }: { birthdays: HomeBirthday[]; now: Date }) {
  if (birthdays.length === 0) return null;
  return (
    <section className="home-block" aria-labelledby="home-birthdays">
      <h2 id="home-birthdays">이번 달 생일</h2>
      <StudentPortraits>
        {homeBirthdays(birthdays, now).map((birthday) => (
          <StudentPortrait
            key={birthday.id}
            name={birthday.name}
            collectionUrl={birthday.collectionUrl}
            imageUrl={birthday.imageUrl}
            size="list"
            past={birthday.past}
            caption={
              <span
                className={
                  birthday.past
                    ? 'birthday-past'
                    : birthday.mark === '오늘'
                      ? 'birthday-today'
                      : 'birthday-dday'
                }
              >
                {birthday.mark}
              </span>
            }
          />
        ))}
      </StudentPortraits>
    </section>
  );
}

/**
 * 게임 업데이트 노트 (direction.md 50.5, home plan 5.1): one entry per official notice, newest first
 * as the server sends them: its date, the maintenance window first, the lines built from the facts
 * entered, then the notice's link. No notice draws no block.
 */
export function HomeNotes({ notes, now }: { notes: HomeUpdateNote[]; now: Date }) {
  if (notes.length === 0) return null;
  return (
    <section className="home-block" aria-labelledby="home-notes">
      <h2 id="home-notes">게임 업데이트 노트</h2>
      <ul className="home-notes">
        {notes.map((note) => {
          const view = updateNote(note, now);
          return (
            <li key={note.sourceUrl} className="home-note">
              <p className="home-note-date">{view.date}</p>
              {view.maintenance.map((line) => (
                <p key={line} className="home-note-maintenance">
                  {line}
                </p>
              ))}
              {view.lines.length > 0 && (
                <ul className="home-note-lines">
                  {view.lines.map((line, index) => (
                    // Two entries may read the same; their place keeps them apart.
                    // biome-ignore lint/suspicious/noArrayIndexKey: the lines never move
                    <li key={index}>{line}</li>
                  ))}
                </ul>
              )}
              <a className="home-note-link" href={note.sourceUrl} target="_blank" rel="noreferrer">
                공식 공지 ↗<span className="visually-hidden"> (새 탭)</span>
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
