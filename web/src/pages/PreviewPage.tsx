import { useEffect, useMemo, useState } from 'react';
import { IconsGiven } from '../components/GameIcons';
import { ReadPicturesContext } from '../components/tactic/CardPicture';
import { shownTitle, TacticHead } from '../components/tactic/TacticHead';
import { type PressedCards, pressCard, TacticView } from '../components/tactic/TacticView';
import { WindowFooter } from '../components/WindowFooter';
import type { PreviewData, PreviewMessage } from '../tactic/editor/preview';
import { TacticNames } from '../tactic/names';

const SITE = '몰루 아카이브';

/** How long the window waits for its editor's first answer before it says that there is none. */
export const PREVIEW_ANSWER_MS = 3000;

/**
 * `/tactics/{publicId}/preview?channel=<id>`, the editor's preview window (plan step 8, section
 * 4.12-9): the unsaved tactic in the read screen's parts, as the editor sends it over the channel.
 * It sends the server nothing (only the icons' and the boss's images load), and it stands outside the site's
 * frame: no header, no account. It asks once for the content, then takes each change. When the
 * editor leaves, the last content stays and the window says so.
 */
export function PreviewPage({ channel }: { channel: string }) {
  const [data, setData] = useState<PreviewData | null>(null);
  const [closed, setClosed] = useState(false);
  const [late, setLate] = useState(false);

  useEffect(() => {
    if (!channel) return;
    const opened = new BroadcastChannel(channel);
    opened.onmessage = (event: MessageEvent<PreviewMessage>) => {
      const message = event.data;
      if (message.type === 'content') {
        setData(message.data);
        setClosed(false);
      } else if (message.type === 'closed') {
        setClosed(true);
      }
    };
    opened.postMessage({ type: 'request' } satisfies PreviewMessage);
    // The channel stays open after this: a late answer still shows.
    const timer = window.setTimeout(() => setLate(true), PREVIEW_ANSWER_MS);
    return () => {
      window.clearTimeout(timer);
      opened.close();
    };
  }, [channel]);

  return (
    <div className="site">
      <main className="page">
        {data ? (
          <Preview data={data} closed={closed} />
        ) : (
          <NoContent why={!channel ? 'noChannel' : closed ? 'closed' : late ? 'noAnswer' : null} />
        )}
      </main>
      <WindowFooter />
    </div>
  );
}

const NO_CONTENT = {
  noChannel: '이 창은 편집기의 "미리보기" 버튼으로 엽니다. 편집기에서 열어 주세요.',
  closed: '편집기가 닫혔습니다. 편집기를 열고 "미리보기"를 다시 눌러 주세요.',
  noAnswer:
    '편집기에서 응답이 없습니다. 편집기가 열려 있는지 확인하고 "미리보기"를 다시 눌러 주세요.',
};

/** The window before any content: waiting, or why none comes. */
function NoContent({ why }: { why: keyof typeof NO_CONTENT | null }) {
  return (
    <>
      <title>{`미리보기 · ${SITE}`}</title>
      <h1>미리보기</h1>
      <p role="status">{why ? NO_CONTENT[why] : '편집기의 내용을 기다리는 중입니다.'}</p>
    </>
  );
}

/** The tactic as the read screen draws it. The chosen party and the pressed cards are its own. */
function Preview({ data, closed }: { data: PreviewData; closed: boolean }) {
  const { content } = data;
  const names = useMemo(
    () => new TacticNames(data.students, data.gimmicks, data.exTags),
    [data.students, data.gimmicks, data.exTags],
  );
  const [party, setParty] = useState(0);
  const [pressed, setPressed] = useState<PressedCards>(() => new Map());
  // The editor may have taken the chosen party away.
  const shown = Math.min(party, Math.max(content.document.parties.length - 1, 0));

  return (
    <IconsGiven icons={data.icons ?? null}>
      <title>{`${shownTitle(content.title)} 미리보기 · ${SITE}`}</title>
      <p role="status" className={closed ? 'read-notice preview-closed' : 'read-notice'}>
        {closed
          ? '편집기가 닫혔습니다. 마지막으로 받은 내용입니다.'
          : '미리보기입니다. 저장하지 않은 편집 내용도 보입니다.'}
      </p>
      <TacticHead
        tactic={content}
        boss={data.boss}
        authorName={data.authorName}
        season={data.season}
      />
      <ReadPicturesContext value={{ pictures: data.pictures ?? {}, opens: 'window' }}>
        <TacticView
          document={content.document}
          names={names}
          party={shown}
          onPartyChange={setParty}
          pressed={pressed}
          onPress={(index, stepId) => setPressed((now) => pressCard(now, index, stepId))}
          score={content.score}
          clearTime={content.clearTime}
        />
      </ReadPicturesContext>
    </IconsGiven>
  );
}
