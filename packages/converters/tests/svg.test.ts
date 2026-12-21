/**
 * svg.test.ts — inline <svg> → sanitized inline box (strict allowlist).
 */
import { describe, test, expect } from 'bun:test';
import { convert } from './helpers.ts';

const box = (html: string, opts = {}) => {
  const r = convert(html, opts);
  const run = r.frame.paragraphs[0]?.children.find((c) => c.type === 'inline-box');
  return { r, run, svg: run ? r.inlineBoxes[run.inlineWidget!.id!] : undefined };
};

describe('inline svg', () => {
  test('simple drawing kept, sized from width/height', () => {
    const { run, svg, r } = box('<p>x <svg width="20" height="10" viewBox="0 0 2 1"><rect width="2" height="1" fill="red"/></svg></p>');
    expect(run!.inlineWidget).toMatchObject({ width: 20, height: 10 });
    expect(svg).toContain('<rect width="2" height="1" fill="red">');
    expect(svg).toContain('viewBox="0 0 2 1"');
    expect(r.warnings).toEqual([]);
    expect(r.dropped).toEqual([]);
  });

  test('size from viewBox, then 300 × 150; em lengths', () => {
    expect(box('<svg viewBox="0 0 40 30"></svg>').run!.inlineWidget).toMatchObject({ width: 40, height: 30 });
    expect(box('<svg></svg>').run!.inlineWidget).toMatchObject({ width: 300, height: 150 });
    expect(box('<svg width="2em" viewBox="0 0 2 1"></svg>').run!.inlineWidget).toMatchObject({ width: 32, height: 16 });
  });

  test('script, style, foreignObject, animation, event handlers removed', () => {
    const { svg, r } = box(
      '<svg width="10" height="10" onload="alert(1)"><script>alert(1)</script><style>*{}</style>' +
      '<foreignObject><div>x</div></foreignObject><set attributeName="href" to="javascript:alert(1)"/>' +
      '<circle r="5" onclick="alert(1)"/></svg>',
    );
    expect(svg).not.toMatch(/script|style|foreignObject|<set|onload|onclick|alert/i);
    expect(svg).toContain('<circle r="5">');
    expect(r.warnings.some((w) => w.code === 'svg-sanitized')).toBe(true);
  });

  test('external references removed, #id references kept and prefixed', () => {
    const { svg } = box(
      '<svg width="10" height="10"><defs><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient></defs>' +
      '<rect width="10" height="10" fill="url(#g)"/><use href="https://evil.example/x.svg#a"/><use href="#g"/>' +
      '<rect fill="url(https://evil.example/p)" width="1" height="1"/><image href="https://evil.example/i.png"/></svg>',
    );
    expect(svg).not.toContain('evil');
    expect(svg).toMatch(/<linearGradient id="(svg-\d+)-g">/);
    const id = /id="(svg-\d+-g)"/.exec(svg!)![1];
    expect(svg).toContain(`fill="url(#${id})"`);
    expect(svg).toContain(`<use href="#${id}">`);
    expect(svg).not.toContain('<image');
  });

  test('javascript: in links and style values removed; <a> unwrapped', () => {
    const { svg } = box('<svg width="5" height="5"><a href="javascript:alert(1)"><rect width="5" height="5" style="fill:red;background:url(javascript:x)"/></a></svg>');
    expect(svg).not.toMatch(/javascript|<a/);
    expect(svg).toContain('style="fill:red"');
  });

  test('text escaped', () => {
    const { svg } = box('<svg width="5" height="5"><text>a &lt;b&gt; &amp;</text></svg>');
    expect(svg).toContain('<text>a &lt;b&gt; &amp;</text>');
  });

  test("inlineSvg: 'drop' records it in dropped[]", () => {
    const r = convert('<p>a<svg width="1" height="1"></svg></p>', { inlineSvg: 'drop' });
    expect(r.dropped.map((d) => d.tag)).toEqual(['svg']);
    expect(Object.keys(r.inlineBoxes)).toHaveLength(0);
  });

  test('two svgs with the same id do not collide', () => {
    const r = convert('<p><svg width="1" height="1"><g id="a"/></svg><svg width="1" height="1"><g id="a"/></svg></p>');
    const ids = Object.values(r.inlineBoxes).map((s) => /id="([^"]+)"/.exec(s)![1]);
    expect(new Set(ids).size).toBe(2);
  });
});
