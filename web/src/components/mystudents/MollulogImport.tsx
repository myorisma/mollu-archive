import { type FormEvent, type RefObject, useEffect, useId, useRef, useState } from 'react';
import { type MyStudent, type MyStudents, type Student, saveMyStudents } from '../../api';
import { errorMessage } from '../../errorMessages';
import {
  importPreview,
  type MollulogError,
  type MollulogStudents,
  readMollulog,
} from '../../mollulog';
import { toggled } from '../../myStudents';
import { Dialog } from '../Dialog';
import { useGameButton } from '../GameButton';
import { IgField } from '../IgField';
import { ExternalIcon } from '../icons';
import { useToast } from '../Toast';
import { FaceAndName } from './StudentsTable';
import type { TableEdits } from './tableEdits';

/** The names shown before 더 보기. */
const NAMES_SHOWN = 3;

/**
 * 몰루로그에서 가져오기 (direction.md 67.4; my students plan 5): the key, then a preview of the
 * students that change, each with 유지 to keep ours. Nothing is written before 가져오기.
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
      className="mys-dialog"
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

/** Step 2: what would change, and 가져오기. */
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
  const [kept, setKept] = useState<readonly number[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const head = useRef<HTMLParagraphElement>(null);
  const toast = useToast();
  const final = useGameButton('final', { small: true });
  const sub = useGameButton('sub', { small: true });
  const { changes, unknown, unsaved } = importPreview(
    read.rows,
    students,
    owned,
    new Set(table.edits.keys()),
  );
  const writing = changes.filter(({ student }) => !kept.includes(student.id));
  const emptied = writing.reduce((sum, change) => sum + change.emptied, 0);
  // While a table save is out, what it saves is not known yet.
  const held = busy || table.saving;

  // The button that was pressed went with step 1.
  useEffect(() => head.current?.focus(), []);

  async function write() {
    if (held) return;
    const rows = writing.map(({ student, spec }) => ({ studentId: student.id, spec }));
    if (rows.length === 0) {
      setFailure('모든 학생을 유지로 두어 가져올 학생이 없습니다.');
      return;
    }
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

  return (
    <>
      <div className="mys-dialog-body">
        <p ref={head} tabIndex={-1} className="mys-import-count">
          {changes.length > 0 ? `바뀌는 학생 ${changes.length}명` : '바뀌는 학생이 없습니다.'}
        </p>
        {changes.length > 0 && (
          <ul className="mys-import-list" aria-label="바뀌는 학생">
            {changes.map(({ student, values }) => (
              <li key={student.id}>
                <FaceAndName student={student} />
                <p className="mys-import-values">
                  {values.map(({ text, cleared }) => (
                    <span key={text} className={cleared ? 'is-cleared' : undefined}>
                      {text}{' '}
                    </span>
                  ))}
                </p>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={kept.includes(student.id)}
                    aria-disabled={busy || undefined}
                    onChange={() => {
                      if (busy) return;
                      setKept(toggled(kept, student.id));
                      setFailure(null);
                    }}
                  />
                  <span>
                    유지 <span className="visually-hidden">{student.name}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
        {unsaved > 0 && !table.saving && (
          <p className="hint">{`표에 저장하지 못한 값이 남은 학생 ${unsaved}명은 가져오지 않습니다.`}</p>
        )}
        {unknown.length > 0 && (
          <UnknownStudents names={unknown.map((uid) => read.names.get(uid) ?? `번호 ${uid}`)} />
        )}
        {emptied > 0 && <p className="hint">{`범위를 벗어나 비운 값 ${emptied}개`}</p>}
      </div>
      {failure && (
        <p role="alert" className="error dialog-error">
          {failure}
        </p>
      )}
      <p className={changes.length > 0 ? 'dialog-actions mys-dialog-actions' : 'dialog-actions'}>
        <button type="button" className={sub.className} style={sub.style} onClick={onCancel}>
          {changes.length > 0 ? '취소' : '닫기'}
        </button>
        {changes.length > 0 && (
          <button
            type="button"
            className={final.className}
            style={final.style}
            aria-disabled={held || undefined}
            onClick={write}
          >
            {busy ? '가져오는 중…' : '가져오기'}
          </button>
        )}
      </p>
    </>
  );
}

/** "우리 사이트에 아직 없는 학생 5명: …", folded after three names. */
function UnknownStudents({ names }: { names: readonly string[] }) {
  const [open, setOpen] = useState(false);
  const shown = open ? names : names.slice(0, NAMES_SHOWN);
  return (
    <div>
      <p className="hint mys-import-unknown">
        {`우리 사이트에 아직 없는 학생 ${names.length}명: `}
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
