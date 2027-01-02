import { useId, useState } from 'react';
import {
  clearGameProfileField,
  type GameProfileField,
  type GameProfileRequest,
  type GameServer,
  type Me,
  putGameProfile,
  setProfilePublic,
} from '../api';
import { codeMessage } from '../errorMessages';
import { Code, SettingField } from './BasicInfo';
import { useSaveMe } from './Namecard';
import { useFailureToast } from './Toast';
import { TogglePlate } from './TogglePlate';

/** The bound of the server's rule (plan 2026-12-22 5.1), counted in code points. */
const NICKNAME_MAX = 20;

const SERVERS: readonly { server: GameServer; name: string }[] = [
  { server: 'kr', name: '한국' },
  { server: 'jp', name: '일본' },
];

type Accept = 'auto' | 'manual';

const ACCEPT_PARTS = [
  { value: 'auto', label: '자동 수락' },
  { value: 'manual', label: '직접 확인' },
] as const;

/**
 * 내 정보's 조력자 찾기 section (direction.md 76.7 "내 정보, from 2027-01-03"): the 프로필 공개
 * switch, then per server (한국, 일본) the 친구 코드, the 인게임 닉네임 and 친구 신청, and once the
 * facts line (D28). Each save, clear and switch answers in a toast.
 */
export function AssistProfile({ me }: { me: Me }) {
  const titleId = useId();
  const switchId = useId();
  const send = useSaveMe();
  const failed = useFailureToast();
  const [sending, setSending] = useState(false);

  async function toggle() {
    if (sending) return;
    const on = !me.profilePublic;
    failed(null);
    setSending(true);
    const refused = await send(
      () => setProfilePublic(on),
      on ? '프로필을 공개했습니다.' : '프로필 공개를 껐습니다.',
      '프로필을 공개할',
    );
    setSending(false);
    failed(refused?.text ?? null);
  }

  return (
    <section aria-labelledby={titleId} className="surface me-assist">
      <h2 id={titleId}>조력자 찾기</h2>
      <p className="me-assist-switch">
        <span id={switchId}>프로필 공개</span>
        <button
          type="button"
          role="switch"
          aria-checked={me.profilePublic}
          aria-labelledby={switchId}
          aria-disabled={sending || undefined}
          className="growth-switch"
          onClick={() => void toggle()}
        >
          <span className="growth-switch-text" aria-hidden="true">
            {me.profilePublic ? 'ON' : 'OFF'}
          </span>
          <span className="growth-switch-knob" aria-hidden="true" />
        </button>
      </p>
      <p className="hint">
        켜야 조력자 찾기에 글을 올릴 수 있습니다. 끄면 열려 있는 내 글이 모두 마감됩니다.
      </p>
      {SERVERS.map(({ server, name }) => (
        <ServerProfile key={server} me={me} server={server} name={name} />
      ))}
      <p className="hint me-assist-facts">
        글을 올리면 닉네임과 명함은 누구에게나, 친구 코드와 인게임 닉네임은 로그인한 선생님에게
        보입니다. 신청하거나 빌려줄 때는 글을 올린 선생님에게만 보입니다.
      </p>
    </section>
  );
}

function ServerProfile({ me, server, name }: { me: Me; server: GameServer; name: string }) {
  const headId = useId();
  const acceptId = useId();
  const send = useSaveMe();
  const failed = useFailureToast();
  const profile = me.gameProfiles.find((each) => each.server === server);
  const nickname = profile?.ingameNickname ?? '';
  const accept: Accept | null =
    profile?.autoAccept == null ? null : profile.autoAccept ? 'auto' : 'manual';

  /** Saves a text field, or empties it when [value] is empty (DELETE, open under 쓰기 정지). */
  const saveText = (field: GameProfileField, value: string, done: string) =>
    send(
      () =>
        value === ''
          ? clearGameProfileField(server, field)
          : putGameProfile(server, { [field]: value }),
      done,
      '저장할',
    );

  async function pick(value: Accept) {
    if (value === accept) return;
    failed(null);
    const request: GameProfileRequest = { autoAccept: value === 'auto' };
    const refused = await send(
      () => putGameProfile(server, request),
      '친구 신청을 수정했습니다.',
      '저장할',
    );
    failed(refused?.text ?? null);
  }

  return (
    <section aria-labelledby={headId} className="me-assist-server">
      <h3 id={headId}>{name}</h3>
      <Code
        field="friendCode"
        value={profile?.friendCode ?? ''}
        save={(code, done) => saveText('friendCode', code, done)}
      />
      <SettingField
        label="인게임 닉네임"
        value={nickname}
        placeholder="선택"
        same={(draft) => draft.trim().normalize('NFC') === nickname}
        check={(draft) =>
          [...draft.trim()].length > NICKNAME_MAX ? codeMessage('invalidIngameNickname') : null
        }
        save={(draft) => {
          const value = draft.trim();
          return saveText(
            'ingameNickname',
            value,
            value === '' ? '인게임 닉네임을 삭제했습니다.' : '인게임 닉네임을 수정했습니다.',
          );
        }}
      />
      <div className="me-field">
        <span id={acceptId} className="me-field-label">
          친구 신청
        </span>
        <TogglePlate
          parts={ACCEPT_PARTS}
          isOn={(value) => value === accept}
          onPress={(value) => void pick(value)}
          role="group"
          aria-labelledby={acceptId}
        />
      </div>
    </section>
  );
}
