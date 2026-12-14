import type { App, Web } from '@/types';
import process from 'node:process';
import { type Cli, type Services, System, Worker } from '@youcan/cli-kit';
import { getAppEnvironmentVariables } from '@/cli/services/environment-variables';
import { TUNNEL_HOSTS } from '@/constants';

export default class WebWorker extends Worker.Abstract {
  private logger: Worker.Logger;
  private child?: ReturnType<typeof System.spawn>;

  public constructor(
    private readonly command: Cli.Command,
    private readonly app: App,
    private readonly web: Web,
    private readonly tunnelService?: Services.Cloudflared,
    private readonly tunnelUrl?: URL,
  ) {
    super();

    this.logger = new Worker.Logger(this.web.config.name || 'web', 'blue');
  }

  public async boot(): Promise<void> {
    const port = this.tunnelUrl ? Number(this.tunnelUrl.port) : await System.getPortOrNextOrRandom(3000);

    this.app.network_config = {
      app_port: port,
      app_url: this.tunnelUrl ? `https://${this.tunnelUrl.hostname}` : `http://localhost:${port}`,
    };

    if (this.tunnelService) {
      await this.tunnelService.tunnel(port, 'localhost', this.command.controller.signal);

      this.logger.write('start tunneling the app');

      for (let attempt = 0; attempt < 80 && !this.tunnelService.isConnected(); attempt++) {
        await System.sleep(0.5);
      }

      const url = this.tunnelService.getUrl();
      if (url && this.tunnelService.isConnected()) {
        this.app.network_config.app_url = url;
        this.logger.write(`tunneled url obtained: \`${url}\``);
      }
      else {
        const error = this.tunnelService.getError();
        this.logger.write(`could not establish a tunnel${error ? ` (${error})` : ''}, using localhost instead`);
      }
    }

    const appUrl = this.app.network_config.app_url;

    const ephemeral = [...TUNNEL_HOSTS, 'localhost', '127.0.0.1'];
    const existing = this.app.config.redirect_urls ?? [];
    const kept = existing.filter(url => !ephemeral.some(host => url.includes(host)));

    const paths = new Set(existing.map(url => new URL(url).pathname));
    if (!paths.size) {
      paths.add('/auth/callback');
    }

    const tunneled = [...paths].map(path => new URL(path, appUrl).toString());

    this.app.config = {
      ...this.app.config,
      app_url: appUrl,
      redirect_urls: [...new Set([...tunneled, ...kept])].slice(0, 5),
    };
  }

  public async run(): Promise<void> {
    const env = {
      ...getAppEnvironmentVariables(this.app),
      APP_URL: this.app.network_config!.app_url,
      PORT: this.app.network_config!.app_port.toString(),
    };

    const [cmd, ...args] = this.web.config.commands.dev.split(' ');

    const child = System.spawn(cmd, args, {
      env,
      detached: process.platform !== 'win32',
      stdout: this.logger,
      stderr: new Worker.Logger(this.web.config.name || 'web', 'red'),
    });

    this.child = child;

    const signal = this.command.controller.signal;
    signal.addEventListener('abort', () => {
      System.killTree(child);
      setTimeout(() => System.killTree(child, 'SIGKILL'), 800).unref();
    });

    process.once('exit', () => System.killTree(child, 'SIGKILL'));

    try {
      await child;
    }
    catch (err) {
      if (signal.aborted || child.killed) {
        return;
      }

      throw err;
    }
  }

  public async cleanup(): Promise<void> {
    this.logger.write('stopping web server...');

    if (this.child) {
      System.killTree(this.child);
    }

    const port = this.app.network_config?.app_port;
    if (!port) {
      return;
    }

    try {
      await System.waitUntilPortFree(port, 3000);
    }
    catch {
      await System.killPortProcess(port).catch(() => {});
      this.logger.write(`killed process on port ${port}`);
    }
  }
}
