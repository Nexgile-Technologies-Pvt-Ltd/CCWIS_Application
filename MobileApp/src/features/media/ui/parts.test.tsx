import { fireEvent, render, screen } from '@testing-library/react-native';
import { ChoiceList, DetailsForm, MarksLayer, categoryText } from './parts';

const categories = [
  { key: 'case-records', label: 'Case records' },
  { key: 'court', label: 'Court documents' },
];

describe('media form parts', () => {
  it('offers categories as radio buttons and reports the choice', async () => {
    const onChange = jest.fn();
    await render(<ChoiceList label="Category" options={categories} value="case-records" onChange={onChange} />);
    expect(screen.getByRole('radio', { name: 'Case records' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Court documents' })).not.toBeChecked();
    await fireEvent.press(screen.getByRole('radio', { name: 'Court documents' }));
    expect(onChange).toHaveBeenCalledWith('court');
  });

  it('shows field problems and a fixed category without the chooser', async () => {
    await render(
      <DetailsForm
        title=""
        onTitle={jest.fn()}
        category={null}
        onCategory={jest.fn()}
        categories={categories}
        fixedCategory="injury-media"
        problems={[
          { field: 'title', code: 'REQUIRED', message: 'Enter a title.' },
          { field: 'sizeBytes', code: 'TOO_LARGE', message: 'Files can be up to 25 MB.' },
        ]}
      />,
    );
    expect(screen.getByText('Enter a title.')).toBeOnTheScreen();
    expect(screen.getByText('Files can be up to 25 MB.')).toBeOnTheScreen();
    expect(screen.getByText('Injury media')).toBeOnTheScreen();
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('draws the marks over the photo', async () => {
    const r = await render(
      <MarksLayer
        box={{ width: 400, height: 300 }}
        shapes={[
          { kind: 'arrow', from: [0.1, 0.1], to: [0.5, 0.5], colour: '#ffbe2e', width: 0.01 },
          { kind: 'ellipse', center: [0.5, 0.5], rx: 0.1, ry: 0.1, colour: '#00bde3', width: 0.01 },
        ]}
        draft={{ kind: 'path', points: [[0, 0], [1, 1]], colour: '#d83933', width: 0.01 }}
      />,
    );
    const json = JSON.stringify(r.toJSON());
    // The draft line is drawn on top of the saved marks.
    expect(json.match(/RNSVGPath/g)).toHaveLength(3);
    expect(json).toContain('M160 150 A40 30 0 1 0 240 150');
    expect(json).toContain('M0 0 L400 300');
    expect(categoryText('injury-media')).toBe('Injury media');
  });
});
