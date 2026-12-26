// The same few questions for each stock, answered in the owner's words and kept in this browser.
import { useStored } from "../screener/useStored";
import {
  ANSWER_LIMIT, cleanResearch, RESEARCH_KEY, RESEARCH_LIMIT, RESEARCH_QUESTIONS,
} from "../screener/watchlist";

export default function ResearchQuestions({ symbol }: { symbol: string }) {
  const [answers, update, saveFailed] = useStored(RESEARCH_KEY, cleanResearch);
  const full = Object.keys(answers).length >= RESEARCH_LIMIT;
  return (
    <section className="research" aria-label="Research questions">
      <h4>Research questions</h4>
      <p>Your answers stay in this browser. "Backup" saves a copy.</p>
      {RESEARCH_QUESTIONS.map(([id, question]) => {
        const key = `${symbol}|${id}`;
        return (
          <label key={key}>
            {question}
            <textarea rows={2} maxLength={ANSWER_LIMIT} value={answers[key] ?? ""}
              readOnly={full && !(key in answers)}
              onChange={(event) => update((current) => cleanResearch({ ...current, [key]: event.target.value }))} />
          </label>
        );
      })}
      {full && <p role="status">No room for more answers. Clear one you no longer need.</p>}
      {saveFailed && <p role="alert">This browser wouldn't save your answer. It will be lost when you reload.</p>}
    </section>
  );
}
