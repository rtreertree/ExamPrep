import { useEffect, useRef } from "react";
import { Eye } from "lucide-react";
import type { Card } from "../../shared/content";
import { Button } from "./ui";
import { StudyContent } from "./StudyContent";
export function FlashcardStage({
  card,
  position,
  revealed,
  busy,
  onReveal,
  onRate,
}: {
  card: Card;
  position: number;
  revealed: boolean;
  busy: boolean;
  onReveal: () => void;
  onRate: (rating: "known" | "review_again") => void;
}) {
  const revealRequested = useRef(false);
  const face = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!revealed || !revealRequested.current) return;
    revealRequested.current = false;
    face.current?.focus({ preventScroll: true });
  }, [revealed]);
  return (
    <>
      <div className="flashcard-stage" aria-live="polite">
        <div
          ref={face}
          className="flashcard-face"
          data-revealed={revealed}
          tabIndex={-1}
        >
          <p className="card-face-label">{revealed ? "Answer" : "Question"}</p>
          <div className="study-prompt">
            <StudyContent
              source={revealed ? card.back : card.front}
              label={`card ${position + 1} ${revealed ? "back" : "front"}`}
            />
          </div>
        </div>
      </div>
      {revealed ? (
        <details>
          <summary>Show question</summary>
          <StudyContent source={card.front} label="revealed card question" />
        </details>
      ) : null}
      {revealed ? (
        <div className="rating-actions">
          <Button disabled={busy} onClick={() => onRate("review_again")}>
            Review again
          </Button>
          <Button
            variant="primary"
            className="supporting-primary"
            disabled={busy}
            onClick={() => onRate("known")}
          >
            Known
          </Button>
        </div>
      ) : (
        <Button
          variant="primary"
          className="reveal-answer"
          disabled={busy}
          onClick={() => {
            revealRequested.current = true;
            onReveal();
          }}
        >
          <Eye size={16} aria-hidden="true" />
          Reveal answer
        </Button>
      )}
    </>
  );
}
