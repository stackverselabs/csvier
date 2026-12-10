// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { collectText, countMatches, findRanges, openAncestors } from '../webview/src/panels/findInView';

function view(html: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = html;
  document.body.replaceChildren(root);
  return root;
}

describe('collectText', () => {
  it('keeps inline text together and separates blocks', () => {
    const root = view('<p>The <strong>new</strong> one</p><p>Next</p>');
    expect(collectText(root).text).toBe('The new one\nNext');
  });
  it('skips UI text marked data-nofind', () => {
    const root = view('<details open><summary><span>tags: </span><span data-nofind>Array(2)</span></summary><div>vip</div></details>');
    expect(collectText(root).text).toBe('tags: \nvip');
  });
});

describe('findRanges', () => {
  it('finds a match that runs across inline elements', () => {
    const root = view('<p>The <strong>new dashboard</strong> is <em>great</em>.</p>');
    const r = findRanges(root, /dashboard is great/giu);
    expect(r.map((x) => x.toString())).toEqual(['dashboard is great']);
  });
  it('does not match from one paragraph into the next', () => {
    const root = view('<p>end</p><p>start</p>');
    expect(findRanges(root, /endstart/g)).toHaveLength(0);
    expect(findRanges(root, /end\s+start/g)).toHaveLength(1);
  });
  it('finds every match in order and ignores empty matches', () => {
    const root = view('<pre>a1 b a2 <a href="#">a3</a></pre>');
    expect(findRanges(root, /a\d/g).map((x) => x.toString())).toEqual(['a1', 'a2', 'a3']);
    expect(findRanges(root, /x*/g)).toHaveLength(0);
  });
  it('opens collapsed nodes that hold a match', () => {
    const root = view('<details><summary>tags</summary><div>vip</div></details>');
    const r = findRanges(root, /vip/g);
    openAncestors(r, root);
    expect((root.querySelector('details') as HTMLDetailsElement).open).toBe(true);
  });
});

describe('countMatches', () => {
  it('counts non-empty matches in plain text', () => {
    expect(countMatches('[Docs](https://example.com/docs)', /example/g)).toBe(1);
    expect(countMatches('aaa', /a*/g)).toBe(1);
    expect(countMatches('', /a/g)).toBe(0);
  });
});
