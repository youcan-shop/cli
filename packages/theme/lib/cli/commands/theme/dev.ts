import type { FileDescriptor, Metadata, Store } from '@/types';
import type { Worker } from '@youcan/cli-kit';
import { execute } from '@/cli/services/dev/execute';
import { settings } from '@/cli/services/dev/listing';
import ThemeWorker from '@/cli/services/dev/worker';
import { LISTING_FILE_TYPES, THEME_FILE_TYPES, THEME_FOLDER_ALIASES } from '@/constants';
import { ThemeCommand } from '@/util/theme-command';
import { load } from '@/util/theme-loader';
import { Flags } from '@oclif/core';
import { Cli, Crypto, Env, Filesystem, Http, Path, Session, Tasks, UI } from '@youcan/cli-kit';

interface Context {
  cmd: Dev;
  store?: Store;
  metadata?: Metadata;
  workers: Worker.Interface[];
}

export default class Dev extends ThemeCommand {
  static description = 'Start a theme development server and preview your changes';

  static flags = {
    ...Cli.commonFlags,
    listing: Flags.string({
      env: 'YC_FLAG_LISTING',
      description: 'The preset to preview, applies its files from listings/<preset>',
    }),
  };

  async run() {
    const { flags } = await this.parse(Dev);
    const theme = { ...await load(), listing: flags.listing };

    if (theme.listing) {
      await settings(theme);
    }

    await Session.authenticate(this);

    const context = await Tasks.run<Context>({ cmd: this, workers: [] }, [
      {
        title: 'Fetching theme metadata...',
        async task(ctx) {
          const store = await Http.get<{ domain: string; slug: string }>(`${Env.apiHostname()}/me`);

          ctx.store = {
            slug: store.slug,
            domain: store.domain,
          };

          const metadata = await Http.get<Metadata>(`${Env.apiHostname()}/themes/${theme.theme_id}/metadata`);
          theme.metadata = metadata;
        },
      },
      {
        title: 'Syncing theme files, please wait...',
        async task() {
          for (const type of THEME_FILE_TYPES) {
            const descriptors = theme.metadata![type] as FileDescriptor[] ?? [];
            const alias = Object.keys(THEME_FOLDER_ALIASES).find(a => THEME_FOLDER_ALIASES[a] === type);
            const folder = alias && !(await Filesystem.exists(Path.resolve(theme.root, type))) ? alias : type;
            const directory = Path.resolve(theme.root, folder);

            const present = await Filesystem.exists(directory)
              ? type === 'listings'
                ? await Filesystem.glob(`*/{${LISTING_FILE_TYPES.join(',')}}/*`, { cwd: directory, posix: true })
                : await Filesystem.readdir(directory)
              : [];

            if (type === 'config') {
              const order = ['settings_schema.json', 'settings_data.json'];
              descriptors.sort((a, b) => order.indexOf(a.file_name) - order.indexOf(b.file_name));
            }

            for (const file of present.filter(f => !descriptors.find(d => d.file_name === f))) {
              const path = Path.resolve(directory, file);
              const isDir = await Filesystem.isDirectory(path);

              if (isDir) {
                continue;
              }

              await execute(theme, 'save', type, file, null, folder);
            }

            for (const descriptor of descriptors) {
              const path = Path.resolve(directory, descriptor.file_name);
              if ((await Filesystem.isDirectory(path)) || !(await Filesystem.exists(path))) {
                await execute(theme, 'delete', type, descriptor.file_name, null, folder);
                continue;
              }

              const buffer = await Filesystem.readFile(path);
              const hash = Crypto.sha1(buffer);

              if (hash !== descriptor.hash) {
                await execute(theme, 'save', type, descriptor.file_name, null, folder);
              }
            }
          }

          if (theme.listing) {
            for (const file of await Filesystem.glob(`listings/${theme.listing}/{${LISTING_FILE_TYPES.join(',')}}/*`, { cwd: theme.root, nodir: true, posix: true })) {
              const [, , type, name] = file.split('/') as [string, string, typeof LISTING_FILE_TYPES[number], string];

              await execute(theme, 'save', type, name, null, Path.dirname(file));
            }
          }
        },
      },
      {
        title: 'Preparing dev processes...',
        async task(ctx) {
          ctx.workers = [
            new ThemeWorker(ctx.cmd, ctx.store!, theme),
          ];

          await Promise.all(ctx.workers.map(async w => await w.boot()));
        },
      },
    ]);

    UI.renderDevOutput({ hotKeys: [], cmd: this });

    await Promise.all(context.workers.map(async w => await w.run()));
  }
}
