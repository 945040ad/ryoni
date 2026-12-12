import {
  ArrowElbowDownRightIcon as CornerDownRight, QuestionIcon as MessageCircleQuestion, SquareIcon as Square,
} from "@phosphor-icons/react";
import { useState } from "react";
import type { OmpQuestion, OmpQuestionTurn } from "../omp-chat-api";
import { Button } from "../ui/button";
import { OmpAnswerBody } from "./omp-transcript";

const statuses: Partial<Record<OmpQuestionTurn["status"], string>> = {
  running: "Thinking…",
  error: "OMP could not answer this question.",
  cancelled: "Stopped",
  interrupted: "Interrupted",
};

function QuestionExchange({ question, followUp, stop }: {
  question: OmpQuestion; followUp: () => void; stop: () => void;
}) {
  const turns = [question, ...(question.followUps ?? [])];
  const active = turns.at(-1)?.status === "running";
  return <article className="omp-question-card">
    <header>
      <MessageCircleQuestion size={14} aria-hidden="true" />
      <span>Side question</span>
      {active ? <Button type="button" size="icon-xs" variant="ghost-muted" aria-label="Stop side question" title="Stop side question" onClick={stop}><Square /></Button>
        : <Button type="button" size="xs" variant="ghost-muted" onClick={followUp}><CornerDownRight /> Follow up</Button>}
    </header>
    <div className="omp-question-body">
      {turns.map((turn, index) => <div key={index} className="omp-question-exchange">
        <p>{turn.question}</p>
        {turn.answer && <OmpAnswerBody text={turn.answer} />}
        {statuses[turn.status] && <small role={turn.status === "running" ? "status" : undefined}>{statuses[turn.status]}</small>}
      </div>)}
    </div>
  </article>;
}

export function OmpQuestions({ questions, followUp, stop }: {
  questions: OmpQuestion[]; followUp: (id: string) => void; stop: (id: string) => void;
}) {
  const [older, showOlder] = useState(false);
  if (!questions.length) return null;
  const sorted = [...questions].reverse();
  const visible = older ? sorted : sorted.slice(-1);
  return <section className="omp-side-questions" aria-label="Side questions">
    {questions.length > 1 && <Button type="button" size="xs" variant="ghost-muted" aria-expanded={older}
      onClick={() => showOlder(!older)}>{older ? "Hide earlier questions" : `Show ${questions.length - 1} earlier ${questions.length === 2 ? "question" : "questions"}`}</Button>}
    {visible.map(question => <QuestionExchange key={question.id} question={question}
      followUp={() => followUp(question.id)} stop={() => stop(question.id)} />)}
  </section>;
}
