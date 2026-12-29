import { describe, expect, it } from 'vitest';

import { testObject, testProject } from '../test/fixtures';
import { imageBackground } from './background';
import { projectAssetIds, withAssetIds } from './project-assets';

const image = (id: string, assetId: string) => testObject(id, { source: { type: 'image', assetId, width: 10, height: 10 } });
const project = testProject({
  objects: [image('o1', 'a2'), testObject('o2'), image('o3', 'a1'), image('o4', 'a2')],
  environment: { background: imageBackground('a1'), shapes: [], drawing: { tiles: {} } },
});

describe('projectAssetIds', () => {
  it('lists the images of the background and of the objects, once each', () => {
    expect(projectAssetIds(project)).toEqual(['a1', 'a2']);
    expect(projectAssetIds(testProject())).toEqual([]);
  });

  it('counts a hidden object: its image is still used', () => {
    expect(projectAssetIds(testProject({ objects: [{ ...image('o', 'a9'), visible: false }] }))).toEqual(['a9']);
  });
});

describe('withAssetIds', () => {
  it('follows new ids everywhere, and keeps unknown ones', () => {
    const next = withAssetIds(project, new Map([['a2', 'b2']]));
    expect(projectAssetIds(next)).toEqual(['a1', 'b2']);
    expect(next.objects[1]).toBe(project.objects[1]);
  });
});
