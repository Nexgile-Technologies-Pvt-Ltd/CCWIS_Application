/**
 * Increment 147 (PRINT on the safety and risk assessments, DOWNLOAD on the instance grid, video v1
 * @43m38s, @56m42s): the filled assessment as shown read-only on the page — its record (times,
 * supervisor), every answer, grid and signature, and its history — opens alone in a new window and
 * prints (or saves as PDF from the print dialog). The page's own rendered nodes are copied; no HTML
 * string is built from the answers.
 * Increment 201 (A-5): moved to shared (both case pages).
 * Increment 223: Download is the server-generated PDF (`AssessmentPdfApi`); the HTML file download
 * that was here is gone. Print stays the HTML print of the page.
 */
const PRINT_CSS = [
  'body { font-family: system-ui, sans-serif; margin: 1.5rem; }',
  'table { border-collapse: collapse; margin: 0.5rem 0; }',
  'th, td { border: 1px solid currentColor; padding: 0.25rem 0.5rem; text-align: left; vertical-align: top; }',
  'fieldset { border: 1px solid currentColor; margin: 0 0 0.75rem; }',
  'button, canvas, dialog { display: none; }',
  'img { max-width: 280px; }',
].join('\n');

/** A copy of the rendered node in `doc`, with what was typed into its inputs kept. */
function snapshot(source: HTMLElement, doc: Document): Node {
  const copy = doc.importNode(source, true) as HTMLElement;
  // Inputs keep what was typed in their value property, not in the copied attribute. The copy may
  // live in another window, so its elements are checked by tag name (instanceof differs there).
  // Increment 181 (B:58): a select keeps its chosen option (it printed "Select…" before).
  const fields = 'input, textarea, select';
  const from = source.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(fields);
  copy.querySelectorAll<HTMLElement>(fields).forEach((el, i) => {
    const original = from[i];
    if (!original) return;
    const tag = el.tagName.toLowerCase();
    const type = el.getAttribute('type');
    if (tag === 'input' && (type === 'checkbox' || type === 'radio'))
      el.toggleAttribute('checked', (original as HTMLInputElement).checked);
    else if (tag === 'textarea') el.textContent = original.value;
    else if (tag === 'select') {
      const chosen = Array.from((original as HTMLSelectElement).selectedOptions, (o) => o.index);
      el.querySelectorAll('option').forEach((o, n) => o.toggleAttribute('selected', chosen.includes(n)));
    } else el.setAttribute('value', original.value);
  });
  return copy;
}

export function printAssessment(source: HTMLElement, title: string): void {
  const w = window.open('', '_blank');
  if (!w) return;
  const doc = w.document;
  doc.title = title;
  const style = doc.createElement('style');
  style.textContent = PRINT_CSS;
  doc.head.append(style);
  doc.body.append(snapshot(source, doc));
  w.focus();
  w.print();
}
