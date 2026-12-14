import type { THEME_FILE_TYPES } from '@/constants';
import type { Theme } from '@/types';
import type { Worker } from '@youcan/cli-kit';
import { Env, Form, Http, Path } from '@youcan/cli-kit';
import { overrides, settings } from './listing';

export async function execute(
  theme: Theme,
  op: 'save' | 'delete',
  type: typeof THEME_FILE_TYPES[number],
  name: string,
  logger: Worker.Logger | null = null,
  folder: string = type,
): Promise<void> {
  try {
    if (folder === type && await overrides(theme, type, name)) {
      return;
    }

    const path = Path.join(theme.root, folder, name);

    const payload: Record<string, Form.FormDataResolvable> = {
      file_name: name,
      file_type: type,
      file_operation: op,
    };

    if (op === 'save') {
      payload.file_content = theme.listing && type === 'config' && name === 'settings_data.json'
        ? new Blob([await settings(theme)])
        : await Form.file(path);
    }

    await Http.post(
      `${Env.apiHostname()}/themes/${theme.theme_id}/update`,
      {
        body: Form.convert(payload),
      },
    );

    logger && logger.write(`[${op === 'save' ? 'updated' : 'deleted'}] - ${Path.join(type, name)}`);
  }
  catch (err) {
    if (err instanceof Error && logger) {
      logger.write(`[error] - ${Path.join(type, name)}\n${err.message}`);

      return;
    }

    throw err;
  }
}
