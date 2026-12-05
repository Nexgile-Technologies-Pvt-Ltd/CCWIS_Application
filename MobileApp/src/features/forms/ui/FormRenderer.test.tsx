import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useState } from 'react';
import { VisitsPlatformProvider, type VisitsPlatform } from '@/features/visits/hooks';
import type { SpeechEvents, SpeechToTextEngine } from '@/features/visits/speech/types';
import type { FormResponse } from '@/core/shared';
import { SAFETY_ASSESSMENT } from '../../../../../SourceCode/packages/model/src/defaults/cps-ir.forms';
import { FAMILY_RISK } from '../../../../../SourceCode/packages/model/src/defaults/assessments-family-risk';
import { SAFE_C } from '../../../../../SourceCode/packages/model/src/defaults/assessments-safe-c';
import { placeholderForm } from '../../../../../SourceCode/packages/model/src/defaults/assessments-templates';
import { FormRenderer, type RendererProps } from './FormRenderer';

const OPTIONS = {
  'safety-decision': [
    { key: 'safe', label: 'Safe' },
    { key: 'safe-with-plan', label: 'Safe with a safety plan' },
    { key: 'unsafe', label: 'Unsafe' },
  ],
};

async function setup(over: Partial<RendererProps> = {}) {
  const changes: FormResponse[] = [];
  const props: RendererProps = {
    definition: SAFETY_ASSESSMENT,
    answers: {},
    onChange: (a) => changes.push(a),
    onSign: jest.fn(),
    readOnly: false,
    errors: [],
    options: OPTIONS,
    attributes: {},
    timeZone: 'America/Chicago',
    ...over,
  };
  await render(<FormRenderer {...props} />);
  return changes;
}

describe('the form renderer (MOB-FORM-01)', () => {
  it('shows the CCWIS form’s sections, questions and code-table options', async () => {
    await setup();
    expect(screen.getByText('Safety threats observed')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Child lacks adequate supervision' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Safe with a safety plan' })).toBeTruthy();
  });

  it('answers into the response shape CCWIS checks', async () => {
    const changes = await setup();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'No safety threats observed' }));
    expect(changes.at(-1)).toEqual({ threatNone: true });
    await fireEvent.press(screen.getByRole('radio', { name: 'Unsafe' }));
    expect(changes.at(-1)).toEqual({ decision: 'unsafe' });
  });

  it('shows a question only when its condition holds (visibleWhen)', async () => {
    await setup({ answers: { decision: 'safe' } });
    expect(screen.queryByText('Safety plan summary')).toBeNull();
    await screen.unmount();
    await setup({ answers: { decision: 'safe-with-plan' } });
    expect(screen.getByText('Safety plan summary')).toBeTruthy();
  });

  it('shows CCWIS’s message beside the question it names', async () => {
    await setup({ errors: [{ field: 'decision', code: 'REQUIRED', message: 'Safety decision is required' }] });
    expect(screen.getByText('Safety decision is required')).toBeTruthy();
  });

  it('shows a short required hint and a single add affordance in the safety assessment', async () => {
    const dangers = SAFE_C.sections.find((section) => section.key === 'dangers')!;
    const plan = SAFE_C.sections.find((section) => section.key === 'plan')!;
    const question = dangers.fields.find((field) => field.key === 'd6')!;
    const repeatedMessage = `${question.label} is required`;
    const changes = await setup({
      definition: { ...SAFE_C, sections: [dangers, plan] },
      answers: { d1: 'yes' },
      errors: [{ field: question.key, code: 'REQUIRED', message: repeatedMessage }],
      options: { 'yes-no': [{ key: 'yes', label: 'Yes' }, { key: 'no', label: 'No' }] },
    });

    expect(screen.getByText('Select Yes or No.')).toBeTruthy();
    expect(screen.queryByText(repeatedMessage)).toBeNull();
    expect(screen.queryByText('+ ADD ANOTHER')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'ADD ANOTHER' }));
    expect(changes.at(-1)).toMatchObject({ signers: [{}] });
  });

  it('read-only shows the answers without inputs', async () => {
    await setup({ readOnly: true, answers: { decision: 'unsafe' } });
    expect(screen.getByText('Unsafe')).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Safe' })).toBeNull();
  });

  it('summarizes the household and edits one member at a time without changing the response format', async () => {
    const section = FAMILY_RISK.sections.find((s) => s.fields.some((f) => f.prefillRows === 'case.members'))!;
    const definition = { ...FAMILY_RISK, sections: [{ ...section, fields: section.fields.filter((f) => f.prefillRows === 'case.members') }] };
    const members: Record<string, string>[] = [
      { name: 'Maya Reed', relationship: 'Child', dob: '2016-05-12' },
      { name: 'Leah Reed', relationship: 'Mother' },
      { name: 'Owen Reed', relationship: 'Brother' },
    ];
    const changes: FormResponse[] = [];
    function Form() {
      const [answers, setAnswers] = useState<FormResponse>({ members });
      return (
        <FormRenderer
          definition={definition}
          answers={answers}
          onChange={(next) => {
            changes.push(next);
            setAnswers(next);
          }}
          onSign={jest.fn()}
          readOnly={false}
          errors={[{ field: 'members.1.relationship', code: 'REQUIRED', message: 'Check the relationship' }]}
          options={{ 'case.persons': [{ key: 'leah', label: 'Leah Reed' }] }}
          attributes={{}}
          timeZone="America/Chicago"
        />
      );
    }

    await render(<Form />);
    expect(screen.getByRole('button', { name: /^Maya Reed/ }).props.accessibilityState.expanded).toBe(false);
    expect(screen.getByRole('button', { name: /^Owen Reed/ })).toBeTruthy();
    expect(screen.getByText('Child · May 12, 2016')).toBeTruthy();
    expect(screen.getByText('Check the relationship')).toBeTruthy();
    expect(screen.queryByLabelText('Name')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: /^Maya Reed/ }));
    expect(screen.getByRole('button', { name: /^Date of birth:/ })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Leah Reed' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Primary Caregiver: Select' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Leah Reed' }));
    expect(changes.at(-1)).toEqual({ members: [{ ...members[0], caregiver: 'leah' }, ...members.slice(1)] });

    await fireEvent.press(screen.getByRole('button', { name: /^Leah Reed/ }));
    expect(screen.getByRole('button', { name: /^Maya Reed/ }).props.accessibilityState.expanded).toBe(false);
    expect(screen.getByLabelText('Name').props.value).toBe('Leah Reed');

    await fireEvent.press(screen.getByRole('button', { name: 'Add member' }));
    expect(screen.getByRole('button', { name: 'Household member 4' }).props.accessibilityState.expanded).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Remove member' }));
    expect(changes.at(-1)).toEqual({ members: [{ ...members[0], caregiver: 'leah' }, ...members.slice(1)] });
  });

  it('pre-filled read-only fields and a signature field on the placeholder form', async () => {
    const def = placeholderForm({ key: 'shelter-care-authorization', title: 'Shelter Care', group: 'placement-education', cps: true, inHome: true });
    await setup({ definition: def, answers: { workerName: 'Jordan Ellis' } });
    expect(screen.getByLabelText('Case Worker Name: Jordan Ellis')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign' })).toBeTruthy();
  });

  it('MOB-VIS-05: a text answer can be dictated; each phrase goes after the last', async () => {
    let events: SpeechEvents | null = null;
    const stt: SpeechToTextEngine = {
      requestPermission: async () => 'granted',
      capabilities: async () => ({ available: true, onDevice: true, canDownloadOffline: false }),
      start: (_o, e) => {
        events = e;
      },
      stop: () => events?.onEnd(),
      abort: () => events?.onEnd(),
    };
    const platform = {
      speechToText: () => stt,
      textToSpeech: () => ({ maxInputLength: () => 4000, speak: () => undefined, stop: async () => undefined }),
      isConnected: async () => false,
      language: () => 'en-US',
    } as VisitsPlatform;
    const latest: FormResponse[] = [];
    function Form() {
      const [answers, setAnswers] = useState<FormResponse>({ decision: 'safe-with-plan', planSummary: 'Grandmother stays.' });
      return (
        <FormRenderer
          definition={SAFETY_ASSESSMENT}
          answers={answers}
          onChange={(a) => {
            latest.push(a);
            setAnswers(a);
          }}
          readOnly={false}
          errors={[]}
          options={OPTIONS}
          attributes={{}}
          timeZone="America/Chicago"
          onSign={jest.fn()}
        />
      );
    }
    await render(
      <VisitsPlatformProvider platform={platform}>
        <Form />
      </VisitsPlatformProvider>,
    );
    await fireEvent.press(screen.getByLabelText('Dictate into Safety plan summary'));
    await waitFor(() => expect(events).not.toBeNull());
    await act(async () => events!.onStart());
    await act(async () => events!.onResult('until Friday', true));
    await act(async () => events!.onResult('and checks in daily', true));
    await waitFor(() =>
      expect(latest.at(-1)).toEqual({ decision: 'safe-with-plan', planSummary: 'Grandmother stays. until Friday and checks in daily' }),
    );
    expect(screen.getByLabelText('Safety plan summary').props.value).toBe('Grandmother stays. until Friday and checks in daily');
  });

  it('a read-only form offers no dictation', async () => {
    await setup({ readOnly: true, answers: { decision: 'safe-with-plan', planSummary: 'SYN plan' } });
    expect(screen.queryByLabelText(/^Dictate into/)).toBeNull();
  });

  it('removes an existing assessment signature and keeps the other answers', async () => {
    const definition = placeholderForm({ key: 'shelter-care-authorization', title: 'Shelter Care', group: 'placement-education', cps: true, inHome: true });
    const changes = await setup({ definition, answers: { workerName: 'Jordan Ellis', caseworkerSignature: 'data:image/png;base64,iVBORw0KGgo=' } });

    expect(screen.getByRole('button', { name: 'Sign again' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Remove signature' }));
    expect(changes.at(-1)).toEqual({ workerName: 'Jordan Ellis' });
  });
});
