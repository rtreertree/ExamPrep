import { useOpenAttempt, useInitialAttempt } from "../lib/attemptNavigation";
import { Selector } from "../components/Selector";
import { NotationEditor } from "../components/NotationEditor";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useBlocker, useLocation, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Flag, List } from "lucide-react";
import { itemsOf } from "../../shared/content";
import {
  MAX_NOTE_CHARACTERS,
  own,
  type Response,
  type RetryMode,
} from "../../shared/attempts";
import { api, download, type Attempt } from "../lib/api";
import { useResource, useUnsaved } from "../lib/hooks";
import { useAttempt } from "../lib/useAttempt";
import { useAuth } from "../lib/auth";
import { libraryReturnPath } from "../lib/libraryRoute";
import { readPracticeRecoveryFile } from "../lib/practiceRecovery";
import {
  readingSize,
  readingSizeOptions,
  saveReadingSize,
  type ReadingSize,
} from "../lib/readingSize";
import {
  Button,
  Dialog,
  ErrorNotice,
  Field,
  LoadingRows,
  Notice,
  SaveStatus,
  StudyMeter,
} from "../components/ui";
import { StudyContent } from "../components/StudyContent";
import { ScoreSummary } from "../components/ScoreSummary";
import { FlashcardStage } from "../components/FlashcardStage";
import { PracticeTimer } from "../components/PracticeTimer";
import { ExamQuestionMap } from "../components/ExamQuestionMap";
import { AnswerReview } from "./AnswerReview";
import { ReviewSetDialog } from "./ReviewSetDialog";
import {
  PracticeNavigationDialog,
  PracticeRecoveryDialog,
  PracticeSubmitDialog,
} from "./PracticeDialogs";
import { summarizePractice } from "./practiceSummary";
import "./exam-practice.css";
export function PracticePage() {
  return <PracticeRoute key={useLocation().key} />;
}
function PracticeRoute() {
  const { id } = useParams();
  const initial = useInitialAttempt(id);
  const previous = useLocation().state?.returnTo;
  const returnTo =
    typeof previous === "string" &&
    /^(\/history($|\?)|\/review\/[^/?#]+($|\?))/.test(previous)
      ? previous
      : libraryReturnPath(previous);
  const returnLabel = returnTo.startsWith("/history")
    ? "History"
    : returnTo.startsWith("/review/")
      ? "Review queue"
      : "Library";
  const {
    data: fetched,
    error,
    loading,
    refresh,
  } = useResource<Attempt>(initial ? null : `/attempts/${id}`);
  const data = initial ?? fetched;
  if (loading)
    return (
      <div className="focus-loading">
        <LoadingRows label="Loading practice session" />
      </div>
    );
  if (error)
    return (
      <div className="focus-loading">
        <Link to={returnTo}>← {returnLabel}</Link>
        <ErrorNotice error={error} retry={refresh} />
      </div>
    );
  return data ? (
    <Practice
      key={data.id}
      initial={data}
      returnTo={returnTo}
      returnLabel={returnLabel}
    />
  ) : null;
}
function Practice({
  initial,
  returnTo,
  returnLabel,
}: {
  initial: Attempt;
  returnTo: string;
  returnLabel: string;
}) {
  const { user } = useAuth();
  const state = useAttempt(initial, user!.id);
  const { attempt, position, responses, busy, dirty } = state;
  const doc = attempt.snapshot;
  const isExam = doc.kind === "exam";
  const items = itemsOf(doc);
  const itemIds = useMemo(() => items.map((item) => item.id), [items]);
  const item = items[position];
  const r = own(responses, item.id);
  const openAttempt = useOpenAttempt();
  const [confirm, setConfirm] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [textSizeOpen, setTextSizeOpen] = useState(false);
  const [size, setSize] = useState(() => readingSize(user!.id));
  const [createReviewSet, setCreateReviewSet] = useState(false);
  const [retryError, setRetryError] = useState<Error>();
  const [recoveryFileError, setRecoveryFileError] = useState<Error>();
  const [retrying, setRetrying] = useState<RetryMode>();
  const [navFilter, setNavFilter] = useState("all");
  const [lastRating, setLastRating] = useState<{
    id: string;
    index: number;
    previous?: Response;
  }>();
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const questionHeading = useRef<HTMLHeadingElement>(null);
  const questionStage = useRef<HTMLElement>(null);
  const moving = useRef(false);
  const [focusQuestion, setFocusQuestion] = useState<number>();
  const [studyDirection, setStudyDirection] = useState<"forward" | "backward">(
    "forward",
  );
  useEffect(() => {
    if (attempt.status === "in_progress" || !state.recoveryReady) return;
    const frame = requestAnimationFrame(() => resultHeading.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [attempt.status, state.recoveryReady]);
  useEffect(() => {
    if (focusQuestion !== position || navOpen || confirm) return;
    const frame = requestAnimationFrame(() => {
      (questionHeading.current ?? questionStage.current)?.focus({
        preventScroll: true,
      });
      const top = questionStage.current?.getBoundingClientRect().top;
      if (top !== undefined && (top < 0 || top > window.innerHeight / 2)) {
        questionStage.current?.scrollIntoView({
          block: "start",
          behavior: "instant",
        });
      }
      setFocusQuestion(undefined);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusQuestion, position, navOpen, confirm]);
  useUnsaved(dirty);
  const blocker = useBlocker(dirty);
  function response(
    next: Response | undefined,
    immediate: boolean | "manual" = true,
  ) {
    const { flagged, confidence, note } = r ?? {};
    updateResponse({ flagged, confidence, note, ...next }, immediate);
  }
  function updateResponse(
    next: Response,
    immediate: boolean | "manual" = true,
  ) {
    const values = Object.assign(Object.create(null), responses);
    if (Object.values(next).some((value) => value !== undefined))
      values[item.id] = next;
    else delete values[item.id];
    state.change(values, position, immediate);
  }
  async function go(index: number) {
    if (!isExam) {
      setStudyDirection(index < position ? "backward" : "forward");
      if (await state.moveTo(index)) {
        setNavOpen(false);
        if (index !== position) setFocusQuestion(index);
      }
      return;
    }
    if (moving.current) return;
    moving.current = true;
    setStudyDirection(index < position ? "backward" : "forward");
    try {
      if (await state.moveTo(index)) {
        setNavOpen(false);
        setConfirm(false);
        setFocusQuestion(index);
      }
    } finally {
      moving.current = false;
    }
  }
  function toggleFlag() {
    updateResponse({ ...r, flagged: r?.flagged ? undefined : true });
  }
  async function rate(rating: "known" | "review_again") {
    if (busy) return;
    setStudyDirection("forward");
    setLastRating({ id: item.id, index: position, previous: r });
    const values = {
      ...responses,
      [item.id]: { ...r, revealed: true, rating },
    };
    const next = Math.min(position + 1, items.length - 1);
    state.change(values, next);
    if (next !== position) setFocusQuestion(next);
  }
  async function retry(mode: RetryMode) {
    if (retrying) return;
    setRetrying(mode);
    setRetryError(undefined);
    try {
      if (!(await state.flush())) return;
      const next = await api<Attempt>(`/attempts/${attempt.id}/retry`, "POST", {
        mode,
      });
      openAttempt(next.id, returnTo, next);
    } catch (e) {
      setRetryError(e as Error);
    } finally {
      setRetrying(undefined);
    }
  }
  const inProgress = attempt.status === "in_progress";
  const summary = useMemo(
    () => summarizePractice(doc, responses, attempt.status),
    [doc, responses, attempt.status],
  );
  const {
    retryCount,
    flagged,
    uncertain,
    incorrectIds,
    examMapItems,
    pending,
    writtenAnswered,
    omissions,
    unanswered,
    flaggedCount,
    firstMistake,
  } = summary;
  const omissionIndexes = useMemo(() => new Set(omissions), [omissions]);
  const nextPending = pending.find((i) => i > position) ?? pending[0];
  const confirmedPending =
    attempt.result?.selfAssessed?.pendingCount ?? pending.length;
  const retryOptions = (
    [
      {
        mode: "mistakes",
        label: isExam ? "Retry mistakes" : "Review again",
        count: retryCount,
      },
      {
        mode: "unreviewed",
        label: "Study unreviewed cards",
        count: isExam ? 0 : unanswered,
      },
      {
        mode: "flagged",
        label: "Practice flagged items",
        count: flagged ? itemsOf(flagged).length : 0,
      },
      {
        mode: "low_confidence",
        label: "Practice low-confidence items",
        count: uncertain ? itemsOf(uncertain).length : 0,
      },
    ] satisfies {
      mode: RetryMode;
      label: string;
      count: number;
    }[]
  ).filter(({ count }) => count > 0);
  const reviewQueue =
    returnLabel === "Review queue"
      ? returnTo
      : attempt.reviewMode && attempt.studySetId
        ? `/review/${attempt.studySetId}`
        : null;
  function recoveryDownload(checkpoint = state.localCopy()) {
    download(
      JSON.stringify(
        {
          ...checkpoint,
          title: doc.title,
          prompts: Object.fromEntries(
            items
              .filter((it) => Object.hasOwn(checkpoint.changes, it.id))
              .map((it) => [it.id, "prompt" in it ? it.prompt : it.front]),
          ),
        },
        null,
        2,
      ),
      "practice-answer-recovery.json",
    );
  }
  const questionMap = isExam ? (
    <ExamQuestionMap
      key={attempt.status}
      questions={examMapItems}
      position={position}
      stage={attempt.status}
      disabled={state.submitting}
      onJump={(index) => void go(index)}
    />
  ) : null;
  const cardMapStart = Math.max(0, Math.min(position - 1, items.length - 4));
  if (!state.recoveryReady)
    return (
      <div className="focus-loading">
        <LoadingRows />
      </div>
    );
  return (
    <div
      className={`practice-frame${isExam ? " exam-frame" : ""}`}
      data-direction={studyDirection}
    >
      <a className="skip-link" href="#practice-main">
        Skip to practice content
      </a>
      <header className="focus-header navigation-surface">
        <div className="focus-brand">
          <Link className="button secondary" to={returnTo}>
            <ArrowLeft size={18} />
            {returnLabel}
          </Link>
        </div>
        <strong>{doc.title}</strong>
        <SaveStatus
          state={state.status}
          retry={
            state.error && !state.conflict
              ? () => void state.flush()
              : undefined
          }
        />
        <div className="practice-rail-tools">
          {isExam ? (
            <aside className="exam-map-rail" aria-labelledby="exam-map-heading">
              <h2 id="exam-map-heading">Question navigation</h2>
              {navOpen ? null : questionMap}
            </aside>
          ) : (
            <nav aria-label="Card navigation">
              <h2>Card navigation</h2>
              <div className="practice-card-map">
                {items
                  .slice(cardMapStart, cardMapStart + 4)
                  .map((entry, offset) => {
                    const index = cardMapStart + offset;
                    return (
                      <Button
                        key={entry.id}
                        aria-label={`Card ${index + 1}`}
                        aria-current={position === index ? "step" : undefined}
                        disabled={state.submitting}
                        onClick={() => void go(index)}
                      >
                        {index + 1}
                      </Button>
                    );
                  })}
              </div>
            </nav>
          )}
          <Button variant="quiet" onClick={() => setTextSizeOpen(true)}>
            Study text size
          </Button>
        </div>
      </header>
      <main className="focus-main" id="practice-main" tabIndex={-1}>
        <div className="practice-wayfinding">
          <span className="practice-position" aria-hidden="true">
            {position + 1}
          </span>
          <div className="practice-wayfinding-content">
            {isExam ? (
              <div className="exam-progress">
                <div className="exam-progress-header">
                  <h2
                    className="practice-route-label"
                    ref={questionHeading}
                    tabIndex={-1}
                  >
                    Question {position + 1} of {items.length}
                  </h2>
                  {inProgress ? (
                    <p role="status" className="muted">
                      <strong>
                        {items.length - unanswered} of {items.length} answered
                      </strong>
                    </p>
                  ) : null}
                  {inProgress && attempt.settings?.timerMinutes ? (
                    <PracticeTimer
                      startedAt={attempt.startedAt}
                      minutes={attempt.settings.timerMinutes}
                      exam
                    />
                  ) : null}
                  <Button
                    className="exam-picker"
                    aria-label={`Question ${position + 1} of ${items.length}`}
                    aria-haspopup="dialog"
                    onClick={() => setNavOpen(true)}
                  >
                    <List size={16} aria-hidden="true" />
                    Questions
                  </Button>
                </div>
                {inProgress ? (
                  <StudyMeter
                    total={items.length}
                    value={items.length - unanswered}
                    label="Questions answered"
                  />
                ) : null}
              </div>
            ) : (
              <>
                {inProgress && attempt.settings?.timerMinutes ? (
                  <PracticeTimer
                    startedAt={attempt.startedAt}
                    minutes={attempt.settings.timerMinutes}
                  />
                ) : null}
                <div className="practice-progress">
                  <StudyMeter
                    total={items.length}
                    value={position + 1}
                    label="Study position"
                  />
                  <Button variant="quiet" onClick={() => setNavOpen(true)}>
                    Card {position + 1} of {items.length}
                  </Button>
                </div>
                <p role="status" className="muted completion-count">
                  {items.length - unanswered} rated · {unanswered} unreviewed
                </p>
                <span className="sr-only" aria-live="polite">
                  Card {position + 1} of {items.length}.{" "}
                  {attempt.status === "completed"
                    ? "Assessment and saving complete."
                    : ""}
                </span>
              </>
            )}
          </div>
          <Button
            variant="quiet"
            className="practice-text-size"
            aria-label="Study text size"
            onClick={() => setTextSizeOpen(true)}
          >
            Text size
          </Button>
        </div>
        <ErrorNotice error={state.error} />
        {state.error ? (
          <Notice tone="warning">
            <p>
              {state.checkpointStatus === "saved"
                ? "Could not confirm a save. A recovery checkpoint is saved on this device. You can restore it the next time you open this attempt."
                : "Could not confirm a save. Retry, or download a recovery copy before leaving."}
            </p>
            <Button onClick={() => recoveryDownload()}>
              Download my unsaved answers
            </Button>
          </Notice>
        ) : null}
        {state.conflict ? (
          <Notice tone="warning">
            <p>
              A newer save exists. Load it to compare with your local progress.
            </p>
            <div className="actions">
              <Button onClick={() => window.location.reload()}>
                Load confirmed progress
              </Button>
            </div>
          </Notice>
        ) : null}
        {attempt.sourceAttemptId ? (
          <p className="muted">
            Retry from{" "}
            <Link
              to={`/practice/${attempt.sourceAttemptId}`}
              state={{ returnTo }}
            >
              a previous attempt
            </Link>
          </p>
        ) : null}
        {!inProgress ? (
          <section className="results-intro">
            <h1 ref={resultHeading} tabIndex={-1}>
              {attempt.status === "reviewing"
                ? "Finish self-assessment"
                : doc.kind === "exam"
                  ? "Exam results"
                  : "Session complete"}
            </h1>
            <p className="muted">
              {attempt.status === "reviewing"
                ? "Your submitted answers are frozen. Compare your written work with the reference answers."
                : "Your results are saved to your account."}
            </p>
            {attempt.status === "completed" ? (
              <p className="muted">
                This attempt uses the original version of the set from when you
                began.
                {attempt.sourceAttemptId
                  ? " This retry score covers only its subset of items."
                  : ""}
              </p>
            ) : null}
            <ScoreSummary result={attempt.result} />
            {attempt.status === "reviewing" ? (
              <div className="assessment-queue">
                <p role="status">
                  {writtenAnswered - confirmedPending} of {writtenAnswered}{" "}
                  written answers assessed. Written score is provisional until
                  all assessments save.
                </p>
              </div>
            ) : null}
            {attempt.status === "completed" && retryCount && !isExam ? (
              <details>
                <summary>{retryCount} cards to review again</summary>
                <div className="question-nav">
                  {items.map((it, i) =>
                    incorrectIds.has(it.id) ? (
                      <Button key={it.id} onClick={() => void go(i)}>
                        Card {i + 1} ·{" "}
                        {own(responses, it.id)?.rating ? "Rated" : "Unreviewed"}
                      </Button>
                    ) : null,
                  )}
                </div>
              </details>
            ) : null}
            {attempt.status === "completed" ? (
              <div className="actions">
                {retryOptions.map(({ mode, label, count }, index) => (
                  <Button
                    key={mode}
                    variant={index === 0 ? "primary" : "secondary"}
                    disabled={!!retrying}
                    busy={retrying === mode}
                    onClick={() => void retry(mode)}
                  >
                    {label} ({count})
                  </Button>
                ))}
                {firstMistake >= 0 ? (
                  <Button onClick={() => void go(firstMistake)}>
                    Review first mistake
                  </Button>
                ) : null}
                <Button
                  disabled={busy || !!retrying}
                  onClick={async () => {
                    if (await state.flush()) setCreateReviewSet(true);
                  }}
                >
                  Create review set
                </Button>
                {reviewQueue || !retryOptions.length ? (
                  <Link
                    className={`button ${retryOptions.length ? "secondary" : "primary"}`}
                    to={
                      reviewQueue ??
                      (returnLabel === "Library" ? returnTo : "/library")
                    }
                  >
                    {reviewQueue
                      ? "Return to review queue"
                      : "Return to library"}
                  </Link>
                ) : null}
                <Link
                  className="button secondary"
                  to={returnLabel === "History" ? returnTo : "/history"}
                >
                  View history
                </Link>
              </div>
            ) : null}
            <ErrorNotice error={retryError} />
          </section>
        ) : null}
        {doc.kind === "exam" && "type" in item ? (
          <section className="question-stage" ref={questionStage} key={item.id}>
            <div className="question-heading">
              <div className="exam-question-meta">
                <p className="muted">
                  {item.type === "single_choice"
                    ? "Single choice"
                    : "Written answer"}
                </p>
              </div>
              <Button
                variant="quiet"
                className="exam-flag"
                aria-pressed={r?.flagged ?? false}
                disabled={state.submitting}
                onClick={toggleFlag}
              >
                <Flag size={16} aria-hidden="true" />
                Flag for later
              </Button>
              <div className="study-prompt">
                <StudyContent
                  source={item.prompt}
                  label={`question ${position + 1}`}
                />
              </div>
            </div>
            {item.type === "single_choice" ? (
              <fieldset
                className="answer-options"
                disabled={!inProgress || state.submitting}
              >
                <legend className="sr-only">Choose one answer</legend>
                {item.options.map((option, i) => (
                  <label
                    className={`answer-option ${r?.selectedOptionId === option.id ? "selected" : ""} ${!inProgress && option.id === item.answer ? "correct" : ""} ${!inProgress && r?.selectedOptionId === option.id && option.id !== item.answer ? "incorrect" : ""}`}
                    key={option.id}
                  >
                    <input
                      type="radio"
                      name={item.id}
                      value={option.id}
                      checked={r?.selectedOptionId === option.id}
                      onChange={() => response({ selectedOptionId: option.id })}
                    />
                    <span className="mono">{String.fromCharCode(65 + i)}.</span>
                    <StudyContent source={option.text} />
                    {!inProgress && option.id === item.answer ? (
                      <span className="result-label positive">
                        Correct answer
                      </span>
                    ) : null}
                    {!inProgress && r?.selectedOptionId === option.id ? (
                      <span className="result-label">Your choice</span>
                    ) : null}
                  </label>
                ))}
                {inProgress && r?.selectedOptionId ? (
                  <Button variant="quiet" onClick={() => response(undefined)}>
                    Clear answer
                  </Button>
                ) : null}
              </fieldset>
            ) : inProgress ? (
              <>
                <Field
                  label="Your answer"
                  hint="Write your reasoning. Markdown and LaTeX are supported."
                >
                  <NotationEditor
                    key={item.id}
                    answerType={item.answerType}
                    className="written-answer"
                    readOnly={state.submitting}
                    value={r?.text ?? ""}
                    onChange={(value) => response({ text: value }, false)}
                  />
                </Field>
                {r?.text ? (
                  <details className="answer-preview">
                    <summary>Preview your answer</summary>
                    <StudyContent source={r.text} label="your answer" />
                  </details>
                ) : null}
              </>
            ) : null}
            {!inProgress ? (
              <AnswerReview
                question={item}
                response={r}
                reviewing={attempt.status === "reviewing"}
                busy={busy}
                onChange={response}
              />
            ) : null}
          </section>
        ) : doc.kind === "flashcards" && "front" in item ? (
          <section
            ref={questionStage}
            tabIndex={-1}
            aria-label={`Card ${position + 1}`}
          >
            {inProgress ? (
              <>
                {lastRating ? (
                  <Button
                    disabled={busy}
                    onClick={async () => {
                      const values = {
                        ...responses,
                        [lastRating.id]: {
                          ...own(responses, lastRating.id),
                          revealed: true,
                          rating: lastRating.previous?.rating,
                        },
                      };
                      setStudyDirection("backward");
                      state.change(values, lastRating.index);
                      setFocusQuestion(lastRating.index);
                      setLastRating(undefined);
                    }}
                  >
                    Undo last rating
                  </Button>
                ) : null}
                <FlashcardStage
                  key={item.id}
                  card={item}
                  position={position}
                  revealed={!!r?.revealed}
                  busy={busy}
                  onReveal={() => response({ revealed: true })}
                  onRate={(rating) => void rate(rating)}
                />
                <p className="muted flashcard-rating-hint">
                  Rating saves and moves to the next card. “Review again”
                  selects it for a later retry.
                </p>
                {r?.rating ? (
                  <p className="muted">
                    Saved rating:{" "}
                    {r.rating === "known" ? "Known" : "Review again"}
                  </p>
                ) : null}
              </>
            ) : (
              <div className="flashcard-review">
                <h2>Card {position + 1}</h2>
                <StudyContent source={item.front} label="card front" />
                <h3>Answer</h3>
                <StudyContent source={item.back} label="card back" />
                <p className="muted">
                  Rating:{" "}
                  {r?.rating === "known"
                    ? "Known"
                    : r?.rating === "review_again"
                      ? "Review again"
                      : "Unreviewed"}
                </p>
              </div>
            )}
          </section>
        ) : null}
        <details
          className="practice-annotations"
          key={`annotations-${item.id}`}
        >
          <summary>
            {isExam
              ? "Study notes and confidence"
              : `Study notes and flags${r?.flagged ? " · Flagged" : ""}`}
          </summary>
          <div className="stack">
            {!isExam ? (
              <Button
                aria-pressed={r?.flagged ?? false}
                disabled={state.submitting}
                onClick={toggleFlag}
              >
                Flag for later
              </Button>
            ) : null}
            <Field label="Confidence">
              <Selector
                value={r?.confidence ?? ""}
                disabled={state.submitting}
                onValueChange={(value) =>
                  updateResponse({
                    ...r,
                    confidence: (value || undefined) as Response["confidence"],
                  })
                }
                options={[
                  { value: "", label: "Not recorded" },
                  { value: "low", label: "Low" },
                  { value: "medium", label: "Medium" },
                  { value: "high", label: "High" },
                ]}
              />
            </Field>
            <Field
              label="Private study note"
              hint="Saved with this attempt. Study-set exports exclude it."
            >
              <textarea
                rows={3}
                value={r?.note ?? ""}
                disabled={state.submitting}
                onChange={(event) =>
                  updateResponse(
                    {
                      ...r,
                      note:
                        Array.from(event.target.value)
                          .slice(0, MAX_NOTE_CHARACTERS)
                          .join("") || undefined,
                    },
                    false,
                  )
                }
              />
            </Field>
          </div>
        </details>
        <footer className="study-footer">
          <Button
            disabled={position === 0 || state.submitting}
            onClick={() => void go(position - 1)}
          >
            <ArrowLeft size={16} />
            Previous
          </Button>
          <div className="actions">
            {position < items.length - 1 ? (
              <Button
                variant={inProgress && isExam ? "primary" : "secondary"}
                disabled={state.submitting}
                onClick={() => void go(position + 1)}
              >
                Next
                <ArrowRight size={16} />
              </Button>
            ) : null}
            {inProgress ? (
              <Button
                variant={
                  isExam && position === items.length - 1
                    ? "primary"
                    : "secondary"
                }
                disabled={busy}
                onClick={() => setConfirm(true)}
              >
                {isExam ? "Review and submit" : "Finish session"}
              </Button>
            ) : null}
            {attempt.status === "reviewing" ? (
              <Button
                variant="primary"
                disabled={state.submitting || nextPending === undefined}
                onClick={() => void go(nextPending)}
              >
                Next unassessed answer
              </Button>
            ) : null}
          </div>
        </footer>
        <details>
          <summary>Practice recovery tools</summary>
          <Field
            label="Open a practice recovery copy"
            hint="Choose a recovery file for this attempt and account."
          >
            <input
              type="file"
              accept=".json,application/json"
              disabled={busy || dirty}
              onChange={async (event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                setRecoveryFileError(undefined);
                try {
                  state.addRecovery(
                    await readPracticeRecoveryFile(file, user!.id, attempt.id),
                  );
                } catch (error) {
                  setRecoveryFileError(error as Error);
                }
              }}
            />
          </Field>
          <ErrorNotice error={recoveryFileError} />
        </details>
      </main>
      {textSizeOpen ? (
        <Dialog title="Study text size" onClose={() => setTextSizeOpen(false)}>
          <p>Choose a size for study text on this device.</p>
          <div className="actions">
            {readingSizeOptions.map(({ value, label }) => (
              <Button
                key={value}
                aria-pressed={size === value}
                onClick={() => {
                  setSize(value);
                  saveReadingSize(user!.id, value);
                  setTextSizeOpen(false);
                }}
              >
                {label}
              </Button>
            ))}
          </div>
        </Dialog>
      ) : null}
      {confirm ? (
        <PracticeSubmitDialog
          kind={doc.kind}
          itemIds={itemIds}
          unanswered={unanswered}
          flaggedCount={flaggedCount}
          writtenAnswered={writtenAnswered}
          omissions={omissions}
          position={position}
          error={state.error}
          busy={busy}
          submitting={state.submitting}
          onClose={() => setConfirm(false)}
          onJump={async (index) => {
            if (isExam) await go(index);
            else if (await state.moveTo(index)) setConfirm(false);
          }}
          onDownload={() => recoveryDownload()}
          onSubmit={async () => {
            if (await state.submit()) setConfirm(false);
          }}
        />
      ) : null}
      {createReviewSet && attempt.status === "completed" ? (
        <ReviewSetDialog
          content={doc}
          responses={responses}
          onClose={() => setCreateReviewSet(false)}
        />
      ) : null}
      {navOpen ? (
        <PracticeNavigationDialog
          questionMap={questionMap}
          error={state.error}
          itemIds={itemIds}
          status={attempt.status}
          navFilter={navFilter}
          setNavFilter={setNavFilter}
          flagged={!!flagged}
          uncertain={!!uncertain}
          omissions={omissionIndexes}
          incorrectIds={incorrectIds}
          responses={responses}
          submitting={state.submitting}
          position={position}
          onClose={() => setNavOpen(false)}
          onJump={go}
        />
      ) : null}
      {blocker.state === "blocked" ? (
        <Dialog
          title="Progress is not saved yet"
          onClose={() => blocker.reset()}
        >
          <p>
            {state.checkpointStatus === "saved"
              ? "A recovery checkpoint is saved on this device if you leave before syncing."
              : "Save your latest progress before leaving, or return to keep working."}
          </p>
          <ErrorNotice error={state.error} />
          <Button onClick={() => recoveryDownload()}>
            Download recovery copy
          </Button>
          <div className="actions">
            <Button onClick={() => blocker.reset()}>Return to practice</Button>
            <Button
              variant="primary"
              busy={busy}
              onClick={async () => {
                if (await state.flush()) blocker.proceed();
              }}
            >
              Save and leave
            </Button>
            <Button variant="quiet" onClick={() => blocker.proceed()}>
              Leave without saving
            </Button>
          </div>
        </Dialog>
      ) : null}
      {state.recovery ? (
        <PracticeRecoveryDialog
          checkpoint={state.recovery}
          attempt={attempt}
          error={state.recoveryError}
          onRestore={state.restoreRecovery}
          onDiscard={state.discardRecovery}
          onClose={state.dismissRecovery}
          onDownload={recoveryDownload}
        />
      ) : null}
    </div>
  );
}
