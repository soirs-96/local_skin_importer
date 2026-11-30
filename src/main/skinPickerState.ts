import { app } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { SkinPickerPrefs } from '../shared/skinPicker';

/**
 * 选人选皮推荐的偏好设置(默认不自动换皮,由用户自行决定是否开启)。
 */

const STATE_FILENAME = 'skin-picker.json';

function stateFilePath(): string {
  return path.join(app.getPath('userData'), STATE_FILENAME);
}

export function readSkinPickerPrefs(): SkinPickerPrefs {
  try {
    const raw = JSON.parse(fs.readFileSync(stateFilePath(), 'utf-8')) as {
      autoEquipBest?: unknown;
    };
    return {
      autoEquipBest: raw?.autoEquipBest === true
    };
  } catch {
    return { autoEquipBest: false };
  }
}

export function writeSkinPickerPrefs(prefs: Partial<SkinPickerPrefs>): SkinPickerPrefs {
  const current = readSkinPickerPrefs();
  const merged: SkinPickerPrefs = {
    autoEquipBest: prefs.autoEquipBest ?? current.autoEquipBest
  };
  try {
    fs.writeFileSync(stateFilePath(), JSON.stringify(merged), 'utf-8');
  } catch {
    // 落盘失败不影响本次运行
  }
  return merged;
}
