import type { Lobby, LobbyLimits, RaceRules, RaceSetup } from '../net/lobby';
import type { QrScanner } from '../net/qr';
import { formatRoomCode, joinLink, joinRoom, relayAt, roomFromText, RoomHost } from '../net/relay';
import { GuestRoom, HostRoom, type Invite } from '../net/room';
import type { CarClassId } from '../sim/spec';

/** The QR code (with its sizeable scanner library) is only loaded once someone hosts or joins. */
const loadQr = () => import('../net/qr');

/** Humans in one race. */
const MAX_PLAYERS = 4;

export type NetRole = 'solo' | 'host' | 'guest';

export interface NetPanelOptions {
  limits: LobbyLimits;
  /** The local player's current menu choices. */
  name: () => string;
  car: () => number;
  carClass: () => CarClassId;
  rules: () => RaceRules;
  /** Seed of the first race when starting to host (the one of the grid shown now). */
  seed: () => number;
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
 * The menu's Players line (name, Host / Join / Add player / Leave, room code, who is in) and
 * the overlay where a guest types or scans the room code, or two devices swap QR codes. Owns the
 * HostRoom or GuestRoom, and the host's room on the site (if the site has a room server).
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
  /** The host's open room code, null if the site has none (QR codes still work). */
  private room: RoomHost | null = null;
  /** The room server next to the page (public/signal.php, or the dev server's twin). */
  private readonly post = relayAt(new URL('signal.php', document.baseURI).href);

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

  /** The player picked how its car is built. */
  pickCarClass(cls: CarClassId): void {
    this.host?.setCarClass(cls);
    this.guest?.pickCarClass(cls);
  }

  /** The cars and names of everyone in the lobby, for drawing the list. */
  render(): void {
    const button = (name: string): HTMLElement => this.list.parentElement!.querySelector<HTMLElement>(`[data-net="${name}"]`)!;
    button('host').hidden = button('join').hidden = this.role !== 'solo';
    button('invite').hidden = this.role !== 'host';
    button('leave').hidden = this.role === 'solo';
    const lobby = this.host?.lobby ?? this.guest?.lobby;
    const me = this.role === 'host' ? lobby?.players[0]?.id : this.guest?.id;
    const nodes: HTMLElement[] = [];
    if (this.room) {
      const room = document.createElement('span');
      room.className = 'room';
      room.textContent = `Room ${formatRoomCode(this.room.room)}`;
      nodes.push(room);
    }
    for (const p of lobby?.players ?? []) {
      const item = document.createElement('span');
      item.className = p.connected ? 'player' : 'player away';
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = this.opts.paint(p.car);
      item.append(dot, p.name + (p.id === me ? ' (you)' : '') + (p.connected ? '' : ' …'));
      nodes.push(item);
    }
    this.list.replaceChildren(...nodes);
    const invite = button('invite') as HTMLButtonElement;
    invite.disabled = (lobby?.players.length ?? 0) >= MAX_PLAYERS;
  }

  private myCar(): number | null {
    const lobby = this.guest?.lobby;
    return lobby?.players.find((p) => p.id === this.guest?.id)?.car ?? null;
  }

  private startHosting(): void {
    const host = new HostRoom(this.opts.rules(), this.opts.name(), this.opts.car(), this.opts.carClass(), this.opts.limits, this.opts.seed());
    this.host = host;
    this.role = 'host';
    let players = 1;
    host.onlobby = (lobby) => {
      // Someone came in (by room code or QR): the Add player overlay has done its job
      if (lobby.players.length > players && !this.overlay.hidden) this.cancel();
      players = lobby.players.length;
      this.render();
      this.opts.onLobby(lobby, lobby.players[0]!.id);
    };
    host.onlobby(host.lobby);
    void this.openRoom(host);
    void this.addPlayer();
  }

  /** Opens a room code for `host` on the site; without a room server only QR codes work. */
  private async openRoom(host: HostRoom): Promise<void> {
    let room: RoomHost;
    try {
      room = await RoomHost.open({
        post: this.post,
        invite: () => host.invite(),
        hasSeat: () => host.lobby.players.length < MAX_PLAYERS,
        onlost: () => {
          if (this.room !== room) return;
          this.room = null;
          this.render();
          this.showInvite(); // back to swapping QR codes
        },
      });
    } catch {
      return; // no room server here, or it said no: QR codes still work
    }
    if (this.host !== host) return room.stop(); // left meanwhile
    this.room = room;
    this.render();
    this.showInvite();
  }

  /**
   * Host, Add player overlay: with a room, a QR link into it (one scan, even with the phone's
   * own camera app); without one, the offer to swap QR codes with.
   */
  private showInvite(): void {
    if (!this.invite || this.overlay.hidden) return;
    if (this.room) {
      const code = this.room.room;
      this.showCode(joinLink(location.href, code));
      this.expectCode(false);
      this.status(`On the other device: scan this with the camera, or Join and type the room code ${formatRoomCode(code)}.`);
    } else {
      this.showCode(this.invite.code);
      this.expectCode(true);
      this.status('On the other device: Join, then scan this. Then scan the code it shows.');
    }
  }

  private async addPlayer(): Promise<void> {
    if (!this.host) return;
    this.invite?.cancel();
    this.invite = null;
    this.show('Add a player', 'Making a code…', false);
    try {
      const invite = await this.host.invite();
      this.invite = invite;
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
      this.showInvite();
    } catch (e) {
      this.error(e);
    }
  }

  /** Joins room `code` at once (the page was opened from a host's QR link). */
  joinLink(code: string): void {
    if (this.role === 'solo') this.startJoining(code);
  }

  /** Guest: the Join overlay, scanning at once unless the room is already known. */
  private startJoining(room: string | null = null): void {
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
    this.show('Join a race', 'On the host: Players → Host. Then type its room code below, or scan its QR code.', true);
    this.onCode = (code) => {
      const room = roomFromText(code);
      if (room) return this.joinRoom(guest, room);
      this.stopScan();
      this.status('Making an answer…');
      guest
        .join(code, this.opts.name(), this.opts.car(), this.opts.carClass())
        .then((answer) => {
          this.expectCode(false);
          this.showCode(answer);
          this.status('Let the host scan this code.');
        })
        .catch((e: unknown) => this.error(e));
    };
    if (room) this.joinRoom(guest, room);
    else void this.scan();
  }

  /** Guest: joins by room code; the overlay closes once the host's lobby arrives. */
  private joinRoom(guest: GuestRoom, room: string): void {
    this.stopScan();
    this.expectCode(false);
    this.error(null);
    this.status(`Looking for room ${formatRoomCode(room)}…`);
    let answered = false;
    joinRoom(room, {
      post: this.post,
      answer: (offer) => {
        answered = true;
        this.status('Connecting…');
        return guest.join(offer, this.opts.name(), this.opts.car(), this.opts.carClass());
      },
      cancelled: () => this.guest !== guest,
      onwait: () => this.status(`Room ${formatRoomCode(room)}: waiting for the host…`),
    }).catch((e: unknown) => {
      if (this.guest !== guest) return;
      if (answered) return this.leave(e instanceof Error ? e.message : String(e)); // this connection is spent
      this.status('Type the room code again, or scan the QR code.');
      this.error(e);
      this.expectCode(true);
    });
  }

  /** Back to playing alone (the Leave button, or the room is gone). */
  private leave(reason: string | null): void {
    if (this.role === 'solo') return;
    this.hide();
    this.room?.stop();
    this.room = null;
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
    const paste = this.overlay.querySelector<HTMLInputElement>('#connect-paste')!;
    paste.hidden = !on;
    paste.placeholder = this.role === 'guest' ? 'Room code (or paste a code), then Enter' : '…or paste a code and press Enter';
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
        if (!this.onCode || !(text.startsWith('BD') || roomFromText(text))) return false;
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
