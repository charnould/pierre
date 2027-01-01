import { useState } from 'react'

import type { PendingQuestionnaire } from '@/features/chat/lib/chat-session-types'
import * as Q from '@/shared/components/ui/questionnaire'

export function QuestionCard(p: {
  pending: PendingQuestionnaire
  error?: string | null
  onAnswer: (answers: Array<{ question: string; answer: string }>) => Promise<boolean>
}) {
  const [submitting, setSubmitting] = useState(false)
  const { questions } = p.pending
  return (
    <div className="border-border bg-popover text-popover-foreground w-full rounded-xl border p-4 text-sm shadow-none">
      <Q.Questionnaire
        key={p.pending.toolCallId}
        defaultItem="q0"
        items={questions.map((q, i) => ({
          choices: q.choices.map((value) => ({ value })),
          name: `q${i}`,
          required: true
        }))}
        onSubmit={(e) => {
          e.preventDefault()
          if (submitting) return
          const fd = new FormData(e.currentTarget)
          const answers = questions.map((q, i) => {
            const raw = fd.get(`q${i}`)
            return {
              question: q.question,
              answer: typeof raw === 'string' ? raw : ''
            }
          })
          setSubmitting(true)
          void p.onAnswer(answers).finally(() => setSubmitting(false))
        }}
      >
        {questions.length > 1 && <Q.QuestionnaireProgress className="-mb-4" />}
        {questions.map((q, i) => (
          <Q.QuestionnaireItem key={i} name={`q${i}`} required>
            <Q.QuestionnaireTitle>{q.question}</Q.QuestionnaireTitle>
            <Q.QuestionnaireChoices>
              {q.choices.map((c) => (
                <Q.QuestionnaireChoice key={c} value={c}>
                  {c}
                </Q.QuestionnaireChoice>
              ))}
              <Q.QuestionnaireInput
                aria-label="Autre réponse"
                placeholder="Saisissez une autre réponse…"
                disabled={submitting}
              />
            </Q.QuestionnaireChoices>
            <Q.QuestionnaireError />
          </Q.QuestionnaireItem>
        ))}
        {p.error && (
          <p role="alert" className="text-destructive text-sm">
            {p.error}
          </p>
        )}
        <Q.QuestionnaireActions>
          <Q.QuestionnairePrevious disabled={submitting}>Précédent</Q.QuestionnairePrevious>
          <Q.QuestionnaireNext disabled={submitting}>Suivant</Q.QuestionnaireNext>
          <Q.QuestionnaireSubmit disabled={submitting}>
            {submitting ? 'Envoi…' : 'Répondre'}
          </Q.QuestionnaireSubmit>
        </Q.QuestionnaireActions>
      </Q.Questionnaire>
    </div>
  )
}
