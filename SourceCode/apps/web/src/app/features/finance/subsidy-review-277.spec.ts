import { describe, expect, it } from 'vitest';
import { answerText, missingItems, REVIEW_WORDS, reviewStatus } from './subsidy-review-ui';

const yesNo = [
  { key: 'yes', label: 'Yes' },
  { key: 'no', label: 'No' },
];
const questions = [
  { key: 'a', label: 'Question A', options: yesNo },
  { key: 'b', label: 'Question B', options: yesNo },
];

/** Increment 277: what the annual review screens say. */
describe('annual review words (increment 277)', () => {
  it('shows the grid status words of the video', () => {
    expect(reviewStatus('review')).toEqual({ text: 'Review', tone: 'info' });
    expect(reviewStatus('approved')).toEqual({ text: 'Approved', tone: 'success' });
    expect(reviewStatus('denied').text).toBe('Denied');
  });

  it('names the signers by program (Q7)', () => {
    expect(REVIEW_WORDS.guardianship.signers.signer1).toBe('Primary caregiver');
    expect(REVIEW_WORDS.adoption.signers.signer1).toBe('Adoptive parent 1');
    expect(REVIEW_WORDS.adoption.title).toBe('Adoption annual review');
  });

  it('lists what still stops the review being sent', () => {
    const signers = REVIEW_WORDS.guardianship.signers;
    const empty = {
      reviewOn: '',
      answers: { a: 'yes' },
      completed: false,
      signer1SignedOn: '',
      signer2SignedOn: '',
      directorSignedOn: '',
    };
    expect(missingItems(empty, questions, signers)).toEqual([
      'the review date',
      '1 question',
      'Completed',
      'the primary caregiver sign date',
      'the director sign date',
    ]);
    expect(
      missingItems(
        {
          ...empty,
          reviewOn: '2026-01-28',
          answers: { a: 'yes', b: 'no' },
          completed: true,
          signer1SignedOn: '2025-12-05',
          directorSignedOn: '2025-12-05',
        },
        questions,
        signers,
      ),
    ).toEqual([]);
  });

  it('reads a saved answer', () => {
    expect(answerText(questions[0]!, 'yes')).toBe('Yes');
    expect(answerText(questions[0]!, undefined)).toBe('Not answered');
  });
});
