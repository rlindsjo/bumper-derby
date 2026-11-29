import type { Lobby, LobbyLimits, RaceRules, RaceSetup } from '../net/lobby';
import type { QrScanner } from '../net/qr';
import { GuestRoom, HostRoom, type Invite } from '../net/room';

/** The QR code (with its sizeable scanner library) is only loaded once someone hosts or joins. */
const loadQr = () => import('../net/qr');

export type NetRole = 'solo' | 'host' | 'guest';

export interface NetPanelOptions {
  limits: LobbyLimits;
  /** The local player's current menu choices. */
  name: () => string;
  car: () => number;
  rules: () => RaceRules;
  /** Paint colour of a car choice, for the dots in the player list. */
  paint: (car: number) => string;
  onName: (name: string) => void;
  /** The lobby changed (host or guest); `me` is this device's car id. */
  onLobby: (lobby: Lobby, me: string) => void;
  /** Guest: the host started a race. */
  onStart: (setup: RaceSetup, me: string) => void;
  /** Guest: the host went back to the menu (the race is off). */
  onHostMenu: () => void;
  /** Back to playing alone; `reason` to show if it wasn't the player's own choice. */
  onSolo: (reason: string | null) => void;
}

/**
 * The menu's Players line (name, Host / Join / Add player / Leave, who is in) and the overlay
 * that swaps QR codes with another device. Owns the HostRoom or GuestRoom.
 */
export class NetPanel {
  role: NetRole = 'solo';
  host: HostRoom | null = null;
  guest: GuestRoom | null = null;
  private readonly nameInput: HTMLInputElement;
  private readonly list: HTMLElement;
  private readonly overlay: HTMLElement;
  private scanner: QrScanner | null = null;
  /** What a scanned or pasted code is for while the overlay is up. */
  private onCode: ((code: string) => void) | null = null;
  private invite: Invite | null = null;

  constructor(menu: HTMLElement, overlay: HTMLElement, private readonly opts: NetPanelOptions) {
    this.overlay = overlay;
    this.nameInput = menu.querySelector<HTMLInputElement>('#net-name')!;
    this.list = menu.querySelector<HTMLElement>('#net-players')!;
    this.nameInput.value = opts.name();
    this.nameInput.addEventListener('change', () => {
      const name = this.nameInput.value.trim();
      opts.onName(name);
      this.host?.setName(name);
      this.guest?.setName(name);
    });
    this.nameInput.addEventListener('keydown', (e) => {
      e.stopPropagation(); // typing a name mustn't steer, toggle debug or start the race
      if (e.key === 'Enter') this.nameInput.blur();
    });
    const button = (name: string): HTMLButtonElement => menu.querySelector<HTMLButtonElement>(`[data-net="${name}"]`)!;
    button('host').addEventListener('click', () => this.startHosting());
    button('join').addEventListener('click', () => this.startJoining());
    button('invite').addEventListener('click', () => void this.addPlayer());
    button('leave').addEventListener('click', () => this.leave(null));

    overlay.querySelector('[data-connect="scan"]')!.addEventListener('click', () => void this.scan());
    overlay.querySelector('[data-connect="cancel"]')!.addEventListener('click', () => this.cancel());
    const paste = overlay.querySelector<HTMLInputElement>('#connect-paste')!;
    paste.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key !== 'Enter') return;
      const code = paste.value.trim();
      paste.value = '';
      if (code) this.onCode?.(code);
    });
    window.addEventListener('pagehide', () => this.leave(null)); // tell the others at once
    this.render();
  }

  /** Host: the menu's track/laps/AI changed. Returns the rules as the lobby allows them. */
  setRules(rules: RaceRules): RaceRules {
    return this.host ? this.host.setRules(rules) : rules;
  }

  /** The player stepped to `car` (by `delta`): returns the car to show now. */
  pickCar(car: number, delta: number): number {
    if (this.host) return this.host.setCar(car, delta);
    if (this.guest) {
      this.guest.pickCar(car, delta);
      return this.myCar() ?? car; // the host's answer comes as a lobby update
    }
    return car;
  }

  /** The cars and names of everyone in the lobby, for drawing the list. */
  render(): void {
    const button = (name: string): HTMLElement => this.list.parentElement!.querySelector<HTMLElement>(`[data-net="${name}"]`)!;
    button('host').hidden = button('join').hidden = this.role !== 'solo';
    button('invite').hidden = this.role !== 'host';
    button('leave').hidden = this.role === 'solo';
    const lobby = this.host?.lobby ?? this.guest?.lobby;
    const me = this.role === 'host' ? lobby?.players[0]?.id : this.guest?.id;
    const nodes = (lobby?.players ?? []).map((p) => {
      const item = document.createElement('span');
      item.className = p.connected ? 'player' : 'player away';
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = this.opts.paint(p.car);
      item.append(dot, p.name + (p.id === me ? ' (you)' : '') + (p.connected ? '' : ' …'));
      return item;
    });
    this.list.replaceChildren(...nodes);
    const invite = button('invite') as HTMLButtonElement;
    invite.disabled = (lobby?.players.length ?? 0) >= 4;
  }

  private myCar(): number | null {
    const lobby = this.guest?.lobby;
    return lobby?.players.find((p) => p.id === this.guest?.id)?.car ?? null;
  }

  private startHosting(): void {
    const host = new HostRoom(this.opts.rules(), this.opts.name(), this.opts.car(), this.opts.limits);
    this.host = host;
    this.role = 'host';
    host.onlobby = (lobby) => {
      this.render();
      this.opts.onLobby(lobby, lobby.players[0]!.id);
    };
    host.onlobby(host.lobby);
    void this.addPlayer();
  }

  private async addPlayer(): Promise<void> {
    if (!this.host) return;
    this.show('Add a player', 'Making a code…', false);
    try {
      const invite = await this.host.invite();
      this.invite = invite;
      this.showCode(invite.code);
      this.status("On the other device: Join, then scan this. Then scan the code it shows.");
      this.onCode = (code) => {
        this.status('Connecting…');
        this.stopScan();
        invite
          .accept(code)
          .then(() => {
            this.invite = null;
            this.hide();
          })
          .catch((e: unknown) => this.error(e));
      };
      this.expectCode(true);
    } catch (e) {
      this.error(e);
    }
  }

  private startJoining(): void {
    const guest = new GuestRoom();
    this.guest = guest;
    this.role = 'guest';
    this.render();
    guest.onlobby = (lobby) => {
      if (!this.overlay.hidden) this.hide(); // in: the overlay has done its job
      this.render();
      if (guest.id) this.opts.onLobby(lobby, guest.id);
    };
    guest.onstart = (setup) => guest.id && this.opts.onStart(setup, guest.id);
    guest.onmenu = () => this.opts.onHostMenu();
    guest.onclose = (reason) => {
      if (this.guest !== guest) return;
      this.guest = null;
      this.role = 'solo';
      this.render();
      if (!this.overlay.hidden) this.error(reason);
      this.opts.onSolo(reason === 'You left' ? null : reason);
    };
    this.show('Join a race', "On the host: Players → Host. Then scan its code.", true);
    this.onCode = (code) => {
      this.stopScan();
      this.status('Making an answer…');
      guest
        .join(code, this.opts.name(), this.opts.car())
        .then((answer) => {
          this.expectCode(false);
          this.showCode(answer);
          this.status('Let the host scan this code.');
        })
        .catch((e: unknown) => this.error(e));
    };
    void this.scan();
  }

  /** Back to playing alone (the Leave button, or the room is gone). */
  private leave(reason: string | null): void {
    if (this.role === 'solo') return;
    this.hide();
    this.host?.close();
    this.host = null;
    const guest = this.guest;
    this.guest = null;
    guest?.leave();
    this.role = 'solo';
    this.render();
    this.opts.onSolo(reason);
  }

  // --- The overlay ---

  private show(title: string, status: string, expectCode: boolean): void {
    this.overlay.hidden = false;
    this.overlay.querySelector('#connect-title')!.textContent = title;
    this.status(status);
    this.error(null);
    this.showCode(null);
    this.expectCode(expectCode);
  }

  private hide(): void {
    this.stopScan();
    this.overlay.hidden = true;
    this.onCode = null;
  }

  /** Cancel: closes the overlay; a guest that isn't in yet goes back to solo, a host keeps its room. */
  private cancel(): void {
    this.invite?.cancel();
    this.invite = null;
    this.hide();
    if (this.role === 'guest' && !this.guest?.id) this.leave(null);
  }

  private status(text: string): void {
    this.overlay.querySelector('#connect-status')!.textContent = text;
  }

  private error(e: unknown): void {
    this.overlay.querySelector('#connect-error')!.textContent = e instanceof Error ? e.message : e ? String(e) : '';
  }

  private showCode(code: string | null): void {
    const box = this.overlay.querySelector('#connect-qr')!;
    box.replaceChildren();
    const text = this.overlay.querySelector<HTMLInputElement>('#connect-code')!;
    text.value = code ?? '';
    // Unless another code (or none) is up by the time the QR module has loaded
    if (code) void loadQr().then(({ qrCanvas }) => text.value === code && box.replaceChildren(qrCanvas(code)));
    text.hidden = !code; // to copy by hand between two browsers without a camera
  }

  private expectCode(on: boolean): void {
    this.overlay.querySelector<HTMLElement>('[data-connect="scan"]')!.hidden = !on;
    this.overlay.querySelector<HTMLElement>('#connect-paste')!.hidden = !on;
    if (!on) this.stopScan();
  }

  private async scan(): Promise<void> {
    this.error(null);
    const video = this.overlay.querySelector<HTMLElement>('#connect-video')!;
    video.hidden = false;
    try {
      const { QrScanner } = await loadQr();
      this.scanner ??= new QrScanner(video as HTMLVideoElement);
      await this.scanner.start((text) => {
        if (!text.startsWith('BD') || !this.onCode) return false;
        video.hidden = true;
        this.onCode(text);
        return true;
      });
    } catch (e) {
      video.hidden = true;
      this.error(e);
    }
  }

  private stopScan(): void {
    this.scanner?.stop();
    this.overlay.querySelector<HTMLElement>('#connect-video')!.hidden = true;
  }
}
