import { type FormEvent, type RefObject, useEffect, useId, useRef, useState } from 'react';
import { type MyStudent, type MyStudents, type Student, saveMyStudents } from '../../api';
import { errorMessage } from '../../errorMessages';
import {
  type ImportChange,
  type ImportValue,
  importPreview,
  type MollulogError,
  type MollulogStudents,
  readMollulog,
} from '../../mollulog';
import { Dialog } from '../Dialog';
import { useGameButton } from '../GameButton';
import { IgField } from '../IgField';
import { ExternalIcon } from '../icons';
import { StudentFace, useFace } from '../StudentFace';
import { Tag } from '../Tag';
import { useToast } from '../Toast';
import { FaceAndName } from './StudentsTable';
import type { TableEdits } from './tableEdits';

/** The names shown before 더 보기. */
const NAMES_SHOWN = 3;

/**
 * 몰루로그에서 가져오기 (direction.md 67.4, 93; my students plan 5): the key, then a preview of the
 * students that change, each with its box. Nothing is written before 가져오기.
 */
export function MollulogImport({
  students,
  owned,
  table,
  returnFocus,
  onSaved,
  onClose,
}: {
  students: readonly Student[];
  owned: ReadonlyMap<number, MyStudent>;
  table: TableEdits;
  returnFocus: RefObject<HTMLElement | null>;
  /** The whole list after the write. */
  onSaved: (list: MyStudents) => void;
  onClose: () => void;
}) {
  const [read, setRead] = useState<MollulogStudents | null>(null);
  const saving = useRef(false);
  const close = () => {
    if (saving.current) return false;
    onClose();
  };
  return (
    <Dialog
      title="몰루로그에서 가져오기"
      onClose={close}
      className={read === null ? 'mys-dialog' : 'mys-dialog mys-import'}
      returnFocus={returnFocus}
      backdropClose={false}
    >
      {read === null ? (
        <KeyStep students={students} onRead={setRead} onCancel={close} />
      ) : (
        <PreviewStep
          read={read}
          students={students}
          owned={owned}
          table={table}
          saving={saving}
          onSaved={onSaved}
          onClose={onClose}
          onCancel={close}
        />
      )}
    </Dialog>
  );
}

/**
 * Step 1. The key stays in the field itself, not in a React state (which would also write it into
 * the page as an attribute), and the field is emptied when the step ends, read or closed. It is a
 * text field with no name and autocomplete off, so that no browser offers to save it.
 */
function KeyStep({
  students,
  onRead,
  onCancel,
}: {
  students: readonly Student[];
  onRead: (read: MollulogStudents) => void;
  onCancel: () => void;
}) {
  const ids = useId();
  const field = useRef<HTMLInputElement>(null);
  const reading = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<MollulogError | null>(null);
  const ok = useGameButton('ok', { small: true });
  const sub = useGameButton('sub', { small: true });

  useEffect(() => {
    const input = field.current;
    return () => {
      reading.current?.abort();
      if (input) input.value = '';
    };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const input = field.current;
    if (busy || !input) return;
    const controller = new AbortController();
    reading.current = controller;
    setBusy(true);
    setFailure(null);
    try {
      const known = new Set(students.map((student) => String(student.id)));
      const read = await readMollulog(input.value.trim(), known, controller.signal);
      if (!controller.signal.aborted) onRead(read);
    } catch (error) {
      if (controller.signal.aborted) return;
      const stopped = error as MollulogError;
      setFailure(stopped);
      setBusy(false);
      if (stopped.key) input.focus();
    }
  }

  return (
    <form onSubmit={submit} autoComplete="off" noValidate>
      <div className="mys-dialog-body">
        <div>
          <label htmlFor={`${ids}-key`} className="mys-field-label">
            몰루로그 API 키
          </label>
          <IgField
            ref={field}
            id={`${ids}-key`}
            className="mys-import-key"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            readOnly={busy}
            aria-invalid={failure?.key || undefined}
            aria-describedby={failure?.key ? `${ids}-error ${ids}-hint` : `${ids}-hint`}
          />
          <p id={`${ids}-hint`} className="hint mys-import-hint">
            키는 저장하지 않습니다. 이번 가져오기에만 쓰고, 브라우저에서 몰루로그로만 보냅니다.
          </p>
          <a
            className="text-action mys-import-link"
            href="https://mollulog.net/developers"
            target="_blank"
            rel="noopener noreferrer"
          >
            <ExternalIcon />키 받는 곳 <span className="visually-hidden">(새 탭)</span>
          </a>
        </div>
      </div>
      {failure && (
        <p id={`${ids}-error`} role="alert" className="error dialog-error">
          {failure.message}
        </p>
      )}
      <p className="dialog-actions mys-dialog-actions">
        <button type="button" className={sub.className} style={sub.style} onClick={onCancel}>
          취소
        </button>
        <button
          type="submit"
          className={ok.className}
          style={ok.style}
          aria-disabled={busy || undefined}
        >
          {busy ? '불러오는 중…' : '불러오기'}
        </button>
      </p>
    </form>
  );
}

/**
 * Step 2 (direction.md 93): the counts and the switch fixed at the head, then the owned students
 * that change, the new ones as faces and what is skipped, and the count's 가져오기. Every box starts
 * ticked; an untick is kept by student while the window is open.
 */
function PreviewStep({
  read,
  students,
  owned,
  table,
  saving,
  onSaved,
  onClose,
  onCancel,
}: {
  read: MollulogStudents;
  students: readonly Student[];
  owned: ReadonlyMap<number, MyStudent>;
  table: TableEdits;
  /** Holds the window open while the write is out. */
  saving: RefObject<boolean>;
  onSaved: (list: MyStudents) => void;
  onClose: () => void;
  onCancel: () => void;
}) {
  const ids = useId();
  const [keepLower, setKeepLower] = useState(true);
  const [unticked, setUnticked] = useState<ReadonlySet<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const head = useRef<HTMLDivElement>(null);
  const toast = useToast();
  const final = useGameButton('final', { small: true });
  const sub = useGameButton('sub', { small: true });
  const { updates, adds, unknown, unsaved, lower } = importPreview(
    read.rows,
    students,
    owned,
    new Set(table.edits.keys()),
    keepLower,
  );
  const writing = [...updates, ...adds].filter(({ student }) => !unticked.has(student.id));
  // The 「비움」 tags of the ticked rows, and the values a ticked new face leaves empty (it shows none).
  const ticked = (items: readonly ImportChange[]) =>
    items.filter(({ student }) => !unticked.has(student.id));
  const emptied =
    ticked(updates)
      .flatMap(({ values }) => values)
      .filter(({ kind }) => kind === 'emptied').length +
    ticked(adds).reduce((sum, change) => sum + change.emptied, 0);
  const nothing = updates.length + adds.length === 0;
  // While a table save is out, what it saves is not known yet.
  const held = busy || table.saving || writing.length === 0;
  const tick = (items: readonly ImportChange[], on: boolean) => {
    if (busy) return;
    const next = new Set(unticked);
    for (const { student } of items) {
      if (on) next.delete(student.id);
      else next.add(student.id);
    }
    setUnticked(next);
    setFailure(null);
  };

  // The button that was pressed went with step 1.
  useEffect(() => head.current?.focus(), []);

  async function write() {
    if (held) return;
    const rows = writing.map(({ student, spec }) => ({ studentId: student.id, spec }));
    saving.current = true;
    setBusy(true);
    setFailure(null);
    try {
      const list = await saveMyStudents(rows);
      onSaved(list);
      toast('done', `${rows.length}명을 가져왔습니다.`);
      onClose();
    } catch (error) {
      setFailure(errorMessage(error, '가져오지 못했습니다.'));
      setBusy(false);
    } finally {
      saving.current = false;
    }
  }

  const lowerLine = `${lower.students}명의 값 ${lower.values}개가 몰루로그 쪽이 더 낮습니다.${
    keepLower && lower.only > 0 ? ` 낮아지는 값만 있는 ${lower.only}명은 그대로 둡니다.` : ''
  }`;
  const unsavedShown = unsaved > 0 && !table.saving;

  return (
    <>
      <div className="mys-import-head">
        <div ref={head} tabIndex={-1} className="mys-import-tiles" aria-live="polite">
          {(
            [
              [updates.length, '바뀌는 학생'],
              [adds.length, '새로 추가'],
              [unknown.length + unsaved, '건너뜀'],
            ] as const
          ).map(([count, word]) => (
            <p key={word} className="mys-import-tile">
              <span className="mys-import-tile-count">{count}</span>{' '}
              <span className="mys-import-tile-word">{word}</span>
            </p>
          ))}
        </div>
        {lower.students > 0 && (
          <div>
            <label className="check mys-import-switch">
              <input
                type="checkbox"
                checked={keepLower}
                aria-disabled={busy || undefined}
                aria-describedby={`${ids}-lower`}
                onChange={() => {
                  if (busy) return;
                  setKeepLower(!keepLower);
                  setFailure(null);
                }}
              />
              <span>낮아지는 값은 지금 값 유지</span>
            </label>
            <p id={`${ids}-lower`} className="hint mys-import-switch-note">
              {lowerLine}
            </p>
          </div>
        )}
      </div>
      <div className="mys-dialog-body mys-import-body">
        {nothing && <p className="mys-import-none">바뀌는 학생이 없습니다.</p>}
        {updates.length > 0 && (
          <section aria-labelledby={`${ids}-updates`}>
            <SectionHead
              id={`${ids}-updates`}
              title={`바뀌는 학생 ${updates.length}명`}
              name="바뀌는 학생"
              items={updates}
              unticked={unticked}
              busy={busy}
              onTick={tick}
            />
            <ul className="mys-import-list" aria-label="바뀌는 학생">
              {updates.map((change) => (
                <li key={change.student.id}>
                  <label className="check mys-import-who">
                    <input
                      type="checkbox"
                      checked={!unticked.has(change.student.id)}
                      aria-disabled={busy || undefined}
                      onChange={(event) => tick([change], event.currentTarget.checked)}
                    />
                    <FaceAndName student={change.student} />{' '}
                    <span className="visually-hidden">가져오기</span>
                  </label>
                  <p className="mys-import-values">
                    {change.blank ? (
                      <span className="mys-import-value">값 새로 추가</span>
                    ) : (
                      change.values.map((value) => <ValueText key={value.label} value={value} />)
                    )}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}
        {adds.length > 0 && (
          <section aria-labelledby={`${ids}-adds`}>
            <SectionHead
              id={`${ids}-adds`}
              title={`새로 추가 ${adds.length}명`}
              name="새로 추가"
              items={adds}
              unticked={unticked}
              busy={busy}
              onTick={tick}
            />
            <p className="hint mys-import-note">
              몰루로그 값 그대로 보유로 추가합니다. 얼굴을 눌러 빼고 넣을 수 있습니다.
            </p>
            <ul className="mys-import-faces" aria-label="새로 추가">
              {adds.map((change) => (
                <li key={change.student.id}>
                  <FaceBox
                    student={change.student}
                    checked={!unticked.has(change.student.id)}
                    busy={busy}
                    onChange={(on) => tick([change], on)}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}
        {(unknown.length > 0 || emptied > 0 || unsavedShown) && (
          <section className="mys-import-skipped" aria-labelledby={`${ids}-skipped`}>
            <h3 id={`${ids}-skipped`}>건너뛰는 것</h3>
            {unknown.length > 0 && (
              <UnknownStudents names={unknown.map((uid) => read.names.get(uid) ?? `번호 ${uid}`)} />
            )}
            {emptied > 0 && (
              <p className="hint">
                <strong>범위를 벗어나 비운 값</strong>
                {`값 ${emptied}개는 비워 두고 가져옵니다(위 목록의 「비움」).`}
              </p>
            )}
            {unsavedShown && (
              <p className="hint">{`표에 저장하지 못한 값이 남은 학생 ${unsaved}명은 가져오지 않습니다.`}</p>
            )}
          </section>
        )}
      </div>
      {failure && (
        <p role="alert" className="error dialog-error">
          {failure}
        </p>
      )}
      <p className={nothing ? 'dialog-actions' : 'dialog-actions mys-dialog-actions'}>
        <button type="button" className={sub.className} style={sub.style} onClick={onCancel}>
          {nothing ? '닫기' : '취소'}
        </button>
        {!nothing && (
          <button
            type="button"
            className={final.className}
            style={final.style}
            aria-disabled={held || undefined}
            onClick={write}
          >
            {busy
              ? '가져오는 중…'
              : writing.length === 0
                ? '가져올 학생 없음'
                : `${writing.length}명 가져오기`}
          </button>
        )}
      </p>
    </>
  );
}

/** A section's sticky head: its h3 and the 「모두」 box, mixed while only some are ticked (93.6). */
function SectionHead({
  id,
  title,
  name,
  items,
  unticked,
  busy,
  onTick,
}: {
  id: string;
  title: string;
  /** The box's accessible name before 모두. */
  name: string;
  items: readonly ImportChange[];
  unticked: ReadonlySet<number>;
  busy: boolean;
  onTick: (items: readonly ImportChange[], on: boolean) => void;
}) {
  const box = useRef<HTMLInputElement>(null);
  const ticked = items.filter(({ student }) => !unticked.has(student.id)).length;
  const all = ticked === items.length;
  const mixed = ticked > 0 && !all;
  useEffect(() => {
    if (box.current) box.current.indeterminate = mixed;
  }, [mixed]);
  return (
    <div className="mys-import-section-head">
      <h3 id={id}>{title}</h3>
      <label className="check">
        <input
          ref={box}
          type="checkbox"
          checked={all}
          aria-disabled={busy || undefined}
          // A mixed box ticks all.
          onChange={() => onTick(items, !all)}
        />
        <span>
          <span className="visually-hidden">{name}</span> 모두
        </span>
      </label>
    </div>
  );
}

/** A new student as a 44px face with its box (93.4): greyed with no check when unticked. */
function FaceBox({
  student,
  checked,
  busy,
  onChange,
}: {
  student: Student;
  checked: boolean;
  busy: boolean;
  onChange: (on: boolean) => void;
}) {
  const face = useFace(student.imageUrl);
  return (
    <label className="check mys-import-face">
      <input
        type="checkbox"
        checked={checked}
        aria-disabled={busy || undefined}
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
      {face.src === null ? (
        <span className="student-face mys-import-face-pic mys-no-face" aria-hidden="true">
          <span className="portrait-shape">
            <span />
          </span>
        </span>
      ) : (
        <StudentFace face={face} size={44} className="student-face mys-import-face-pic" />
      )}
      <span className="mys-import-face-name" title={student.name}>
        {student.name}
      </span>{' '}
      <span className="visually-hidden">가져오기</span>
    </label>
  );
}

/** An empty value: 「—」 for the eye, 「없음」 for the ear (rules.md 12). */
function Value({ of }: { of: number | undefined }) {
  if (of !== undefined) return of;
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="visually-hidden">없음</span>
    </>
  );
}

/** 「{label} {old} → {new}」 with its mark or tag (93.3, 93.8). */
function ValueText({ value: { label, from, to, kind } }: { value: ImportValue }) {
  return (
    <span className="mys-import-value">
      {label} <Value of={from} /> →{' '}
      {kind === 'kept' ? (
        <>
          <s>{to ?? '없음'}</s>
          <span className="visually-hidden">, 지금 값</span>{' '}
          <Tag tone="muted" look="soft">
            유지
          </Tag>
        </>
      ) : kind === 'emptied' ? (
        <>
          <Value of={to} />{' '}
          <Tag tone="bad" look="soft">
            비움
          </Tag>
        </>
      ) : (
        <>
          {/* Mollulog's own "none" (전용무기 0) is a word, not an empty place. */}
          {to ?? '없음'}{' '}
          <span className={`mys-import-mark is-${kind}`} aria-hidden="true">
            {kind === 'up' ? '▲' : '▼'}
          </span>
          <span className="visually-hidden">{kind === 'up' ? '오름' : '내림'}</span>
        </>
      )}
    </span>
  );
}

/** 「우리 사이트에 아직 없는 학생 5명」 and the names, folded after three. */
function UnknownStudents({ names }: { names: readonly string[] }) {
  const [open, setOpen] = useState(false);
  const shown = open ? names : names.slice(0, NAMES_SHOWN);
  return (
    <div>
      <p className="hint mys-import-unknown">
        <strong>{`우리 사이트에 아직 없는 학생 ${names.length}명`}</strong>
        {shown.map((name, at) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: two students may have one name there
          <span key={at}>{`${name}${at < shown.length - 1 ? ', ' : ''}`}</span>
        ))}
      </p>
      {names.length > NAMES_SHOWN && (
        <button
          type="button"
          className="text-action mys-import-link"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? '접기' : '더 보기'}
        </button>
      )}
    </div>
  );
}
