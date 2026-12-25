import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { planContentArt, writeTexture, type PlannedTexture } from './content-art';

const MANNEQUIN = join(import.meta.dirname, '../characters/mannequin');

// Every mannequin texture drawn from an SVG source (ticket 0319).
const IN_SCOPE = [
  'body-plain',
  'face-neutral',
  'face-angry',
  'staff',
  'hips-plain',
  'pelvis-plain',
  'thigh-left-plain',
  'thigh-right-plain',
  'shin-left-plain',
  'shin-right-plain',
  'upper-arm-left-plain',
  'upper-arm-right-plain',
  'forearm-left-plain',
  'forearm-right-plain',
];

/** The pixel width and height of a PNG: 8 signature bytes, then the IHDR chunk (length, type, width, height). */
function pngSize(png: Buffer): number[] {
  expect(png.toString('latin1', 12, 16)).toBe('IHDR');
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
}

describe('mannequin art', () => {
  const plan = new Map(planContentArt(MANNEQUIN).map((texture) => [texture.id, texture]));

  it.each(IN_SCOPE)('%s: the committed PNG has the size its SVG source declares', (id) => {
    const texture = plan.get(id);
    expect(texture?.source, 'the texture has a source').toBeTruthy();
    const svg = readFileSync(texture!.source!, 'utf8');
    const declared = /<svg[^>]*\swidth="(\d+)"\s+height="(\d+)"/.exec(svg);
    expect(declared, 'the source declares integer pixel width and height').not.toBeNull();
    const size = [Number(declared![1]), Number(declared![2])];

    expect(pngSize(readFileSync(texture!.output!)), 'the character package PNG').toEqual(size);
  });

  it("covers exactly the manifest's textures: the SVG-drawn ones and body-robe by hand", () => {
    const manifest = JSON.parse(readFileSync(join(MANNEQUIN, 'assets/manifest.json'), 'utf8')) as {
      textures: Record<string, string>;
    };
    expect([...plan.keys()].sort()).toEqual(Object.keys(manifest.textures).sort());
    const drawn = [...plan.values()].filter((texture) => texture.source !== null);
    expect(drawn.map((texture) => texture.id).sort()).toEqual([...IN_SCOPE].sort());
    expect(plan.get('body-robe')).toEqual({
      id: 'body-robe',
      source: null,
      output: null,
      flip: false,
    });
  });
});

describe('planContentArt on fixture packages', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'content-art-'));
  });
  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  /** Writes a package with this manifest, part list and SVG files; `undefined` omits the file. */
  function fixture(
    textures: Record<string, string> | undefined,
    parts: Record<string, unknown> | undefined,
    svgs: readonly string[],
  ): string {
    mkdirSync(join(tmp, 'assets'));
    mkdirSync(join(tmp, 'art'));
    if (textures !== undefined) {
      writeFileSync(
        join(tmp, 'assets/manifest.json'),
        JSON.stringify({ schemaVersion: 1, textures }),
      );
    }
    if (parts !== undefined) writeFileSync(join(tmp, 'art/parts.json'), JSON.stringify(parts));
    for (const svg of svgs)
      writeFileSync(join(tmp, 'art', svg), '<svg width="2" height="2"></svg>');
    return tmp;
  }

  // An arena-shaped package: its texture ids are backdrop layers, not rig parts.
  const ARENA = { 'backdrop-far': 'layers/far.png', floor: 'layers/floor.png' };

  it('resolves each output to the manifest path in assets/, with flip and a hand-committed entry', () => {
    const dir = fixture(
      { ...ARENA, 'floor-left': 'layers/floor-left.png', banner: 'banner.png' },
      {
        'backdrop-far': { source: 'far.svg' },
        floor: { source: 'floor.svg' },
        'floor-left': { source: 'floor.svg', flip: true },
        banner: { source: null },
      },
      ['far.svg', 'floor.svg'],
    );
    expect(planContentArt(dir)).toEqual<PlannedTexture[]>([
      {
        id: 'backdrop-far',
        source: join(dir, 'art/far.svg'),
        output: join(dir, 'assets/layers/far.png'),
        flip: false,
      },
      {
        id: 'floor',
        source: join(dir, 'art/floor.svg'),
        output: join(dir, 'assets/layers/floor.png'),
        flip: false,
      },
      {
        id: 'floor-left',
        source: join(dir, 'art/floor.svg'),
        output: join(dir, 'assets/layers/floor-left.png'),
        flip: true,
      },
      { id: 'banner', source: null, output: null, flip: false },
    ]);
  });

  it('1: a manifest texture with no part-list entry names the texture id', () => {
    const dir = fixture(ARENA, { 'backdrop-far': { source: 'far.svg' } }, ['far.svg']);
    expect(() => planContentArt(dir)).toThrow(/"floor".*parts\.json/);
  });

  it('2: a part-list entry naming a missing SVG names the file', () => {
    const dir = fixture(
      ARENA,
      { 'backdrop-far': { source: 'far.svg' }, floor: { source: 'floor.svg' } },
      ['far.svg'],
    );
    expect(() => planContentArt(dir)).toThrow(/floor\.svg does not exist/);
  });

  it('3: a part-list id not in the manifest names the id', () => {
    const dir = fixture(
      ARENA,
      {
        'backdrop-far': { source: 'far.svg' },
        floor: { source: 'floor.svg' },
        ceiling: { source: 'floor.svg' },
      },
      ['far.svg', 'floor.svg'],
    );
    expect(() => planContentArt(dir)).toThrow(/"ceiling".*manifest\.json/);
  });

  it('4: an SVG in art/ that no entry uses names the file', () => {
    const dir = fixture(
      ARENA,
      { 'backdrop-far': { source: 'far.svg' }, floor: { source: 'floor.svg' } },
      ['far.svg', 'floor.svg', 'stray.svg'],
    );
    expect(() => planContentArt(dir)).toThrow(/stray\.svg.*parts\.json/);
  });

  it('5: a missing manifest or part list names the missing file', () => {
    expect(() => planContentArt(fixture(undefined, {}, []))).toThrow(/Missing .*manifest\.json/);
    rmSync(join(tmp, 'assets'), { recursive: true });
    rmSync(join(tmp, 'art'), { recursive: true });
    expect(() => planContentArt(fixture(ARENA, undefined, []))).toThrow(/Missing .*parts\.json/);
  });

  it('6: a part-list entry without a source names the texture id and parts.json', () => {
    const dir = fixture(ARENA, { 'backdrop-far': { source: 'far.svg' }, floor: {} }, ['far.svg']);
    expect(() => planContentArt(dir)).toThrow(/"floor".*parts\.json/);
    expect(() => planContentArt(dir)).not.toThrow(/The "path" argument/);
  });

  it('7: invalid JSON in the part list or manifest names the file', () => {
    const dir = fixture(ARENA, undefined, []);
    writeFileSync(join(dir, 'art/parts.json'), '{ "floor": { "source": null }, }');
    expect(() => planContentArt(dir)).toThrow(/^Invalid JSON in .*parts\.json: .+/);
    writeFileSync(join(dir, 'assets/manifest.json'), '{ "textures": {}, }');
    expect(() => planContentArt(dir)).toThrow(/^Invalid JSON in .*manifest\.json: .+/);
  });
});

describe('writeTexture', () => {
  it('creates missing parent folders and writes the bytes', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'content-art-'));
    try {
      const output = join(tmp, 'assets/textures/parts/x.png');
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
      writeTexture(output, png);
      expect(readFileSync(output)).toEqual(png);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
