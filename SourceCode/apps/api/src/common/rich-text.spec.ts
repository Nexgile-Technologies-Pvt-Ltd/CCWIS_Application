import { describe, expect, it } from 'vitest';
import { plainToRichText, richTextToPlain, sanitizeRichText } from './rich-text.js';

describe('rich text (increment 148)', () => {
  it('keeps the CJAMS formatting and normalises the tags', () => {
    expect(
      sanitizeRichText('<div><b>SYN</b> <i>child</i> <u>seen</u> <strike>no</strike></div><h1>H</h1>'),
    ).toBe('<p><strong>SYN</strong> <em>child</em> <u>seen</u> <s>no</s></p><h1>H</h1>');
  });

  it('drops attributes, unknown tags, scripts and comments, and escapes text', () => {
    expect(
      sanitizeRichText(
        '<p onclick="x()" style="color:red">a &lt; b <a href="javascript:x">link</a><img src=x onerror=y></p>' +
          '<script>alert(1)</script><!-- note --><style>p{}</style>c > d & e',
      ),
    ).toBe('<p>a &lt; b link</p>c &gt; d &amp; e');
  });

  it('closes what is left open and ignores stray closing tags', () => {
    expect(sanitizeRichText('<p><strong>open</em>')).toBe('<p><strong>open</strong></p>');
    expect(sanitizeRichText('<p>one<h2>two</h2>')).toBe('<p>one</p><h2>two</h2>');
  });

  it('is empty when only formatting or white space is left', () => {
    expect(sanitizeRichText('<p><br></p>')).toBeNull();
    expect(sanitizeRichText('   ')).toBeNull();
    expect(sanitizeRichText(null)).toBeNull();
  });

  it('derives plain text and converts plain text', () => {
    expect(richTextToPlain('<h1>Title</h1><p>a&amp;b<br>c</p>')).toBe('Title\na&b\nc');
    expect(plainToRichText('a < b\nc')).toBe('a &lt; b<br>c');
    expect(plainToRichText('  ')).toBeNull();
  });
});
